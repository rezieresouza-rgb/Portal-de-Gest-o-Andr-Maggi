import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Printer,
  Download,
  Upload,
  Save,
  RotateCcw,
  Users,
  Layers,
  Grid,
  Settings2,
  Paintbrush,
  Eraser,
  Eye,
  X,
  Search,
  AlertCircle,
  Loader2
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase } from '../supabaseClient';
import {
  ClassAssignmentPlan,
  AssignmentClassroom,
  AssignmentDiscipline,
  AssignmentPackage,
  AssignmentShift,
  TeacherBondType,
  PACKAGE_COLOR_PALETTE,
  getPackageColorMeta,
  makeAllocationKey,
  createDefaultAssignmentPlan
} from '../constants/atribuicao2027Seed';

interface SecretariatClassAssignmentProps {
  user?: any;
}

interface StaffOption {
  id: string;
  name: string;
  jobFunction: string;
  serverType: string;
  shift: string;
}

const LOCAL_STORAGE_PREFIX = 'portal_class_assignments_v1_';

const getDeterministicFallbackUuid = (year: number) =>
  `00000000-0000-4000-8000-${String(year).padStart(12, '0')}`;

const normalizeText = (s?: string) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const shortTeacherLabel = (name: string) => {
  const clean = (name || '').trim();
  if (!clean) return 'VAGA ABERTA';
  const parts = clean.split(/\s+/);
  if (parts.length <= 2) return clean;
  return `${parts[0]} ${parts[1][0]}.`;
};

const BOND_LABELS: Record<TeacherBondType, { label: string; color: string }> = {
  EFETIVO: { label: 'Efetivo', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CONTRATO: { label: 'Contrato / Seletivo', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  A_DEFINIR: { label: 'A Definir', color: 'bg-amber-50 text-amber-800 border-amber-200' }
};

const SecretariatClassAssignment: React.FC<SecretariatClassAssignmentProps> = ({ user }) => {
  const [activeYear, setActiveYear] = useState<number>(2027);
  const [subTab, setSubTab] = useState<'matriz' | 'pacotes' | 'professores' | 'estrutura'>('matriz');
  const [plan, setPlan] = useState<ClassAssignmentPlan>(() => createDefaultAssignmentPlan(2027));
  const [loading, setLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Lista de servidores/professores do RH (tabela staff)
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);

  // Interação da Matriz (Modo Pincel / Popover)
  const [brushPackageId, setBrushPackageId] = useState<string | null>(null);
  const [isEraserActive, setIsEraserActive] = useState<boolean>(false);
  const [matrixDisciplineFilter, setMatrixDisciplineFilter] = useState<string>('ALL');
  const [activeCellPicker, setActiveCellPicker] = useState<{ disciplineId: string; classroomId: string } | null>(null);

  // Busca na aba Professores e Pacotes
  const [teacherSearch, setTeacherSearch] = useState<string>('');
  const [packageDisciplineFilter, setPackageDisciplineFilter] = useState<string>('ALL');

  // Pré-visualização A4
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);

  // Formulários da aba Estrutura
  const [newClassGrade, setNewClassGrade] = useState<string>('6º ANO');
  const [newClassSection, setNewClassSection] = useState<string>('C');
  const [newClassShift, setNewClassShift] = useState<AssignmentShift>('MATUTINO');
  const [newDiscName, setNewDiscName] = useState<string>('');
  const [newDiscHours, setNewDiscHours] = useState<number>(2);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Carrega servidores do RH (tabela staff)
  useEffect(() => {
    const fetchStaff = async () => {
      try {
        const { data } = await supabase
          .from('staff')
          .select('id, name, job_function, server_type, shift, status, role')
          .order('name');

        if (data && data.length > 0) {
          const list: StaffOption[] = data
            .filter((s: any) => s.name && s.status !== 'INATIVO')
            .map((s: any) => ({
              id: s.id,
              name: String(s.name).trim(),
              jobFunction: String(s.job_function || s.role || '').trim(),
              serverType: String(s.server_type || '').trim(),
              shift: String(s.shift || '').trim()
            }));
          setStaffOptions(list);
        }
      } catch (err) {
        console.warn('Erro ao buscar servidores do RH:', err);
      }
    };
    fetchStaff();
  }, []);

  // Carrega plano do ano selecionado (Supabase primário -> civic_documents fallback -> localStorage -> seed 2027)
  useEffect(() => {
    let cancelled = false;
    const loadYearPlan = async () => {
      setLoading(true);
      setBrushPackageId(null);
      setIsEraserActive(false);
      setActiveCellPicker(null);

      let loaded: ClassAssignmentPlan | null = null;

      // 1. Tenta tabela dedicada school_class_assignments
      try {
        const { data, error } = await supabase
          .from('school_class_assignments')
          .select('plan_data')
          .eq('academic_year', activeYear)
          .maybeSingle();

        if (!error && data?.plan_data) {
          loaded = data.plan_data as ClassAssignmentPlan;
        }
      } catch (err) {
        console.warn('Tabela school_class_assignments indisponível, tentando fallback:', err);
      }

      // 2. Fallback em nuvem: civic_documents
      if (!loaded) {
        try {
          const fallbackId = getDeterministicFallbackUuid(activeYear);
          const { data, error } = await supabase
            .from('civic_documents')
            .select('content')
            .eq('id', fallbackId)
            .maybeSingle();

          if (!error && data?.content && typeof data.content === 'object') {
            loaded = data.content as ClassAssignmentPlan;
          }
        } catch (err) {
          console.warn('Fallback civic_documents indisponível:', err);
        }
      }

      // 3. Fallback localStorage
      if (!loaded) {
        try {
          const localRaw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${activeYear}`);
          if (localRaw) {
            loaded = JSON.parse(localRaw) as ClassAssignmentPlan;
          }
        } catch (err) {
          console.warn('Erro ao ler localStorage:', err);
        }
      }

      // 4. Seed inicial fiel à Prévia 2027
      if (!loaded) {
        loaded = createDefaultAssignmentPlan(activeYear);
      }

      if (!cancelled) {
        setPlan(loaded);
        setHasUnsavedChanges(false);
        setLoading(false);
      }
    };

    loadYearPlan();
    return () => {
      cancelled = true;
    };
  }, [activeYear]);

  // Helper para atualizar o plano localmente + backup imediato em localStorage
  const mutatePlan = (updater: (prev: ClassAssignmentPlan) => ClassAssignmentPlan) => {
    setPlan(prev => {
      const next = {
        ...updater(prev),
        updatedAt: new Date().toISOString(),
        updatedBy: user?.name || prev.updatedBy || 'Secretaria Escolar'
      };
      try {
        localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${activeYear}`, JSON.stringify(next));
      } catch (e) {
        console.warn('Erro ao gravar backup local:', e);
      }
      return next;
    });
    setHasUnsavedChanges(true);
    setSaveMessage(null);
  };

  // Salva o plano no Supabase (tabela dedicada + fallback civic_documents + localStorage)
  const handleSaveCloud = async () => {
    setIsSaving(true);
    setSaveMessage(null);
    const payload: ClassAssignmentPlan = {
      ...plan,
      year: activeYear,
      updatedAt: new Date().toISOString(),
      updatedBy: user?.name || 'Secretaria Escolar'
    };

    try {
      localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${activeYear}`, JSON.stringify(payload));

      let syncedCloud = false;

      // Tentativa 1: tabela dedicada school_class_assignments
      const { error: primaryErr } = await supabase
        .from('school_class_assignments')
        .upsert(
          [
            {
              academic_year: activeYear,
              plan_data: payload,
              updated_by: payload.updatedBy,
              updated_at: payload.updatedAt
            }
          ],
          { onConflict: 'academic_year' }
        );

      if (!primaryErr) {
        syncedCloud = true;
      }

      // Tentativa 2: sincronização de redundância em civic_documents
      const { error: fallbackErr } = await supabase.from('civic_documents').upsert(
        [
          {
            id: getDeterministicFallbackUuid(activeYear),
            template: 'class_assignment_plan',
            date: payload.updatedAt,
            timestamp: Date.now(),
            student_name: `ATRIBUICAO_${activeYear}`,
            student_class: 'SECRETARIA',
            content: payload
          }
        ],
        { onConflict: 'id' }
      );

      if (!fallbackErr) {
        syncedCloud = true;
      }

      setPlan(payload);
      setHasUnsavedChanges(false);
      setSaveMessage(
        syncedCloud
          ? 'Atribuição salva na nuvem com sucesso!'
          : 'Salvo localmente (execute o SQL school_class_assignments para sincronização dedicada).'
      );
      setTimeout(() => setSaveMessage(null), 4000);
    } catch (err) {
      console.error('Erro ao salvar atribuição:', err);
      setSaveMessage('Salvo localmente no navegador.');
    } finally {
      setIsSaving(false);
    }
  };

  // =========================================================================
  // CÁLCULOS DERIVADOS (100% EM TEMPO REAL)
  // =========================================================================
  const matutinoClasses = useMemo(
    () => plan.classrooms.filter(c => c.shift === 'MATUTINO'),
    [plan.classrooms]
  );
  const vespertinoClasses = useMemo(
    () => plan.classrooms.filter(c => c.shift === 'VESPERTINO'),
    [plan.classrooms]
  );

  const classroomMap = useMemo(
    () => new Map(plan.classrooms.map(c => [c.id, c])),
    [plan.classrooms]
  );
  const disciplineMap = useMemo(
    () => new Map(plan.disciplines.map(d => [d.id, d])),
    [plan.disciplines]
  );
  const packageMap = useMemo(
    () => new Map(plan.packages.map(p => [p.id, p])),
    [plan.packages]
  );

  // Horas e turmas efetivamente alocadas por pacote
  const packageStats = useMemo(() => {
    const map = new Map<
      string,
      {
        allocatedHours: number;
        classrooms: AssignmentClassroom[];
        matutinoHours: number;
        vespertinoHours: number;
      }
    >();

    plan.packages.forEach(p => {
      map.set(p.id, { allocatedHours: 0, classrooms: [], matutinoHours: 0, vespertinoHours: 0 });
    });

    (Object.entries(plan.allocations) as [string, string][]).forEach(([key, pkgId]) => {
      const [discId, classId] = key.split('::');
      const disc = disciplineMap.get(discId);
      const cls = classroomMap.get(classId);
      const pkg = packageMap.get(pkgId);
      if (!disc || !cls || !pkg || pkg.disciplineId !== discId) return;

      const st = map.get(pkgId);
      if (!st) return;
      st.allocatedHours += disc.weeklyHours;
      st.classrooms.push(cls);
      if (cls.shift === 'MATUTINO') st.matutinoHours += disc.weeklyHours;
      else st.vespertinoHours += disc.weeklyHours;
    });

    // Ordena turmas dentro de cada pacote (Matutino -> Vespertino, depois série/seção)
    map.forEach(st => {
      st.classrooms.sort((a, b) => {
        if (a.shift !== b.shift) return a.shift === 'MATUTINO' ? -1 : 1;
        return a.label.localeCompare(b.label, 'pt-BR', { numeric: true });
      });
    });

    return map;
  }, [plan.packages, plan.allocations, disciplineMap, classroomMap, packageMap]);

  // Totais por disciplina (horas totais, somatório das metas, residual previsto, alocado na matriz, turmas livres)
  const disciplineStats = useMemo(() => {
    return plan.disciplines.map(disc => {
      const matHours = matutinoClasses.length * disc.weeklyHours;
      const vespHours = vespertinoClasses.length * disc.weeklyHours;
      const totalHours = matHours + vespHours;

      const discPackages = plan.packages.filter(p => p.disciplineId === disc.id);
      const sumTargetHours = discPackages.reduce((acc, p) => acc + (Number(p.targetHours) || 0), 0);
      const plannedResidualHours = totalHours - sumTargetHours;

      const freeClassrooms: AssignmentClassroom[] = [];
      let allocatedHours = 0;

      plan.classrooms.forEach(cls => {
        const pkgId = plan.allocations[makeAllocationKey(disc.id, cls.id)];
        if (pkgId && packageMap.has(pkgId)) {
          allocatedHours += disc.weeklyHours;
        } else {
          freeClassrooms.push(cls);
        }
      });

      const unallocatedHours = totalHours - allocatedHours;

      return {
        discipline: disc,
        matHours,
        vespHours,
        totalHours,
        packages: discPackages,
        sumTargetHours,
        plannedResidualHours,
        allocatedHours,
        unallocatedHours,
        freeClassrooms
      };
    });
  }, [plan.disciplines, plan.packages, plan.classrooms, plan.allocations, matutinoClasses.length, vespertinoClasses.length, packageMap]);

  // KPIs Gerais da Escola
  const schoolSummary = useMemo(() => {
    const weeklyPerClass = plan.disciplines.reduce((acc, d) => acc + d.weeklyHours, 0);
    const totalMatHours = matutinoClasses.length * weeklyPerClass;
    const totalVespHours = vespertinoClasses.length * weeklyPerClass;
    const totalSchoolHours = totalMatHours + totalVespHours;

    const totalAllocatedHours = disciplineStats.reduce((acc, d) => acc + d.allocatedHours, 0);
    const totalPlannedResiduals = disciplineStats.reduce((acc, d) => acc + Math.max(0, d.plannedResidualHours), 0);
    const openPackagesCount = plan.packages.filter(p => !p.teacherName.trim()).length;
    const filledPackagesCount = plan.packages.length - openPackagesCount;

    const uniqueTeachers = new Set<string>();
    plan.packages.forEach(p => {
      if (p.teacherName.trim()) uniqueTeachers.add(normalizeText(p.teacherName));
    });

    const pctAllocated = totalSchoolHours > 0 ? Math.round((totalAllocatedHours / totalSchoolHours) * 100) : 0;

    return {
      weeklyPerClass,
      totalMatHours,
      totalVespHours,
      totalSchoolHours,
      totalAllocatedHours,
      totalUnallocatedHours: totalSchoolHours - totalAllocatedHours,
      totalPlannedResiduals,
      openPackagesCount,
      filledPackagesCount,
      uniqueTeachersCount: uniqueTeachers.size,
      pctAllocated
    };
  }, [plan.disciplines, plan.packages, matutinoClasses.length, vespertinoClasses.length, disciplineStats]);

  // Consolidação por Professor (Visão por Professor)
  const teacherConsolidation = useMemo(() => {
    const byTeacher = new Map<
      string,
      {
        key: string;
        displayName: string;
        bondTypes: Set<TeacherBondType>;
        packages: AssignmentPackage[];
        disciplines: Set<string>;
        targetHoursTotal: number;
        allocatedHoursTotal: number;
        matutinoHours: number;
        vespertinoHours: number;
        classrooms: Array<{ disciplineName: string; classroom: AssignmentClassroom; hours: number }>;
      }
    >();

    plan.packages.forEach(pkg => {
      const name = pkg.teacherName.trim();
      if (!name) return;
      const key = normalizeText(name);
      if (!byTeacher.has(key)) {
        byTeacher.set(key, {
          key,
          displayName: name,
          bondTypes: new Set(),
          packages: [],
          disciplines: new Set(),
          targetHoursTotal: 0,
          allocatedHoursTotal: 0,
          matutinoHours: 0,
          vespertinoHours: 0,
          classrooms: []
        });
      }
      const entry = byTeacher.get(key)!;
      const disc = disciplineMap.get(pkg.disciplineId);
      const st = packageStats.get(pkg.id);

      entry.bondTypes.add(pkg.bondType);
      entry.packages.push(pkg);
      if (disc) entry.disciplines.add(disc.name);
      entry.targetHoursTotal += Number(pkg.targetHours) || 0;

      if (st && disc) {
        entry.allocatedHoursTotal += st.allocatedHours;
        entry.matutinoHours += st.matutinoHours;
        entry.vespertinoHours += st.vespertinoHours;
        st.classrooms.forEach(cls => {
          entry.classrooms.push({
            disciplineName: disc.name,
            classroom: cls,
            hours: disc.weeklyHours
          });
        });
      }
    });

    return Array.from(byTeacher.values()).sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'pt-BR')
    );
  }, [plan.packages, disciplineMap, packageStats]);

  const openPackagesList = useMemo(
    () => plan.packages.filter(p => !p.teacherName.trim()),
    [plan.packages]
  );

  // =========================================================================
  // AÇÕES DE ALOCAÇÃO NA MATRIZ E GESTÃO DE PACOTES
  // =========================================================================
  const setCellAllocation = (disciplineId: string, classroomId: string, packageId: string | null) => {
    const key = makeAllocationKey(disciplineId, classroomId);
    mutatePlan(prev => {
      const nextAlloc = { ...prev.allocations };
      if (!packageId) {
        delete nextAlloc[key];
      } else {
        nextAlloc[key] = packageId;
      }
      return { ...prev, allocations: nextAlloc };
    });
  };

  const handleMatrixCellClick = (disciplineId: string, classroomId: string) => {
    const key = makeAllocationKey(disciplineId, classroomId);
    const currentPkgId = plan.allocations[key];

    if (isEraserActive) {
      if (currentPkgId) setCellAllocation(disciplineId, classroomId, null);
      return;
    }

    if (brushPackageId) {
      const brushPkg = packageMap.get(brushPackageId);
      if (brushPkg && brushPkg.disciplineId === disciplineId) {
        // Toggle: se já pertence ao pacote ativo, limpa; senão atribui
        setCellAllocation(disciplineId, classroomId, currentPkgId === brushPackageId ? null : brushPackageId);
        return;
      }
    }

    // Abre seletor rápido inline na célula
    setActiveCellPicker(prev =>
      prev && prev.disciplineId === disciplineId && prev.classroomId === classroomId
        ? null
        : { disciplineId, classroomId }
    );
  };

  const handleQuickAssignScopeToPackage = (pkg: AssignmentPackage, scope: 'ALL' | 'MATUTINO' | 'VESPERTINO' | 'CLEAR') => {
    mutatePlan(prev => {
      const nextAlloc = { ...prev.allocations };

      if (scope === 'CLEAR') {
        Object.keys(nextAlloc).forEach(k => {
          if (nextAlloc[k] === pkg.id) delete nextAlloc[k];
        });
        return { ...prev, allocations: nextAlloc };
      }

      const targets = prev.classrooms.filter(c => scope === 'ALL' || c.shift === scope);
      targets.forEach(cls => {
        nextAlloc[makeAllocationKey(pkg.disciplineId, cls.id)] = pkg.id;
      });
      return { ...prev, allocations: nextAlloc };
    });
  };

  const handleAddPackage = (disciplineId: string) => {
    const existing = plan.packages.filter(p => p.disciplineId === disciplineId);
    const nextNum = existing.length + 1;
    const discStat = disciplineStats.find(d => d.discipline.id === disciplineId);
    const suggestedHours =
      discStat && discStat.plannedResidualHours > 0 ? discStat.plannedResidualHours : 24;
    const colorIdx = (plan.packages.length + nextNum) % PACKAGE_COLOR_PALETTE.length;

    const newPkg: AssignmentPackage = {
      id: `pkg_${disciplineId}_${Date.now()}`,
      disciplineId,
      name: `Pacote ${nextNum}`,
      targetHours: suggestedHours,
      teacherName: '',
      bondType: 'A_DEFINIR',
      color: PACKAGE_COLOR_PALETTE[colorIdx].id
    };

    mutatePlan(prev => ({
      ...prev,
      packages: [...prev.packages, newPkg]
    }));
  };

  const handleUpdatePackage = (pkgId: string, patch: Partial<AssignmentPackage>) => {
    mutatePlan(prev => ({
      ...prev,
      packages: prev.packages.map(p => (p.id === pkgId ? { ...p, ...patch } : p))
    }));
  };

  const handleDeletePackage = (pkg: AssignmentPackage) => {
    const discName = disciplineMap.get(pkg.disciplineId)?.name || '';
    if (!window.confirm(`Remover "${discName} — ${pkg.name}" e liberar suas turmas atribuídas?`)) return;

    if (brushPackageId === pkg.id) setBrushPackageId(null);

    mutatePlan(prev => {
      const nextAlloc: Record<string, string> = {};
      Object.entries(prev.allocations).forEach(([k, v]) => {
        if (v !== pkg.id) nextAlloc[k] = v;
      });
      return {
        ...prev,
        packages: prev.packages.filter(p => p.id !== pkg.id),
        allocations: nextAlloc
      };
    });
  };

  // =========================================================================
  // ESTRUTURA (TURMAS, DISCIPLINAS, RESTAURAR E IMPORTAR EXCEL)
  // =========================================================================
  const handleAddClassroom = (e: React.FormEvent) => {
    e.preventDefault();
    const sec = newClassSection.trim().toUpperCase();
    if (!sec) return;
    const shortGrade = newClassGrade.replace(/\s*ANO/i, '').trim();
    const label = `${shortGrade} ${sec}`;

    const exists = plan.classrooms.some(
      c => c.shift === newClassShift && normalizeText(c.label) === normalizeText(label)
    );
    if (exists) {
      alert(`A turma ${label} (${newClassShift}) já existe neste quadro.`);
      return;
    }

    const newCls: AssignmentClassroom = {
      id: `${newClassShift.toLowerCase().slice(0, 4)}_${Date.now()}`,
      grade: newClassGrade,
      section: sec,
      label,
      shift: newClassShift
    };

    mutatePlan(prev => ({
      ...prev,
      classrooms: [...prev.classrooms, newCls].sort((a, b) => {
        if (a.shift !== b.shift) return a.shift === 'MATUTINO' ? -1 : 1;
        return a.label.localeCompare(b.label, 'pt-BR', { numeric: true });
      })
    }));
    setNewClassSection('');
  };

  const handleRemoveClassroom = (cls: AssignmentClassroom) => {
    if (!window.confirm(`Remover a turma ${cls.label} (${cls.shift}) do quadro?`)) return;
    mutatePlan(prev => {
      const nextAlloc: Record<string, string> = {};
      Object.entries(prev.allocations).forEach(([k, v]) => {
        if (!k.endsWith(`::${cls.id}`)) nextAlloc[k] = v;
      });
      return {
        ...prev,
        classrooms: prev.classrooms.filter(c => c.id !== cls.id),
        allocations: nextAlloc
      };
    });
  };

  const handleAddDiscipline = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newDiscName.trim();
    if (!name || newDiscHours <= 0) return;

    const id = `disc_${normalizeText(name).replace(/[^a-z0-9]+/g, '_')}_${Date.now()}`;
    const newDisc: AssignmentDiscipline = {
      id,
      name,
      weeklyHours: Number(newDiscHours)
    };

    mutatePlan(prev => ({
      ...prev,
      disciplines: [...prev.disciplines, newDisc]
    }));
    setNewDiscName('');
    setNewDiscHours(2);
  };

  const handleUpdateDisciplineHours = (discId: string, hours: number) => {
    const safeHours = Math.max(1, Math.min(20, Math.floor(hours) || 1));
    mutatePlan(prev => ({
      ...prev,
      disciplines: prev.disciplines.map(d => (d.id === discId ? { ...d, weeklyHours: safeHours } : d))
    }));
  };

  const handleRemoveDiscipline = (disc: AssignmentDiscipline) => {
    if (!window.confirm(`Remover a disciplina "${disc.name}" e todos os seus pacotes?`)) return;
    mutatePlan(prev => {
      const nextAlloc: Record<string, string> = {};
      Object.entries(prev.allocations).forEach(([k, v]) => {
        if (!k.startsWith(`${disc.id}::`)) nextAlloc[k] = v;
      });
      return {
        ...prev,
        disciplines: prev.disciplines.filter(d => d.id !== disc.id),
        packages: prev.packages.filter(p => p.disciplineId !== disc.id),
        allocations: nextAlloc
      };
    });
  };

  const handleRestoreDefault2027 = () => {
    if (
      !window.confirm(
        `Restaurar o modelo original da Prévia Atribuição ${activeYear} (16 turmas, 8 disciplinas, 14 pacotes)? Alterações não salvas serão substituídas.`
      )
    ) {
      return;
    }
    const seed = createDefaultAssignmentPlan(activeYear);
    setPlan(seed);
    localStorage.setItem(`${LOCAL_STORAGE_PREFIX}${activeYear}`, JSON.stringify(seed));
    setHasUnsavedChanges(true);
    setBrushPackageId(null);
    setIsEraserActive(false);
  };

  // Importação direta de arquivo .xlsx no modelo Prévia Atribuição SEDUC-MT
  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<any[]>(firstSheet, { header: 1, defval: null });

      const parsedClassrooms: AssignmentClassroom[] = [];
      const parsedDisciplinesMap = new Map<string, AssignmentDiscipline>();
      const parsedPackages: AssignmentPackage[] = [];

      let currentShift: AssignmentShift | null = null;
      let readingPackages = false;

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i] || [];
        const c0 = String(row[0] || '').trim();
        const c0Upper = normalizeText(c0);

        if (c0Upper === 'matutino') {
          currentShift = 'MATUTINO';
          readingPackages = false;
          continue;
        }
        if (c0Upper === 'vespertino') {
          currentShift = 'VESPERTINO';
          readingPackages = false;
          continue;
        }
        if (c0Upper.includes('pacotes de aulas')) {
          readingPackages = true;
          currentShift = null;
          continue;
        }

        // Cabeçalho de turmas ("Disciplinas | CARGA HORÁRIA | 6º ANO | ...")
        if (currentShift && c0Upper.includes('disciplin')) {
          const sectionRow = rows[i + 1] || [];
          for (let col = 2; col < row.length; col++) {
            const gradeText = String(row[col] || '').trim();
            if (!gradeText || normalizeText(gradeText) === 'total') continue;
            const secText = String(sectionRow[col] || '').trim() || String(col - 1);
            const shortGrade = gradeText.replace(/\s*ANO/i, '').trim();
            const label = `${shortGrade} ${secText}`;
            parsedClassrooms.push({
              id: `${currentShift.toLowerCase().slice(0, 4)}_${normalizeText(label).replace(/[^a-z0-9]+/g, '')}_${col}`,
              grade: gradeText,
              section: secText,
              label,
              shift: currentShift
            });
          }
          i++; // pula a linha das letras A/B/D/E
          continue;
        }

        // Linhas de disciplinas dentro de MATUTINO / VESPERTINO
        if (currentShift && c0 && row[1] !== null && !isNaN(Number(row[1]))) {
          const hrs = Number(row[1]);
          const discKey = normalizeText(c0);
          if (hrs > 0 && !parsedDisciplinesMap.has(discKey)) {
            parsedDisciplinesMap.set(discKey, {
              id: `disc_${discKey.replace(/[^a-z0-9]+/g, '_')}`,
              name: c0,
              weeklyHours: hrs
            });
          }
          continue;
        }

        // Linhas de Pacotes de Aulas
        if (readingPackages && c0) {
          if (c0Upper.includes('residu')) continue; // Residuais são calculados automaticamente
          const parts = c0.split(/\s*-\s*/);
          const discLabel = (parts[0] || '').trim();
          const pkgName = (parts.slice(1).join(' - ') || 'Pacote 1').trim();
          const disc = parsedDisciplinesMap.get(normalizeText(discLabel));
          const hoursStr = String(row[2] || '').replace(/[^\d]/g, '');
          const targetHours = Number(hoursStr) || 24;
          const teacherName = String(row[3] || '').trim();

          if (disc) {
            const colorIdx = parsedPackages.length % PACKAGE_COLOR_PALETTE.length;
            parsedPackages.push({
              id: `pkg_imp_${parsedPackages.length + 1}_${Date.now()}`,
              disciplineId: disc.id,
              name: pkgName,
              targetHours,
              teacherName,
              bondType: teacherName ? 'EFETIVO' : 'A_DEFINIR',
              color: PACKAGE_COLOR_PALETTE[colorIdx].id
            });
          }
        }
      }

      if (parsedClassrooms.length === 0 || parsedDisciplinesMap.size === 0) {
        alert('Não foi possível identificar o quadro MATUTINO/VESPERTINO e disciplinas nesta planilha.');
        return;
      }

      const disciplinesArr = Array.from(parsedDisciplinesMap.values());
      mutatePlan(prev => ({
        ...prev,
        title: `QUADRO DE AULAS ${activeYear}`,
        classrooms: parsedClassrooms,
        disciplines: disciplinesArr,
        packages: parsedPackages.length > 0 ? parsedPackages : prev.packages,
        allocations: {}
      }));

      alert(
        `Planilha importada com sucesso!\n• ${parsedClassrooms.length} turmas\n• ${disciplinesArr.length} disciplinas\n• ${parsedPackages.length} pacotes de aulas`
      );
    } catch (err) {
      console.error('Erro ao importar Excel:', err);
      alert('Erro ao ler a planilha Excel. Verifique se o arquivo é um .xlsx válido.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // =========================================================================
  // EXPORTAÇÃO EXCEL (.xlsx) COM 3 ABAS
  // =========================================================================
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    // Aba 1: Quadro de Aulas (Matutino + Vespertino)
    const quadroAoA: any[][] = [
      [plan.schoolName],
      [plan.title],
      [],
      ['MATUTINO'],
      ['Disciplinas', 'CARGA HORÁRIA', ...matutinoClasses.map(c => c.label), 'TOTAL']
    ];

    plan.disciplines.forEach(d => {
      const cells = matutinoClasses.map(cls => {
        const pkgId = plan.allocations[makeAllocationKey(d.id, cls.id)];
        const pkg = pkgId ? packageMap.get(pkgId) : null;
        return pkg ? (pkg.teacherName.trim() || `${pkg.name} (Vaga)`) : '';
      });
      quadroAoA.push([d.name, d.weeklyHours, ...cells, matutinoClasses.length * d.weeklyHours]);
    });
    quadroAoA.push(['TOTAL MATUTINO', schoolSummary.weeklyPerClass, ...matutinoClasses.map(() => schoolSummary.weeklyPerClass), schoolSummary.totalMatHours]);

    quadroAoA.push([]);
    quadroAoA.push(['VESPERTINO']);
    quadroAoA.push(['Disciplinas', 'CARGA HORÁRIA', ...vespertinoClasses.map(c => c.label), 'TOTAL']);

    plan.disciplines.forEach(d => {
      const cells = vespertinoClasses.map(cls => {
        const pkgId = plan.allocations[makeAllocationKey(d.id, cls.id)];
        const pkg = pkgId ? packageMap.get(pkgId) : null;
        return pkg ? (pkg.teacherName.trim() || `${pkg.name} (Vaga)`) : '';
      });
      quadroAoA.push([d.name, d.weeklyHours, ...cells, vespertinoClasses.length * d.weeklyHours]);
    });
    quadroAoA.push(['TOTAL VESPERTINO', schoolSummary.weeklyPerClass, ...vespertinoClasses.map(() => schoolSummary.weeklyPerClass), schoolSummary.totalVespHours]);

    const wsQuadro = XLSX.utils.aoa_to_sheet(quadroAoA);
    XLSX.utils.book_append_sheet(wb, wsQuadro, 'Quadro de Aulas');

    // Aba 2: Pacotes e Turmas
    const pacotesRows: Record<string, any>[] = [];
    disciplineStats.forEach(ds => {
      ds.packages.forEach(pkg => {
        const st = packageStats.get(pkg.id);
        const matList = (st?.classrooms || []).filter(c => c.shift === 'MATUTINO').map(c => c.label);
        const vespList = (st?.classrooms || []).filter(c => c.shift === 'VESPERTINO').map(c => c.label);
        const turmasTxt = [
          matList.length ? `Mat: ${matList.join(', ')}` : '',
          vespList.length ? `Vesp: ${vespList.join(', ')}` : ''
        ]
          .filter(Boolean)
          .join(' | ');

        pacotesRows.push({
          Disciplina: ds.discipline.name,
          Pacote: pkg.name,
          Meta_Horas: `${pkg.targetHours}h`,
          Alocado_Horas: `${st?.allocatedHours || 0}h`,
          Professor: pkg.teacherName.trim() || 'VAGA ABERTA',
          Vinculo: BOND_LABELS[pkg.bondType]?.label || pkg.bondType,
          Turmas_Atribuidas: turmasTxt || 'Nenhuma turma alocada'
        });
      });

      if (ds.plannedResidualHours > 0 || ds.unallocatedHours > 0) {
        pacotesRows.push({
          Disciplina: ds.discipline.name,
          Pacote: 'Residuais / Livres',
          Meta_Horas: `${Math.max(0, ds.plannedResidualHours)}h`,
          Alocado_Horas: `${ds.unallocatedHours}h livres`,
          Professor: 'SEM ATRIBUIÇÃO',
          Vinculo: 'Residual',
          Turmas_Atribuidas: ds.freeClassrooms.map(c => `${c.label} (${c.shift.slice(0, 3)})`).join(', ') || 'Todas alocadas'
        });
      }
    });
    const wsPacotes = XLSX.utils.json_to_sheet(pacotesRows);
    XLSX.utils.book_append_sheet(wb, wsPacotes, 'Pacotes e Turmas');

    // Aba 3: Resumo por Professor
    const profRows = teacherConsolidation.map(t => ({
      Professor: t.displayName,
      Vinculo: (Array.from(t.bondTypes) as TeacherBondType[]).map(b => BOND_LABELS[b]?.label || b).join(' / '),
      Disciplinas: (Array.from(t.disciplines) as string[]).join(', '),
      Meta_Pacotes_h: t.targetHoursTotal,
      Matutino_h: t.matutinoHours,
      Vespertino_h: t.vespertinoHours,
      Total_Alocado_h: t.allocatedHoursTotal,
      Turmas: t.classrooms.map(c => `${c.classroom.label} (${c.disciplineName})`).join(' | ')
    }));
    const wsProf = XLSX.utils.json_to_sheet(profRows);
    XLSX.utils.book_append_sheet(wb, wsProf, 'Resumo por Professor');

    XLSX.writeFile(wb, `Atribuicao_Aulas_${activeYear}_EE_Andre_Maggi.xlsx`);
  };

  // =========================================================================
  // RENDERIZADOR DA MATRIZ INTERATIVA POR TURNO
  // =========================================================================
  const renderInteractiveMatrix = (shift: AssignmentShift, classes: AssignmentClassroom[]) => {
    const visibleDisciplines =
      matrixDisciplineFilter === 'ALL'
        ? plan.disciplines
        : plan.disciplines.filter(d => d.id === matrixDisciplineFilter);

    const activeBrushPkg = brushPackageId ? packageMap.get(brushPackageId) : null;

    return (
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div
          className={`px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 ${
            shift === 'MATUTINO' ? 'bg-amber-50/70' : 'bg-indigo-50/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className={`px-3 py-1 rounded-xl text-xs font-black uppercase tracking-widest ${
                shift === 'MATUTINO'
                  ? 'bg-amber-500 text-white'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              {shift}
            </span>
            <span className="text-xs font-bold text-slate-600">
              {classes.length} turmas • {classes.length * schoolSummary.weeklyPerClass} aulas/semana
            </span>
          </div>
          <span className="text-[11px] font-bold text-slate-500">
            {isEraserActive
              ? 'Modo Borracha ativo: clique nas células para limpar'
              : activeBrushPkg
                ? `Modo Pincel: clique nas turmas de ${disciplineMap.get(activeBrushPkg.disciplineId)?.name} para atribuir a ${activeBrushPkg.teacherName || activeBrushPkg.name}`
                : 'Clique em qualquer célula para atribuir um pacote/professor'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                <th className="py-3 pl-5 pr-3 w-44">Disciplina</th>
                <th className="py-3 px-2 text-center w-16">C.H.</th>
                {classes.map(cls => (
                  <th key={cls.id} className="py-2.5 px-1.5 text-center">
                    <div className="text-[9px] font-bold text-slate-400 leading-none">{cls.grade}</div>
                    <div className="text-xs font-black text-slate-800 mt-0.5">{cls.section}</div>
                  </th>
                ))}
                <th className="py-3 pl-2 pr-5 text-center w-20">Total</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {visibleDisciplines.map(disc => {
                const discPackages = plan.packages.filter(p => p.disciplineId === disc.id);
                const isBrushMatch = activeBrushPkg?.disciplineId === disc.id;
                const shiftTotal = classes.length * disc.weeklyHours;
                let shiftAllocated = 0;

                return (
                  <tr
                    key={disc.id}
                    className={`transition-colors ${
                      isBrushMatch ? 'bg-amber-50/30' : 'hover:bg-slate-50/60'
                    }`}
                  >
                    <td className="py-2.5 pl-5 pr-3">
                      <div className="font-black text-xs text-slate-900">{disc.name}</div>
                      <div className="text-[10px] font-semibold text-slate-400">
                        {discPackages.length} pacote(s)
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      <span className="inline-block px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-black text-xs">
                        {disc.weeklyHours}h
                      </span>
                    </td>

                    {classes.map(cls => {
                      const key = makeAllocationKey(disc.id, cls.id);
                      const pkgId = plan.allocations[key];
                      const pkg = pkgId ? packageMap.get(pkgId) : null;
                      const colorMeta = pkg ? getPackageColorMeta(pkg.color) : null;
                      if (pkg) shiftAllocated += disc.weeklyHours;

                      const isPickerOpen =
                        activeCellPicker?.disciplineId === disc.id &&
                        activeCellPicker?.classroomId === cls.id;

                      return (
                        <td key={cls.id} className="p-1.5 text-center relative">
                          <button
                            type="button"
                            onClick={() => handleMatrixCellClick(disc.id, cls.id)}
                            className={`w-full min-h-[42px] px-1.5 py-1 rounded-xl border text-[10px] font-black leading-tight transition-all flex flex-col items-center justify-center ${
                              pkg && colorMeta
                                ? `${colorMeta.bg} ${colorMeta.border} ${colorMeta.text} hover:brightness-95 shadow-2xs`
                                : isBrushMatch
                                  ? 'bg-white border-dashed border-amber-400 text-amber-500 hover:bg-amber-50'
                                  : 'bg-slate-50/80 border-dashed border-slate-200 text-slate-300 hover:border-indigo-300 hover:text-indigo-500 hover:bg-indigo-50/40'
                            }`}
                            title={
                              pkg
                                ? `${disc.name} • ${cls.label} (${shift})\n${pkg.name}: ${pkg.teacherName || 'Vaga Aberta'} (${disc.weeklyHours}h)`
                                : `Clique para atribuir ${disc.name} — ${cls.label} (${disc.weeklyHours}h)`
                            }
                          >
                            {pkg ? (
                              <>
                                <span className="truncate max-w-[82px] uppercase">
                                  {shortTeacherLabel(pkg.teacherName)}
                                </span>
                                <span className="text-[8px] font-bold opacity-75">
                                  {pkg.name}
                                </span>
                              </>
                            ) : (
                              <span className="text-[9px] font-bold">+ {disc.weeklyHours}h</span>
                            )}
                          </button>

                          {/* Seletor rápido popover quando clicado sem modo pincel */}
                          {isPickerOpen && (
                            <div className="absolute z-30 left-1/2 -translate-x-1/2 top-full mt-1 w-56 bg-white rounded-2xl shadow-xl border border-slate-200 p-2 text-left space-y-1">
                              <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100">
                                <span className="text-[9px] font-black uppercase text-slate-500">
                                  {disc.name} • {cls.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setActiveCellPicker(null);
                                  }}
                                  className="text-slate-400 hover:text-slate-700"
                                >
                                  <X size={12} />
                                </button>
                              </div>

                              {discPackages.map(optPkg => {
                                const cm = getPackageColorMeta(optPkg.color);
                                const st = packageStats.get(optPkg.id);
                                const isSelected = pkgId === optPkg.id;
                                return (
                                  <button
                                    key={optPkg.id}
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation();
                                      setCellAllocation(disc.id, cls.id, optPkg.id);
                                      setActiveCellPicker(null);
                                    }}
                                    className={`w-full px-2.5 py-1.5 rounded-xl text-left text-[11px] font-bold flex items-center justify-between gap-2 transition-colors ${
                                      isSelected ? 'bg-indigo-50 text-indigo-900' : 'hover:bg-slate-50 text-slate-700'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 truncate">
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: cm.swatch }}
                                      />
                                      <span className="truncate">
                                        {optPkg.teacherName.trim() || `${optPkg.name} (Vaga)`}
                                      </span>
                                    </span>
                                    <span className="text-[9px] font-black text-slate-400 shrink-0">
                                      {st?.allocatedHours || 0}/{optPkg.targetHours}h
                                    </span>
                                  </button>
                                );
                              })}

                              {pkgId && (
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation();
                                    setCellAllocation(disc.id, cls.id, null);
                                    setActiveCellPicker(null);
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-xl text-left text-[10px] font-black uppercase text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 border-t border-slate-100 mt-1 pt-1.5"
                                >
                                  <Eraser size={11} /> Remover Atribuição
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}

                    <td className="py-2.5 pl-2 pr-5 text-center">
                      <div className="font-black text-xs text-slate-900">{shiftTotal}h</div>
                      <div
                        className={`text-[9px] font-bold ${
                          shiftAllocated === shiftTotal ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                      >
                        {shiftAllocated}/{shiftTotal}h
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            <tfoot>
              <tr className="bg-slate-50 border-t-2 border-slate-200 text-xs font-black text-slate-800">
                <td className="py-3 pl-5 pr-3 uppercase text-[10px] tracking-wider">Total por Turma</td>
                <td className="py-3 px-2 text-center">{schoolSummary.weeklyPerClass}h</td>
                {classes.map(cls => {
                  let clsAlloc = 0;
                  plan.disciplines.forEach(d => {
                    const pid = plan.allocations[makeAllocationKey(d.id, cls.id)];
                    if (pid && packageMap.has(pid)) clsAlloc += d.weeklyHours;
                  });
                  return (
                    <td key={cls.id} className="py-2.5 px-1.5 text-center">
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-lg ${
                          clsAlloc === schoolSummary.weeklyPerClass
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200/70 text-slate-600'
                        }`}
                      >
                        {clsAlloc}/{schoolSummary.weeklyPerClass}h
                      </span>
                    </td>
                  );
                })}
                <td className="py-3 pl-2 pr-5 text-center text-indigo-700">
                  {classes.length * schoolSummary.weeklyPerClass}h
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    );
  };

  // =========================================================================
  // DOCUMENTO OFICIAL A4 PARA PRÉ-VISUALIZAÇÃO E IMPRESSÃO SEDUC-MT
  // =========================================================================
  const renderOfficialPrintDocument = () => {
    const renderPrintMatrix = (shift: AssignmentShift, classes: AssignmentClassroom[]) => (
      <div className="atribuicao-block mb-4">
        <div className="atribuicao-shift-bar bg-slate-100 border border-slate-400 border-b-0 px-3 py-1 font-black text-[11px] uppercase tracking-widest text-slate-900 flex justify-between">
          <span>{shift}</span>
          <span>
            {classes.length} turmas • {classes.length * schoolSummary.weeklyPerClass} aulas/semana
          </span>
        </div>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-slate-50 text-[9px] font-black uppercase text-slate-800">
              <th className="border border-slate-400 px-2 py-1 w-32">Disciplinas</th>
              <th className="border border-slate-400 px-1 py-1 text-center w-10">C.H.</th>
              {classes.map(c => (
                <th key={c.id} className="border border-slate-400 px-1 py-1 text-center">
                  {c.label}
                </th>
              ))}
              <th className="border border-slate-400 px-1.5 py-1 text-center w-12">TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {plan.disciplines.map(d => (
              <tr key={d.id} className="text-[9.5px]">
                <td className="border border-slate-300 px-2 py-1 font-bold">{d.name}</td>
                <td className="border border-slate-300 px-1 py-1 text-center font-bold">{d.weeklyHours}</td>
                {classes.map(c => {
                  const pkgId = plan.allocations[makeAllocationKey(d.id, c.id)];
                  const pkg = pkgId ? packageMap.get(pkgId) : null;
                  const cm = pkg ? getPackageColorMeta(pkg.color) : null;
                  return (
                    <td
                      key={c.id}
                      className={`border border-slate-300 px-1 py-1 text-center font-bold uppercase text-[8.5px] ${
                        cm ? 'atribuicao-colored-cell' : ''
                      }`}
                      style={
                        cm
                          ? ({ backgroundColor: cm.printBg, '--cell-bg': cm.printBg } as React.CSSProperties)
                          : undefined
                      }
                    >
                      {pkg ? shortTeacherLabel(pkg.teacherName) : ''}
                    </td>
                  );
                })}
                <td className="border border-slate-300 px-1.5 py-1 text-center font-black">
                  {classes.length * d.weeklyHours}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

    return (
      <div className="atribuicao-print-root bg-white text-slate-900 font-sans">
        {/* Cabeçalho SEDUC-MT / Escola Cívico-Militar */}
        <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2.5 mb-3 gap-3">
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
            <h1 className="text-xs sm:text-sm font-black uppercase text-slate-950">{plan.schoolName}</h1>
            <h2 className="text-xs font-black uppercase tracking-wider text-indigo-900">
              {plan.title} — Atribuição de Aulas e Pacotes
            </h2>
          </div>
          <img
            src="/logo-escola-oficial.png"
            alt="Logo Escola"
            className="h-14 w-auto object-contain shrink-0"
            onError={e => (e.currentTarget.src = '/logo-escola.png')}
          />
        </div>

        {/* Resumo Compacto */}
        <div className="flex flex-wrap justify-between gap-2 bg-slate-50 border border-slate-300 rounded px-3 py-1.5 mb-3 text-[9.5px] font-bold uppercase text-slate-700">
          <span>
            Turmas: <strong>{plan.classrooms.length}</strong> ({matutinoClasses.length} Mat / {vespertinoClasses.length} Vesp)
          </span>
          <span>
            Carga Total: <strong>{schoolSummary.totalSchoolHours}h</strong> • Alocadas: <strong>{schoolSummary.totalAllocatedHours}h ({schoolSummary.pctAllocated}%)</strong>
          </span>
          <span>
            Residuais Previstos: <strong>{schoolSummary.totalPlannedResiduals}h</strong> • Emissão: {new Date().toLocaleDateString('pt-BR')}
          </span>
        </div>

        {/* Matrizes MATUTINO e VESPERTINO */}
        {renderPrintMatrix('MATUTINO', matutinoClasses)}
        {renderPrintMatrix('VESPERTINO', vespertinoClasses)}

        {/* Tabela de PACOTES DE AULAS */}
        <div className="atribuicao-block mt-4">
          <div className="atribuicao-shift-bar bg-slate-100 border border-slate-400 border-b-0 px-3 py-1 font-black text-[11px] uppercase tracking-widest text-slate-900">
            Pacotes de Aulas, Professores e Turmas Atribuídas
          </div>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-slate-50 text-[9px] font-black uppercase text-slate-800">
                <th className="border border-slate-400 px-2 py-1 w-44">Disciplina / Pacote</th>
                <th className="border border-slate-400 px-1.5 py-1 text-center w-14">Meta</th>
                <th className="border border-slate-400 px-1.5 py-1 text-center w-16">Alocado</th>
                <th className="border border-slate-400 px-2 py-1 w-40">Professor(a)</th>
                <th className="border border-slate-400 px-2 py-1">Turmas Atribuídas</th>
              </tr>
            </thead>
            <tbody>
              {disciplineStats.map(ds => (
                <React.Fragment key={ds.discipline.id}>
                  {ds.packages.map(pkg => {
                    const st = packageStats.get(pkg.id);
                    const cm = getPackageColorMeta(pkg.color);
                    const matNames = (st?.classrooms || []).filter(c => c.shift === 'MATUTINO').map(c => c.label);
                    const vespNames = (st?.classrooms || []).filter(c => c.shift === 'VESPERTINO').map(c => c.label);
                    const turmasText = [
                      matNames.length ? `Mat: ${matNames.join(', ')}` : '',
                      vespNames.length ? `Vesp: ${vespNames.join(', ')}` : ''
                    ]
                      .filter(Boolean)
                      .join(' • ');

                    return (
                      <tr key={pkg.id} className="text-[9.5px]">
                        <td
                          className="border border-slate-300 px-2 py-1 font-bold atribuicao-colored-cell"
                          style={{ backgroundColor: cm.printBg, '--cell-bg': cm.printBg } as React.CSSProperties}
                        >
                          {ds.discipline.name} — {pkg.name}
                        </td>
                        <td className="border border-slate-300 px-1.5 py-1 text-center font-black">
                          {pkg.targetHours}h
                        </td>
                        <td className="border border-slate-300 px-1.5 py-1 text-center font-bold">
                          {st?.allocatedHours || 0}h
                        </td>
                        <td className="border border-slate-300 px-2 py-1 font-bold uppercase">
                          {pkg.teacherName.trim() || 'VAGA ABERTA'}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-[9px]">
                          {turmasText || '—'}
                        </td>
                      </tr>
                    );
                  })}
                  {ds.plannedResidualHours > 0 && (
                    <tr className="text-[9.5px] bg-slate-50/80">
                      <td className="border border-slate-300 px-2 py-1 font-bold italic text-slate-700">
                        {ds.discipline.name} — Residuais
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center font-black">
                        {ds.plannedResidualHours}h
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center text-slate-500">
                        {ds.unallocatedHours}h livres
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-slate-500 uppercase text-[8.5px]">
                        Aulas Residuais
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-[9px] text-slate-600">
                        {ds.freeClassrooms.length > 0
                          ? ds.freeClassrooms.map(c => `${c.label} (${c.shift.slice(0, 3)})`).join(', ')
                          : 'Todas as turmas já alocadas'}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {/* Assinaturas */}
        <div className="atribuicao-block mt-8 pt-2">
          <p className="text-[9.5px] text-slate-600 text-right mb-8">
            Colíder — MT, {new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })}.
          </p>
          <div className="grid grid-cols-2 gap-12 px-8 text-center">
            <div className="border-t border-slate-900 pt-1">
              <p className="text-[9.5px] font-black uppercase">{user?.name || 'Direção Escolar'}</p>
              <p className="text-[8.5px] uppercase text-slate-500">Direção Escolar • EE Cívico-Militar André Maggi</p>
            </div>
            <div className="border-t border-slate-900 pt-1">
              <p className="text-[9.5px] font-black uppercase">Secretaria Escolar</p>
              <p className="text-[8.5px] uppercase text-slate-500">Conferência de Atribuição de Aulas</p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 className="animate-spin text-indigo-600" size={36} />
        <p className="text-xs font-black uppercase tracking-widest text-slate-400">
          Carregando Quadro de Atribuição de Aulas {activeYear}...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-20">
      {/* ================================================================= */}
      {/* CABEÇALHO E AÇÕES DO SUBMÓDULO (APENAS TELA)                      */}
      {/* ================================================================= */}
      <div className="space-y-6 print:hidden">
        <div className="bg-white p-6 rounded-[2rem] border border-slate-100 shadow-sm space-y-5">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-700 text-white flex items-center justify-center shadow-lg shadow-indigo-500/20 shrink-0">
                <BookOpenCheck size={28} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 uppercase tracking-tight">
                    Atribuição de Aulas
                  </h2>
                  <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                    {[2027, 2026].map(yr => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setActiveYear(yr)}
                        className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                          activeYear === yr
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {yr === 2027 ? '2027 (Prévia)' : '2026'}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  Quadro de aulas por turno, montagem de pacotes docentes, controle automático de aulas residuais e integração com o RH.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportExcel}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                title="Importar planilha Excel no formato Prévia Atribuição"
              >
                <Upload size={14} /> Importar .xlsx
              </button>

              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
              >
                <Download size={14} /> Excel
              </button>

              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
              >
                <Eye size={14} /> Prévia A4
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
              >
                <Printer size={14} /> Imprimir A4
              </button>

              <button
                type="button"
                onClick={handleSaveCloud}
                disabled={isSaving}
                className={`px-4 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all disabled:opacity-50 ${
                  hasUnsavedChanges
                    ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white'
                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                }`}
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                {isSaving ? 'Salvando...' : hasUnsavedChanges ? 'Salvar na Nuvem' : 'Salvo'}
              </button>
            </div>
          </div>

          {saveMessage && (
            <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600" /> {saveMessage}
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
              <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                Carga Total da Escola
              </span>
              <div className="text-xl font-black text-slate-900 mt-0.5">{schoolSummary.totalSchoolHours}h</div>
              <span className="text-[10px] font-bold text-slate-500">
                {matutinoClasses.length} Mat ({schoolSummary.totalMatHours}h) • {vespertinoClasses.length} Vesp ({schoolSummary.totalVespHours}h)
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/70">
              <span className="text-[9px] font-black uppercase tracking-widest text-indigo-500 block">
                Alocadas na Matriz
              </span>
              <div className="text-xl font-black text-indigo-900 mt-0.5">
                {schoolSummary.totalAllocatedHours}h{' '}
                <span className="text-xs font-black text-indigo-600">({schoolSummary.pctAllocated}%)</span>
              </div>
              <div className="w-full h-1.5 bg-indigo-100 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, schoolSummary.pctAllocated)}%` }}
                />
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/70">
              <span className="text-[9px] font-black uppercase tracking-widest text-emerald-600 block">
                Pacotes de Aulas
              </span>
              <div className="text-xl font-black text-emerald-900 mt-0.5">
                {plan.packages.length} <span className="text-xs font-bold text-emerald-700">pacotes</span>
              </div>
              <span className="text-[10px] font-bold text-emerald-700">
                {schoolSummary.filledPackagesCount} com docente •{' '}
                <strong className={schoolSummary.openPackagesCount > 0 ? 'text-rose-600' : ''}>
                  {schoolSummary.openPackagesCount} vaga(s) aberta(s)
                </strong>
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/70">
              <span className="text-[9px] font-black uppercase tracking-widest text-amber-600 block">
                Residuais (Sem Pacote)
              </span>
              <div className="text-xl font-black text-amber-900 mt-0.5">{schoolSummary.totalPlannedResiduals}h</div>
              <span className="text-[10px] font-bold text-amber-700">
                {schoolSummary.totalUnallocatedHours}h ainda livres na matriz
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-200/70 col-span-2 md:col-span-1">
              <span className="text-[9px] font-black uppercase tracking-widest text-purple-600 block">
                Docentes Vinculados
              </span>
              <div className="text-xl font-black text-purple-900 mt-0.5">
                {schoolSummary.uniqueTeachersCount}
              </div>
              <span className="text-[10px] font-bold text-purple-700">
                {plan.disciplines.length} disciplinas ativas
              </span>
            </div>
          </div>

          {/* Sub-abas */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl">
            {([
              ['matriz', 'Quadro de Aulas (Matriz)', Grid],
              ['pacotes', `Pacotes & Residuais (${plan.packages.length})`, Layers],
              ['professores', `Visão por Professor (${schoolSummary.uniqueTeachersCount})`, Users],
              ['estrutura', 'Turmas & Disciplinas', Settings2]
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                  subTab === key
                    ? 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon size={15} /> {label}
              </button>
            ))}
          </div>
        </div>

        {/* ================================================================= */}
        {/* SUB-ABA 1: QUADRO DE AULAS (MATRIZ INTERATIVA)                    */}
        {/* ================================================================= */}
        {subTab === 'matriz' && (
          <div className="space-y-5">
            {/* Barra de Ferramentas "Modo Pincel de Pacote" */}
            <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Paintbrush size={16} className="text-indigo-600" />
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Pincel Rápido de Atribuição
                  </span>
                  <span className="text-[11px] text-slate-400 font-medium hidden md:inline">
                    (Escolha um pacote abaixo e clique diretamente nas turmas da tabela)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={matrixDisciplineFilter}
                    onChange={e => {
                      setMatrixDisciplineFilter(e.target.value);
                      setBrushPackageId(null);
                    }}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                  >
                    <option value="ALL">Todas as Disciplinas ({plan.disciplines.length})</option>
                    {plan.disciplines.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.weeklyHours}h/turma)
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      setIsEraserActive(v => !v);
                      setBrushPackageId(null);
                      setActiveCellPicker(null);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all ${
                      isEraserActive
                        ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                        : 'bg-slate-50 hover:bg-rose-50 text-slate-600 hover:text-rose-700 border-slate-200'
                    }`}
                  >
                    <Eraser size={13} /> Borracha
                  </button>

                  {(brushPackageId || isEraserActive) && (
                    <button
                      type="button"
                      onClick={() => {
                        setBrushPackageId(null);
                        setIsEraserActive(false);
                      }}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase"
                    >
                      Desativar Pincel
                    </button>
                  )}
                </div>
              </div>

              {/* Chips de Pacotes */}
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto custom-scrollbar pr-1">
                {plan.packages
                  .filter(p => matrixDisciplineFilter === 'ALL' || p.disciplineId === matrixDisciplineFilter)
                  .map(pkg => {
                    const disc = disciplineMap.get(pkg.disciplineId);
                    const st = packageStats.get(pkg.id);
                    const alloc = st?.allocatedHours || 0;
                    const cm = getPackageColorMeta(pkg.color);
                    const isActive = brushPackageId === pkg.id;
                    const isComplete = alloc === pkg.targetHours;
                    const isOver = alloc > pkg.targetHours;

                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => {
                          setIsEraserActive(false);
                          setActiveCellPicker(null);
                          setBrushPackageId(prev => (prev === pkg.id ? null : pkg.id));
                        }}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-2 ${
                          isActive
                            ? 'ring-2 ring-indigo-500 ring-offset-1 bg-indigo-50 border-indigo-400 text-indigo-950 shadow-xs'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: cm.swatch }}
                        />
                        <span className="font-black text-slate-900">
                          {pkg.teacherName.trim() || `${pkg.name} (Vaga)`}
                        </span>
                        <span className="text-[10px] text-slate-400">{disc?.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                            isOver
                              ? 'bg-rose-100 text-rose-700'
                              : isComplete
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {alloc}/{pkg.targetHours}h
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            {renderInteractiveMatrix('MATUTINO', matutinoClasses)}
            {renderInteractiveMatrix('VESPERTINO', vespertinoClasses)}
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-ABA 2: PACOTES DE AULAS & RESIDUAIS                           */}
        {/* ================================================================= */}
        {subTab === 'pacotes' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black uppercase text-slate-500">Filtrar Disciplina:</span>
                <select
                  value={packageDisciplineFilter}
                  onChange={e => setPackageDisciplineFilter(e.target.value)}
                  className="px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                >
                  <option value="ALL">Todas as Disciplinas ({plan.disciplines.length})</option>
                  {plan.disciplines.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Vincule docentes do RH (ou digite livremente) e use os botões rápidos para distribuir as turmas.
              </p>
            </div>

            {disciplineStats
              .filter(ds => packageDisciplineFilter === 'ALL' || ds.discipline.id === packageDisciplineFilter)
              .map(ds => (
                <div
                  key={ds.discipline.id}
                  className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden"
                >
                  {/* Header da Disciplina */}
                  <div className="px-5 py-4 bg-slate-50/90 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-sm sm:text-base font-black text-slate-900 uppercase">
                        {ds.discipline.name}
                      </h3>
                      <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black uppercase">
                        {ds.discipline.weeklyHours}h/turma • Total: {ds.totalHours}h
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[10px] font-bold uppercase">
                        Metas: {ds.sumTargetHours}h • Alocado na matriz: {ds.allocatedHours}h
                      </span>
                      {ds.plannedResidualHours > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-black uppercase">
                          Residuais: {ds.plannedResidualHours}h
                        </span>
                      )}
                      {ds.plannedResidualHours < 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-black uppercase">
                          Excesso nas metas: +{Math.abs(ds.plannedResidualHours)}h
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleAddPackage(ds.discipline.id)}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-all"
                    >
                      <Plus size={13} /> Novo Pacote
                    </button>
                  </div>

                  {/* Lista de Pacotes da Disciplina */}
                  <div className="divide-y divide-slate-100">
                    {ds.packages.map(pkg => {
                      const st = packageStats.get(pkg.id);
                      const alloc = st?.allocatedHours || 0;
                      const cm = getPackageColorMeta(pkg.color);
                      const isExact = alloc === pkg.targetHours;
                      const isOver = alloc > pkg.targetHours;

                      return (
                        <div key={pkg.id} className="p-4 sm:p-5 space-y-3 hover:bg-slate-50/40 transition-colors">
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                            {/* Cor + Nome do Pacote */}
                            <div className="lg:col-span-3 flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const currIdx = PACKAGE_COLOR_PALETTE.findIndex(c => c.id === pkg.color);
                                  const nextColor =
                                    PACKAGE_COLOR_PALETTE[(currIdx + 1) % PACKAGE_COLOR_PALETTE.length];
                                  handleUpdatePackage(pkg.id, { color: nextColor.id });
                                }}
                                className="w-7 h-7 rounded-xl border-2 border-white shadow-sm shrink-0 transition-transform hover:scale-110"
                                style={{ backgroundColor: cm.swatch }}
                                title="Clique para alternar a cor do pacote"
                              />
                              <input
                                type="text"
                                value={pkg.name}
                                onChange={e => handleUpdatePackage(pkg.id, { name: e.target.value })}
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-900 outline-none focus:bg-white focus:border-indigo-400"
                              />
                            </div>

                            {/* Meta (h) + Alocado (h) */}
                            <div className="lg:col-span-2 flex items-center gap-2">
                              <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2 py-1">
                                <input
                                  type="number"
                                  min={1}
                                  max={60}
                                  value={pkg.targetHours}
                                  onChange={e =>
                                    handleUpdatePackage(pkg.id, {
                                      targetHours: Math.max(1, Number(e.target.value) || 1)
                                    })
                                  }
                                  className="w-11 bg-transparent text-center text-xs font-black text-slate-900 outline-none"
                                  title="Carga horária prevista do pacote"
                                />
                                <span className="text-[10px] font-black text-slate-400">h</span>
                              </div>
                              <span
                                className={`px-2 py-1.5 rounded-xl text-[10px] font-black whitespace-nowrap border ${
                                  isOver
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : isExact
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                                title="Aulas efetivamente alocadas na matriz / Meta do pacote"
                              >
                                {alloc}/{pkg.targetHours}h
                              </span>
                            </div>

                            {/* Professor(a) (input com datalist integrado ao RH staff) */}
                            <div className="lg:col-span-4 flex items-center gap-1.5">
                              <input
                                type="text"
                                list={`staff-list-${pkg.id}`}
                                value={pkg.teacherName}
                                onChange={e => {
                                  const val = e.target.value;
                                  const matched = staffOptions.find(
                                    s => normalizeText(s.name) === normalizeText(val)
                                  );
                                  handleUpdatePackage(pkg.id, {
                                    teacherName: val,
                                    staffId: matched?.id,
                                    bondType: val.trim()
                                      ? pkg.bondType === 'A_DEFINIR'
                                        ? 'EFETIVO'
                                        : pkg.bondType
                                      : 'A_DEFINIR'
                                  });
                                }}
                                placeholder="Professor(a) (deixe vazio p/ Vaga Aberta)..."
                                className={`w-full px-3 py-2 border rounded-xl text-xs font-bold outline-none transition-all ${
                                  pkg.teacherName.trim()
                                    ? 'bg-white border-slate-200 text-slate-900 focus:border-indigo-400'
                                    : 'bg-rose-50/50 border-rose-200 text-rose-800 placeholder:text-rose-400'
                                }`}
                              />
                              <datalist id={`staff-list-${pkg.id}`}>
                                {staffOptions.map(stOpt => (
                                  <option key={stOpt.id} value={stOpt.name}>
                                    {stOpt.jobFunction || stOpt.serverType}
                                  </option>
                                ))}
                              </datalist>
                            </div>

                            {/* Vínculo + Ações */}
                            <div className="lg:col-span-3 flex items-center justify-end gap-2">
                              <select
                                value={pkg.bondType}
                                onChange={e =>
                                  handleUpdatePackage(pkg.id, {
                                    bondType: e.target.value as TeacherBondType
                                  })
                                }
                                className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[10px] font-black uppercase text-slate-700 outline-none"
                              >
                                <option value="EFETIVO">Efetivo</option>
                                <option value="CONTRATO">Contrato</option>
                                <option value="A_DEFINIR">A Definir</option>
                              </select>

                              <button
                                type="button"
                                onClick={() => {
                                  setMatrixDisciplineFilter(ds.discipline.id);
                                  setBrushPackageId(pkg.id);
                                  setIsEraserActive(false);
                                  setSubTab('matriz');
                                }}
                                className="px-2.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-colors shrink-0"
                                title="Ir para a matriz e clicar nas turmas deste pacote"
                              >
                                <Paintbrush size={12} /> Alocar
                              </button>

                              <button
                                type="button"
                                onClick={() => handleDeletePackage(pkg)}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors"
                                title="Remover pacote"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>

                          {/* Turmas Atribuídas ao Pacote + Atalhos Rápidos */}
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 border border-slate-100 rounded-2xl px-3.5 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mr-1">
                                Turmas:
                              </span>
                              {(st?.classrooms || []).length > 0 ? (
                                st!.classrooms.map(cls => (
                                  <span
                                    key={cls.id}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-black ${cm.bg} ${cm.border} ${cm.text}`}
                                  >
                                    {cls.label}{' '}
                                    <span className="text-[8px] opacity-70">{cls.shift.slice(0, 3)}</span>
                                    <button
                                      type="button"
                                      onClick={() => setCellAllocation(ds.discipline.id, cls.id, null)}
                                      className="hover:text-rose-600 ml-0.5"
                                      title="Desvincular turma"
                                    >
                                      <X size={10} />
                                    </button>
                                  </span>
                                ))
                              ) : (
                                <span className="text-[11px] font-medium text-slate-400 italic">
                                  Nenhuma turma atribuída na matriz ainda
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleQuickAssignScopeToPackage(pkg, 'MATUTINO')}
                                className="px-2 py-1 bg-white hover:bg-amber-50 text-slate-600 hover:text-amber-800 border border-slate-200 rounded-lg text-[9px] font-black uppercase transition-colors"
                              >
                                + Todo Matutino
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickAssignScopeToPackage(pkg, 'VESPERTINO')}
                                className="px-2 py-1 bg-white hover:bg-indigo-50 text-slate-600 hover:text-indigo-800 border border-slate-200 rounded-lg text-[9px] font-black uppercase transition-colors"
                              >
                                + Todo Vespertino
                              </button>
                              {pkg.targetHours >= ds.totalHours && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickAssignScopeToPackage(pkg, 'ALL')}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[9px] font-black uppercase transition-colors"
                                >
                                  + Todas ({plan.classrooms.length})
                                </button>
                              )}
                              {(st?.classrooms || []).length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickAssignScopeToPackage(pkg, 'CLEAR')}
                                  className="px-2 py-1 bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-700 border border-slate-200 rounded-lg text-[9px] font-black uppercase transition-colors"
                                >
                                  Limpar
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {/* Linha Automática de Residuais / Turmas Livres */}
                    {(ds.plannedResidualHours > 0 || ds.unallocatedHours > 0) && (
                      <div className="px-5 py-3.5 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                          <span className="text-xs font-black uppercase text-amber-900">
                            {ds.discipline.name} — Residuais / Livres:
                          </span>
                          {ds.plannedResidualHours > 0 && (
                            <span className="px-2 py-0.5 rounded-lg bg-amber-200/80 text-amber-950 text-[10px] font-black">
                              {ds.plannedResidualHours}h sem pacote
                            </span>
                          )}
                          <span className="text-[11px] font-bold text-amber-800">
                            ({ds.unallocatedHours}h livres na matriz • {ds.freeClassrooms.length} turma(s))
                          </span>
                        </div>
                        {ds.freeClassrooms.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {ds.freeClassrooms.slice(0, 10).map(cls => (
                              <span
                                key={cls.id}
                                className="px-2 py-0.5 bg-white border border-amber-200 rounded-md text-[9px] font-bold text-amber-900"
                              >
                                {cls.label} ({cls.shift.slice(0, 3)})
                              </span>
                            ))}
                            {ds.freeClassrooms.length > 10 && (
                              <span className="text-[9px] font-black text-amber-700 self-center">
                                +{ds.freeClassrooms.length - 10}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-ABA 3: VISÃO CONSOLIDADA POR PROFESSOR                        */}
        {/* ================================================================= */}
        {subTab === 'professores' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={e => setTeacherSearch(e.target.value)}
                  placeholder="Buscar professor ou disciplina..."
                  className="w-full pl-9 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-indigo-400"
                />
              </div>
              <span className="text-xs font-bold text-slate-500">
                {teacherConsolidation.length} docente(s) • {openPackagesList.length} pacote(s) em aberto
              </span>
            </div>

            {/* Cards de Professores */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {teacherConsolidation
                .filter(t => {
                  const q = normalizeText(teacherSearch);
                  if (!q) return true;
                  return (
                    normalizeText(t.displayName).includes(q) ||
                    (Array.from(t.disciplines) as string[]).some(d => normalizeText(d).includes(q))
                  );
                })
                .map(t => {
                  const exceedsLimit = t.allocatedHoursTotal > 32 || t.targetHoursTotal > 32;
                  const exactMatch = t.allocatedHoursTotal === t.targetHoursTotal;
                  return (
                    <div
                      key={t.key}
                      className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-black text-slate-900 uppercase">
                              {t.displayName}
                            </h4>
                            {(Array.from(t.bondTypes) as TeacherBondType[]).map(bt => (
                              <span
                                key={bt}
                                className={`px-2 py-0.5 rounded-md border text-[9px] font-black uppercase ${BOND_LABELS[bt].color}`}
                              >
                                {BOND_LABELS[bt].label}
                              </span>
                            ))}
                          </div>
                          <p className="text-xs font-bold text-indigo-600 mt-0.5">
                            {(Array.from(t.disciplines) as string[]).join(' • ')}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-lg font-black text-slate-900">
                            {t.allocatedHoursTotal}h{' '}
                            <span className="text-xs font-bold text-slate-400">/ {t.targetHoursTotal}h</span>
                          </div>
                          <span
                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${
                              exceedsLimit
                                ? 'bg-rose-100 text-rose-700'
                                : exactMatch
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {exceedsLimit
                              ? 'Atenção: >32h'
                              : exactMatch
                                ? 'Carga Fechada'
                                : 'Em Alocação'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-amber-50/70 border border-amber-100 rounded-xl px-3 py-2 flex justify-between">
                          <span className="font-bold text-amber-800">Matutino</span>
                          <span className="font-black text-amber-950">{t.matutinoHours}h</span>
                        </div>
                        <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl px-3 py-2 flex justify-between">
                          <span className="font-bold text-indigo-800">Vespertino</span>
                          <span className="font-black text-indigo-950">{t.vespertinoHours}h</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {t.classrooms.length > 0 ? (
                          t.classrooms.map((item, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-lg text-[10px] font-bold"
                            >
                              {item.classroom.label} ({item.classroom.shift.slice(0, 3)}) • {item.hours}h
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">
                            Pacote reservado — turmas ainda não marcadas na matriz
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Demandas em Aberto (Vagas + Residuais para DRE) */}
            {(openPackagesList.length > 0 || schoolSummary.totalPlannedResiduals > 0) && (
              <div className="bg-rose-50/60 border border-rose-200 rounded-3xl p-5 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-rose-800 flex items-center gap-2">
                  <AlertCircle size={16} /> Demandas em Aberto para Contratação / Complementação (DRE)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {openPackagesList.map(pkg => (
                    <div
                      key={pkg.id}
                      className="bg-white border border-rose-200 rounded-2xl px-4 py-3 flex items-center justify-between"
                    >
                      <div>
                        <span className="text-xs font-black text-slate-900">
                          {disciplineMap.get(pkg.disciplineId)?.name} — {pkg.name}
                        </span>
                        <span className="block text-[10px] font-bold text-rose-600 uppercase">
                          Pacote sem professor atribuído
                        </span>
                      </div>
                      <span className="px-2.5 py-1 bg-rose-100 text-rose-800 rounded-xl text-xs font-black">
                        {pkg.targetHours}h
                      </span>
                    </div>
                  ))}
                  {disciplineStats
                    .filter(ds => ds.plannedResidualHours > 0)
                    .map(ds => (
                      <div
                        key={`res_${ds.discipline.id}`}
                        className="bg-white border border-amber-200 rounded-2xl px-4 py-3 flex items-center justify-between"
                      >
                        <div>
                          <span className="text-xs font-black text-slate-900">
                            {ds.discipline.name} — Aulas Residuais
                          </span>
                          <span className="block text-[10px] font-bold text-amber-700 uppercase">
                            Saldo fora dos pacotes fixos
                          </span>
                        </div>
                        <span className="px-2.5 py-1 bg-amber-100 text-amber-900 rounded-xl text-xs font-black">
                          {ds.plannedResidualHours}h
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-ABA 4: ESTRUTURA (TURMAS, DISCIPLINAS & RESET)                */}
        {/* ================================================================= */}
        {subTab === 'estrutura' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gerenciar Turmas */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-900">
                  Turmas do Quadro ({plan.classrooms.length})
                </h3>
                <span className="text-[11px] font-bold text-slate-400">
                  {matutinoClasses.length} Matutino • {vespertinoClasses.length} Vespertino
                </span>
              </div>

              <form onSubmit={handleAddClassroom} className="grid grid-cols-12 gap-2">
                <select
                  value={newClassGrade}
                  onChange={e => setNewClassGrade(e.target.value)}
                  className="col-span-4 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  <option value="6º ANO">6º ANO</option>
                  <option value="7º ANO">7º ANO</option>
                  <option value="8º ANO">8º ANO</option>
                  <option value="9º ANO">9º ANO</option>
                  <option value="1º EM">1º EM</option>
                  <option value="2º EM">2º EM</option>
                  <option value="3º EM">3º EM</option>
                </select>
                <input
                  type="text"
                  maxLength={4}
                  placeholder="Turma (ex: C)"
                  value={newClassSection}
                  onChange={e => setNewClassSection(e.target.value.toUpperCase())}
                  className="col-span-3 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black uppercase text-center"
                />
                <select
                  value={newClassShift}
                  onChange={e => setNewClassShift(e.target.value as AssignmentShift)}
                  className="col-span-3 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                >
                  <option value="MATUTINO">Matutino</option>
                  <option value="VESPERTINO">Vespertino</option>
                </select>
                <button
                  type="submit"
                  className="col-span-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center"
                  title="Adicionar turma"
                >
                  <Plus size={16} />
                </button>
              </form>

              <div className="space-y-3">
                {(['MATUTINO', 'VESPERTINO'] as AssignmentShift[]).map(sh => (
                  <div key={sh}>
                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1.5">
                      {sh}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {plan.classrooms
                        .filter(c => c.shift === sh)
                        .map(cls => (
                          <span
                            key={cls.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800"
                          >
                            {cls.label}
                            <button
                              type="button"
                              onClick={() => handleRemoveClassroom(cls)}
                              className="text-slate-400 hover:text-rose-600"
                              title="Remover turma"
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Gerenciar Disciplinas e Cargas Horárias */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-900">
                  Matriz Curricular ({schoolSummary.weeklyPerClass}h/turma)
                </h3>
                <button
                  type="button"
                  onClick={handleRestoreDefault2027}
                  className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-colors"
                >
                  <RotateCcw size={12} /> Restaurar Prévia {activeYear}
                </button>
              </div>

              <form onSubmit={handleAddDiscipline} className="grid grid-cols-12 gap-2">
                <input
                  type="text"
                  placeholder="Nova disciplina (ex: Projeto de Vida)"
                  value={newDiscName}
                  onChange={e => setNewDiscName(e.target.value)}
                  className="col-span-7 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                />
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={newDiscHours}
                  onChange={e => setNewDiscHours(Math.max(1, Number(e.target.value) || 1))}
                  className="col-span-3 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-center"
                  title="Aulas por semana em cada turma"
                />
                <button
                  type="submit"
                  className="col-span-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center"
                  title="Adicionar disciplina"
                >
                  <Plus size={16} />
                </button>
              </form>

              <div className="divide-y divide-slate-100">
                {plan.disciplines.map(d => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-xs font-black text-slate-800">{d.name}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={d.weeklyHours}
                        onChange={e => handleUpdateDisciplineHours(d.id, Number(e.target.value))}
                        className="w-14 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-center text-xs font-black text-slate-900"
                      />
                      <span className="text-[10px] font-bold text-slate-400 w-16">
                        ({d.weeklyHours * plan.classrooms.length}h tot.)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveDiscipline(d)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                        title="Remover disciplina"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODAL DE PRÉ-VISUALIZAÇÃO A4                                      */}
      {/* ================================================================= */}
      {isPreviewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm overflow-y-auto p-4 sm:p-6 flex justify-center items-start print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl overflow-hidden my-4 animate-in zoom-in-95 duration-200">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 sticky top-0 z-10">
              <div className="flex items-center gap-2.5">
                <BookOpenCheck className="text-indigo-400" size={20} />
                <div>
                  <h3 className="text-sm font-black uppercase tracking-tight">
                    Pré-visualização Oficial A4 — {plan.title}
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    Quadro Matutino, Quadro Vespertino, Pacotes de Aulas e Residuais
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Printer size={14} /> Imprimir / Salvar PDF
                </button>
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 bg-slate-100 max-h-[82vh] overflow-y-auto custom-scrollbar">
              <div className="bg-white shadow-lg border border-slate-200 p-6 sm:p-8 mx-auto max-w-[210mm]">
                {renderOfficialPrintDocument()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ÁREA EXCLUSIVA DE IMPRESSÃO A4                                    */}
      {/* ================================================================= */}
      <div className="hidden print:block">{renderOfficialPrintDocument()}</div>

      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 10mm;
          }
          .atribuicao-print-root {
            color: #0f172a !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #root .atribuicao-print-root .atribuicao-shift-bar {
            background-color: #f1f5f9 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .atribuicao-print-root table {
            width: 100% !important;
            border-collapse: collapse !important;
            margin-top: 0 !important;
          }
          .atribuicao-print-root th {
            font-size: 8.5px !important;
            padding: 4px 5px !important;
            border: 1px solid #94a3b8 !important;
            background-color: #f8fafc !important;
            color: #0f172a !important;
            font-weight: 800 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .atribuicao-print-root td {
            font-size: 9px !important;
            padding: 4px 5px !important;
            border: 1px solid #cbd5e1 !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .atribuicao-print-root td.atribuicao-colored-cell {
            background-color: var(--cell-bg) !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .atribuicao-block {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}</style>
    </div>
  );
};

export default SecretariatClassAssignment;
