import { supabase } from '../supabaseClient';
import { computeSubjectAverages, roundHalfUp2 } from './seducGrades';

export const ALL_BIMESTRES = [
  '1º BIMESTRE',
  '2º BIMESTRE',
  '3º BIMESTRE',
  '4º BIMESTRE',
] as const;

export type BimestreKey = (typeof ALL_BIMESTRES)[number];

export type SubjectStatus = 'APTO' | 'RECUPERACAO' | 'PROVA_FINAL' | 'PENDENTE';

export interface StudentBulletinSubject {
  subject: string;
  bimestres: Record<BimestreKey, number | null>;
  ma: number | null;
  mf: number | null;
  evaluatedCount: number;
  absences: number;
  totalClasses: number;
  frequency: number | null;
  status: SubjectStatus;
}

export interface StudentBehaviorInfo {
  score: number;
  classification: string;
  isClassLeader: boolean;
  isCivicHighlight: boolean;
  hasRecord: boolean;
}

export interface StudentBulletinData {
  student: {
    name: string;
    registrationNumber: string;
    birthDate: string;
    status: string;
    classroomName: string;
    shift: string;
    academicYear: string;
  };
  summary: {
    generalAverage: number | null;
    evaluatedSubjectsCount: number;
    totalSubjectsCount: number;
    recoveryCount: number;
    finalExamCount: number;
    overallFrequency: number | null;
    totalClasses: number;
    totalPresences: number;
    totalAbsences: number;
    lastBimestreIndex: number;
  };
  behavior: StudentBehaviorInfo;
  subjects: StudentBulletinSubject[];
  generatedAt: string;
}

const BASE_SUBJECTS = [
  'LÍNGUA PORTUGUESA',
  'MATEMÁTICA',
  'CIÊNCIAS',
  'HISTÓRIA',
  'GEOGRAFIA',
  'LÍNGUA INGLESA',
  'EDUCAÇÃO FÍSICA',
  'ARTE',
];

export const formatDateInputMask = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

export const parseBrazilianDateToIso = (raw: string): string | null => {
  const value = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!br) return null;
  const [, dd, mm, yyyy] = br;
  const d = Number(dd);
  const m = Number(mm);
  const y = Number(yyyy);
  if (d < 1 || d > 31 || m < 1 || m > 12 || y < 1990 || y > 2030) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${yyyy}-${mm}-${dd}`;
};

export const formatIsoDateToBr = (iso?: string): string => {
  if (!iso) return '---';
  const dateOnly = iso.split('T')[0];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOnly);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
};

export const getBehaviorClassification = (score: number): string => {
  if (score >= 10) return 'Excepcional';
  if (score >= 9.0) return 'Ótimo';
  if (score >= 7.0) return 'Bom';
  if (score >= 5.0) return 'Regular';
  if (score >= 2.0) return 'Insuficiente';
  return 'Incompatível';
};

export const computeSubjectForBimestres = (
  subj: StudentBulletinSubject,
  activeBimestres: readonly BimestreKey[]
): StudentBulletinSubject => {
  const scores = activeBimestres.map((b) => subj.bimestres[b]);
  const avg = computeSubjectAverages(scores, false);

  let status: SubjectStatus = 'PENDENTE';
  if (avg.count > 0 && avg.mf !== null && avg.ma !== null) {
    if (avg.mf < 6.0) status = 'PROVA_FINAL';
    else if (avg.ma < 6.0) status = 'RECUPERACAO';
    else status = 'APTO';
  }

  return {
    ...subj,
    ma: avg.ma,
    mf: avg.mf,
    evaluatedCount: avg.count,
    status,
  };
};

const normalizeName = (text?: string): string =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

const pickBestEnrollment = (enrollments: any[]) => {
  if (!Array.isArray(enrollments) || enrollments.length === 0) return null;
  return [...enrollments].sort((a, b) => {
    const activeA = (a.status || '').toUpperCase() === 'ATIVO' ? 1 : 0;
    const activeB = (b.status || '').toUpperCase() === 'ATIVO' ? 1 : 0;
    if (activeB !== activeA) return activeB - activeA;
    const dateA = a.enrollment_date || a.classrooms?.created_at || '';
    const dateB = b.enrollment_date || b.classrooms?.created_at || '';
    return String(dateB).localeCompare(String(dateA));
  })[0];
};

/**
 * Fallback exclusivo para ambiente de desenvolvimento local (vite dev sem /api serverless).
 * Aplica a mesma validação estrita (registration_number + birth_date) para um único estudante.
 */
async function fetchStudentBulletinDirectFallback(
  regDigits: string,
  birthIso: string
): Promise<StudentBulletinData> {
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

  if (studentErr) throw new Error('Erro ao consultar dados do estudante.');
  if (!matchedStudents || matchedStudents.length === 0) {
    throw new Error('Aluno não encontrado. Verifique o Código do Aluno (Sigeduca) e a Data de Nascimento.');
  }

  const student = [...matchedStudents].sort((a: any, b: any) => {
    const aScore = ((a.status || '').toUpperCase() === 'ATIVO' ? 2 : 0) + ((a.enrollments?.length || 0) > 0 ? 1 : 0);
    const bScore = ((b.status || '').toUpperCase() === 'ATIVO' ? 2 : 0) + ((b.enrollments?.length || 0) > 0 ? 1 : 0);
    return bScore - aScore;
  })[0];

  const primaryEnrollment = pickBestEnrollment(student.enrollments);
  const classroom = primaryEnrollment?.classrooms || null;
  const classroomId = primaryEnrollment?.classroom_id || classroom?.id || null;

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

  if (gErr) throw new Error('Erro ao consultar notas do boletim.');

  let classroomAssessments: any[] = [];
  let nameMatchedGrades: any[] = [];

  if (classroomId) {
    const { data: assData } = await supabase
      .from('assessments')
      .select('id, subject, bimestre, type, classroom_id')
      .eq('classroom_id', classroomId)
      .eq('type', 'AVALIACAO_BIMESTRAL')
      .in('bimestre', [...ALL_BIMESTRES]);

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
          (gr: any) =>
            (gr.student_id && gr.student_id === student.id) ||
            (gr.student_code && String(gr.student_code).trim() === String(student.registration_number).trim()) ||
            (gr.student_name && normalizeName(gr.student_name) === normStudentName)
        )
        .map((gr: any) => ({ ...gr, assessments: assById.get(gr.assessment_id) }))
        .filter((gr: any) => Boolean(gr.assessments));
    }
  }

  const allStudentGrades = [...(directGrades || []), ...nameMatchedGrades];
  const gradesMap = new Map<string, { score: number; isCurrent: boolean }>();

  for (const gr of allStudentGrades as any[]) {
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

  let attendanceRows: any[] = [];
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

  const { data: behaviorRows } = await supabase
    .from('civic_student_behavior')
    .select('score, is_class_leader, is_civic_highlight')
    .or(`student_id.eq.${student.registration_number},student_id.eq.${student.id}`)
    .limit(1);

  const behaviorRow = behaviorRows && behaviorRows.length > 0 ? behaviorRows[0] : null;
  const behaviorScore =
    behaviorRow && behaviorRow.score !== null && behaviorRow.score !== undefined
      ? Number(behaviorRow.score)
      : 8.0;

  const extraSubjects = new Set<string>();
  classroomAssessments.forEach((a) => {
    if (a.subject && a.subject !== 'COMPORTAMENTO') extraSubjects.add(a.subject);
  });
  (allStudentGrades as any[]).forEach((gr) => {
    if (gr.assessments?.subject && gr.assessments.subject !== 'COMPORTAMENTO') {
      extraSubjects.add(gr.assessments.subject);
    }
  });

  const orderedSubjects = Array.from(new Set([...BASE_SUBJECTS, ...Array.from(extraSubjects)]));
  let lastPopulatedBimestreIndex = -1;

  const subjects: StudentBulletinSubject[] = orderedSubjects.map((subject) => {
    const bimestres = {} as Record<BimestreKey, number | null>;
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
    const subjFreq =
      subjAtt.length > 0
        ? Math.round(((subjAtt.length - absences) / subjAtt.length) * 100)
        : overallFrequency;

    const avg = computeSubjectAverages(
      ALL_BIMESTRES.map((b) => bimestres[b]),
      false
    );

    let status: SubjectStatus = 'PENDENTE';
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
      status,
    };
  });

  const evaluatedSubjects = subjects.filter((s) => s.ma !== null);
  const generalAverage =
    evaluatedSubjects.length > 0
      ? roundHalfUp2(
          evaluatedSubjects.reduce((acc, s) => acc + (s.ma || 0), 0) / evaluatedSubjects.length
        )
      : null;
  const recoveryCount = subjects.filter(
    (s) => s.status === 'RECUPERACAO' || s.status === 'PROVA_FINAL'
  ).length;
  const finalExamCount = subjects.filter((s) => s.status === 'PROVA_FINAL').length;

  const academicYearMatch = String(
    classroom?.year || primaryEnrollment?.enrollment_date || '2026'
  ).match(/20\d{2}/);
  const academicYear = academicYearMatch ? academicYearMatch[0] : '2026';

  return {
    student: {
      name: student.name,
      registrationNumber: student.registration_number,
      birthDate: student.birth_date,
      status: student.status || primaryEnrollment?.status || 'ATIVO',
      classroomName: classroom?.name || 'Sem turma vinculada',
      shift: classroom?.shift || '---',
      academicYear,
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
      lastBimestreIndex: lastPopulatedBimestreIndex >= 0 ? lastPopulatedBimestreIndex : 0,
    },
    behavior: {
      score: behaviorScore,
      classification: getBehaviorClassification(behaviorScore),
      isClassLeader: Boolean(behaviorRow?.is_class_leader),
      isCivicHighlight: Boolean(behaviorRow?.is_civic_highlight),
      hasRecord: Boolean(behaviorRow),
    },
    subjects,
    generatedAt: new Date().toISOString(),
  };
}

export async function fetchStudentBulletin(
  registrationNumber: string,
  birthDate: string
): Promise<StudentBulletinData> {
  const regDigits = registrationNumber.replace(/\D/g, '').trim();
  const birthIso = parseBrazilianDateToIso(birthDate);

  if (!regDigits || regDigits.length < 4) {
    throw new Error('Informe um Código do Aluno válido (somente números).');
  }
  if (!birthIso) {
    throw new Error('Informe uma Data de Nascimento válida (DD/MM/AAAA).');
  }

  try {
    const response = await fetch('/api/student-bulletin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        registrationNumber: regDigits,
        birthDate: birthIso,
      }),
    });

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || 'Não foi possível consultar o boletim.');
      }
      return payload as StudentBulletinData;
    }

    // Em ambiente local (vite dev), /api/student-bulletin pode retornar index.html (text/html)
    if (import.meta.env.DEV) {
      return await fetchStudentBulletinDirectFallback(regDigits, birthIso);
    }

    throw new Error('Serviço de consulta indisponível no momento. Tente novamente.');
  } catch (err: any) {
    if (import.meta.env.DEV && err instanceof TypeError) {
      return await fetchStudentBulletinDirectFallback(regDigits, birthIso);
    }
    throw err;
  }
}
