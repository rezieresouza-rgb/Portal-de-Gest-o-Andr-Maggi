import React, { useMemo, useState, useEffect } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  PieChart,
  Pie,
  Legend,
  AreaChart,
  Area
} from 'recharts';
import {
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Users,
  Flag,
  Calendar,
  Sparkles,
  TrendingDown,
  Loader2,
  Shield,
  HeartHandshake,
  BookOpen,
  Check,
  Printer,
  FileSpreadsheet,
  BrainCircuit,
  Award,
  UserCheck,
  UserX,
  ArrowUpRight,
  ArrowDownRight,
  Filter,
  RefreshCw,
  Search,
  User,
  X,
  ChevronRight,
  FileText,
  ArrowRight,
  Minus,
  Activity
} from 'lucide-react';
import { AttendanceRecord, ClassroomOccurrence, User as UserType } from '../types';
import { supabase } from '../supabaseClient';
import { SCHOOL_CLASSES } from '../constants/initialData';
import { analyzeClassroomPerformanceWithAI, analyzeIndividualStudentWithAI } from '../geminiService';
import { computeSubjectAverages } from '../utils/seducGrades';

interface TeacherPerformanceProps {
  user: UserType;
}

const CLASSES = SCHOOL_CLASSES;
const BIMESTRES = ["1º BIMESTRE", "2º BIMESTRE", "3º BIMESTRE", "4º BIMESTRE"];
const SUBJECTS = [
  "TODAS DISCIPLINAS",
  "MATEMÁTICA", "LÍNGUA PORTUGUESA", "CIÊNCIAS", "HISTÓRIA", "GEOGRAFIA",
  "ARTE", "EDUCAÇÃO FÍSICA", "LÍNGUA INGLESA", "APA"
];

const TeacherPerformance: React.FC<TeacherPerformanceProps> = ({ user }) => {
  // Filtros
  const [selectedClass, setSelectedClass] = useState(CLASSES[0] || '6º ANO A');
  const [selectedBimestre, setSelectedBimestre] = useState(BIMESTRES[0]);
  const [selectedSubject, setSelectedSubject] = useState(SUBJECTS[0]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('TODOS');
  const [gradesViewMode, setGradesViewMode] = useState<'ANNUAL' | 'BIMESTRAL'>('ANNUAL');

  // Estados de Dados
  const [attendanceRecords, setAttendanceRecords] = useState<any[]>([]);
  const [occurrences, setOccurrences] = useState<any[]>([]);
  const [gradesData, setGradesData] = useState<any[]>([]);
  const [allBimestresGrades, setAllBimestresGrades] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Estados de IA
  const [aiInsight, setAiInsight] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [riskTableFilter, setRiskTableFilter] = useState<'ALL_RISK' | 'RECOVERY_MA' | 'RECOVERY_MF'>('ALL_RISK');

  // Carregar dados completos da turma
  const fetchData = async () => {
    setLoading(true);
    setAiInsight(null);
    try {
      // 1. Alunos da Turma
      const { data: studentsData } = await supabase
        .from('students')
        .select(`
          id,
          name,
          registration_number,
          paed,
          status,
          enrollments!inner (
            status,
            classrooms!inner (
              name
            )
          )
        `)
        .eq('enrollments.classrooms.name', selectedClass)
        .eq('enrollments.status', 'ATIVO');

      const classStudents = (studentsData || []).map((s: any) => ({
        id: s.id,
        name: (s.name || '').trim(),
        registration: s.registration_number,
        paed: s.paed === true,
        className: selectedClass
      })).sort((a: any, b: any) => a.name.localeCompare(b.name));

      setStudents(classStudents);

      // 2. Frequência / Presenças da Turma
      let attQuery = supabase
        .from('class_attendance_records')
        .select(`
          id,
          date,
          shift,
          classroom_name,
          teacher_name,
          subject,
          created_at,
          presences:class_attendance_students(
            student_id,
            is_present
          )
        `)
        .eq('classroom_name', selectedClass)
        .order('date', { ascending: true });

      if (selectedSubject !== 'TODAS DISCIPLINAS') {
        attQuery = attQuery.ilike('subject', `%${selectedSubject}%`);
      }

      const { data: attData } = await attQuery;
      setAttendanceRecords(attData || []);

      // 3. Notas e Avaliações da Turma
      let gradeQuery = supabase
        .from('grades')
        .select(`
          id,
          score,
          student_id,
          student_code,
          student_name,
          proficiency_level,
          assessments!inner (
            id,
            subject,
            bimestre,
            date,
            type,
            classrooms!inner (
              name
            )
          )
        `)
        .eq('assessments.classrooms.name', selectedClass)
        .eq('assessments.bimestre', selectedBimestre)
        .eq('assessments.type', 'AVALIACAO_BIMESTRAL')
        .limit(5000);

      if (selectedSubject !== 'TODAS DISCIPLINAS') {
        gradeQuery = gradeQuery.eq('assessments.subject', selectedSubject);
      }

      const { data: grData } = await gradeQuery;
      setGradesData(grData || []);

      // 3.1 Notas de Todos os Bimestres para Análise Histórica & Trajetória
      const { data: allBimsData } = await supabase
        .from('grades')
        .select(`
          id,
          score,
          student_id,
          student_code,
          student_name,
          assessments!inner (
            id,
            subject,
            bimestre,
            type,
            classrooms!inner (
              name
            )
          )
        `)
        .eq('assessments.classrooms.name', selectedClass)
        .eq('assessments.type', 'AVALIACAO_BIMESTRAL')
        .limit(5000);

      setAllBimestresGrades(allBimsData || []);

      // 4. Ocorrências da Turma
      const { data: occData } = await supabase
        .from('occurrences')
        .select('*')
        .eq('classroom_name', selectedClass)
        .order('date', { ascending: false });

      setOccurrences(occData || []);

    } catch (error) {
      console.error('Error fetching performance intelligence data:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    setSelectedStudentId('TODOS');
  }, [selectedClass, selectedBimestre, selectedSubject]);

  // Cálculos Estatísticos 360°
  const analytics = useMemo(() => {
    // 1. Estatísticas de Notas
    const studentGradesMap: Record<string, { name: string; registration?: string; finalScores: number[]; regularScores: number[]; isPaed: boolean; details: any[] }> = {};
    students.forEach(s => {
      studentGradesMap[s.id] = {
        name: (s.name || '').trim(),
        registration: s.registration,
        finalScores: [],
        regularScores: [],
        isPaed: s.paed,
        details: []
      };
    });

    gradesData.forEach(g => {
      let targetStudent = g.student_id ? studentGradesMap[g.student_id] : null;
      if (!targetStudent && g.student_code) {
        targetStudent = Object.values(studentGradesMap).find(x => x.registration === g.student_code);
      }
      if (!targetStudent && g.student_name) {
        targetStudent = Object.values(studentGradesMap).find(x => x.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim() === g.student_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim());
      }

      if (targetStudent) {
        const reg = Number(g.score) || 0;
        targetStudent.regularScores.push(reg);
        targetStudent.finalScores.push(reg);
        targetStudent.details.push({
          subject: g.assessments?.subject || 'Geral',
          assessmentName: `Avaliação Bimestral - ${g.assessments?.subject || ''}`,
          date: g.assessments?.date,
          score: reg,
          recoveryScore: null,
          finalScore: reg
        });
      }
    });

    let totalScoresSum = 0;
    let totalScoresCount = 0;
    let approvedCount = 0;
    let totalEvaluatedStudents = 0;

    // 2. Estatísticas de Presença por Aluno
    const studentAttendanceMap: Record<string, { present: number; total: number; days: { date: string; subject: string; isPresent: boolean }[] }> = {};
    students.forEach(s => {
      studentAttendanceMap[s.id] = { present: 0, total: 0, days: [] };
    });

    let totalAttendanceSlots = 0;
    let totalPresentsSlots = 0;

    attendanceRecords.forEach(rec => {
      (rec.presences || []).forEach((p: any) => {
        if (studentAttendanceMap[p.student_id]) {
          studentAttendanceMap[p.student_id].total++;
          totalAttendanceSlots++;
          if (p.is_present) {
            studentAttendanceMap[p.student_id].present++;
            totalPresentsSlots++;
          }
          studentAttendanceMap[p.student_id].days.push({
            date: rec.date,
            subject: rec.subject,
            isPresent: p.is_present
          });
        }
      });
    });

    // 3. Contagem de Ocorrências por Aluno e por Tipo
    const occByStudent: Record<string, any[]> = {};
    const occByType: Record<string, number> = {};
    occurrences.forEach(occ => {
      const sName = occ.student_name?.toUpperCase() || 'OUTROS';
      if (!occByStudent[sName]) occByStudent[sName] = [];
      occByStudent[sName].push(occ);

      const type = occ.category || occ.type || 'GERAL';
      occByType[type] = (occByType[type] || 0) + 1;
    });

    // 4. Mapear histórico de todos os bimestres por aluno para Trajetória de Evolução
    const allBimsByStudent: Record<string, { b1: number[]; b2: number[]; b3: number[]; b4: number[] }> = {};
    students.forEach(s => {
      allBimsByStudent[s.id] = { b1: [], b2: [], b3: [], b4: [] };
    });

    allBimestresGrades.forEach(g => {
      let targetId = g.student_id;
      if (!targetId && g.student_code) {
        const found = students.find(s => s.registration === g.student_code);
        if (found) targetId = found.id;
      }
      if (!targetId && g.student_name) {
        const found = students.find(s => s.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim() === g.student_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim());
        if (found) targetId = found.id;
      }

      if (targetId && allBimsByStudent[targetId] && typeof g.score === 'number' && !isNaN(g.score)) {
        const bim = g.assessments?.bimestre;
        if (bim === '1º BIMESTRE') allBimsByStudent[targetId].b1.push(g.score);
        else if (bim === '2º BIMESTRE') allBimsByStudent[targetId].b2.push(g.score);
        else if (bim === '3º BIMESTRE') allBimsByStudent[targetId].b3.push(g.score);
        else if (bim === '4º BIMESTRE') allBimsByStudent[targetId].b4.push(g.score);
      }
    });

    // Médias históricas da turma inteira
    const classB1Scores = allBimestresGrades.filter(g => g.assessments?.bimestre === '1º BIMESTRE' && typeof g.score === 'number').map(g => g.score);
    const classB2Scores = allBimestresGrades.filter(g => g.assessments?.bimestre === '2º BIMESTRE' && typeof g.score === 'number').map(g => g.score);
    const classB3Scores = allBimestresGrades.filter(g => g.assessments?.bimestre === '3º BIMESTRE' && typeof g.score === 'number').map(g => g.score);
    const classB4Scores = allBimestresGrades.filter(g => g.assessments?.bimestre === '4º BIMESTRE' && typeof g.score === 'number').map(g => g.score);

    const classEvolution = {
      b1: classB1Scores.length > 0 ? Number((classB1Scores.reduce((a, b) => a + b, 0) / classB1Scores.length).toFixed(1)) : null,
      b2: classB2Scores.length > 0 ? Number((classB2Scores.reduce((a, b) => a + b, 0) / classB2Scores.length).toFixed(1)) : null,
      b3: classB3Scores.length > 0 ? Number((classB3Scores.reduce((a, b) => a + b, 0) / classB3Scores.length).toFixed(1)) : null,
      b4: classB4Scores.length > 0 ? Number((classB4Scores.reduce((a, b) => a + b, 0) / classB4Scores.length).toFixed(1)) : null,
    };

    // Disciplinas Ativas na Grade Curricular da Turma
    const DEFAULT_DISCIPLINES = [
      "LÍNGUA PORTUGUESA",
      "MATEMÁTICA",
      "CIÊNCIAS",
      "HISTÓRIA",
      "GEOGRAFIA",
      "ARTE",
      "EDUCAÇÃO FÍSICA",
      "LÍNGUA INGLESA",
      "APA"
    ];
    const classSubjectsSet = new Set<string>();
    allBimestresGrades.forEach(g => {
      const subj = g.assessments?.subject?.toUpperCase()?.trim();
      if (subj) classSubjectsSet.add(subj);
    });
    const activeSubjects = classSubjectsSet.size > 0
      ? Array.from(classSubjectsSet).sort((a, b) => {
          const idxA = DEFAULT_DISCIPLINES.indexOf(a);
          const idxB = DEFAULT_DISCIPLINES.indexOf(b);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return a.localeCompare(b);
        })
      : DEFAULT_DISCIPLINES;

    // Disciplinas Gargalo da turma (no bimestre selecionado - exclusivo para alunos ativos)
    const activeStudentIds = new Set(students.map(s => s.id));
    const activeRegistrations = new Set(students.map(s => s.registration).filter(Boolean));
    const activeNames = new Set(students.map(s => s.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim()));

    const failBySubj: Record<string, number> = {};
    gradesData.forEach(g => {
      const isActive = (g.student_id && activeStudentIds.has(g.student_id)) ||
        (g.student_code && activeRegistrations.has(g.student_code)) ||
        (g.student_name && activeNames.has(g.student_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim()));

      if (isActive && typeof g.score === 'number' && g.score < 6.0 && g.assessments?.subject) {
        failBySubj[g.assessments.subject] = (failBySubj[g.assessments.subject] || 0) + 1;
      }
    });
    const bottlenecks = Object.entries(failBySubj)
      .map(([subject, count]) => ({
        subject,
        count,
        percentage: students.length > 0 ? Math.round((count / students.length) * 100) : 0
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    const studentSummary: {
      avgB1: number | null;
      avgB2: number | null;
      avgB3: number | null;
      avgB4: number | null;
      trend: 'UP' | 'DOWN' | 'STABLE';
      id: string;
      name: string;
      registration: string;
      average: number;
      presenceRate: number;
      absences: number;
      presentsCount: number;
      totalClasses: number;
      isPaed: boolean;
      occurrencesCount: number;
      gradesDetails: any[];
      attendanceDays: any[];
      occurrencesList: any[];
      annualMatrix: {
        subject: string;
        b1: number | null;
        b2: number | null;
        b3: number | null;
        b4: number | null;
        annualAverage: number | null;
        seducMF: number | null;
        isRecoveryMA: boolean;
        isFinalExamMF: boolean;
        trend: 'UP' | 'DOWN' | 'STABLE' | 'NONE';
        status: 'APROVADO' | 'RECOMPOSICAO' | 'PENDENTE';
      }[];
      annualGeneralAverage: number | null;
      approvedSubjectsCount: number;
      recompSubjectsCount: number;
      pendingSubjectsCount: number;
      failingSubjects: {
        subject: string;
        annualAverage: number | null;
        seducMF: number | null;
        isRecoveryMA: boolean;
        isFinalExamMF: boolean;
      }[];
      finalExamSubjects: {
        subject: string;
        annualAverage: number | null;
        seducMF: number | null;
        isRecoveryMA: boolean;
        isFinalExamMF: boolean;
      }[];
    }[] = [];

    // Consolidar Aluno a Aluno
    students.forEach(s => {
      const gInfo = studentGradesMap[s.id];
      const avg = gInfo && gInfo.finalScores.length > 0
        ? gInfo.finalScores.reduce((a, b) => a + b, 0) / gInfo.finalScores.length
        : 0;

      if (gInfo && gInfo.finalScores.length > 0) {
        totalScoresSum += avg;
        totalScoresCount++;
        totalEvaluatedStudents++;
        if (avg >= 6.0) approvedCount++;
      }

      const aInfo = studentAttendanceMap[s.id] || { present: 0, total: 0, days: [] };
      const presenceRate = aInfo.total > 0 ? (aInfo.present / aInfo.total) * 100 : 100;
      const absences = aInfo.total - aInfo.present;
      const studentOccs = occByStudent[s.name.toUpperCase()] || [];

      // Mapeamento e Matriz Anual de Desempenho do Aluno (Todos os Bimestres e Disciplinas)
      const studentGradesList = allBimestresGrades.filter(g => {
        if (g.student_id && g.student_id === s.id) return true;
        if (g.student_code && s.registration && g.student_code === s.registration) return true;
        if (g.student_name && s.name && g.student_name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim() === s.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim()) return true;
        return false;
      });

      const annualMatrix = activeSubjects.map(subj => {
        const matchGrades = studentGradesList.filter(g => g.assessments?.subject?.toUpperCase()?.trim() === subj);
        const b1Grade = matchGrades.find(g => g.assessments?.bimestre === '1º BIMESTRE');
        const b2Grade = matchGrades.find(g => g.assessments?.bimestre === '2º BIMESTRE');
        const b3Grade = matchGrades.find(g => g.assessments?.bimestre === '3º BIMESTRE');
        const b4Grade = matchGrades.find(g => g.assessments?.bimestre === '4º BIMESTRE');

        const v1 = b1Grade && typeof b1Grade.score === 'number' && !isNaN(b1Grade.score) ? b1Grade.score : null;
        const v2 = b2Grade && typeof b2Grade.score === 'number' && !isNaN(b2Grade.score) ? b2Grade.score : null;
        const v3 = b3Grade && typeof b3Grade.score === 'number' && !isNaN(b3Grade.score) ? b3Grade.score : null;
        const v4 = b4Grade && typeof b4Grade.score === 'number' && !isNaN(b4Grade.score) ? b4Grade.score : null;

        const { ma: annualAverage, mf: seducMF, isRecoveryMA, isFinalExamMF } = computeSubjectAverages([v1, v2, v3, v4]);

        let trend: 'UP' | 'DOWN' | 'STABLE' | 'NONE' = 'NONE';
        if (v4 !== null && v3 !== null) {
          if (v4 >= v3 + 0.3) trend = 'UP';
          else if (v4 <= v3 - 0.3) trend = 'DOWN';
          else trend = 'STABLE';
        } else if (v3 !== null && v2 !== null) {
          if (v3 >= v2 + 0.3) trend = 'UP';
          else if (v3 <= v2 - 0.3) trend = 'DOWN';
          else trend = 'STABLE';
        } else if (v2 !== null && v1 !== null) {
          if (v2 >= v1 + 0.3) trend = 'UP';
          else if (v2 <= v1 - 0.3) trend = 'DOWN';
          else trend = 'STABLE';
        }

        let status: 'APROVADO' | 'RECOMPOSICAO' | 'PENDENTE' = 'PENDENTE';
        if (annualAverage !== null) {
          status = isRecoveryMA ? 'RECOMPOSICAO' : 'APROVADO';
        }

        return {
          subject: subj,
          b1: v1,
          b2: v2,
          b3: v3,
          b4: v4,
          annualAverage,
          seducMF,
          isRecoveryMA,
          isFinalExamMF,
          trend,
          status
        };
      });

      const evaluatedSubjects = annualMatrix.filter(m => m.annualAverage !== null);
      const annualGeneralAverage = evaluatedSubjects.length > 0
        ? Number((evaluatedSubjects.reduce((acc, curr) => acc + (curr.annualAverage || 0), 0) / evaluatedSubjects.length).toFixed(1))
        : null;

      const approvedSubjectsCount = annualMatrix.filter(m => m.status === 'APROVADO').length;
      const recompSubjectsCount = annualMatrix.filter(m => m.status === 'RECOMPOSICAO').length;
      const pendingSubjectsCount = annualMatrix.filter(m => m.status === 'PENDENTE').length;
      const failingSubjects = annualMatrix.filter(m => m.isRecoveryMA);
      const finalExamSubjects = annualMatrix.filter(m => m.isFinalExamMF);

      const bimsInfo = allBimsByStudent[s.id] || { b1: [], b2: [], b3: [], b4: [] };
      const avgB1 = bimsInfo.b1.length > 0 ? Number((bimsInfo.b1.reduce((a, b) => a + b, 0) / bimsInfo.b1.length).toFixed(1)) : null;
      const avgB2 = bimsInfo.b2.length > 0 ? Number((bimsInfo.b2.reduce((a, b) => a + b, 0) / bimsInfo.b2.length).toFixed(1)) : null;
      const avgB3 = bimsInfo.b3.length > 0 ? Number((bimsInfo.b3.reduce((a, b) => a + b, 0) / bimsInfo.b3.length).toFixed(1)) : null;
      const avgB4 = bimsInfo.b4.length > 0 ? Number((bimsInfo.b4.reduce((a, b) => a + b, 0) / bimsInfo.b4.length).toFixed(1)) : null;

      let trend: 'UP' | 'DOWN' | 'STABLE' = 'STABLE';
      if (avgB4 !== null && avgB3 !== null) {
        if (avgB4 >= avgB3 + 0.3) trend = 'UP';
        else if (avgB4 <= avgB3 - 0.3) trend = 'DOWN';
      } else if (avgB3 !== null && avgB2 !== null) {
        if (avgB3 >= avgB2 + 0.3) trend = 'UP';
        else if (avgB3 <= avgB2 - 0.3) trend = 'DOWN';
      } else if (avgB2 !== null && avgB1 !== null) {
        if (avgB2 >= avgB1 + 0.3) trend = 'UP';
        else if (avgB2 <= avgB1 - 0.3) trend = 'DOWN';
      }

      studentSummary.push({
        id: s.id,
        avgB1,
        avgB2,
        avgB3,
        avgB4,
        trend,
        name: s.name,
        registration: s.registration,
        average: avg,
        presenceRate,
        absences,
        presentsCount: aInfo.present,
        totalClasses: aInfo.total,
        isPaed: s.paed,
        occurrencesCount: studentOccs.length,
        gradesDetails: gInfo?.details || [],
        attendanceDays: aInfo.days || [],
        occurrencesList: studentOccs,
        annualMatrix,
        annualGeneralAverage,
        approvedSubjectsCount,
        recompSubjectsCount,
        pendingSubjectsCount,
        failingSubjects,
        finalExamSubjects
      });
    });

    const averageGrade = totalScoresCount > 0 ? totalScoresSum / totalScoresCount : 0;
    const approvalRate = totalEvaluatedStudents > 0 ? (approvedCount / totalEvaluatedStudents) * 100 : 0;
    const overallPresenceRate = totalAttendanceSlots > 0 ? (totalPresentsSlots / totalAttendanceSlots) * 100 : 100;

    // Pirâmide de Proficiência
    const proficiency = {
      avancado: studentSummary.filter(s => s.average >= 8.0).length,
      adequado: studentSummary.filter(s => s.average >= 6.0 && s.average < 8.0).length,
      basico: studentSummary.filter(s => s.average >= 4.0 && s.average < 6.0).length,
      abaixoBasico: studentSummary.filter(s => s.average > 0 && s.average < 4.0).length,
      semNota: studentSummary.filter(s => s.average === 0).length
    };

    const proficiencyChartData = [
      { name: 'Avançado (≥ 8.0)', value: proficiency.avancado, fill: '#10b981' },
      { name: 'Adequado (6.0 - 7.9)', value: proficiency.adequado, fill: '#2563eb' },
      { name: 'Básico (4.0 - 5.9)', value: proficiency.basico, fill: '#f59e0b' },
      { name: 'Abaixo Básico (< 4.0)', value: proficiency.abaixoBasico, fill: '#ef4444' },
    ].filter(p => p.value > 0);

    // Alunos Destaque vs. Alunos em Risco
    const topStudents = [...studentSummary]
      .filter(s => s.average >= 7.5 && s.presenceRate >= 85)
      .sort((a, b) => b.average - a.average)
      .slice(0, 5);

    const atRiskStudents = [...studentSummary]
      .filter(s => (s.average > 0 && s.average < 6.0) || s.recompSubjectsCount > 0 || s.presenceRate < 85 || s.occurrencesCount > 0)
      .sort((a, b) => {
        return (a.average + (a.presenceRate / 20)) - (b.average + (b.presenceRate / 20));
      });

    // Evolução da Frequência no tempo
    const attendanceTimelineMap: Record<string, { date: string; present: number; total: number }> = {};
    attendanceRecords.forEach(rec => {
      const d = rec.date;
      if (!attendanceTimelineMap[d]) {
        attendanceTimelineMap[d] = { date: new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), present: 0, total: 0 };
      }
      (rec.presences || []).forEach((p: any) => {
        attendanceTimelineMap[d].total++;
        if (p.is_present) attendanceTimelineMap[d].present++;
      });
    });

    const attendanceTimelineData = Object.values(attendanceTimelineMap).map(d => ({
      date: d.date,
      frequencia: d.total > 0 ? Math.round((d.present / d.total) * 100) : 100
    }));

    return {
      totalStudents: students.length,
      averageGrade,
      approvalRate,
      overallPresenceRate,
      totalOccurrences: occurrences.length,
      proficiency,
      proficiencyChartData,
      topStudents,
      atRiskStudents,
      attendanceTimelineData,
      studentSummary,
      occByType,
      classEvolution,
      bottlenecks
    };
  }, [students, gradesData, allBimestresGrades, attendanceRecords, occurrences]);

  // Aluno Selecionado Individualmente
  const selectedStudentData = useMemo(() => {
    if (selectedStudentId === 'TODOS' || !analytics) return null;
    return analytics.studentSummary.find(s => s.id === selectedStudentId) || null;
  }, [selectedStudentId, analytics]);

  // Disparar Diagnóstico com IA Gemini (Turma ou Individual)
  const handleGenerateAI = async () => {
    if (!analytics) return;
    setAiLoading(true);
    try {
      if (selectedStudentData) {
        // Diagnóstico Individual
        const payload = {
          studentName: selectedStudentData.name,
          className: selectedClass,
          bimestre: selectedBimestre,
          averageGrade: selectedStudentData.average,
          presenceRate: selectedStudentData.presenceRate,
          absencesCount: selectedStudentData.absences,
          isPaed: selectedStudentData.isPaed,
          gradesHistory: selectedStudentData.gradesDetails.map(g => ({
            subject: g.subject,
            score: g.score,
            recoveryScore: g.recoveryScore
          })),
          occurrences: selectedStudentData.occurrencesList.map(o => ({
            date: o.date,
            category: o.category || o.type || 'Geral',
            description: o.description || ''
          }))
        };

        const result = await analyzeIndividualStudentWithAI(payload);
        setAiInsight(result);
      } else {
        // Diagnóstico da Turma
        const payload = {
          className: selectedClass,
          bimestre: selectedBimestre,
          subject: selectedSubject,
          averageGrade: analytics.averageGrade,
          approvalRate: analytics.approvalRate,
          presenceRate: analytics.overallPresenceRate,
          totalOccurrences: analytics.totalOccurrences,
          atRiskStudentsCount: analytics.atRiskStudents.length,
          topStudents: analytics.topStudents.map(s => s.name),
          strugglingStudents: analytics.atRiskStudents.slice(0, 6).map(s => ({
            name: s.name,
            grade: Number(s.average.toFixed(1)),
            presenceRate: Number(s.presenceRate.toFixed(0))
          })),
          occurrenceTypes: analytics.occByType
        };

        const result = await analyzeClassroomPerformanceWithAI(payload);
        setAiInsight(result);
      }
    } catch (e) {
      console.error(e);
      setAiInsight("Erro ao processar diagnóstico com Inteligência Artificial.");
    } finally {
      setAiLoading(false);
    }
  };

  const recoveryCounts = useMemo(() => {
    if (!analytics) return { maCount: 0, mfCount: 0 };
    const filterBySubject = (list: any[]) =>
      selectedSubject === 'TODAS DISCIPLINAS'
        ? list
        : list.filter(m => m.subject === selectedSubject);

    const maCount = analytics.studentSummary.filter(s => filterBySubject(s.failingSubjects || []).length > 0).length;
    const mfCount = analytics.studentSummary.filter(s => filterBySubject(s.finalExamSubjects || []).length > 0).length;
    return { maCount, mfCount };
  }, [analytics, selectedSubject]);

  const filteredRiskStudents = useMemo(() => {
    if (!analytics) return [];
    const filterBySubject = (list: any[]) =>
      selectedSubject === 'TODAS DISCIPLINAS'
        ? list
        : list.filter(m => m.subject === selectedSubject);

    let baseList = analytics.atRiskStudents;
    if (riskTableFilter === 'RECOVERY_MA') {
      baseList = [...analytics.studentSummary]
        .filter(s => filterBySubject(s.failingSubjects || []).length > 0)
        .sort((a, b) => filterBySubject(b.failingSubjects || []).length - filterBySubject(a.failingSubjects || []).length || a.name.localeCompare(b.name, 'pt-BR'));
    } else if (riskTableFilter === 'RECOVERY_MF') {
      baseList = [...analytics.studentSummary]
        .filter(s => filterBySubject(s.finalExamSubjects || []).length > 0)
        .sort((a, b) => filterBySubject(b.finalExamSubjects || []).length - filterBySubject(a.finalExamSubjects || []).length || a.name.localeCompare(b.name, 'pt-BR'));
    }

    return baseList.filter(s =>
      s.name.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [analytics, searchTerm, riskTableFilter, selectedSubject]);

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">

      {/* CABEÇALHO & SELETORES GLOBAIS COM SELETOR DE ESTUDANTE */}
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-slate-200/80 shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 no-print">
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 w-full">
          
          {/* SELETOR 1: TURMA */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Turma Escolar</label>
            <select
              value={selectedClass}
              onChange={e => {
                setSelectedClass(e.target.value);
                setSelectedStudentId('TODOS');
              }}
              className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl font-black text-xs uppercase outline-none focus:bg-white focus:ring-4 focus:ring-blue-500/10 transition-all appearance-none cursor-pointer"
            >
              {CLASSES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {/* SELETOR 2: ESTUDANTE (INDIVIDUAL OU TODOS) */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1">
              <User size={10} /> Estudante da Turma
            </label>
            <select
              value={selectedStudentId}
              onChange={e => setSelectedStudentId(e.target.value)}
              className={`w-full px-4 py-3.5 border rounded-2xl font-black text-xs uppercase outline-none focus:bg-white focus:ring-4 transition-all appearance-none cursor-pointer ${
                selectedStudentId !== 'TODOS' 
                  ? 'bg-blue-50/80 border-blue-300 text-blue-900 focus:ring-blue-500/20' 
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:ring-blue-500/10'
              }`}
            >
              <option value="TODOS">👥 TODOS OS ALUNOS ({students.length})</option>
              {students.map(s => (
                <option key={s.id} value={s.id}>
                  {s.isPaed ? '♿ ' : ''}{s.name}
                </option>
              ))}
            </select>
          </div>

          {/* SELETOR 3: BIMESTRE */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Bimestre Letivo</label>
            <select
              value={selectedBimestre}
              onChange={e => setSelectedBimestre(e.target.value)}
              className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl font-black text-xs uppercase outline-none focus:bg-white focus:ring-4 focus:ring-blue-500/10 transition-all appearance-none cursor-pointer text-indigo-700"
            >
              {BIMESTRES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>

          {/* SELETOR 4: DISCIPLINA */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Componente Curricular</label>
            <select
              value={selectedSubject}
              onChange={e => setSelectedSubject(e.target.value)}
              className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl font-black text-xs uppercase outline-none focus:bg-white focus:ring-4 focus:ring-blue-500/10 transition-all appearance-none cursor-pointer"
            >
              {SUBJECTS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

        </div>

        {/* BOTÕES DE AÇÃO */}
        <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto shrink-0">
          {selectedStudentId !== 'TODOS' && (
            <button
              onClick={() => setSelectedStudentId('TODOS')}
              className="px-4 py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-black uppercase text-xs tracking-wider transition-all flex items-center justify-center gap-1.5"
              title="Voltar para a visão panorâmica da turma"
            >
              <X size={16} /> Visão Turma
            </button>
          )}

          <button
            onClick={() => window.print()}
            className="px-5 py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-black uppercase text-xs tracking-widest transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            <Printer size={16} /> Imprimir Ficha
          </button>
          
          <button
            onClick={handleGenerateAI}
            disabled={aiLoading || loading}
            className="px-6 py-4 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg shadow-violet-500/20 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {aiLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            {aiLoading ? 'Processando IA...' : selectedStudentId !== 'TODOS' ? 'Parecer do Aluno (IA)' : 'Diagnóstico da Turma (IA)'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white p-20 rounded-[3rem] border border-slate-200 text-center flex flex-col items-center justify-center gap-3">
          <Loader2 size={40} className="animate-spin text-blue-600" />
          <p className="text-xs font-black uppercase tracking-widest text-slate-400">Compilando inteligência pedagógica...</p>
        </div>
      ) : selectedStudentData ? (
        
        /* =========================================================================
           MODO 1: FICHA INDIVIDUAL 360° DO ESTUDANTE SELECIONADO
           ========================================================================= */
        <div className="space-y-8 animate-in fade-in duration-300">
          
          {/* BANNER PERFIL DO ALUNO */}
          <div className="p-8 md:p-10 rounded-[3rem] bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white flex flex-col md:flex-row justify-between items-start md:items-center gap-6 shadow-xl border border-white/10 relative overflow-hidden">
            <div className="flex items-center gap-5 relative z-10">
              <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center font-black text-2xl text-white shadow-xl shadow-blue-500/30">
                {selectedStudentData.name.substring(0, 2).toUpperCase()}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-2xl md:text-3xl font-black uppercase tracking-tight">{selectedStudentData.name}</h2>
                  {selectedStudentData.isPaed && (
                    <span className="px-3 py-1 bg-amber-400 text-slate-950 rounded-xl font-black text-xs uppercase tracking-wider shadow-sm flex items-center gap-1">
                      <span>♿</span> PAEDE / AEE
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-blue-300 uppercase tracking-widest">
                  Turma: {selectedClass} • Matrícula: {selectedStudentData.registration} • {selectedBimestre}
                </p>
              </div>
            </div>

            <button
              onClick={() => setSelectedStudentId('TODOS')}
              className="px-5 py-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all border border-white/10 relative z-10"
            >
              ← Voltar para Todos os Alunos
            </button>
          </div>

          {/* KPIS DO ALUNO */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            
            {/* MÉDIA DO ALUNO */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm">
              <div className="flex justify-between items-start mb-4">
                <div className={`p-3 rounded-2xl ${selectedStudentData.average >= 6.0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                  <TrendingUp size={22} />
                </div>
                <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${selectedStudentData.average >= 6.0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                  {selectedStudentData.average >= 6.0 ? 'Aprovado' : 'Em Recuperação'}
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Média do Aluno</p>
              <p className={`text-4xl font-black mt-1 ${selectedStudentData.average >= 6.0 ? 'text-slate-900' : 'text-rose-600'}`}>
                {selectedStudentData.average > 0 ? selectedStudentData.average.toFixed(1) : 'S/N'}
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                Média da Turma: {analytics.averageGrade.toFixed(1)} ({selectedStudentData.average >= analytics.averageGrade ? '+' : ''}{(selectedStudentData.average - analytics.averageGrade).toFixed(1)})
              </p>
            </div>

            {/* FREQUÊNCIA DO ALUNO */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm">
              <div className="flex justify-between items-start mb-4">
                <div className={`p-3 rounded-2xl ${selectedStudentData.presenceRate >= 85 ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
                  <UserCheck size={22} />
                </div>
                <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${selectedStudentData.presenceRate >= 85 ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'}`}>
                  {selectedStudentData.presenceRate >= 85 ? 'Regular' : 'Infrequente'}
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Assiduidade do Aluno</p>
              <p className={`text-4xl font-black mt-1 ${selectedStudentData.presenceRate >= 85 ? 'text-slate-900' : 'text-amber-600'}`}>
                {selectedStudentData.presenceRate.toFixed(0)}%
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                {selectedStudentData.presentsCount} Presenças • {selectedStudentData.absences} Faltas
              </p>
            </div>

            {/* AVALIAÇÕES REALIZADAS */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm">
              <div className="flex justify-between items-start mb-4">
                <div className="p-3 rounded-2xl bg-indigo-50 text-indigo-600">
                  <Award size={22} />
                </div>
                <span className="px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest bg-indigo-100 text-indigo-800">
                  Bimestral
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Avaliações Feitas</p>
              <p className="text-4xl font-black text-slate-900 mt-1">
                {selectedStudentData.gradesDetails.length}
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                {selectedStudentData.gradesDetails.filter(g => g.recoveryScore !== null).length} com Recuperação
              </p>
            </div>

            {/* OCORRÊNCIAS DO ALUNO */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm">
              <div className="flex justify-between items-start mb-4">
                <div className="p-3 rounded-2xl bg-rose-50 text-rose-600">
                  <AlertTriangle size={22} />
                </div>
                <span className="px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest bg-slate-100 text-slate-700">
                  Registros
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Ocorrências</p>
              <p className="text-4xl font-black text-slate-900 mt-1">
                {selectedStudentData.occurrencesCount}
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                Pedagógico, Militar e Mediação
              </p>
            </div>

          </div>

          {/* BANNER DE EVOLUÇÃO HISTÓRICA DO ESTUDANTE & TURMA (1º ➔ 2º ➔ 3º ➔ 4º BIMESTRE) */}
          <div className="p-6 md:p-8 rounded-[2.5rem] bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-950 text-white shadow-xl flex flex-col xl:flex-row items-start xl:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-white/10 rounded-2xl shrink-0">
                <TrendingUp size={24} className="text-emerald-400" />
              </div>
              <div>
                <span className="px-3 py-1 bg-indigo-500/30 text-indigo-200 rounded-full text-[9px] font-black uppercase tracking-widest border border-indigo-400/20">
                  Trajetória Histórica Anual do Aluno
                </span>
                <h3 className="text-lg font-black uppercase text-white mt-1">
                  Evolução Bimestral de {selectedStudentData.name}
                </h3>
                <p className="text-xs text-indigo-200/70 font-medium">
                  Médias oficiais apuradas em todas as disciplinas cursadas pelo estudante no ano letivo
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:gap-4 bg-white/5 p-4 rounded-2xl border border-white/10">
              <div className="text-center px-2">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">1º Bim</span>
                <span className={`text-lg font-black ${selectedStudentData.avgB1 !== null && selectedStudentData.avgB1 >= 6.0 ? 'text-white' : 'text-rose-400'}`}>
                  {selectedStudentData.avgB1 !== null ? selectedStudentData.avgB1.toFixed(1) : '-'}
                </span>
                <span className="text-[8px] text-slate-400 block font-bold">Turma: {analytics.classEvolution.b1 ?? '-'}</span>
              </div>

              <ArrowRight size={14} className="text-slate-500 hidden sm:block" />

              <div className="text-center px-2">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">2º Bim</span>
                <span className={`text-lg font-black ${selectedStudentData.avgB2 !== null && selectedStudentData.avgB2 >= 6.0 ? 'text-white' : 'text-rose-400'}`}>
                  {selectedStudentData.avgB2 !== null ? selectedStudentData.avgB2.toFixed(1) : '-'}
                </span>
                <span className="text-[8px] text-slate-400 block font-bold">Turma: {analytics.classEvolution.b2 ?? '-'}</span>
              </div>

              <ArrowRight size={14} className="text-slate-500 hidden sm:block" />

              <div className="text-center px-2">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">3º Bim</span>
                <span className={`text-lg font-black ${selectedStudentData.avgB3 !== null && selectedStudentData.avgB3 >= 6.0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {selectedStudentData.avgB3 !== null ? selectedStudentData.avgB3.toFixed(1) : '-'}
                </span>
                <span className="text-[8px] text-slate-400 block font-bold">Turma: {analytics.classEvolution.b3 ?? '-'}</span>
              </div>

              <ArrowRight size={14} className="text-slate-500 hidden sm:block" />

              <div className="text-center px-2">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">4º Bim</span>
                <span className={`text-lg font-black ${selectedStudentData.avgB4 !== null && selectedStudentData.avgB4 >= 6.0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {selectedStudentData.avgB4 !== null ? selectedStudentData.avgB4.toFixed(1) : '-'}
                </span>
                <span className="text-[8px] text-slate-400 block font-bold">Turma: {analytics.classEvolution.b4 ?? '-'}</span>
              </div>

              <div className="border-l border-white/10 pl-3 text-center">
                <span className="text-[9px] font-black text-indigo-300 uppercase tracking-widest block">Média Anual</span>
                <span className={`text-xl font-black ${selectedStudentData.annualGeneralAverage !== null && selectedStudentData.annualGeneralAverage >= 6.0 ? 'text-emerald-300' : 'text-rose-400'}`}>
                  {selectedStudentData.annualGeneralAverage !== null ? selectedStudentData.annualGeneralAverage.toFixed(1) : '-'}
                </span>
              </div>
            </div>
          </div>

          {/* DISCIPLINAS GARGALO / MAIOR TAXA DE RECUPERAÇÃO NA TURMA */}
          {analytics.bottlenecks.length > 0 && selectedSubject === 'TODAS DISCIPLINAS' && (
            <div className="p-6 bg-rose-50/70 border border-rose-200/80 rounded-[2.5rem] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-rose-100 text-rose-700 rounded-2xl shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h4 className="text-xs font-black uppercase text-rose-900 tracking-wider">
                    Disciplinas com Maior Índice de Recuperação ({selectedBimestre})
                  </h4>
                  <p className="text-[11px] text-rose-700 font-medium">
                    Componentes curriculares com mais estudantes com nota abaixo de 6.0:
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {analytics.bottlenecks.map(b => (
                  <span key={b.subject} className="px-3 py-1.5 bg-white border border-rose-200 text-rose-900 rounded-xl text-xs font-black uppercase shadow-sm">
                    {b.subject}: <strong>{b.count} alunos ({b.percentage}%)</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* PAINEL DE PARECER COM IA GEMINI DO ALUNO */}
          {aiInsight && (
            <div className="bg-gradient-to-br from-violet-950 via-slate-900 to-indigo-950 p-8 md:p-12 rounded-[3.5rem] text-white shadow-2xl border border-violet-500/30 animate-in zoom-in-95 duration-500 relative overflow-hidden">
              <div className="absolute top-0 right-0 p-10 opacity-10 pointer-events-none">
                <Sparkles size={200} />
              </div>
              <div className="flex items-center gap-3 text-violet-400 font-black uppercase text-xs tracking-widest mb-6">
                <BrainCircuit size={20} />
                Parecer Descritivo e Plano de Acompanhamento (IA Gemini)
              </div>
              <div className="prose prose-invert max-w-none text-slate-200 text-sm leading-relaxed whitespace-pre-line font-medium">
                {aiInsight}
              </div>
            </div>
          )}

          {/* MATRIZ ANUAL & DETALHAMENTO DE NOTAS DO ALUNO (BOLETIM ESCOLAR CONSOLIDADO) */}
          <div className="bg-white p-6 md:p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-6">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
                  <FileSpreadsheet size={22} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    Matriz Anual de Rendimento & Notas
                    <span className="text-[10px] bg-indigo-100 text-indigo-800 px-2.5 py-0.5 rounded-full font-black tracking-wider uppercase">
                      Boletim SEDUC-MT
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                    Visão anual de todas as disciplinas nos 4 bimestres letivos
                  </p>
                </div>
              </div>

              {/* CONTROLES: ALTERNADOR DE MODO E IMPRESSÃO */}
              <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                <div className="bg-slate-100 p-1 rounded-2xl flex items-center gap-1 border border-slate-200">
                  <button
                    onClick={() => setGradesViewMode('ANNUAL')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                      gradesViewMode === 'ANNUAL'
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    📊 Matriz Anual (Todos os Bimestres)
                  </button>
                  <button
                    onClick={() => setGradesViewMode('BIMESTRAL')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                      gradesViewMode === 'BIMESTRAL'
                        ? 'bg-white text-indigo-700 shadow-sm'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    📋 Detalhe ({selectedBimestre})
                  </button>
                </div>

                <button
                  onClick={() => window.print()}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-sm"
                  title="Imprimir Boletim Oficial do Aluno"
                >
                  <Printer size={14} /> Imprimir Boletim
                </button>
              </div>
            </div>

            {/* TABELA CONFORME O MODO SELECIONADO */}
            {gradesViewMode === 'ANNUAL' ? (
              <div className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-200">
                        <th className="px-4 py-3.5">Componente Curricular</th>
                        <th className="px-3 py-3.5 text-center">1º Bim</th>
                        <th className="px-3 py-3.5 text-center">2º Bim</th>
                        <th className="px-3 py-3.5 text-center">3º Bim</th>
                        <th className="px-3 py-3.5 text-center">4º Bim</th>
                        <th className="px-3 py-3.5 text-center bg-indigo-50/70 text-indigo-900">Média Anual</th>
                        <th className="px-3 py-3.5 text-center">Evolução</th>
                        <th className="px-4 py-3.5 text-center">Situação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-bold">
                      {selectedStudentData.annualMatrix.map((row, idx) => {
                        const isApproved = row.status === 'APROVADO';
                        const isRecomp = row.status === 'RECOMPOSICAO';

                        return (
                          <tr key={idx} className="hover:bg-slate-50/70 transition-all">
                            <td className="px-4 py-3 text-slate-900 uppercase font-black">
                              {row.subject}
                            </td>

                            {/* 1º BIM */}
                            <td className="px-3 py-3 text-center">
                              {row.b1 !== null ? (
                                <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                                  row.b1 >= 6.0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                  {row.b1.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-slate-300 font-normal">-</span>
                              )}
                            </td>

                            {/* 2º BIM */}
                            <td className="px-3 py-3 text-center">
                              {row.b2 !== null ? (
                                <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                                  row.b2 >= 6.0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                  {row.b2.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-slate-300 font-normal">-</span>
                              )}
                            </td>

                            {/* 3º BIM */}
                            <td className="px-3 py-3 text-center">
                              {row.b3 !== null ? (
                                <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                                  row.b3 >= 6.0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                  {row.b3.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-slate-300 font-normal">-</span>
                              )}
                            </td>

                            {/* 4º BIM */}
                            <td className="px-3 py-3 text-center">
                              {row.b4 !== null ? (
                                <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                                  row.b4 >= 6.0 ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                                }`}>
                                  {row.b4.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-slate-300 font-normal">-</span>
                              )}
                            </td>

                            {/* MÉDIA ANUAL */}
                            <td className="px-3 py-3 text-center bg-indigo-50/40">
                              {row.annualAverage !== null ? (
                                <span className={`px-3 py-1 rounded-xl text-xs font-black ${
                                  row.annualAverage >= 6.0 ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-rose-100 text-rose-900 border border-rose-300'
                                }`}>
                                  {row.annualAverage.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-slate-400 font-bold">-</span>
                              )}
                            </td>

                            {/* EVOLUÇÃO */}
                            <td className="px-3 py-3 text-center">
                              {row.trend === 'UP' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-black text-[11px] bg-emerald-50 px-2 py-0.5 rounded-md">
                                  ↗️ Em Alta
                                </span>
                              ) : row.trend === 'DOWN' ? (
                                <span className="inline-flex items-center gap-1 text-rose-700 font-black text-[11px] bg-rose-50 px-2 py-0.5 rounded-md">
                                  ↘️ Em Queda
                                </span>
                              ) : row.trend === 'STABLE' ? (
                                <span className="inline-flex items-center gap-1 text-slate-600 font-bold text-[11px] bg-slate-50 px-2 py-0.5 rounded-md">
                                  ➡️ Estável
                                </span>
                              ) : (
                                <span className="text-slate-300 font-normal">-</span>
                              )}
                            </td>

                            {/* SITUAÇÃO */}
                            <td className="px-4 py-3 text-center">
                              {isApproved ? (
                                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-full text-[10px] font-black uppercase tracking-wider">
                                  ✓ Apto
                                </span>
                              ) : isRecomp ? (
                                <span className="px-2.5 py-1 bg-rose-100 text-rose-800 rounded-full text-[10px] font-black uppercase tracking-wider">
                                  ⚠️ Recomposição
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 bg-slate-100 text-slate-600 rounded-full text-[10px] font-black uppercase tracking-wider">
                                  Pendente
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100/90 border-t-2 border-slate-300 text-xs font-black text-slate-900">
                        <td className="px-4 py-3.5 uppercase">Média Geral do Estudante</td>
                        <td className="px-3 py-3.5 text-center">
                          {selectedStudentData.avgB1 !== null ? selectedStudentData.avgB1.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-3.5 text-center">
                          {selectedStudentData.avgB2 !== null ? selectedStudentData.avgB2.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-3.5 text-center">
                          {selectedStudentData.avgB3 !== null ? selectedStudentData.avgB3.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-3.5 text-center">
                          {selectedStudentData.avgB4 !== null ? selectedStudentData.avgB4.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-3.5 text-center bg-indigo-100/80 text-indigo-950 font-black">
                          {selectedStudentData.annualGeneralAverage !== null ? selectedStudentData.annualGeneralAverage.toFixed(1) : '-'}
                        </td>
                        <td className="px-3 py-3.5 text-center">
                          {selectedStudentData.trend === 'UP' ? '↗️ Em Alta' : selectedStudentData.trend === 'DOWN' ? '↘️ Em Queda' : '➡️ Estável'}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                            selectedStudentData.annualGeneralAverage !== null && selectedStudentData.annualGeneralAverage >= 6.0
                              ? 'bg-emerald-200 text-emerald-950'
                              : 'bg-rose-200 text-rose-950'
                          }`}>
                            {selectedStudentData.annualGeneralAverage !== null && selectedStudentData.annualGeneralAverage >= 6.0 ? 'Apto' : 'Recomposição'}
                          </span>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* KPI STRIP DA MATRIZ ANUAL */}
                <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
                  <span className="px-3 py-1.5 bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold">
                    Componentes Cursados: <strong>{selectedStudentData.annualMatrix.length}</strong>
                  </span>
                  <span className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-bold">
                    ✓ Aprovadas (&ge; 6.0): <strong>{selectedStudentData.approvedSubjectsCount}</strong>
                  </span>
                  {selectedStudentData.recompSubjectsCount > 0 && (
                    <span className="px-3 py-1.5 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl text-xs font-bold">
                      ⚠️ Em Recomposição (&lt; 6.0): <strong>{selectedStudentData.recompSubjectsCount}</strong>
                    </span>
                  )}
                  {selectedStudentData.pendingSubjectsCount > 0 && (
                    <span className="px-3 py-1.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs font-bold">
                      ⏳ Sem Lançamento: <strong>{selectedStudentData.pendingSubjectsCount}</strong>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              /* MODO DETALHAMENTO BIMESTRAL (AVALIAÇÃO DO BIMESTRE SELECIONADO) */
              selectedStudentData.gradesDetails.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-[9px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-100">
                        <th className="px-4 py-3">Disciplina / Avaliação</th>
                        <th className="px-4 py-3 text-center">Nota Regular</th>
                        <th className="px-4 py-3 text-center">Recuperação</th>
                        <th className="px-4 py-3 text-center">Nota Final</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-bold">
                      {selectedStudentData.gradesDetails.map((g, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 transition-all">
                          <td className="px-4 py-3">
                            <p className="font-black text-slate-900 uppercase">{g.subject}</p>
                            <p className="text-[10px] text-slate-400 font-medium">{g.assessmentName}</p>
                          </td>
                          <td className="px-4 py-3 text-center font-black text-slate-700">
                            {g.score.toFixed(1)}
                          </td>
                          <td className="px-4 py-3 text-center font-black text-indigo-600">
                            {g.recoveryScore !== null ? g.recoveryScore.toFixed(1) : '-'}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${g.finalScore >= 6.0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                              {g.finalScore.toFixed(1)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-12 text-center text-slate-400 text-xs font-bold uppercase tracking-widest">
                  Nenhuma avaliação registrada para este aluno no {selectedBimestre}
                </div>
              )
            )}
          </div>

          {/* DETALHAMENTO DE FREQUÊNCIA E CONDUTA DO ALUNO */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

            {/* HISTÓRICO DE FREQUÊNCIA DIÁRIA */}
            <div className="bg-white p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-6">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Calendar size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Presenças & Faltas</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Aulas registradas no diário</p>
                </div>
              </div>

              {selectedStudentData.attendanceDays.length > 0 ? (
                <div className="max-h-80 overflow-y-auto custom-scrollbar divide-y divide-slate-100">
                  {selectedStudentData.attendanceDays.map((d, idx) => (
                    <div key={idx} className="py-3 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-black text-slate-900">
                          {new Date(d.date + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </span>
                        <span className="text-slate-400 font-medium ml-2">({d.subject})</span>
                      </div>
                      <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase ${d.isPresent ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                        {d.isPresent ? '✅ Presente' : '❌ Falta'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-12 text-center text-slate-400 text-xs font-bold uppercase tracking-widest">
                  Nenhum registro de presença para este aluno
                </div>
              )}
            </div>

            {/* OCORRÊNCIAS DO ALUNO */}
            <div className="bg-white p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-4">
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                <AlertTriangle className="text-rose-600" size={18} /> Registros de Ocorrências e Encaminhamentos
              </h3>
              {selectedStudentData.occurrencesList.length > 0 ? (
                <div className="space-y-3 max-h-80 overflow-y-auto custom-scrollbar">
                  {selectedStudentData.occurrencesList.map((occ, idx) => (
                    <div key={idx} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="font-black text-rose-700 uppercase">{occ.category || occ.type}</span>
                        <span className="text-slate-400 font-bold">{new Date(occ.date + 'T12:00:00').toLocaleDateString('pt-BR')}</span>
                      </div>
                      <p className="text-slate-700 font-medium">{occ.description}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-12 text-center text-slate-400 text-xs font-bold uppercase tracking-widest">
                  Nenhum registro de ocorrência para este aluno
                </div>
              )}
            </div>

          </div>

        </div>

      ) : (

        /* =========================================================================
           MODO 2: VISÃO PANORÂMICA DE TODA A TURMA
           ========================================================================= */
        <>
          {/* CARDS DE KPIS DA TURMA */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            
            {/* KPI 1: MÉDIA GERAL */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm relative overflow-hidden group hover:border-blue-300 transition-all">
              <div className="flex justify-between items-start mb-4">
                <div className={`p-3 rounded-2xl ${analytics.averageGrade >= 6.0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                  <TrendingUp size={22} />
                </div>
                <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${analytics.averageGrade >= 6.0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                  {analytics.averageGrade >= 6.0 ? 'Meta Superada' : 'Em Recuperação'}
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Média da Turma</p>
              <p className={`text-4xl font-black mt-1 ${analytics.averageGrade >= 6.0 ? 'text-slate-900' : 'text-rose-600'}`}>
                {analytics.averageGrade.toFixed(1)}
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                Escala de 0.0 a 10.0 (Média 6.0)
              </p>
            </div>

            {/* KPI 2: FREQUÊNCIA GERAL */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm relative overflow-hidden group hover:border-blue-300 transition-all">
              <div className="flex justify-between items-start mb-4">
                <div className={`p-3 rounded-2xl ${analytics.overallPresenceRate >= 85 ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>
                  <UserCheck size={22} />
                </div>
                <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest ${analytics.overallPresenceRate >= 85 ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'}`}>
                  Meta SEDUC 85%
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Assiduidade / Presença</p>
              <p className={`text-4xl font-black mt-1 ${analytics.overallPresenceRate >= 85 ? 'text-slate-900' : 'text-amber-600'}`}>
                {analytics.overallPresenceRate.toFixed(0)}%
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                {analytics.overallPresenceRate >= 85 ? 'Excelente assiduidade' : 'Atenção com faltas'}
              </p>
            </div>

            {/* KPI 3: TAXA DE APROVAÇÃO */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm relative overflow-hidden group hover:border-blue-300 transition-all">
              <div className="flex justify-between items-start mb-4">
                <div className="p-3 rounded-2xl bg-indigo-50 text-indigo-600">
                  <Award size={22} />
                </div>
                <span className="px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest bg-indigo-100 text-indigo-800">
                  {analytics.totalStudents} Alunos
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Taxa de Aprovação</p>
              <p className="text-4xl font-black text-slate-900 mt-1">
                {analytics.approvalRate.toFixed(0)}%
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                Notas ≥ 6,0 na avaliação/recuperação
              </p>
            </div>

            {/* KPI 4: OCORRÊNCIAS & CLIMA */}
            <div className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm relative overflow-hidden group hover:border-blue-300 transition-all">
              <div className="flex justify-between items-start mb-4">
                <div className="p-3 rounded-2xl bg-rose-50 text-rose-600">
                  <AlertTriangle size={22} />
                </div>
                <span className="px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest bg-slate-100 text-slate-700">
                  Convivência
                </span>
              </div>
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Ocorrências da Turma</p>
              <p className="text-4xl font-black text-slate-900 mt-1">
                {analytics.totalOccurrences}
              </p>
              <p className="text-xs font-bold text-slate-400 mt-2">
                Pedagógico, Militar e Mediação
              </p>
            </div>

          </div>

          {/* PAINEL DE DIAGNÓSTICO COM IA GEMINI DA TURMA */}
          {aiInsight && (
            <div className="bg-gradient-to-br from-violet-950 via-slate-900 to-indigo-950 p-8 md:p-12 rounded-[3.5rem] text-white shadow-2xl border border-violet-500/30 animate-in zoom-in-95 duration-500 relative overflow-hidden">
              <div className="absolute top-0 right-0 p-10 opacity-10 pointer-events-none">
                <Sparkles size={200} />
              </div>
              <div className="flex items-center gap-3 text-violet-400 font-black uppercase text-xs tracking-widest mb-6">
                <BrainCircuit size={20} />
                Diagnóstico Pedagógico com Inteligência Artificial • SEDUC-MT
              </div>
              <div className="prose prose-invert max-w-none text-slate-200 text-sm leading-relaxed whitespace-pre-line font-medium">
                {aiInsight}
              </div>
            </div>
          )}

          {/* GRÁFICOS: PIRÂMIDE DE PROFICIÊNCIA & EVOLUÇÃO DE FREQUÊNCIA */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* GRÁFICO 1: DISTRIBUIÇÃO DE NOTAS / PROFICIÊNCIA */}
            <div className="bg-white p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-6">
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                  <FileSpreadsheet className="text-blue-600" size={18} /> Pirâmide de Proficiência (Notas)
                </h3>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                  Distribuição dos estudantes por faixas de rendimento
                </p>
              </div>

              <div className="h-64 w-full">
                {analytics.proficiencyChartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.proficiencyChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <YAxis stroke="#94a3b8" fontSize={10} tickLine={false} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '1rem', border: 'none', color: '#fff', fontSize: '12px' }}
                      />
                      <Bar dataKey="value" name="Estudantes" radius={[10, 10, 0, 0]}>
                        {analytics.proficiencyChartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400 text-xs font-bold uppercase tracking-widest">
                    Sem notas lançadas neste bimestre
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
                <div className="p-3 bg-emerald-50 rounded-xl text-center">
                  <p className="text-[9px] font-black text-emerald-800 uppercase">Avançado</p>
                  <p className="text-lg font-black text-emerald-700">{analytics.proficiency.avancado}</p>
                </div>
                <div className="p-3 bg-blue-50 rounded-xl text-center">
                  <p className="text-[9px] font-black text-blue-800 uppercase">Adequado</p>
                  <p className="text-lg font-black text-blue-700">{analytics.proficiency.adequado}</p>
                </div>
                <div className="p-3 bg-amber-50 rounded-xl text-center">
                  <p className="text-[9px] font-black text-amber-800 uppercase">Básico</p>
                  <p className="text-lg font-black text-amber-700">{analytics.proficiency.basico}</p>
                </div>
                <div className="p-3 bg-rose-50 rounded-xl text-center">
                  <p className="text-[9px] font-black text-rose-800 uppercase">Abaixo Básico</p>
                  <p className="text-lg font-black text-rose-700">{analytics.proficiency.abaixoBasico}</p>
                </div>
              </div>
            </div>

            {/* GRÁFICO 2: EVOLUÇÃO TEMPORAL DA FREQUÊNCIA */}
            <div className="bg-white p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-6">
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                  <Calendar className="text-indigo-600" size={18} /> Assiduidade ao Longo das Aulas
                </h3>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                  % de Presença diária da turma em relação à meta legal (85%)
                </p>
              </div>

              <div className="h-64 w-full">
                {analytics.attendanceTimelineData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analytics.attendanceTimelineData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="presenceGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.4}/>
                          <stop offset="95%" stopColor="#4f46e5" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={10} tickLine={false} />
                      <Tooltip
                        formatter={(val: any) => [`${val}%`, 'Frequência']}
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '1rem', border: 'none', color: '#fff', fontSize: '12px' }}
                      />
                      <Area type="monotone" dataKey="frequencia" stroke="#4f46e5" strokeWidth={3} fillOpacity={1} fill="url(#presenceGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400 text-xs font-bold uppercase tracking-widest">
                    Sem diários de presença no período selecionado
                  </div>
                )}
              </div>

              <div className="p-4 bg-slate-50 rounded-2xl flex items-center justify-between text-xs font-bold text-slate-600">
                <span>Meta Legal SEDUC-MT: <strong>≥ 85% de frequência</strong></span>
                <span className={analytics.overallPresenceRate >= 85 ? 'text-emerald-600 font-black' : 'text-rose-600 font-black'}>
                  {analytics.overallPresenceRate >= 85 ? '✅ Turma Atingindo a Meta' : '⚠️ Turma Abaixo da Meta'}
                </span>
              </div>
            </div>

          </div>

          {/* TABELAS: DESTAQUES & RADAR DE ALUNOS EM RISCO */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            
            {/* COLUNA 1: QUADRO DE MÉRITO & DESTAQUES */}
            <div className="bg-white p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-6 lg:col-span-1">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-100 text-amber-800 rounded-xl">
                  <Award size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Quadro de Mérito</h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Clique no aluno para abrir perfil</p>
                </div>
              </div>

              <div className="space-y-3">
                {analytics.topStudents.length > 0 ? (
                  analytics.topStudents.map((s, idx) => (
                    <button
                      key={s.id}
                      onClick={() => setSelectedStudentId(s.id)}
                      className="w-full p-4 bg-amber-50/60 hover:bg-amber-100/80 border border-amber-200/60 rounded-2xl flex items-center justify-between gap-3 text-left transition-all group"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-full bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <div>
                          <p className="text-xs font-black text-slate-900 uppercase truncate max-w-[130px] group-hover:text-amber-900">{s.name}</p>
                          <p className="text-[9px] text-slate-400 font-bold uppercase">Presença: {s.presenceRate.toFixed(0)}%</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-black text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-lg">
                          {s.average.toFixed(1)}
                        </span>
                        <ChevronRight size={16} className="text-amber-400 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>
                  ))
                ) : (
                  <p className="text-xs text-slate-400 font-medium py-6 text-center">Nenhum aluno atingiu a faixa de destaque ainda.</p>
                )}
              </div>
            </div>

            {/* COLUNA 2 e 3: RADAR DE ALUNOS EM RISCO / INTERVENÇÃO */}
            <div className="bg-white p-8 rounded-[3rem] border border-slate-200/80 shadow-sm space-y-6 lg:col-span-2">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-rose-100 text-rose-800 rounded-xl">
                    <AlertTriangle size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">Radar de Alunos em Risco</h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                      Clique no aluno para abrir a Ficha Individual
                    </p>
                  </div>
                </div>

                <div className="relative w-full sm:w-60">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                  <input
                    type="text"
                    placeholder="Buscar aluno..."
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold uppercase outline-none focus:bg-white"
                  />
                </div>
              </div>

              {/* PÍLULAS DE FILTRO DE RECUPERAÇÃO */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRiskTableFilter('ALL_RISK')}
                  className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                    riskTableFilter === 'ALL_RISK'
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Todos em Risco ({analytics.atRiskStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRiskTableFilter('RECOVERY_MA')}
                  className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                    riskTableFilter === 'RECOVERY_MA'
                      ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                      : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                  }`}
                >
                  🚨 Em Recuperação — MA &lt; 6,0 ({recoveryCounts.maCount})
                </button>
                <button
                  type="button"
                  onClick={() => setRiskTableFilter('RECOVERY_MF')}
                  className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                    riskTableFilter === 'RECOVERY_MF'
                      ? 'bg-orange-600 text-white border-orange-700 shadow-sm'
                      : 'bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100'
                  }`}
                >
                  📋 Prova Final SEDUC — MF &lt; 6,0 ({recoveryCounts.mfCount})
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-[9px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-100">
                      <th className="px-4 py-3">Estudante</th>
                      <th className="px-4 py-3 text-center">Média</th>
                      <th className="px-4 py-3 text-center">Trajetória</th>
                      <th className="px-4 py-3 text-center">Frequência</th>
                      <th className="px-4 py-3 text-center">Ocorrências</th>
                      <th className="px-4 py-3 text-center">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredRiskStudents.length > 0 ? (
                      filteredRiskStudents.map(s => {
                        const isGradeRisk = s.average > 0 && s.average < 6.0;
                        const isPresenceRisk = s.presenceRate < 85;
                        const isOccRisk = s.occurrencesCount > 0;
                        const visibleRecoverySubjects = (riskTableFilter === 'RECOVERY_MF' ? (s.finalExamSubjects || []) : (s.failingSubjects || []))
                          .filter((m: any) => selectedSubject === 'TODAS DISCIPLINAS' || m.subject === selectedSubject);

                        return (
                          <tr key={s.id} className="hover:bg-slate-50/70 transition-all group">
                            <td className="px-4 py-3">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-black text-slate-900 uppercase">{s.name}</span>
                                  {s.isPaed && (
                                    <span className="px-1.5 py-0.5 bg-amber-400 text-slate-950 font-black rounded text-[8px] uppercase">
                                      ♿ PAEDE
                                    </span>
                                  )}
                                </div>
                                {visibleRecoverySubjects.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {visibleRecoverySubjects.map((m: any) => (
                                      <span
                                        key={m.subject}
                                        className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase border ${
                                          m.isFinalExamMF
                                            ? 'bg-rose-100 text-rose-800 border-rose-200'
                                            : 'bg-amber-100 text-amber-900 border-amber-200'
                                        }`}
                                      >
                                        {m.subject}: {Number(m.annualAverage).toFixed(2)} (MF {Number(m.seducMF).toFixed(1)})
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </td>

                            <td className="px-4 py-3 text-center font-black">
                              <span className={isGradeRisk ? 'text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg' : 'text-slate-900'}>
                                {s.average > 0 ? s.average.toFixed(1) : 'S/N'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                s.trend === 'UP' ? 'bg-emerald-100 text-emerald-800' :
                                s.trend === 'DOWN' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'
                              }`}>
                                {s.trend === 'UP' ? '↗️ Evoluindo' : s.trend === 'DOWN' ? '↘️ Em Queda' : '➡️ Estável'}
                              </span>
                            </td>

                            <td className="px-4 py-3 text-center font-black">
                              <span className={isPresenceRisk ? 'text-rose-600 bg-rose-50 px-2 py-0.5 rounded-lg' : 'text-slate-900'}>
                                {s.presenceRate.toFixed(0)}% ({s.absences} Faltas)
                              </span>
                            </td>

                            <td className="px-4 py-3 text-center font-black">
                              <span className={isOccRisk ? 'text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg' : 'text-slate-400'}>
                                {s.occurrencesCount}
                              </span>
                            </td>

                            <td className="px-4 py-3 text-center">
                              <button
                                onClick={() => setSelectedStudentId(s.id)}
                                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all"
                              >
                                Ver Ficha 360°
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400 text-xs font-bold uppercase tracking-widest">
                          {riskTableFilter === 'RECOVERY_MF'
                            ? 'Nenhum estudante em Prova Final SEDUC (MF < 6,0) nesta turma!'
                            : riskTableFilter === 'RECOVERY_MA'
                              ? 'Nenhum estudante com Média Anual abaixo de 6,0 nesta turma!'
                              : 'Nenhum estudante em situação de risco nesta turma! Parabéns!'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

            </div>

          </div>
        </>
      )}

    </div>
  );
};

export default TeacherPerformance;
