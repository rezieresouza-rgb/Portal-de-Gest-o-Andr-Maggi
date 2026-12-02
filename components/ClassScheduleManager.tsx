import React, { useState, useEffect, useMemo } from 'react';
import {
  Clock,
  Save,
  Trash2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Users,
  Wand2,
  Lock,
  Unlock,
  Printer,
  Download,
  RefreshCw,
  CalendarDays,
  BookOpenCheck,
  ShieldCheck,
  Sliders,
  ChevronDown,
  ChevronUp,
  Layers,
  AlertCircle
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useToast } from './Toast';
import { supabase } from '../supabaseClient';
import { Classroom, StaffMember } from '../types';
import {
  CRONOS_WEEKDAYS,
  CRONOS_SUBJECTS,
  DEFAULT_WEEKLY_HOURS_BY_SUBJECT,
  WeekdayId,
  ScheduleSlotRecord,
  LessonRequirement,
  LockedSlotSpec,
  TimetableSolverResult,
  getCronosScheduleSettings,
  getCanonicalPeriodIndex,
  detectTeacherConflicts,
  solveShiftTimetable,
  mapDisciplineNameToCronosSubject,
  makeTeacherBlockKey
} from '../utils/timetableSolver';
import {
  ClassAssignmentPlan,
  createDefaultAssignmentPlan,
  makeAllocationKey
} from '../constants/atribuicao2027Seed';

type CronosTab = 'turma' | 'gerador' | 'professor' | 'impressao';
type PrintMode = 'turmas' | 'professores' | 'mapa_geral';

const TEACHER_BLOCKS_STORAGE_KEY = 'cronos_teacher_blocks_v1';
const GENERATOR_MATRIX_STORAGE_KEY = 'cronos_generator_matrix_v1';

const normalizeText = (s?: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

const shortName = (name?: string) => {
  const clean = String(name || '').trim();
  if (!clean) return '---';
  const parts = clean.split(/\s+/);
  if (parts.length <= 2) return clean;
  return `${parts[0]} ${parts[1][0]}.`;
};

const SUBJECT_COLOR_CLASSES: Record<string, string> = {
  'LÍNGUA PORTUGUESA': 'bg-indigo-50 border-indigo-200 text-indigo-900',
  'MATEMÁTICA': 'bg-emerald-50 border-emerald-200 text-emerald-900',
  'CIÊNCIAS': 'bg-teal-50 border-teal-200 text-teal-900',
  'HISTÓRIA': 'bg-amber-50 border-amber-200 text-amber-900',
  'GEOGRAFIA': 'bg-lime-50 border-lime-200 text-lime-900',
  'ARTE': 'bg-fuchsia-50 border-fuchsia-200 text-fuchsia-900',
  'EDUCAÇÃO FÍSICA': 'bg-sky-50 border-sky-200 text-sky-900',
  'LÍNGUA INGLESA': 'bg-cyan-50 border-cyan-200 text-cyan-900',
  'PROJETO DE VIDA': 'bg-violet-50 border-violet-200 text-violet-900',
  'TECNOLOGIA E ROBÓTICA': 'bg-blue-50 border-blue-200 text-blue-900',
  'ELETIVA': 'bg-orange-50 border-orange-200 text-orange-900'
};

const getSubjectStyle = (subject?: string) =>
  SUBJECT_COLOR_CLASSES[String(subject || '').toUpperCase()] ||
  'bg-slate-50 border-slate-200 text-slate-800';

const isTeacherStaffMember = (s: any) => {
  const status = String(s?.status || '').toUpperCase();
  if (status === 'INATIVO' || status === 'DESLIGADO') return false;
  const r = String(s?.role || '').toUpperCase();
  const jf = String(s?.job_function || '').toUpperCase();
  const st = String(s?.server_type || '').toUpperCase();
  return (
    r === 'PROFESSOR' ||
    r === 'PROFESSOR_SUBSTITUTO' ||
    st.includes('PROFESSOR') ||
    jf.includes('REG') ||
    jf.includes('PROFESSOR') ||
    jf.includes('DOCENTE')
  );
};

interface GeneratorCellAssignment {
  teacherId: string;
  weeklyCount: number;
}

/** Mapa `${classroomId}::${subject}` -> { teacherId, weeklyCount } */
type GeneratorMatrixState = Record<string, GeneratorCellAssignment>;

const ClassScheduleManager: React.FC = () => {
  const { addToast } = useToast();

  // Dados do banco
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [teachers, setTeachers] = useState<StaffMember[]>([]);
  const [allSchedules, setAllSchedules] = useState<ScheduleSlotRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [savingShift, setSavingShift] = useState<boolean>(false);

  // Navegação e seleções
  const [activeTab, setActiveTab] = useState<CronosTab>('turma');
  const [activeShift, setActiveShift] = useState<'MATUTINO' | 'VESPERTINO'>('MATUTINO');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedTeacherFilter, setSelectedTeacherFilter] = useState<string>('ALL');
  const [activeMobileDay, setActiveMobileDay] = useState<WeekdayId>('SEGUNDA');
  const [printMode, setPrintMode] = useState<PrintMode>('turmas');

  // Aulas travadas (cadeado 🔒): Set<`${classroomId}::${weekday}::${periodIndex}`>
  const [lockedSlotKeys, setLockedSlotKeys] = useState<Set<string>>(new Set());

  // Estado do Gerador Automático
  const [generatorSubjects, setGeneratorSubjects] = useState<string[]>([
    'LÍNGUA PORTUGUESA',
    'MATEMÁTICA',
    'CIÊNCIAS',
    'EDUCAÇÃO FÍSICA',
    'LÍNGUA INGLESA',
    'ARTE',
    'GEOGRAFIA',
    'HISTÓRIA'
  ]);
  const [subjectWeeklyHours, setSubjectWeeklyHours] = useState<Record<string, number>>({
    ...DEFAULT_WEEKLY_HOURS_BY_SUBJECT
  });
  const [generatorMatrix, setGeneratorMatrix] = useState<GeneratorMatrixState>(() => {
    try {
      const saved = localStorage.getItem(GENERATOR_MATRIX_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [teacherBlockedSlots, setTeacherBlockedSlots] = useState<Record<string, string[]>>(() => {
    try {
      const saved = localStorage.getItem(TEACHER_BLOCKS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Opções pedagógicas do solver
  const [maxSamePerDay, setMaxSamePerDay] = useState<number>(2);
  const [preferDoubles, setPreferDoubles] = useState<boolean>(true);
  const [minimizeGaps, setMinimizeGaps] = useState<boolean>(true);
  const [preserveLocked, setPreserveLocked] = useState<boolean>(true);
  const [showRestrictionsPanel, setShowRestrictionsPanel] = useState<boolean>(false);
  const [restrictionTeacherId, setRestrictionTeacherId] = useState<string>('');
  const [importingAssignment, setImportingAssignment] = useState<boolean>(false);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generationSeed, setGenerationSeed] = useState<number>(1);
  const [lastSolverResult, setLastSolverResult] = useState<TimetableSolverResult | null>(null);
  const [hasUnsavedShiftChanges, setHasUnsavedShiftChanges] = useState<boolean>(false);

  // Persiste restrições e matriz de atribuição do gerador no localStorage
  useEffect(() => {
    try {
      localStorage.setItem(TEACHER_BLOCKS_STORAGE_KEY, JSON.stringify(teacherBlockedSlots));
    } catch {
      // ignore storage errors
    }
  }, [teacherBlockedSlots]);

  useEffect(() => {
    try {
      localStorage.setItem(GENERATOR_MATRIX_STORAGE_KEY, JSON.stringify(generatorMatrix));
    } catch {
      // ignore storage errors
    }
  }, [generatorMatrix]);

  // Carga inicial completa (todas as turmas, todos os professores e todos os horários do banco)
  const fetchAllData = async () => {
    setLoading(true);
    try {
      const [classRes, staffRes, schedRes] = await Promise.all([
        supabase.from('classrooms').select('*').order('name'),
        supabase.from('staff').select('*').order('name'),
        supabase.from('class_schedules').select('*').range(0, 4999)
      ]);

      const loadedClasses = (classRes.data || []) as Classroom[];
      loadedClasses.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }));
      setClassrooms(loadedClasses);

      if (loadedClasses.length > 0 && !selectedClassId) {
        const firstMat = loadedClasses.find(c => String(c.shift || '').toUpperCase() === 'MATUTINO');
        setSelectedClassId((firstMat || loadedClasses[0]).id);
      }

      const loadedTeachers = ((staffRes.data || []) as StaffMember[]).filter(isTeacherStaffMember);
      setTeachers(loadedTeachers);
      if (loadedTeachers.length > 0 && !restrictionTeacherId) {
        setRestrictionTeacherId(loadedTeachers[0].id);
      }

      if (!schedRes.error && schedRes.data) {
        setAllSchedules(schedRes.data as ScheduleSlotRecord[]);
      }
    } catch (err) {
      console.error('Erro ao carregar dados do Cronos:', err);
      addToast('Erro ao carregar dados do quadro de horários.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllData();
  }, []);

  // Turmas do turno ativo
  const shiftClassrooms = useMemo(() => {
    return classrooms.filter(c => String(c.shift || 'MATUTINO').toUpperCase() === activeShift);
  }, [classrooms, activeShift]);

  // Mantém a turma selecionada sincronizada com o turno ativo
  useEffect(() => {
    if (shiftClassrooms.length === 0) return;
    if (!shiftClassrooms.some(c => c.id === selectedClassId)) {
      setSelectedClassId(shiftClassrooms[0].id);
    }
  }, [shiftClassrooms, selectedClassId]);

  const selectedClassroom = useMemo(
    () => classrooms.find(c => c.id === selectedClassId) || null,
    [classrooms, selectedClassId]
  );

  const teacherMap = useMemo(
    () => new Map(teachers.map(t => [t.id, t])),
    [teachers]
  );

  const classroomMap = useMemo(
    () => new Map(classrooms.map(c => [c.id, c])),
    [classrooms]
  );

  const { allSlots: currentSlots, breakIndex, teachingSlots: currentTeachingSlots } = useMemo(() => {
    if (!selectedClassroom) return { allSlots: [], teachingSlots: [], breakIndex: -1 };
    return getCronosScheduleSettings(selectedClassroom.name, selectedClassroom.shift);
  }, [selectedClassroom]);

  // Detecção de choques em TEMPO REAL em todas as turmas e no turno ativo
  const allConflicts = useMemo(
    () => detectTeacherConflicts(allSchedules, classrooms),
    [allSchedules, classrooms]
  );

  const shiftConflicts = useMemo(
    () => allConflicts.filter(c => c.shift === activeShift),
    [allConflicts, activeShift]
  );

  // Índice rápido de ocupação de professor: `${teacherId}::${shift}::${weekday}::${periodIndex}` -> turmas
  const teacherOccupancyMap = useMemo(() => {
    const map = new Map<string, Array<{ classroomId: string; classroomName: string; subject: string }>>();
    for (const row of allSchedules) {
      if (!row.teacher_id || !row.weekday || !row.time_slot) continue;
      const cls = classroomMap.get(row.classroom_id);
      if (!cls) continue;
      const sh = String(cls.shift || 'MATUTINO').toUpperCase();
      const pIdx = getCanonicalPeriodIndex(cls.name, sh, row.time_slot);
      if (pIdx < 0) continue;
      const key = `${row.teacher_id}::${sh}::${row.weekday}::${pIdx}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push({
        classroomId: cls.id,
        classroomName: cls.name,
        subject: row.subject || ''
      });
    }
    return map;
  }, [allSchedules, classroomMap]);

  // Horários da turma selecionada
  const selectedClassSchedules = useMemo(
    () => allSchedules.filter(s => s.classroom_id === selectedClassId),
    [allSchedules, selectedClassId]
  );

  // Resumo de disciplinas lançadas na turma selecionada
  const selectedClassSubjectCounts = useMemo(() => {
    const counts = new Map<string, number>();
    selectedClassSchedules.forEach(s => {
      if (s.subject) counts.set(s.subject, (counts.get(s.subject) || 0) + 1);
    });
    return counts;
  }, [selectedClassSchedules]);

  const getSlotData = (classroomId: string, day: string, timeSlot: string) => {
    const cls = classroomMap.get(classroomId);
    const exact = allSchedules.find(
      s => s.classroom_id === classroomId && s.weekday === day && s.time_slot === timeSlot
    );
    if (exact) return exact;
    if (!cls) return undefined;
    const targetIdx = getCanonicalPeriodIndex(cls.name, cls.shift, timeSlot);
    return allSchedules.find(
      s =>
        s.classroom_id === classroomId &&
        s.weekday === day &&
        getCanonicalPeriodIndex(cls.name, cls.shift, s.time_slot) === targetIdx
    );
  };

  // Edição manual de uma célula na Grade por Turma
  const handleUpdateSlot = (
    day: string,
    timeSlot: string,
    field: 'subject' | 'teacher_id',
    value: string
  ) => {
    if (!selectedClassId || !selectedClassroom) return;
    const targetPeriodIdx = getCanonicalPeriodIndex(selectedClassroom.name, selectedClassroom.shift, timeSlot);

    setAllSchedules(prev => {
      const idx = prev.findIndex(
        s =>
          s.classroom_id === selectedClassId &&
          s.weekday === day &&
          (s.time_slot === timeSlot ||
            getCanonicalPeriodIndex(selectedClassroom.name, selectedClassroom.shift, s.time_slot) === targetPeriodIdx)
      );
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          time_slot: timeSlot,
          [field]: value || (field === 'teacher_id' ? null : '')
        };
        return updated;
      }
      return [
        ...prev,
        {
          classroom_id: selectedClassId,
          weekday: day,
          time_slot: timeSlot,
          subject: field === 'subject' ? value : '',
          teacher_id: field === 'teacher_id' ? value || null : null
        }
      ];
    });
    setHasUnsavedShiftChanges(true);
  };

  const toggleLockSlot = (classroomId: string, day: WeekdayId, periodIdx: number) => {
    const key = `${classroomId}::${day}::${periodIdx}`;
    setLockedSlotKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Salva apenas a turma selecionada
  const handleSaveSingleClassroom = async () => {
    if (!selectedClassId) return;
    setSaving(true);
    try {
      await supabase.from('class_schedules').delete().eq('classroom_id', selectedClassId);

      const validSchedules = allSchedules
        .filter(s => s.classroom_id === selectedClassId && (s.subject || s.teacher_id))
        .map(s => ({
          classroom_id: selectedClassId,
          weekday: s.weekday,
          time_slot: s.time_slot,
          subject: s.subject || '',
          teacher_id: s.teacher_id || null
        }));

      if (validSchedules.length > 0) {
        const { error } = await supabase.from('class_schedules').insert(validSchedules);
        if (error) throw error;
      }

      addToast(`Grade da turma ${selectedClassroom?.name || ''} salva com sucesso!`, 'success');
    } catch (err) {
      console.error('Erro ao salvar horário:', err);
      addToast('Erro ao salvar quadro de horários.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Salva TODAS as turmas do turno ativo no Supabase de uma vez
  const handleSaveEntireShift = async () => {
    if (shiftClassrooms.length === 0) return;
    setSavingShift(true);
    try {
      const shiftIds = shiftClassrooms.map(c => c.id);
      const { error: delErr } = await supabase
        .from('class_schedules')
        .delete()
        .in('classroom_id', shiftIds);
      if (delErr) throw delErr;

      const shiftIdSet = new Set(shiftIds);
      const rowsToInsert = allSchedules
        .filter(s => shiftIdSet.has(s.classroom_id) && (s.subject || s.teacher_id))
        .map(s => ({
          classroom_id: s.classroom_id,
          weekday: s.weekday,
          time_slot: s.time_slot,
          subject: s.subject || '',
          teacher_id: s.teacher_id || null
        }));

      if (rowsToInsert.length > 0) {
        const { error: insErr } = await supabase.from('class_schedules').insert(rowsToInsert);
        if (insErr) throw insErr;
      }

      setHasUnsavedShiftChanges(false);
      addToast(
        `Todas as ${shiftClassrooms.length} turmas do turno ${activeShift} (${rowsToInsert.length} aulas) foram salvas no banco!`,
        'success'
      );
    } catch (err) {
      console.error('Erro ao salvar turno inteiro:', err);
      addToast('Erro ao salvar o turno inteiro no banco de dados.', 'error');
    } finally {
      setSavingShift(false);
    }
  };

  const handleClearClassroom = () => {
    if (!selectedClassroom) return;
    if (!window.confirm(`Limpar todas as aulas não travadas da turma ${selectedClassroom.name}?`)) return;
    setAllSchedules(prev =>
      prev.filter(s => {
        if (s.classroom_id !== selectedClassroom.id) return true;
        const pIdx = getCanonicalPeriodIndex(selectedClassroom.name, selectedClassroom.shift, s.time_slot);
        return lockedSlotKeys.has(`${s.classroom_id}::${s.weekday}::${pIdx}`);
      })
    );
    setHasUnsavedShiftChanges(true);
  };

  // =========================================================================
  // FUNÇÕES DO GERADOR AUTOMÁTICO (IMPORTAR ATRIBUIÇÃO / GRADE / RESOLVER)
  // =========================================================================

  // Faz match inteligente entre um nome curto da Atribuição (ex: "Heloiza", "M. Andreia") e um docente da tabela staff
  const resolveTeacherIdFromName = (name: string, staffId?: string): string => {
    if (staffId && teacherMap.has(staffId)) return staffId;
    const norm = normalizeText(name);
    if (!norm) return '';

    // 1. Match exato
    const exact = teachers.find(t => normalizeText(t.name) === norm);
    if (exact) return exact.id;

    // 2. Match por todos os tokens relevantes (ex: "Edna Matta" -> "EDNA ... MATTA")
    const tokens = norm.replace(/\./g, ' ').split(/\s+/).filter(tok => tok.length >= 2);
    if (tokens.length > 0) {
      const allTokensMatch = teachers.find(t => {
        const tn = normalizeText(t.name);
        return tokens.every(tok => tn.includes(tok));
      });
      if (allTokensMatch) return allTokensMatch.id;

      // 3. Match pelo primeiro nome / token mais longo
      const longest = [...tokens].sort((a, b) => b.length - a.length)[0];
      const partial = teachers.find(t => normalizeText(t.name).includes(longest));
      if (partial) return partial.id;
    }
    return '';
  };

  // Match entre turma do plano de Atribuição (ex: "6º A" MATUTINO) e turma do banco `classrooms` (ex: "6º ANO A" MATUTINO)
  const resolveClassroomIdFromPlan = (grade: string, section: string, shift: string): string => {
    const gNum = (grade.match(/\d+/) || [''])[0];
    const secNorm = normalizeText(section);
    const shNorm = normalizeText(shift);

    const match = classrooms.find(c => {
      if (normalizeText(c.shift) !== shNorm) return false;
      const cn = normalizeText(c.name);
      const cNum = (cn.match(/\d+/) || [''])[0];
      if (cNum !== gNum) return false;
      // Verifica a letra final da turma (A, B, C, D, E)
      return new RegExp(`\\b${secNorm}$`).test(cn);
    });
    return match?.id || '';
  };

  // Importa a matriz de atribuições diretamente do submódulo "Atribuição de Aulas" (2027 ou 2026)
  const handleImportFromClassAssignment = async (year: number) => {
    setImportingAssignment(true);
    try {
      let plan: ClassAssignmentPlan | null = null;

      // 1. Tabela dedicada school_class_assignments
      try {
        const { data, error } = await supabase
          .from('school_class_assignments')
          .select('plan_data')
          .eq('academic_year', year)
          .maybeSingle();
        if (!error && data?.plan_data) plan = data.plan_data as ClassAssignmentPlan;
      } catch {
        // segue fallback
      }

      // 2. Fallback civic_documents
      if (!plan) {
        try {
          const fallbackId = `00000000-0000-4000-8000-${String(year).padStart(12, '0')}`;
          const { data, error } = await supabase
            .from('civic_documents')
            .select('content')
            .eq('id', fallbackId)
            .maybeSingle();
          if (!error && data?.content) plan = data.content as ClassAssignmentPlan;
        } catch {
          // segue fallback
        }
      }

      // 3. Fallback localStorage
      if (!plan) {
        try {
          const raw = localStorage.getItem(`portal_class_assignments_v1_${year}`);
          if (raw) plan = JSON.parse(raw) as ClassAssignmentPlan;
        } catch {
          // segue seed
        }
      }

      if (!plan) {
        plan = createDefaultAssignmentPlan(year);
      }

      const nextSubjectsSet = new Set<string>(generatorSubjects);
      const nextHours = { ...subjectWeeklyHours };
      const nextMatrix: GeneratorMatrixState = { ...generatorMatrix };
      const pkgMap = new Map(plan.packages.map(p => [p.id, p]));
      let importedCells = 0;
      let matchedTeachers = 0;

      plan.disciplines.forEach(d => {
        const cronosSubj = mapDisciplineNameToCronosSubject(d.name);
        nextSubjectsSet.add(cronosSubj);
        nextHours[cronosSubj] = d.weeklyHours;

        // Se a disciplina tem apenas 1 pacote único com professor (ex.: Ed. Física / Arte), usa como sugestão padrão se célula não alocada
        const discPackages = plan!.packages.filter(p => p.disciplineId === d.id);
        const singlePkg = discPackages.length === 1 ? discPackages[0] : null;

        plan!.classrooms.forEach(pCls => {
          if (normalizeText(pCls.shift) !== activeShift) return;
          const dbClassId = resolveClassroomIdFromPlan(pCls.grade, pCls.section, pCls.shift);
          if (!dbClassId) return;

          const allocPkgId = plan!.allocations[makeAllocationKey(d.id, pCls.id)];
          const pkg = allocPkgId ? pkgMap.get(allocPkgId) : singlePkg;
          const teacherId = pkg ? resolveTeacherIdFromName(pkg.teacherName, pkg.staffId) : '';

          nextMatrix[`${dbClassId}::${cronosSubj}`] = {
            teacherId,
            weeklyCount: d.weeklyHours
          };
          importedCells++;
          if (teacherId) matchedTeachers++;
        });
      });

      setGeneratorSubjects(Array.from(nextSubjectsSet));
      setSubjectWeeklyHours(nextHours);
      setGeneratorMatrix(nextMatrix);

      addToast(
        `Atribuição ${year} carregada (${importedCells} células do ${activeShift}, ${matchedTeachers} vínculos docentes identificados).`,
        'success'
      );
    } catch (err) {
      console.error('Erro ao importar da Atribuição de Aulas e Cargos:', err);
      addToast('Não foi possível importar da Atribuição de Aulas e Cargos.', 'error');
    } finally {
      setImportingAssignment(false);
    }
  };

  // Carrega os requisitos a partir da grade atual já lançada no Cronos para o turno ativo
  const handleLoadRequirementsFromCurrentGrid = () => {
    const shiftIds = new Set(shiftClassrooms.map(c => c.id));
    const counter = new Map<string, { teacherId: string; count: number }>();
    const foundSubjects = new Set<string>(generatorSubjects);

    allSchedules.forEach(s => {
      if (!shiftIds.has(s.classroom_id) || !s.subject) return;
      foundSubjects.add(s.subject);
      const key = `${s.classroom_id}::${s.subject}`;
      const curr = counter.get(key) || { teacherId: s.teacher_id || '', count: 0 };
      curr.count++;
      if (!curr.teacherId && s.teacher_id) curr.teacherId = s.teacher_id;
      counter.set(key, curr);
    });

    if (counter.size === 0) {
      addToast(`Nenhuma aula encontrada na grade atual do turno ${activeShift}.`, 'info');
      return;
    }

    const nextMatrix: GeneratorMatrixState = { ...generatorMatrix };
    counter.forEach((val, key) => {
      nextMatrix[key] = { teacherId: val.teacherId, weeklyCount: val.count };
    });

    setGeneratorSubjects(Array.from(foundSubjects));
    setGeneratorMatrix(nextMatrix);
    addToast(`Requisitos carregados da grade atual do ${activeShift} (${counter.size} combinações).`, 'success');
  };

  // Preenche automaticamente a carga padrão SEDUC-MT (25h) em todas as turmas do turno ativo
  const handleFillStandard25h = () => {
    const nextMatrix: GeneratorMatrixState = { ...generatorMatrix };
    shiftClassrooms.forEach(cls => {
      generatorSubjects.forEach(subj => {
        const key = `${cls.id}::${subj}`;
        const existing = nextMatrix[key];
        nextMatrix[key] = {
          teacherId: existing?.teacherId || '',
          weeklyCount: existing?.weeklyCount ?? subjectWeeklyHours[subj] ?? DEFAULT_WEEKLY_HOURS_BY_SUBJECT[subj] ?? 2
        };
      });
    });
    setGeneratorMatrix(nextMatrix);
    addToast(`Carga padrão preenchida para as ${shiftClassrooms.length} turmas do ${activeShift}.`, 'success');
  };

  const updateGeneratorCell = (
    classroomId: string,
    subject: string,
    patch: Partial<GeneratorCellAssignment>
  ) => {
    const key = `${classroomId}::${subject}`;
    setGeneratorMatrix(prev => {
      const curr = prev[key] || {
        teacherId: '',
        weeklyCount: subjectWeeklyHours[subject] ?? DEFAULT_WEEKLY_HOURS_BY_SUBJECT[subject] ?? 2
      };
      return {
        ...prev,
        [key]: { ...curr, ...patch }
      };
    });
  };

  // Atalho: aplicar o mesmo professor para todas as turmas do turno em uma disciplina (ex.: Ed. Física / Arte)
  const applyTeacherToWholeSubjectInShift = (subject: string, teacherId: string) => {
    if (!teacherId) return;
    setGeneratorMatrix(prev => {
      const next = { ...prev };
      shiftClassrooms.forEach(cls => {
        const key = `${cls.id}::${subject}`;
        const curr = next[key];
        next[key] = {
          teacherId,
          weeklyCount: curr?.weeklyCount ?? subjectWeeklyHours[subject] ?? DEFAULT_WEEKLY_HOURS_BY_SUBJECT[subject] ?? 2
        };
      });
      return next;
    });
  };

  const toggleTeacherBlock = (teacherId: string, weekday: WeekdayId, periodIdx: number) => {
    const key = makeTeacherBlockKey(weekday, periodIdx);
    setTeacherBlockedSlots(prev => {
      const list = prev[teacherId] || [];
      const exists = list.includes(key);
      return {
        ...prev,
        [teacherId]: exists ? list.filter(k => k !== key) : [...list, key]
      };
    });
  };

  const toggleTeacherWholeDayBlock = (teacherId: string, weekday: WeekdayId) => {
    const dayKeys = [0, 1, 2, 3, 4].map(p => makeTeacherBlockKey(weekday, p));
    setTeacherBlockedSlots(prev => {
      const list = prev[teacherId] || [];
      const allBlocked = dayKeys.every(k => list.includes(k));
      if (allBlocked) {
        return { ...prev, [teacherId]: list.filter(k => !dayKeys.includes(k)) };
      }
      const nextSet = new Set([...list, ...dayKeys]);
      return { ...prev, [teacherId]: Array.from(nextSet) };
    });
  };

  // Monta lista de LessonRequirement do turno ativo para o solver e para resumo de carga docente
  const shiftRequirements = useMemo<LessonRequirement[]>(() => {
    const reqs: LessonRequirement[] = [];
    shiftClassrooms.forEach(cls => {
      generatorSubjects.forEach(subj => {
        const cell = generatorMatrix[`${cls.id}::${subj}`];
        const count = cell ? cell.weeklyCount : subjectWeeklyHours[subj] ?? 0;
        if (count > 0) {
          const tid = cell?.teacherId || '';
          reqs.push({
            classroomId: cls.id,
            classroomName: cls.name,
            shift: activeShift,
            subject: subj,
            teacherId: tid,
            teacherName: tid ? teacherMap.get(tid)?.name || 'Professor' : 'Sem professor definido',
            weeklyCount: count
          });
        }
      });
    });
    return reqs;
  }, [shiftClassrooms, generatorSubjects, generatorMatrix, subjectWeeklyHours, activeShift, teacherMap]);

  // Carga planejada por professor no turno (para alertar antes de gerar se passar de 25h ou dos horários livres)
  const plannedTeacherLoads = useMemo(() => {
    const map = new Map<string, { teacherId: string; name: string; count: number; blocked: number }>();
    shiftRequirements.forEach(r => {
      if (!r.teacherId) return;
      const curr = map.get(r.teacherId) || {
        teacherId: r.teacherId,
        name: r.teacherName,
        count: 0,
        blocked: (teacherBlockedSlots[r.teacherId] || []).length
      };
      curr.count += r.weeklyCount;
      map.set(r.teacherId, curr);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [shiftRequirements, teacherBlockedSlots]);

  // Executa o Gerador Automático de Horários (Solver CSP)
  const handleRunAutoGenerator = (seedOverride?: number) => {
    if (shiftClassrooms.length === 0) {
      addToast(`Nenhuma turma cadastrada para o turno ${activeShift}.`, 'error');
      return;
    }

    const activeReqs = shiftRequirements.filter(r => r.weeklyCount > 0);
    if (activeReqs.length === 0) {
      addToast('Configure as aulas/professores na tabela acima ou importe da Atribuição de Aulas e Cargos.', 'error');
      return;
    }

    setIsGenerating(true);
    const usedSeed = seedOverride ?? Date.now();
    setGenerationSeed(usedSeed);

    // Pequeno tick para feedback visual
    setTimeout(() => {
      try {
        // Coleta aulas travadas do turno caso preserveLocked esteja ativo
        const locked: LockedSlotSpec[] = [];
        if (preserveLocked) {
          const shiftIds = new Set(shiftClassrooms.map(c => c.id));
          allSchedules.forEach(s => {
            if (!shiftIds.has(s.classroom_id) || !s.subject) return;
            const cls = classroomMap.get(s.classroom_id);
            if (!cls) return;
            const pIdx = getCanonicalPeriodIndex(cls.name, cls.shift, s.time_slot);
            if (pIdx < 0) return;
            const lKey = `${s.classroom_id}::${s.weekday}::${pIdx}`;
            if (lockedSlotKeys.has(lKey)) {
              locked.push({
                classroomId: s.classroom_id,
                weekday: s.weekday as WeekdayId,
                periodIndex: pIdx,
                subject: s.subject,
                teacherId: s.teacher_id || ''
              });
            }
          });
        }

        const result = solveShiftTimetable(
          shiftClassrooms.map(c => ({ id: c.id, name: c.name, shift: activeShift })),
          activeReqs,
          teacherBlockedSlots,
          locked,
          {
            maxSameSubjectPerDay: maxSamePerDay,
            preferDoubleLessons: preferDoubles,
            minimizeTeacherGaps: minimizeGaps,
            attempts: 30,
            seed: usedSeed
          }
        );

        setLastSolverResult(result);

        // Aplica imediatamente na memória do turno ativo (mantendo o outro turno intacto!)
        const shiftIdSet = new Set(shiftClassrooms.map(c => c.id));
        setAllSchedules(prev => [
          ...prev.filter(s => !shiftIdSet.has(s.classroom_id)),
          ...result.entries
        ]);
        setHasUnsavedShiftChanges(true);

        if (result.success) {
          addToast(
            `Grade gerada com sucesso em ${result.stats.durationMs}ms: ${result.stats.totalPlaced}/${result.stats.totalRequired} aulas e ZERO choques!`,
            'success'
          );
        } else {
          addToast(
            `Grade gerada parcialmente (${result.stats.totalPlaced}/${result.stats.totalRequired} aulas, ${result.unplaced.length} pendente(s)). Veja o diagnóstico abaixo.`,
            'info'
          );
        }
      } catch (err) {
        console.error('Erro ao gerar horário automático:', err);
        addToast('Erro ao executar o gerador automático de horários.', 'error');
      } finally {
        setIsGenerating(false);
      }
    }, 30);
  };

  // =========================================================================
  // VISÃO POR PROFESSOR (CALCULADA EM TEMPO REAL A PARTIR DE allSchedules)
  // =========================================================================
  const teacherWeeklySchedules = useMemo(() => {
    const shiftIdSet = new Set(shiftClassrooms.map(c => c.id));
    const byTeacher = new Map<
      string,
      {
        teacherId: string;
        teacherName: string;
        totalLessons: number;
        gaps: number;
        conflictCount: number;
        grid: Record<string, Array<{ classroomId: string; classroomName: string; subject: string; timeSlot: string }>>;
      }
    >();

    allSchedules.forEach(s => {
      if (!shiftIdSet.has(s.classroom_id) || !s.teacher_id) return;
      const cls = classroomMap.get(s.classroom_id);
      if (!cls) return;
      const pIdx = getCanonicalPeriodIndex(cls.name, cls.shift, s.time_slot);
      if (pIdx < 0) return;

      if (!byTeacher.has(s.teacher_id)) {
        byTeacher.set(s.teacher_id, {
          teacherId: s.teacher_id,
          teacherName: teacherMap.get(s.teacher_id)?.name || 'Professor não identificado',
          totalLessons: 0,
          gaps: 0,
          conflictCount: 0,
          grid: {}
        });
      }

      const entry = byTeacher.get(s.teacher_id)!;
      const cellKey = `${s.weekday}::${pIdx}`;
      if (!entry.grid[cellKey]) entry.grid[cellKey] = [];
      entry.grid[cellKey].push({
        classroomId: cls.id,
        classroomName: cls.name,
        subject: s.subject || '---',
        timeSlot: s.time_slot
      });
      entry.totalLessons++;
    });

    // Calcula janelas e choques por professor
    byTeacher.forEach(entry => {
      let gaps = 0;
      let conflicts = 0;
      CRONOS_WEEKDAYS.forEach(day => {
        let first = -1;
        let last = -1;
        let activeSlots = 0;
        for (let p = 0; p < 5; p++) {
          const items = entry.grid[`${day.id}::${p}`] || [];
          if (items.length > 0) {
            if (first === -1) first = p;
            last = p;
            activeSlots++;
            if (items.length > 1) conflicts++;
          }
        }
        if (activeSlots >= 2) gaps += last - first + 1 - activeSlots;
      });
      entry.gaps = gaps;
      entry.conflictCount = conflicts;
    });

    return Array.from(byTeacher.values()).sort((a, b) =>
      a.teacherName.localeCompare(b.teacherName, 'pt-BR')
    );
  }, [allSchedules, shiftClassrooms, classroomMap, teacherMap]);

  // =========================================================================
  // EXPORTAÇÃO EXCEL (.xlsx)
  // =========================================================================
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Aba 1: Horários por Turma (Turno Ativo)
    const classRows: Record<string, any>[] = [];
    shiftClassrooms.forEach(cls => {
      const { teachingSlots } = getCronosScheduleSettings(cls.name, cls.shift);
      teachingSlots.forEach((timeSlot, pIdx) => {
        const row: Record<string, any> = {
          Turma: cls.name,
          Turno: cls.shift,
          Aula: `${pIdx + 1}ª Aula`,
          Horario: timeSlot
        };
        CRONOS_WEEKDAYS.forEach(day => {
          const slot = getSlotData(cls.id, day.id, timeSlot);
          const tName = slot?.teacher_id ? shortName(teacherMap.get(slot.teacher_id)?.name) : '';
          row[day.label] = slot?.subject ? `${slot.subject}${tName ? ` (${tName})` : ''}` : '';
        });
        classRows.push(row);
      });
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(classRows), `Turmas ${activeShift}`);

    // Aba 2: Horários por Professor
    const profRows: Record<string, any>[] = [];
    teacherWeeklySchedules.forEach(t => {
      for (let p = 0; p < 5; p++) {
        const row: Record<string, any> = {
          Professor: t.teacherName,
          Turno: activeShift,
          Aula: `${p + 1}ª Aula`,
          Total_Aulas: t.totalLessons,
          Janelas: t.gaps
        };
        CRONOS_WEEKDAYS.forEach(day => {
          const items = t.grid[`${day.id}::${p}`] || [];
          row[day.label] = items.map(it => `${it.classroomName} (${it.subject})`).join(' / ');
        });
        profRows.push(row);
      }
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(profRows), `Professores ${activeShift}`);

    XLSX.writeFile(wb, `Quadro_Horarios_Cronos_${activeShift}.xlsx`);
    addToast('Planilha de horários exportada com sucesso!', 'success');
  };

  // =========================================================================
  // DOCUMENTO OFICIAL DE IMPRESSÃO A4 (TURMAS / PROFESSORES / MAPA GERAL)
  // =========================================================================
  const renderOfficialPrintArea = () => (
    <div className="cronos-print-root bg-white text-slate-900 font-sans">
      {/* Cabeçalho Institucional SEDUC-MT */}
      <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2.5 mb-4 gap-3">
        <img
          src="/brasao_mt.png"
          alt="Brasão MT"
          className="h-14 w-auto object-contain shrink-0"
          onError={e => (e.currentTarget.src = '/SEDUC 2.jpg')}
        />
        <div className="text-center flex-1 space-y-0.5">
          <p className="text-[9px] font-bold uppercase text-slate-600">
            Governo do Estado de Mato Grosso • Secretaria de Estado de Educação • DRE Sinop
          </p>
          <h1 className="text-xs sm:text-sm font-black uppercase text-slate-950">
            Escola Estadual Cívico-Militar André Antônio Maggi
          </h1>
          <h2 className="text-xs font-black uppercase tracking-wider text-indigo-900">
            Quadro de Horários (Cronos) — Turno {activeShift} •{' '}
            {printMode === 'turmas'
              ? 'Grade por Turma'
              : printMode === 'professores'
                ? 'Grade Individual por Professor'
                : 'Mapa Geral da Coordenação'}
          </h2>
        </div>
        <img
          src="/logo-escola-oficial.png"
          alt="Logo Escola"
          className="h-14 w-auto object-contain shrink-0"
          onError={e => (e.currentTarget.src = '/logo-escola.png')}
        />
      </div>

      {/* MODO 1: HORÁRIOS POR TURMA */}
      {printMode === 'turmas' && (
        <div className="space-y-5">
          {shiftClassrooms.map(cls => {
            const { allSlots, breakIndex: bIdx } = getCronosScheduleSettings(cls.name, cls.shift);
            return (
              <div key={cls.id} className="cronos-block mb-5">
                <div className="cronos-bar bg-slate-100 border border-slate-400 border-b-0 px-3 py-1 font-black text-xs uppercase flex justify-between">
                  <span>{cls.name}</span>
                  <span>Turno {cls.shift}</span>
                </div>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-slate-50 text-[9px] font-black uppercase">
                      <th className="border border-slate-400 px-2 py-1 w-28 text-center">Horário</th>
                      {CRONOS_WEEKDAYS.map(d => (
                        <th key={d.id} className="border border-slate-400 px-2 py-1 text-center">
                          {d.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {allSlots.map((slot, sIdx) => {
                      const isBreak = sIdx === bIdx;
                      return (
                        <tr key={sIdx}>
                          <td className="border border-slate-300 px-2 py-1 text-center font-bold text-[9px]">
                            {slot}
                          </td>
                          {isBreak ? (
                            <td
                              colSpan={5}
                              className="border border-slate-300 px-2 py-1 text-center font-black uppercase text-[9px] text-amber-800"
                            >
                              INTERVALO / RECREIO
                            </td>
                          ) : (
                            CRONOS_WEEKDAYS.map(d => {
                              const data = getSlotData(cls.id, d.id, slot);
                              const tName = data?.teacher_id ? shortName(teacherMap.get(data.teacher_id)?.name) : '';
                              return (
                                <td key={d.id} className="border border-slate-300 px-1.5 py-1 text-center">
                                  <div className="font-black text-[9px] uppercase leading-tight">
                                    {data?.subject || '—'}
                                  </div>
                                  {tName && (
                                    <div className="text-[8px] font-semibold text-slate-600 uppercase">
                                      {tName}
                                    </div>
                                  )}
                                </td>
                              );
                            })
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      )}

      {/* MODO 2: HORÁRIOS POR PROFESSOR */}
      {printMode === 'professores' && (
        <div className="space-y-5">
          {teacherWeeklySchedules
            .filter(t => selectedTeacherFilter === 'ALL' || t.teacherId === selectedTeacherFilter)
            .map(t => (
              <div key={t.teacherId} className="cronos-block mb-5">
                <div className="cronos-bar bg-slate-100 border border-slate-400 border-b-0 px-3 py-1 font-black text-xs uppercase flex justify-between">
                  <span>Professor(a): {t.teacherName}</span>
                  <span>
                    {t.totalLessons} aulas/sem • {t.gaps} janela(s) • Turno {activeShift}
                  </span>
                </div>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-slate-50 text-[9px] font-black uppercase">
                      <th className="border border-slate-400 px-2 py-1 w-20 text-center">Aula</th>
                      {CRONOS_WEEKDAYS.map(d => (
                        <th key={d.id} className="border border-slate-400 px-2 py-1 text-center">
                          {d.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2, 3, 4].map(pIdx => (
                      <tr key={pIdx}>
                        <td className="border border-slate-300 px-2 py-1 text-center font-black text-[9px]">
                          {pIdx + 1}ª Aula
                        </td>
                        {CRONOS_WEEKDAYS.map(d => {
                          const items = t.grid[`${d.id}::${pIdx}`] || [];
                          return (
                            <td key={d.id} className="border border-slate-300 px-1.5 py-1 text-center">
                              {items.length > 0 ? (
                                items.map((it, idx) => (
                                  <div key={idx} className="leading-tight">
                                    <span className="font-black text-[9px] uppercase block">
                                      {it.classroomName}
                                    </span>
                                    <span className="text-[8px] font-semibold text-slate-600 uppercase">
                                      {it.subject}
                                    </span>
                                  </div>
                                ))
                              ) : (
                                <span className="text-[8.5px] text-slate-400">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </div>
      )}

      {/* MODO 3: MAPA GERAL DO TURNO (DIA × AULA × TODAS AS TURMAS) */}
      {printMode === 'mapa_geral' && (
        <div className="space-y-4">
          {CRONOS_WEEKDAYS.map(day => (
            <div key={day.id} className="cronos-block mb-4">
              <div className="cronos-bar bg-slate-100 border border-slate-400 border-b-0 px-3 py-1 font-black text-[11px] uppercase">
                {day.label} — Turno {activeShift}
              </div>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-slate-50 text-[8.5px] font-black uppercase">
                    <th className="border border-slate-400 px-1.5 py-1 w-14 text-center">Aula</th>
                    {shiftClassrooms.map(cls => (
                      <th key={cls.id} className="border border-slate-400 px-1 py-1 text-center">
                        {cls.name.replace(/\s*ANO\s*/i, ' ')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[0, 1, 2, 3, 4].map(pIdx => (
                    <tr key={pIdx}>
                      <td className="border border-slate-300 px-1.5 py-1 text-center font-black text-[8.5px]">
                        {pIdx + 1}ª
                      </td>
                      {shiftClassrooms.map(cls => {
                        const { teachingSlots } = getCronosScheduleSettings(cls.name, cls.shift);
                        const data = getSlotData(cls.id, day.id, teachingSlots[pIdx]);
                        const tName = data?.teacher_id ? shortName(teacherMap.get(data.teacher_id)?.name) : '';
                        return (
                          <td key={cls.id} className="border border-slate-300 px-1 py-1 text-center">
                            <div className="font-black text-[8px] uppercase leading-tight">
                              {data?.subject ? data.subject.slice(0, 10) : '—'}
                            </div>
                            {tName && (
                              <div className="text-[7.5px] text-slate-600 uppercase leading-tight">
                                {tName}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 pt-2 border-t border-slate-300 flex justify-between text-[8.5px] text-slate-500">
        <span>E.E. Cívico-Militar André Antônio Maggi • Colíder-MT</span>
        <span>
          Emissão: {new Date().toLocaleDateString('pt-BR')} • Status de Choques:{' '}
          {shiftConflicts.length === 0 ? '0 choques (Validado)' : `${shiftConflicts.length} choque(s)`}
        </span>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="py-32 flex flex-col items-center justify-center space-y-4">
        <Loader2 className="animate-spin text-indigo-600" size={32} />
        <p className="text-slate-400 font-bold uppercase text-xs tracking-widest">
          Carregando quadro de horários e professores...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      {/* ================================================================= */}
      {/* INTERFACE PRINCIPAL (OCULTA NA IMPRESSÃO)                         */}
      {/* ================================================================= */}
      <div className="space-y-6 print:hidden">
        {/* CABEÇALHO CRONOS */}
        <div className="bg-white p-6 md:p-7 rounded-[2.5rem] border border-slate-200/80 shadow-sm space-y-5">
          <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
            <div className="flex items-center gap-4">
              <div className="p-3.5 bg-gradient-to-br from-indigo-600 to-violet-600 text-white rounded-2xl shadow-lg shadow-indigo-500/20">
                <Clock size={28} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xl font-black text-slate-900 uppercase tracking-tight">
                    Quadro de Horários (Cronos)
                  </h3>
                  <span
                    className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 border ${
                      shiftConflicts.length === 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse'
                    }`}
                  >
                    {shiftConflicts.length === 0 ? (
                      <>
                        <ShieldCheck size={12} /> 0 Choques ({activeShift})
                      </>
                    ) : (
                      <>
                        <AlertTriangle size={12} /> {shiftConflicts.length} Choque(s) Detectado(s)
                      </>
                    )}
                  </span>
                </div>
                <p className="text-slate-400 font-bold text-xs uppercase tracking-widest mt-0.5">
                  Gestão da Matriz Semanal & Gerador Automático Sem Choques
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full xl:w-auto">
              {/* Alternador de Turno */}
              <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
                {(['MATUTINO', 'VESPERTINO'] as const).map(sh => (
                  <button
                    key={sh}
                    type="button"
                    onClick={() => setActiveShift(sh)}
                    className={`px-3.5 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all ${
                      activeShift === sh
                        ? sh === 'MATUTINO'
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {sh}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all flex items-center gap-1.5"
              >
                <Download size={14} /> Excel
              </button>

              <button
                type="button"
                onClick={handleSaveEntireShift}
                disabled={savingShift}
                className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider shadow-md active:scale-95 transition-all flex items-center gap-1.5 disabled:opacity-50 ${
                  hasUnsavedShiftChanges
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                }`}
              >
                {savingShift ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {savingShift ? 'Salvando Turno...' : `Salvar Turno (${shiftClassrooms.length} turmas)`}
              </button>
            </div>
          </div>

          {/* Barra de Sub-Abas do Cronos */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-2xl">
              {([
                ['turma', 'Grade por Turma', CalendarDays],
                ['gerador', 'Gerador Automático (Sem Choques)', Wand2],
                ['professor', `Horário por Professor (${teacherWeeklySchedules.length})`, Users],
                ['impressao', 'Impressão A4 & Mapa Geral', Printer]
              ] as const).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                    activeTab === key
                      ? key === 'gerador'
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
                        : 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>

            {activeTab === 'turma' && (
              <button
                type="button"
                onClick={() => setActiveTab('gerador')}
                className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
              >
                <Sparkles size={14} /> Montar Grade Automaticamente
              </button>
            )}
          </div>
        </div>

        {/* ALERTA GLOBAL DE CHOQUES DE HORÁRIO NO TURNO */}
        {shiftConflicts.length > 0 && (
          <div className="bg-rose-50 border-2 border-rose-200 rounded-3xl p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-800 font-black text-xs uppercase tracking-wider">
                <AlertTriangle size={18} className="text-rose-600 shrink-0" />
                <span>
                  {shiftConflicts.length} Choque(s) de Professor Detectado(s) no Turno {activeShift}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('gerador')}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
              >
                <Wand2 size={12} /> Resolver no Gerador
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {shiftConflicts.map((conf, idx) => {
                const tName = teacherMap.get(conf.teacherId)?.name || 'Professor';
                const dayLabel = CRONOS_WEEKDAYS.find(w => w.id === conf.weekday)?.label || conf.weekday;
                return (
                  <div
                    key={idx}
                    className="bg-white border border-rose-200 rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-black text-rose-900 uppercase">{tName}</span>
                      <span className="block text-[11px] font-bold text-rose-700">
                        {dayLabel} • {conf.periodIndex + 1}ª Aula —{' '}
                        {conf.entries.map(e => `${e.classroomName} (${e.subject})`).join(' × ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClassId(conf.entries[0].classroomId);
                        setActiveTab('turma');
                      }}
                      className="px-2.5 py-1 bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-lg text-[10px] font-black uppercase"
                    >
                      Abrir {conf.entries[0].classroomName}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* ABA 1: GRADE POR TURMA (EDIÇÃO MANUAL + DETECTOR + CADEADOS)      */}
        {/* ================================================================= */}
        {activeTab === 'turma' && selectedClassroom && (
          <div className="space-y-4">
            {/* Barra da Turma Selecionada */}
            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={selectedClassId}
                    onChange={e => setSelectedClassId(e.target.value)}
                    className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-900 outline-none focus:bg-white cursor-pointer"
                  >
                    {shiftClassrooms.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.shift})
                      </option>
                    ))}
                  </select>

                  <span className="px-3 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black">
                    {selectedClassSchedules.filter(s => s.subject).length} / {currentTeachingSlots.length * 5} aulas preenchidas
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClearClassroom}
                    className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-black uppercase flex items-center gap-1.5 transition-all"
                  >
                    <Trash2 size={13} /> Limpar Turma
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSingleClassroom}
                    disabled={saving}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    {saving ? 'Salvando...' : 'Salvar Turma'}
                  </button>
                </div>
              </div>

              {/* Contagem de aulas por disciplina nesta turma */}
              {selectedClassSubjectCounts.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                  <span className="text-[10px] font-black uppercase text-slate-400 mr-1">
                    Distribuição na turma:
                  </span>
                  {Array.from(selectedClassSubjectCounts.entries()).map(([subj, cnt]) => (
                    <span
                      key={subj}
                      className={`px-2 py-0.5 rounded-lg border text-[10px] font-black ${getSubjectStyle(subj)}`}
                    >
                      {subj}: {cnt}h
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Seletor Mobile de Dia */}
            <div className="flex lg:hidden gap-1.5 overflow-x-auto pb-1">
              {CRONOS_WEEKDAYS.map(day => (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => setActiveMobileDay(day.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase whitespace-nowrap ${
                    activeMobileDay === day.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-600'
                  }`}
                >
                  {day.short}
                </button>
              ))}
            </div>

            {/* Grade Semanal (Desktop 5 dias + Mobile dia ativo) */}
            <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <div className="lg:min-w-[960px]">
                  {/* GRID HEADER */}
                  <div className="hidden lg:grid grid-cols-6 bg-slate-900 text-white divide-x divide-slate-800">
                    <div className="p-4 text-center">
                      <span className="block font-black uppercase text-xs tracking-wider">Horário</span>
                    </div>
                    {CRONOS_WEEKDAYS.map(day => (
                      <div key={day.id} className="p-4 text-center">
                        <span className="block font-black uppercase text-xs tracking-wider">{day.label}</span>
                      </div>
                    ))}
                  </div>

                  {/* GRID BODY */}
                  <div className="divide-y divide-slate-200">
                    {currentSlots.map((time, timeIdx) => {
                      const isBreak = timeIdx === breakIndex;
                      const periodIdx = isBreak ? -1 : timeIdx > breakIndex ? timeIdx - 1 : timeIdx;

                      return (
                        <div
                          key={timeIdx}
                          className={`grid grid-cols-1 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 ${
                            isBreak ? 'bg-amber-50' : 'hover:bg-slate-50/40'
                          }`}
                        >
                          {/* TIME COLUMN */}
                          <div className="p-3 flex items-center justify-center text-center bg-slate-50/60 lg:bg-transparent">
                            <div>
                              {!isBreak && (
                                <span className="block text-[9px] font-black uppercase text-indigo-500">
                                  {periodIdx + 1}ª Aula
                                </span>
                              )}
                              <span
                                className={`font-black text-xs uppercase ${
                                  isBreak ? 'text-amber-800' : 'text-slate-700'
                                }`}
                              >
                                {time}
                              </span>
                            </div>
                          </div>

                          {/* DAYS COLUMNS */}
                          {CRONOS_WEEKDAYS.map(day => {
                            const hiddenOnMobile = day.id !== activeMobileDay ? 'hidden lg:block' : 'block';
                            if (isBreak) {
                              return (
                                <div
                                  key={day.id}
                                  className={`${hiddenOnMobile} p-3 flex items-center justify-center`}
                                >
                                  <span className="text-[10px] font-black text-amber-800 tracking-wider uppercase">
                                    Intervalo
                                  </span>
                                </div>
                              );
                            }

                            const slotData = getSlotData(selectedClassId, day.id, time);
                            const lockKey = `${selectedClassId}::${day.id}::${periodIdx}`;
                            const isLocked = lockedSlotKeys.has(lockKey);

                            // Verifica se o professor escolhido nesta célula está em conflito com outra turma
                            const occKey = slotData?.teacher_id
                              ? `${slotData.teacher_id}::${activeShift}::${day.id}::${periodIdx}`
                              : '';
                            const otherOccupied = occKey
                              ? (teacherOccupancyMap.get(occKey) || []).filter(
                                  e => e.classroomId !== selectedClassId
                                )
                              : [];
                            const hasConflict = otherOccupied.length > 0;

                            return (
                              <div
                                key={day.id}
                                className={`${hiddenOnMobile} p-2 space-y-1.5 relative transition-colors ${
                                  hasConflict
                                    ? 'bg-rose-50 ring-2 ring-inset ring-rose-400'
                                    : isLocked
                                      ? 'bg-amber-50/50'
                                      : ''
                                }`}
                              >
                                <div className="flex items-center gap-1">
                                  <select
                                    value={slotData?.subject || ''}
                                    onChange={e => handleUpdateSlot(day.id, time, 'subject', e.target.value)}
                                    className={`flex-1 min-w-0 text-[10px] font-black uppercase border rounded-lg outline-none p-1.5 cursor-pointer ${
                                      slotData?.subject
                                        ? getSubjectStyle(slotData.subject)
                                        : 'bg-slate-50 border-slate-200 text-slate-500'
                                    }`}
                                  >
                                    <option value="">- Disciplina -</option>
                                    {CRONOS_SUBJECTS.map(subj => (
                                      <option key={subj} value={subj}>
                                        {subj}
                                      </option>
                                    ))}
                                  </select>

                                  {slotData?.subject && (
                                    <button
                                      type="button"
                                      onClick={() => toggleLockSlot(selectedClassId, day.id, periodIdx)}
                                      className={`p-1 rounded-lg border transition-colors shrink-0 ${
                                        isLocked
                                          ? 'bg-amber-500 text-white border-amber-600'
                                          : 'bg-white text-slate-300 hover:text-amber-600 border-slate-200'
                                      }`}
                                      title={
                                        isLocked
                                          ? 'Aula travada (será mantida fixa ao gerar automaticamente)'
                                          : 'Travar esta aula para o gerador automático não mover'
                                      }
                                    >
                                      {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
                                    </button>
                                  )}
                                </div>

                                <select
                                  value={slotData?.teacher_id || ''}
                                  onChange={e => handleUpdateSlot(day.id, time, 'teacher_id', e.target.value)}
                                  className={`w-full text-[9.5px] font-bold uppercase border rounded-lg p-1 text-center outline-none cursor-pointer ${
                                    hasConflict
                                      ? 'border-rose-400 bg-white text-rose-800'
                                      : 'border-slate-200 bg-white text-slate-600'
                                  }`}
                                >
                                  <option value="">- Professor -</option>
                                  {teachers.map(t => {
                                    const tBusy = (
                                      teacherOccupancyMap.get(
                                        `${t.id}::${activeShift}::${day.id}::${periodIdx}`
                                      ) || []
                                    ).filter(e => e.classroomId !== selectedClassId);
                                    return (
                                      <option key={t.id} value={t.id}>
                                        {tBusy.length > 0
                                          ? `⚠ ${t.name} (Em ${tBusy[0].classroomName})`
                                          : t.name}
                                      </option>
                                    );
                                  })}
                                </select>

                                {hasConflict && (
                                  <div className="text-[9px] font-black text-rose-700 bg-rose-100 rounded-md px-1.5 py-0.5 text-center leading-tight">
                                    ⚠ Choque com {otherOccupied.map(o => o.classroomName).join(', ')}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* ABA 2: GERADOR AUTOMÁTICO DE HORÁRIOS (ZERO CHOQUES)              */}
        {/* ================================================================= */}
        {activeTab === 'gerador' && (
          <div className="space-y-5">
            {/* PASSO 1: ORIGEM DOS DADOS & TABELA DE ATRIBUIÇÕES DO TURNO */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 sm:p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600">
                    Passo 1 de 3 • Turno {activeShift} ({shiftClassrooms.length} turmas)
                  </span>
                  <h4 className="text-base font-black text-slate-900 uppercase">
                    Defina o Professor e a Carga Semanal de Cada Disciplina por Turma
                  </h4>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Importe direto da <strong>Atribuição de Aulas e Cargos</strong> ou escolha os professores abaixo. O gerador distribuirá todas as aulas sem choques.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleImportFromClassAssignment(2027)}
                    disabled={importingAssignment}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                  >
                    {importingAssignment ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <BookOpenCheck size={13} />
                    )}
                    Importar da Atribuição 2027
                  </button>

                  <button
                    type="button"
                    onClick={handleLoadRequirementsFromCurrentGrid}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                  >
                    <Layers size={13} /> Puxar da Grade Atual
                  </button>

                  <button
                    type="button"
                    onClick={handleFillStandard25h}
                    className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all"
                  >
                    Carga Padrão 25h
                  </button>
                </div>
              </div>

              {/* Tabela Matriz de Atribuição Rápida do Turno */}
              <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse min-w-[960px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-600">
                      <th className="p-3 w-32 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                        Turma ({activeShift.slice(0, 3)})
                      </th>
                      {generatorSubjects.map(subj => (
                        <th key={subj} className="p-2 text-center border-r border-slate-100 min-w-[135px]">
                          <div className="text-[9.5px] font-black text-slate-800 leading-tight">{subj}</div>
                          <div className="flex items-center justify-center gap-1 mt-1">
                            <input
                              type="number"
                              min={0}
                              max={12}
                              value={subjectWeeklyHours[subj] ?? 2}
                              onChange={e => {
                                const h = Math.max(0, Math.min(12, Number(e.target.value) || 0));
                                setSubjectWeeklyHours(prev => ({ ...prev, [subj]: h }));
                                setGeneratorMatrix(prev => {
                                  const next = { ...prev };
                                  shiftClassrooms.forEach(c => {
                                    const k = `${c.id}::${subj}`;
                                    next[k] = { teacherId: next[k]?.teacherId || '', weeklyCount: h };
                                  });
                                  return next;
                                });
                              }}
                              className="w-10 text-center bg-white border border-slate-200 rounded text-[10px] font-black text-indigo-700 py-0.5"
                              title="Aulas semanais desta disciplina em todas as turmas"
                            />
                            <span className="text-[9px] font-bold text-slate-400">h/sem</span>
                          </div>
                          {/* Atalho: aplicar mesmo professor na coluna inteira */}
                          <select
                            defaultValue=""
                            onChange={e => {
                              if (e.target.value) {
                                applyTeacherToWholeSubjectInShift(subj, e.target.value);
                                e.target.value = '';
                              }
                            }}
                            className="mt-1 w-full bg-indigo-50/70 border border-indigo-100 rounded px-1 py-0.5 text-[8.5px] font-bold text-indigo-700 outline-none cursor-pointer"
                            title="Atalho: aplicar um professor em todas as turmas do turno nesta disciplina"
                          >
                            <option value="">↳ Aplicar a todas...</option>
                            {teachers.map(t => (
                              <option key={t.id} value={t.id}>
                                {shortName(t.name)}
                              </option>
                            ))}
                          </select>
                        </th>
                      ))}
                      <th className="p-2 text-center w-20 bg-slate-100/70">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shiftClassrooms.map(cls => {
                      const rowTotal = generatorSubjects.reduce((acc, subj) => {
                        const cell = generatorMatrix[`${cls.id}::${subj}`];
                        return acc + (cell ? cell.weeklyCount : subjectWeeklyHours[subj] ?? 0);
                      }, 0);
                      const isOver = rowTotal > 25;
                      const isExact = rowTotal === 25;

                      return (
                        <tr key={cls.id} className="hover:bg-slate-50/60">
                          <td className="p-2.5 font-black text-xs text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-200 whitespace-nowrap">
                            {cls.name}
                          </td>
                          {generatorSubjects.map(subj => {
                            const key = `${cls.id}::${subj}`;
                            const cell = generatorMatrix[key];
                            const tId = cell?.teacherId || '';
                            const wCount = cell ? cell.weeklyCount : subjectWeeklyHours[subj] ?? 0;

                            return (
                              <td key={subj} className="p-1.5 border-r border-slate-100">
                                <div className="flex items-center gap-1">
                                  <select
                                    value={tId}
                                    onChange={e =>
                                      updateGeneratorCell(cls.id, subj, {
                                        teacherId: e.target.value,
                                        weeklyCount: wCount
                                      })
                                    }
                                    className={`flex-1 min-w-0 px-1.5 py-1.5 border rounded-lg text-[9.5px] font-bold uppercase outline-none cursor-pointer ${
                                      tId
                                        ? 'bg-white border-indigo-200 text-slate-900'
                                        : 'bg-amber-50/50 border-amber-200 text-amber-800'
                                    }`}
                                  >
                                    <option value="">- Prof. -</option>
                                    {teachers.map(t => (
                                      <option key={t.id} value={t.id}>
                                        {shortName(t.name)}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="number"
                                    min={0}
                                    max={12}
                                    value={wCount}
                                    onChange={e =>
                                      updateGeneratorCell(cls.id, subj, {
                                        teacherId: tId,
                                        weeklyCount: Math.max(0, Math.min(12, Number(e.target.value) || 0))
                                      })
                                    }
                                    className="w-9 px-1 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-center text-[10px] font-black text-slate-700"
                                    title="Qtd. aulas/sem nesta turma"
                                  />
                                </div>
                              </td>
                            );
                          })}
                          <td className="p-2 text-center bg-slate-50/50">
                            <span
                              className={`px-2 py-1 rounded-lg text-[10px] font-black ${
                                isOver
                                  ? 'bg-rose-100 text-rose-700'
                                  : isExact
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {rowTotal}/25h
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Resumo Instantâneo da Carga dos Professores no Turno */}
              {plannedTeacherLoads.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                    Carga planejada por professor no {activeShift} (máx. 25 aulas/turno descontando bloqueios):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {plannedTeacherLoads.map(tl => {
                      const avail = 25 - tl.blocked;
                      const overloaded = tl.count > avail;
                      return (
                        <span
                          key={tl.teacherId}
                          className={`px-2.5 py-1 rounded-xl text-[10px] font-black border flex items-center gap-1.5 ${
                            overloaded
                              ? 'bg-rose-50 text-rose-700 border-rose-300'
                              : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          <span>{shortName(tl.name)}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] ${
                              overloaded ? 'bg-rose-200 text-rose-900' : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {tl.count}/{avail}h
                          </span>
                          {tl.blocked > 0 && (
                            <span className="text-[9px] font-bold text-amber-600">
                              ({tl.blocked} bloq.)
                            </span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* PASSO 2: RESTRIÇÕES DE DISPONIBILIDADE DOS PROFESSORES */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => setShowRestrictionsPanel(v => !v)}
                className="w-full px-6 py-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
              >
                <div className="text-left">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 block">
                    Passo 2 de 3 • Opcional
                  </span>
                  <h4 className="text-sm font-black text-slate-900 uppercase flex items-center gap-2">
                    <Sliders size={15} className="text-amber-600" />
                    Restrições de Dias / Horários dos Professores (Folga, Hora-Atividade, Outra Escola)
                  </h4>
                </div>
                <span className="text-slate-400">
                  {showRestrictionsPanel ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </span>
              </button>

              {showRestrictionsPanel && (
                <div className="px-6 pb-6 pt-2 border-t border-slate-100 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black uppercase text-slate-500">Professor(a):</span>
                      <select
                        value={restrictionTeacherId}
                        onChange={e => setRestrictionTeacherId(e.target.value)}
                        className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none"
                      >
                        {teachers.map(t => {
                          const blk = (teacherBlockedSlots[t.id] || []).length;
                          return (
                            <option key={t.id} value={t.id}>
                              {t.name} {blk > 0 ? `(${blk} horários bloqueados)` : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {restrictionTeacherId && (teacherBlockedSlots[restrictionTeacherId] || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setTeacherBlockedSlots(prev => ({ ...prev, [restrictionTeacherId]: [] }))
                        }
                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-[10px] font-black uppercase"
                      >
                        Limpar Bloqueios deste Professor
                      </button>
                    )}
                  </div>

                  {restrictionTeacherId && (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-center max-w-2xl">
                        <thead>
                          <tr>
                            <th className="p-2 text-[10px] font-black uppercase text-slate-400">Aula</th>
                            {CRONOS_WEEKDAYS.map(d => (
                              <th key={d.id} className="p-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleTeacherWholeDayBlock(restrictionTeacherId, d.id)}
                                  className="w-full py-1.5 px-2 bg-slate-100 hover:bg-rose-100 hover:text-rose-700 rounded-lg text-[10px] font-black uppercase text-slate-700 transition-colors"
                                  title={`Clique para bloquear/desbloquear toda a ${d.label}`}
                                >
                                  {d.short} (Dia todo)
                                </button>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {[0, 1, 2, 3, 4].map(pIdx => (
                            <tr key={pIdx}>
                              <td className="p-1.5 text-[10px] font-black uppercase text-slate-600">
                                {pIdx + 1}ª Aula
                              </td>
                              {CRONOS_WEEKDAYS.map(d => {
                                const bKey = makeTeacherBlockKey(d.id, pIdx);
                                const isBlocked = (teacherBlockedSlots[restrictionTeacherId] || []).includes(bKey);
                                return (
                                  <td key={d.id} className="p-1">
                                    <button
                                      type="button"
                                      onClick={() => toggleTeacherBlock(restrictionTeacherId, d.id, pIdx)}
                                      className={`w-full py-2 rounded-xl text-[10px] font-black uppercase border transition-all ${
                                        isBlocked
                                          ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                      }`}
                                    >
                                      {isBlocked ? 'Bloqueado' : 'Livre'}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PASSO 3: REGRAS PEDAGÓGICAS E EXECUÇÃO DO GERADOR */}
            <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 shadow-xl space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300">
                    Passo 3 de 3 • Motor Inteligente de Alocação (Zero Choques)
                  </span>
                  <h4 className="text-lg font-black uppercase tracking-tight mt-0.5">
                    Regras Pedagógicas e Geração Automática — Turno {activeShift}
                  </h4>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {lastSolverResult && (
                    <button
                      type="button"
                      onClick={() => handleRunAutoGenerator(generationSeed + 137)}
                      disabled={isGenerating}
                      className="px-4 py-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                    >
                      <RefreshCw size={14} className={isGenerating ? 'animate-spin' : ''} /> Nova Combinação
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleRunAutoGenerator()}
                    disabled={isGenerating}
                    className="px-6 py-3 bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-amber-500/30 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                  >
                    {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                    {isGenerating ? 'Calculando Grade...' : `Gerar Horário Automático (${activeShift})`}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-bold">
                <label className="bg-white/10 border border-white/15 rounded-2xl p-3 flex items-center justify-between gap-2 cursor-pointer">
                  <span>Máx. aulas/dia da mesma disciplina</span>
                  <select
                    value={maxSamePerDay}
                    onChange={e => setMaxSamePerDay(Number(e.target.value))}
                    className="bg-slate-900 border border-white/20 rounded-lg px-2 py-1 text-xs font-black text-amber-300"
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                  </select>
                </label>

                <label className="bg-white/10 border border-white/15 rounded-2xl p-3 flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={preferDoubles}
                    onChange={e => setPreferDoubles(e.target.checked)}
                    className="rounded text-amber-400"
                  />
                  <span>Preferir aulas geminadas (duplas)</span>
                </label>

                <label className="bg-white/10 border border-white/15 rounded-2xl p-3 flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={minimizeGaps}
                    onChange={e => setMinimizeGaps(e.target.checked)}
                    className="rounded text-amber-400"
                  />
                  <span>Minimizar janelas dos professores</span>
                </label>

                <label className="bg-white/10 border border-white/15 rounded-2xl p-3 flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={preserveLocked}
                    onChange={e => setPreserveLocked(e.target.checked)}
                    className="rounded text-amber-400"
                  />
                  <span>Preservar aulas travadas ({lockedSlotKeys.size})</span>
                </label>
              </div>
            </div>

            {/* RESULTADO DA ÚLTIMA GERAÇÃO */}
            {lastSolverResult && (
              <div
                className={`rounded-3xl border-2 p-5 space-y-4 ${
                  lastSolverResult.success
                    ? 'bg-emerald-50/70 border-emerald-300'
                    : 'bg-amber-50/70 border-amber-300'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {lastSolverResult.success ? (
                      <CheckCircle2 size={28} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle size={28} className="text-amber-600 shrink-0" />
                    )}
                    <div>
                      <h5 className="text-sm font-black uppercase text-slate-900">
                        {lastSolverResult.success
                          ? `Horário do Turno ${activeShift} Gerado com ZERO Choques!`
                          : `Grade Gerada com ${lastSolverResult.unplaced.length} Aula(s) Pendente(s)`}
                      </h5>
                      <p className="text-xs font-bold text-slate-600">
                        {lastSolverResult.stats.totalPlaced} / {lastSolverResult.stats.totalRequired} aulas alocadas •{' '}
                        {lastSolverResult.stats.conflictCount} choques •{' '}
                        {lastSolverResult.stats.doubleLessonPairs} pares geminados •{' '}
                        {lastSolverResult.stats.totalTeacherGaps} janela(s) no turno ({lastSolverResult.stats.durationMs}ms)
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('turma')}
                      className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 rounded-xl text-[11px] font-black uppercase"
                    >
                      Ver por Turma
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('professor')}
                      className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 rounded-xl text-[11px] font-black uppercase"
                    >
                      Ver por Professor
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEntireShift}
                      disabled={savingShift}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black uppercase flex items-center gap-1.5 shadow-sm"
                    >
                      <Save size={13} /> Salvar Turno no Banco
                    </button>
                  </div>
                </div>

                {lastSolverResult.diagnostics.length > 0 && (
                  <div className="bg-white border border-rose-200 rounded-2xl p-3.5 space-y-1">
                    <span className="text-[10px] font-black uppercase text-rose-700 block">
                      Diagnóstico de Inviabilidade:
                    </span>
                    {lastSolverResult.diagnostics.map((msg, i) => (
                      <p key={i} className="text-xs font-bold text-rose-800">
                        • {msg}
                      </p>
                    ))}
                  </div>
                )}

                {lastSolverResult.unplaced.length > 0 && (
                  <div className="bg-white border border-amber-200 rounded-2xl p-3.5 space-y-1.5">
                    <span className="text-[10px] font-black uppercase text-amber-800 block">
                      Aulas não alocadas automaticamente ({lastSolverResult.unplaced.length}):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {lastSolverResult.unplaced.map((u, i) => (
                        <span
                          key={i}
                          className="px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-lg text-[10px] font-bold text-amber-900"
                        >
                          {u.classroomName} • {u.subject} ({shortName(u.teacherName)})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* ABA 3: HORÁRIO INDIVIDUAL POR PROFESSOR                           */}
        {/* ================================================================= */}
        {activeTab === 'professor' && (
          <div className="space-y-4">
            <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-black uppercase text-slate-500">Professor(a):</span>
                <select
                  value={selectedTeacherFilter}
                  onChange={e => setSelectedTeacherFilter(e.target.value)}
                  className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none"
                >
                  <option value="ALL">
                    Todos os Professores do {activeShift} ({teacherWeeklySchedules.length})
                  </option>
                  {teacherWeeklySchedules.map(t => (
                    <option key={t.teacherId} value={t.teacherId}>
                      {t.teacherName} ({t.totalLessons}h • {t.gaps} janelas)
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPrintMode('professores');
                  setTimeout(() => window.print(), 100);
                }}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black uppercase flex items-center gap-1.5"
              >
                <Printer size={14} /> Imprimir Horários dos Professores
              </button>
            </div>

            {teacherWeeklySchedules.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-16 text-center space-y-2">
                <Users size={40} className="mx-auto text-slate-300" />
                <p className="text-sm font-bold text-slate-500">
                  Nenhuma aula com professor atribuído no turno {activeShift} ainda.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('gerador')}
                  className="mt-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase"
                >
                  Abrir Gerador Automático
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {teacherWeeklySchedules
                  .filter(t => selectedTeacherFilter === 'ALL' || t.teacherId === selectedTeacherFilter)
                  .map(t => (
                    <div
                      key={t.teacherId}
                      className={`bg-white rounded-3xl border shadow-sm overflow-hidden ${
                        t.conflictCount > 0 ? 'border-rose-300' : 'border-slate-200/80'
                      }`}
                    >
                      <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-black text-slate-900 uppercase">{t.teacherName}</h4>
                          <span className="text-[10px] font-bold uppercase text-slate-400">
                            Turno {activeShift}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[10px] font-black">
                            {t.totalLessons} aulas/sem
                          </span>
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-black border ${
                              t.gaps === 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {t.gaps} janela(s)
                          </span>
                          {t.conflictCount > 0 && (
                            <span className="px-2.5 py-1 bg-rose-100 text-rose-700 border border-rose-300 rounded-lg text-[10px] font-black">
                              {t.conflictCount} choque(s)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-center">
                          <thead>
                            <tr className="bg-slate-900 text-white text-[9.5px] font-black uppercase">
                              <th className="p-2 w-16">Aula</th>
                              {CRONOS_WEEKDAYS.map(d => (
                                <th key={d.id} className="p-2">
                                  {d.short}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {[0, 1, 2, 3, 4].map(pIdx => (
                              <tr key={pIdx} className="divide-x divide-slate-100">
                                <td className="p-2 text-[10px] font-black text-slate-500 bg-slate-50/70">
                                  {pIdx + 1}ª
                                </td>
                                {CRONOS_WEEKDAYS.map(d => {
                                  const items = t.grid[`${d.id}::${pIdx}`] || [];
                                  const isClash = items.length > 1;
                                  const isBlocked = (teacherBlockedSlots[t.teacherId] || []).includes(
                                    makeTeacherBlockKey(d.id, pIdx)
                                  );

                                  return (
                                    <td
                                      key={d.id}
                                      className={`p-1.5 align-middle ${
                                        isClash
                                          ? 'bg-rose-100'
                                          : isBlocked && items.length === 0
                                            ? 'bg-slate-100/80'
                                            : ''
                                      }`}
                                    >
                                      {items.length > 0 ? (
                                        <div className="space-y-1">
                                          {items.map((it, i) => (
                                            <button
                                              key={i}
                                              type="button"
                                              onClick={() => {
                                                setSelectedClassId(it.classroomId);
                                                setActiveTab('turma');
                                              }}
                                              className={`w-full px-1.5 py-1 rounded-lg border text-center transition-all hover:brightness-95 ${
                                                isClash
                                                  ? 'bg-rose-600 text-white border-rose-700'
                                                  : getSubjectStyle(it.subject)
                                              }`}
                                            >
                                              <div className="text-[10px] font-black uppercase leading-tight">
                                                {it.classroomName.replace(/\s*ANO\s*/i, ' ')}
                                              </div>
                                              <div className="text-[8px] font-bold uppercase opacity-80 truncate">
                                                {it.subject}
                                              </div>
                                            </button>
                                          ))}
                                        </div>
                                      ) : (
                                        <span className="text-[9px] font-bold text-slate-300">
                                          {isBlocked ? 'Bloq.' : '—'}
                                        </span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* ABA 4: IMPRESSÃO A4 & MAPA GERAL DA COORDENAÇÃO                   */}
        {/* ================================================================= */}
        {activeTab === 'impressao' && (
          <div className="space-y-5">
            <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black uppercase text-slate-500">Modelo de Impressão:</span>
                {([
                  ['turmas', 'Horários por Turma'],
                  ['professores', 'Horários por Professor'],
                  ['mapa_geral', 'Mapa Geral (Coordenação)']
                ] as const).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPrintMode(mode)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase transition-all border ${
                      printMode === mode
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase flex items-center gap-1.5"
                >
                  <Download size={14} /> Exportar Excel
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black uppercase flex items-center gap-1.5 shadow-md"
                >
                  <Printer size={14} /> Imprimir / Salvar PDF (A4)
                </button>
              </div>
            </div>

            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm max-w-[210mm] mx-auto">
              {renderOfficialPrintArea()}
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* ÁREA EXCLUSIVA DE IMPRESSÃO A4                                    */}
      {/* ================================================================= */}
      <div className="hidden print:block">{renderOfficialPrintArea()}</div>

      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 10mm;
          }
          .cronos-print-root {
            color: #0f172a !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #root .cronos-print-root .cronos-bar {
            background-color: #f1f5f9 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .cronos-print-root table {
            width: 100% !important;
            border-collapse: collapse !important;
            margin-top: 0 !important;
          }
          .cronos-print-root th {
            font-size: 8.5px !important;
            padding: 4px 5px !important;
            border: 1px solid #94a3b8 !important;
            background-color: #f8fafc !important;
            color: #0f172a !important;
            font-weight: 800 !important;
          }
          .cronos-print-root td {
            font-size: 8.5px !important;
            padding: 4px 5px !important;
            border: 1px solid #cbd5e1 !important;
            color: #0f172a !important;
          }
          .cronos-block {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>
    </div>
  );
};

export default ClassScheduleManager;
