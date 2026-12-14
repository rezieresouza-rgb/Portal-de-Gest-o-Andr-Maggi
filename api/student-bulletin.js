import { createClient } from '@supabase/supabase-js';

const ALL_BIMESTRES = ['1º BIMESTRE', '2º BIMESTRE', '3º BIMESTRE', '4º BIMESTRE'];
const BASE_SUBJECTS = [
  'LÍNGUA PORTUGUESA',
  'MATEMÁTICA',
  'CIÊNCIAS',
  'HISTÓRIA',
  'GEOGRAFIA',
  'LÍNGUA INGLESA',
  'EDUCAÇÃO FÍSICA',
  'ARTE'
];

// Rate limiter simples por IP em memória (proteção contra tentativas em massa)
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_PER_WINDOW = 25;
const attemptsByIp = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = attemptsByIp.get(ip);
  if (!entry || now > entry.resetAt) {
    attemptsByIp.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true };
  }
  if (entry.count >= MAX_ATTEMPTS_PER_WINDOW) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true };
}

function roundHalfUp2(value) {
  return Math.floor(value * 100 + 0.5 + 1e-9) / 100;
}

function calcSeducMF(ma) {
  const roundedMa = roundHalfUp2(ma);
  const floor = Math.floor(roundedMa);
  const frac = Number((roundedMa - floor).toFixed(2));
  if (frac <= 0.25) return floor;
  if (frac <= 0.60) return floor + 0.5;
  return floor + 1.0;
}

function computeSubjectAverages(scores) {
  const valid = scores.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (valid.length === 0) {
    return { ma: null, mf: null, count: 0, isRecoveryMA: false, isFinalExamMF: false };
  }
  const rawAvg = valid.reduce((acc, cur) => acc + cur, 0) / valid.length;
  const ma = roundHalfUp2(rawAvg);
  const mf = calcSeducMF(rawAvg);
  return {
    ma,
    mf,
    count: valid.length,
    isRecoveryMA: ma < 6.0,
    isFinalExamMF: mf < 6.0
  };
}

function normalizeName(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parseBirthDateToIso(raw) {
  const value = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (br) {
    const [, dd, mm, yyyy] = br;
    const d = Number(dd);
    const m = Number(mm);
    const y = Number(yyyy);
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1990 && y <= 2030) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }
  return null;
}

function getBehaviorClassification(score) {
  if (score >= 10) return 'Excepcional';
  if (score >= 9.0) return 'Ótimo';
  if (score >= 7.0) return 'Bom';
  if (score >= 5.0) return 'Regular';
  if (score >= 2.0) return 'Insuficiente';
  return 'Incompatível';
}

function pickBestEnrollment(enrollments) {
  if (!Array.isArray(enrollments) || enrollments.length === 0) return null;
  const sorted = [...enrollments].sort((a, b) => {
    const activeA = (a.status || '').toUpperCase() === 'ATIVO' ? 1 : 0;
    const activeB = (b.status || '').toUpperCase() === 'ATIVO' ? 1 : 0;
    if (activeB !== activeA) return activeB - activeA;
    const dateA = a.enrollment_date || a.classrooms?.created_at || '';
    const dateB = b.enrollment_date || b.classrooms?.created_at || '';
    return String(dateB).localeCompare(String(dateA));
  });
  return sorted[0];
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = (Array.isArray(forwarded) ? forwarded[0] : String(forwarded || req.socket?.remoteAddress || 'unknown'))
    .split(',')[0]
    .trim();

  const rate = checkRateLimit(clientIp);
  if (!rate.allowed) {
    return res.status(429).json({
      error: `Muitas tentativas de consulta. Aguarde alguns minutos e tente novamente.`
    });
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const supabaseKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (!supabaseUrl || !supabaseKey) {
    return res.status(503).json({
      error: 'Serviço de consulta de boletim temporariamente indisponível.'
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const regDigits = String(body.registrationNumber || body.codigo || '').replace(/\D/g, '').trim();
    const birthIso = parseBirthDateToIso(body.birthDate || body.dataNascimento);

    if (!regDigits || regDigits.length < 4 || !birthIso) {
      return res.status(400).json({
        error: 'Informe corretamente o Código do Aluno e a Data de Nascimento.'
      });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // 1. Validar aluno exclusivamente pelo par (registration_number + birth_date)
    const { data: matchedStudents, error: studentErr } = await supabase
      .from('students')
      .select(`
        id,
        name,
        registration_number,
        birth_date,
        status,
        enrollments (
          id,
          classroom_id,
          enrollment_date,
          status,
          classrooms (
            id,
            name,
            shift,
            year,
            created_at
          )
        )
      `)
      .eq('registration_number', regDigits)
      .eq('birth_date', birthIso);

    if (studentErr) throw studentErr;

    if (!matchedStudents || matchedStudents.length === 0) {
      return res.status(404).json({
        error: 'Aluno não encontrado. Verifique o Código do Aluno (Sigeduca) e a Data de Nascimento.'
      });
    }

    // Caso existam registros duplicados, priorizar aluno ATIVO com matrícula
    const student = [...matchedStudents].sort((a, b) => {
      const aScore = ((a.status || '').toUpperCase() === 'ATIVO' ? 2 : 0) + ((a.enrollments?.length || 0) > 0 ? 1 : 0);
      const bScore = ((b.status || '').toUpperCase() === 'ATIVO' ? 2 : 0) + ((b.enrollments?.length || 0) > 0 ? 1 : 0);
      return bScore - aScore;
    })[0];

    const primaryEnrollment = pickBestEnrollment(student.enrollments);
    const classroom = primaryEnrollment?.classrooms || null;
    const classroomId = primaryEnrollment?.classroom_id || classroom?.id || null;

    // 2. Buscar notas oficiais (AVALIACAO_BIMESTRAL) diretamente vinculadas ao aluno
    const { data: directGrades, error: gErr } = await supabase
      .from('grades')
      .select(`
        id,
        assessment_id,
        student_id,
        student_code,
        student_name,
        score,
        assessments!inner (
          id,
          subject,
          bimestre,
          type,
          classroom_id
        )
      `)
      .or(`student_id.eq.${student.id},student_code.eq.${student.registration_number}`)
      .eq('assessments.type', 'AVALIACAO_BIMESTRAL');

    if (gErr) throw gErr;

    // 3. Buscar também avaliações da turma atual para garantir lista completa de disciplinas e fallback por nome
    let classroomAssessments = [];
    let nameMatchedGrades = [];
    if (classroomId) {
      const { data: assData } = await supabase
        .from('assessments')
        .select('id, subject, bimestre, type, classroom_id')
        .eq('classroom_id', classroomId)
        .eq('type', 'AVALIACAO_BIMESTRAL')
        .in('bimestre', ALL_BIMESTRES);

      classroomAssessments = assData || [];

      if (classroomAssessments.length > 0) {
        const assIds = classroomAssessments.map((a) => a.id);
        const { data: classGrades } = await supabase
          .from('grades')
          .select('id, assessment_id, student_id, student_code, student_name, score')
          .in('assessment_id', assIds);

        const normStudentName = normalizeName(student.name);
        const assById = new Map(classroomAssessments.map((a) => [a.id, a]));

        nameMatchedGrades = (classGrades || [])
          .filter(
            (gr) =>
              (gr.student_id && gr.student_id === student.id) ||
              (gr.student_code && String(gr.student_code).trim() === String(student.registration_number).trim()) ||
              (gr.student_name && normalizeName(gr.student_name) === normStudentName)
          )
          .map((gr) => ({
            ...gr,
            assessments: assById.get(gr.assessment_id)
          }))
          .filter((gr) => Boolean(gr.assessments));
      }
    }

    // 4. Consolidar notas por disciplina e bimestre (priorizando a turma atual se houver duplicata)
    const allStudentGrades = [...(directGrades || []), ...nameMatchedGrades];
    const gradesMap = new Map(); // key: `${subject}__${bimestre}` -> { score, isCurrentClassroom }

    for (const gr of allStudentGrades) {
      const ass = gr.assessments;
      if (!ass || !ass.subject || !ALL_BIMESTRES.includes(ass.bimestre)) continue;
      if (gr.score === null || gr.score === undefined) continue;
      const numScore = Number(gr.score);
      if (Number.isNaN(numScore)) continue;

      const key = `${ass.subject}__${ass.bimestre}`;
      const isCurrent = Boolean(classroomId && ass.classroom_id === classroomId);
      const existing = gradesMap.get(key);
      if (!existing || (isCurrent && !existing.isCurrent)) {
        gradesMap.set(key, { score: numScore, isCurrent });
      }
    }

    // 5. Buscar frequência (paginada para suportar >1000 aulas no ano)
    let attendanceRows = [];
    let attPage = 0;
    const attPageSize = 1000;
    while (attPage < 5) {
      const { data: attChunk, error: attErr } = await supabase
        .from('class_attendance_students')
        .select(`
          is_present,
          class_attendance_records!inner (
            subject,
            date
          )
        `)
        .or(`student_id.eq.${student.registration_number},student_id.eq.${student.id}`)
        .range(attPage * attPageSize, (attPage + 1) * attPageSize - 1);

      if (attErr || !attChunk || attChunk.length === 0) break;
      attendanceRows = attendanceRows.concat(attChunk);
      if (attChunk.length < attPageSize) break;
      attPage += 1;
    }

    const totalClasses = attendanceRows.length;
    const totalPresences = attendanceRows.filter((a) => a.is_present).length;
    const totalAbsences = totalClasses - totalPresences;
    const overallFrequency = totalClasses > 0 ? Math.round((totalPresences / totalClasses) * 100) : null;

    // 6. Buscar comportamento cívico-militar (se houver)
    const { data: behaviorRows } = await supabase
      .from('civic_student_behavior')
      .select('score, is_class_leader, is_civic_highlight, updated_at')
      .or(`student_id.eq.${student.registration_number},student_id.eq.${student.id}`)
      .limit(1);

    const behaviorRow = behaviorRows && behaviorRows.length > 0 ? behaviorRows[0] : null;
    const behaviorScore = behaviorRow && behaviorRow.score !== null && behaviorRow.score !== undefined
      ? Number(behaviorRow.score)
      : 8.0;

    // 7. Montar lista ordenada de disciplinas
    const extraSubjects = new Set();
    for (const a of classroomAssessments) {
      if (a.subject && a.subject !== 'COMPORTAMENTO') extraSubjects.add(a.subject);
    }
    for (const gr of allStudentGrades) {
      if (gr.assessments?.subject && gr.assessments.subject !== 'COMPORTAMENTO') {
        extraSubjects.add(gr.assessments.subject);
      }
    }

    const orderedSubjects = Array.from(new Set([...BASE_SUBJECTS, ...Array.from(extraSubjects)]));

    let lastPopulatedBimestreIndex = -1;

    const subjects = orderedSubjects.map((subject) => {
      const bimestres = {};
      ALL_BIMESTRES.forEach((bim, idx) => {
        const found = gradesMap.get(`${subject}__${bim}`);
        const scoreVal = found ? found.score : null;
        bimestres[bim] = scoreVal;
        if (scoreVal !== null && idx > lastPopulatedBimestreIndex) {
          lastPopulatedBimestreIndex = idx;
        }
      });

      const subjAtt = attendanceRows.filter((a) => {
        const recSubj = a.class_attendance_records?.subject || '';
        return recSubj === subject || recSubj.startsWith(`${subject} -`);
      });
      const absences = subjAtt.filter((a) => !a.is_present).length;
      const subjFreq = subjAtt.length > 0
        ? Math.round(((subjAtt.length - absences) / subjAtt.length) * 100)
        : overallFrequency;

      const avg = computeSubjectAverages(ALL_BIMESTRES.map((b) => bimestres[b]));

      let status = 'PENDENTE';
      if (avg.count > 0 && avg.mf !== null && avg.ma !== null) {
        if (avg.mf < 6.0) status = 'PROVA_FINAL';
        else if (avg.ma < 6.0) status = 'RECUPERACAO';
        else status = 'APTO';
      }

      return {
        subject,
        bimestres,
        ma: avg.ma,
        mf: avg.mf,
        evaluatedCount: avg.count,
        absences,
        totalClasses: subjAtt.length,
        frequency: subjFreq,
        status
      };
    });

    const evaluatedSubjects = subjects.filter((s) => s.ma !== null);
    const generalAverage = evaluatedSubjects.length > 0
      ? roundHalfUp2(evaluatedSubjects.reduce((acc, s) => acc + s.ma, 0) / evaluatedSubjects.length)
      : null;
    const recoveryCount = subjects.filter((s) => s.status === 'RECUPERACAO' || s.status === 'PROVA_FINAL').length;
    const finalExamCount = subjects.filter((s) => s.status === 'PROVA_FINAL').length;

    const academicYearMatch = String(classroom?.year || primaryEnrollment?.enrollment_date || '2026').match(/20\d{2}/);
    const academicYear = academicYearMatch ? academicYearMatch[0] : '2026';

    return res.status(200).json({
      student: {
        name: student.name,
        registrationNumber: student.registration_number,
        birthDate: student.birth_date,
        status: student.status || primaryEnrollment?.status || 'ATIVO',
        classroomName: classroom?.name || 'Sem turma vinculada',
        shift: classroom?.shift || '---',
        academicYear
      },
      summary: {
        generalAverage,
        evaluatedSubjectsCount: evaluatedSubjects.length,
        totalSubjectsCount: subjects.length,
        recoveryCount,
        finalExamCount,
        overallFrequency,
        totalClasses,
        totalPresences,
        totalAbsences,
        lastBimestreIndex: lastPopulatedBimestreIndex >= 0 ? lastPopulatedBimestreIndex : 0
      },
      behavior: {
        score: behaviorScore,
        classification: getBehaviorClassification(behaviorScore),
        isClassLeader: Boolean(behaviorRow?.is_class_leader),
        isCivicHighlight: Boolean(behaviorRow?.is_civic_highlight),
        hasRecord: Boolean(behaviorRow)
      },
      subjects,
      generatedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('[api/student-bulletin] Error:', err);
    return res.status(500).json({
      error: 'Ocorreu um erro ao consultar o boletim. Tente novamente em instantes.'
    });
  }
}
