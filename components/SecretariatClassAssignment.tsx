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
  Loader2,
  Briefcase,
  Sparkles,
  Table,
  LayoutGrid,
  Minus,
  FileText,
  Lock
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
  StaffRoleCategory,
  StaffRoleQuota,
  StaffRoleSlot,
  AssignmentAtaConfig,
  STAFF_ROLE_CATEGORIES,
  ORIGIN_CARGO_PRESETS,
  EXERCISED_FUNCTION_PRESETS,
  getStaffRoleCategoryMeta,
  resolveDualRoleInfo,
  createDefaultStaffRoles,
  createDefaultAtaConfig,
  resizeRoleSlots,
  buildEmptySlots,
  PACKAGE_COLOR_PALETTE,
  getPackageColorMeta,
  makeAllocationKey,
  createDefaultAssignmentPlan
} from '../constants/atribuicao2027Seed';
import AssignmentAtaPanel, {
  ArchivedAssignmentAta,
  ArchivedAssignmentAtaDocument,
  AssignmentAtaDocument,
  archiveAssignmentAtaToCloud,
  buildAssignmentAtaContent
} from './AssignmentAtaPanel';

interface SecretariatClassAssignmentProps {
  user?: any;
  readOnly?: boolean;
}

interface StaffOption {
  id: string;
  name: string;
  cpf: string;
  registration: string;
  jobFunction: string;
  serverType: string;
  entryProfile: string;
  hasContractTerm: boolean;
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

const inferOriginRoleFromServerType = (serverType?: string): string => {
  const norm = normalizeText(serverType);
  if (norm.includes('professor')) return 'PROFESSOR';
  if (norm.includes('tecnic') || norm.includes('tae')) return 'TAE';
  if (norm.includes('apoio') || norm.includes('aae')) return 'AAE';
  return '';
};

const inferBondTypeFromStaff = (
  staff?: Pick<StaffOption, 'entryProfile' | 'hasContractTerm'> | null
): TeacherBondType | null => {
  if (!staff) return null;
  const norm = normalizeText(staff.entryProfile);
  if (
    norm.includes('contrat') ||
    norm.includes('seletiv') ||
    norm.includes('tempor') ||
    norm.includes('emergenc') ||
    norm.includes('prest')
  ) {
    return 'CONTRATO';
  }
  if (norm.includes('efetiv') || norm.includes('concurs') || norm.includes('estatut')) {
    return 'EFETIVO';
  }
  if (staff.hasContractTerm) return 'CONTRATO';
  return null;
};

const resolveStaffOption = (
  rawName?: string,
  staffId?: string,
  list: StaffOption[] = []
): StaffOption | null => {
  if (!list || list.length === 0) return null;
  if (staffId) {
    const byId = list.find(s => String(s.id) === String(staffId));
    if (byId) return byId;
  }
  const cleanNorm = normalizeText(String(rawName || '').replace(/\./g, ' '));
  if (!cleanNorm) return null;

  const exact = list.find(s => normalizeText(s.name) === cleanNorm);
  if (exact) return exact;

  const tokens = cleanNorm.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;

  const candidates = list.filter(s => {
    const sTokens = normalizeText(s.name).split(/\s+/).filter(Boolean);
    return tokens.every(tk =>
      tk.length === 1
        ? sTokens.some(st => st.startsWith(tk))
        : sTokens.some(st => st === tk || st.startsWith(tk))
    );
  });

  if (candidates.length === 1) return candidates[0];
  if (candidates.length > 1 && tokens[0].length > 1) {
    const firstExact = candidates.filter(s => normalizeText(s.name).startsWith(tokens[0] + ' '));
    if (firstExact.length === 1) return firstExact[0];
  }
  return null;
};

const BOND_LABELS: Record<TeacherBondType, { label: string; color: string }> = {
  EFETIVO: { label: 'Efetivo', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CONTRATO: { label: 'Contrato / Seletivo', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  A_DEFINIR: { label: 'A Definir', color: 'bg-amber-50 text-amber-800 border-amber-200' }
};

const SecretariatClassAssignment: React.FC<SecretariatClassAssignmentProps> = ({ user, readOnly = false }) => {
  const [activeYear, setActiveYear] = useState<number>(2027);
  const [subTab, setSubTab] = useState<'matriz' | 'pacotes' | 'professores' | 'cargos' | 'ata' | 'estrutura'>('matriz');
  const [matrixTeacherSearch, setMatrixTeacherSearch] = useState<string>('');
  const [plan, setPlan] = useState<ClassAssignmentPlan>(() => createDefaultAssignmentPlan(2027));
  const [loading, setLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const planVersionRef = useRef<number>(0);
  const isAutoSavingRef = useRef<boolean>(false);
  const syncedRhBondsKeyRef = useRef<string>('');

  // Lista de servidores/professores do RH (tabela staff)
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);

  // Interação da Matriz (Modo Pincel / Popover)
  const [brushPackageId, setBrushPackageId] = useState<string | null>(null);
  const [isMultiDisciplineBrush, setIsMultiDisciplineBrush] = useState<boolean>(true);
  const [isAdditionalBrushMode, setIsAdditionalBrushMode] = useState<boolean>(false);
  const [isEraserActive, setIsEraserActive] = useState<boolean>(false);
  const [matrixDisciplineFilter, setMatrixDisciplineFilter] = useState<string>('ALL');
  const [activeCellPicker, setActiveCellPicker] = useState<{ disciplineId: string; classroomId: string } | null>(null);
  const [cellPickerSearch, setCellPickerSearch] = useState<string>('');
  const [cellPickerAssignAsAdditional, setCellPickerAssignAsAdditional] = useState<boolean>(false);

  // Busca na aba Professores e Pacotes
  const [teacherSearch, setTeacherSearch] = useState<string>('');
  const [packageDisciplineFilter, setPackageDisciplineFilter] = useState<string>('ALL');

  // Pré-visualização A4
  const [isPreviewOpen, setIsPreviewOpen] = useState<boolean>(false);
  const [printScope, setPrintScope] = useState<'tudo' | 'aulas' | 'cargos' | 'ata'>('tudo');
  const [printingArchivedAta, setPrintingArchivedAta] = useState<ArchivedAssignmentAta | null>(null);

  useEffect(() => {
    const handleAfterPrint = () => setPrintingArchivedAta(null);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  // Estados da sub-aba Quadro de Cargos (SEDUC-MT)
  const [roleCategoryFilter, setRoleCategoryFilter] = useState<'ALL' | StaffRoleCategory>('ALL');
  const [roleViewMode, setRoleViewMode] = useState<'categorias' | 'tabela'>('categorias');
  const [roleSearch, setRoleSearch] = useState<string>('');
  const [isAddRoleOpen, setIsAddRoleOpen] = useState<boolean>(false);
  const [newRoleCode, setNewRoleCode] = useState<string>('');
  const [newRoleName, setNewRoleName] = useState<string>('');
  const [newRoleFullTitle, setNewRoleFullTitle] = useState<string>('');
  const [newRoleCategory, setNewRoleCategory] = useState<StaffRoleCategory>('APOIO_PEDAGOGICO');
  const [newRoleQty, setNewRoleQty] = useState<number>(1);

  // Formulários da aba Estrutura
  const [newClassGrade, setNewClassGrade] = useState<string>('6º ANO');
  const [newClassSection, setNewClassSection] = useState<string>('C');
  const [newClassShift, setNewClassShift] = useState<AssignmentShift>('MATUTINO');
  const [newDiscName, setNewDiscName] = useState<string>('');
  const [newDiscHours, setNewDiscHours] = useState<number>(2);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Garante que em modo somente leitura nunca fique em abas administrativas (Ata / Estrutura)
  useEffect(() => {
    if (readOnly && (subTab === 'ata' || subTab === 'estrutura')) {
      setSubTab('matriz');
    }
  }, [readOnly, subTab]);

  // Carrega servidores do RH (tabela staff) incluindo vínculo (entry_profile / contract_term) — apenas em modo edição
  useEffect(() => {
    if (readOnly) return;
    const fetchStaff = async () => {
      try {
        const { data } = await supabase
          .from('staff')
          .select('id, name, cpf, registration, code, job_function, server_type, entry_profile, contract_term, shift, status, role')
          .order('name');

        if (data && data.length > 0) {
          const list: StaffOption[] = data
            .filter((s: any) => s.name && s.status !== 'INATIVO')
            .map((s: any) => ({
              id: s.id,
              name: String(s.name).trim(),
              cpf: String(s.cpf || '').trim(),
              registration: String(s.registration || s.code || '').trim(),
              jobFunction: String(s.job_function || s.role || '').trim(),
              serverType: String(s.server_type || '').trim(),
              entryProfile: String(s.entry_profile || '').trim(),
              hasContractTerm: Boolean(s.contract_term?.start || s.contract_term?.end),
              shift: String(s.shift || '').trim()
            }));
          setStaffOptions(list);
        }
      } catch (err) {
        console.warn('Erro ao buscar servidores do RH:', err);
      }
    };
    fetchStaff();
  }, [readOnly]);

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

      // 3. Fallback localStorage (apenas em modo edição, para que o modo consulta leia sempre a base oficial em nuvem)
      if (!loaded && !readOnly) {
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

      // Garante retrocompatibilidade com planos salvos antes da aba Quadro de Cargos e Ata
      if (!loaded.staffRoles || !Array.isArray(loaded.staffRoles) || loaded.staffRoles.length === 0) {
        loaded = {
          ...loaded,
          staffRoles: createDefaultStaffRoles()
        };
      }
      if (!loaded.ataConfig) {
        loaded = {
          ...loaded,
          ataConfig: createDefaultAtaConfig(activeYear)
        };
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

  // Reconcilia automaticamente o vínculo (Efetivo x Contrato) de todos os pacotes e cargos com o cadastro oficial do RH (staff.entry_profile)
  useEffect(() => {
    if (readOnly || loading || staffOptions.length === 0) return;
    const syncKey = `${activeYear}::${staffOptions.length}`;
    if (syncedRhBondsKeyRef.current === syncKey) return;
    syncedRhBondsKeyRef.current = syncKey;

    let changed = false;
    const nextPackages = plan.packages.map(pkg => {
      if (!pkg.teacherName.trim()) return pkg;
      const match = resolveStaffOption(pkg.teacherName, pkg.staffId, staffOptions);
      if (!match) return pkg;
      const rhBond = inferBondTypeFromStaff(match);
      const nextBond = rhBond || pkg.bondType;
      const nextStaffId = pkg.staffId || match.id;
      if (nextBond !== pkg.bondType || nextStaffId !== pkg.staffId) {
        changed = true;
        return { ...pkg, bondType: nextBond, staffId: nextStaffId };
      }
      return pkg;
    });

    const currentRoles = plan.staffRoles && plan.staffRoles.length > 0 ? plan.staffRoles : [];
    const nextRoles = currentRoles.map(role => {
      let roleChanged = false;
      const nextSlots = (role.slots || []).map(sl => {
        if (!sl.staffName.trim()) return sl;
        const match = resolveStaffOption(sl.staffName, sl.staffId, staffOptions);
        if (!match) return sl;
        const rhBond = inferBondTypeFromStaff(match);
        const nextBond = rhBond || sl.bondType;
        const nextStaffId = sl.staffId || match.id;
        if (nextBond !== sl.bondType || nextStaffId !== sl.staffId) {
          roleChanged = true;
          changed = true;
          return { ...sl, bondType: nextBond, staffId: nextStaffId };
        }
        return sl;
      });
      return roleChanged ? { ...role, slots: nextSlots } : role;
    });

    if (changed) {
      mutatePlan(prev => ({
        ...prev,
        packages: nextPackages,
        staffRoles: currentRoles.length > 0 ? nextRoles : prev.staffRoles
      }));
    }
  }, [loading, activeYear, staffOptions, plan.packages, plan.staffRoles]);

  // Helper para atualizar o plano localmente + backup imediato em localStorage
  const mutatePlan = (updater: (prev: ClassAssignmentPlan) => ClassAssignmentPlan) => {
    if (readOnly) return;
    planVersionRef.current += 1;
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
  const handleSaveCloud = async (silentArg?: boolean | unknown) => {
    if (readOnly) return;
    const isSilent = silentArg === true;
    if (isAutoSavingRef.current) return;
    isAutoSavingRef.current = true;

    const savingVersion = planVersionRef.current;
    setIsSaving(true);
    if (!isSilent) setSaveMessage(null);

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

      // Só limpa a pendência se o usuário não editou nada novo durante o salvamento
      if (planVersionRef.current === savingVersion) {
        if (!isSilent) setPlan(payload);
        if (syncedCloud) setHasUnsavedChanges(false);
      }

      if (!isSilent) {
        setSaveMessage(
          syncedCloud
            ? 'Atribuição salva na nuvem com sucesso!'
            : 'Salvo localmente (verifique a conexão para sincronizar na nuvem).'
        );
        setTimeout(() => setSaveMessage(null), 4000);
      }
    } catch (err) {
      console.error('Erro ao salvar atribuição:', err);
      if (!isSilent) setSaveMessage('Salvo localmente no navegador.');
    } finally {
      setIsSaving(false);
      isAutoSavingRef.current = false;
    }
  };

  // Auto-save silencioso na nuvem (2,5s após qualquer edição de aulas, cargos, pontuações ou ata)
  useEffect(() => {
    if (readOnly || loading || !hasUnsavedChanges || isSaving) return;
    const timer = window.setTimeout(() => {
      handleSaveCloud(true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [plan, hasUnsavedChanges, loading, isSaving, readOnly]);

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
    let additionalPackagesCount = 0;
    let totalAdditionalAllocatedHours = 0;
    plan.packages.forEach(p => {
      if (p.teacherName.trim()) uniqueTeachers.add(normalizeText(p.teacherName));
      if (p.isAdditional) {
        additionalPackagesCount++;
        totalAdditionalAllocatedHours += packageStats.get(p.id)?.allocatedHours || 0;
      }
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
      additionalPackagesCount,
      totalAdditionalAllocatedHours,
      uniqueTeachersCount: uniqueTeachers.size,
      pctAllocated
    };
  }, [plan.disciplines, plan.packages, matutinoClasses.length, vespertinoClasses.length, disciplineStats, packageStats]);

  // Consolidação por Professor (Visão por Professor)
  const teacherConsolidation = useMemo(() => {
    const byTeacher = new Map<
      string,
      {
        key: string;
        displayName: string;
        staffId?: string;
        color: string;
        points?: string;
        originRole?: string;
        exercisedFunction?: string;
        bondTypes: Set<TeacherBondType>;
        packages: AssignmentPackage[];
        disciplines: Set<string>;
        disciplineIds: Set<string>;
        targetHoursTotal: number;
        allocatedHoursTotal: number;
        regularTargetHours: number;
        additionalTargetHours: number;
        regularAllocatedHours: number;
        additionalAllocatedHours: number;
        matutinoHours: number;
        vespertinoHours: number;
        classrooms: Array<{ disciplineName: string; classroom: AssignmentClassroom; hours: number; isAdditional: boolean }>;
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
          staffId: pkg.staffId,
          color: pkg.color,
          points: pkg.points,
          originRole: pkg.originRole,
          exercisedFunction: pkg.exercisedFunction,
          bondTypes: new Set(),
          packages: [],
          disciplines: new Set(),
          disciplineIds: new Set(),
          targetHoursTotal: 0,
          allocatedHoursTotal: 0,
          regularTargetHours: 0,
          additionalTargetHours: 0,
          regularAllocatedHours: 0,
          additionalAllocatedHours: 0,
          matutinoHours: 0,
          vespertinoHours: 0,
          classrooms: []
        });
      }
      const entry = byTeacher.get(key)!;
      const disc = disciplineMap.get(pkg.disciplineId);
      const st = packageStats.get(pkg.id);

      if (!entry.staffId && pkg.staffId) entry.staffId = pkg.staffId;
      if (!entry.points && pkg.points) entry.points = pkg.points;
      if (!entry.originRole && pkg.originRole) entry.originRole = pkg.originRole;
      if (!entry.exercisedFunction && pkg.exercisedFunction) entry.exercisedFunction = pkg.exercisedFunction;
      entry.bondTypes.add(pkg.bondType);
      entry.packages.push(pkg);
      if (disc) {
        entry.disciplines.add(disc.name);
        entry.disciplineIds.add(disc.id);
      }
      const pkgTarget = Number(pkg.targetHours) || 0;
      entry.targetHoursTotal += pkgTarget;
      if (pkg.isAdditional) entry.additionalTargetHours += pkgTarget;
      else entry.regularTargetHours += pkgTarget;

      if (st && disc) {
        entry.allocatedHoursTotal += st.allocatedHours;
        if (pkg.isAdditional) entry.additionalAllocatedHours += st.allocatedHours;
        else entry.regularAllocatedHours += st.allocatedHours;
        entry.matutinoHours += st.matutinoHours;
        entry.vespertinoHours += st.vespertinoHours;
        st.classrooms.forEach(cls => {
          entry.classrooms.push({
            disciplineName: disc.name,
            classroom: cls,
            hours: disc.weeklyHours,
            isAdditional: !!pkg.isAdditional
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
  // QUADRO DE CARGOS & FUNÇÕES (SEDUC-MT) — CÁLCULOS E AÇÕES
  // =========================================================================
  const staffRoles = useMemo<StaffRoleQuota[]>(
    () => (Array.isArray(plan.staffRoles) && plan.staffRoles.length > 0 ? plan.staffRoles : createDefaultStaffRoles()),
    [plan.staffRoles]
  );

  const staffRolesSummary = useMemo(() => {
    let totalQuota = 0;
    let totalFilled = 0;
    const byCategory: Record<StaffRoleCategory, { rolesCount: number; quota: number; filled: number }> = {
      GESTAO: { rolesCount: 0, quota: 0, filled: 0 },
      APOIO_PEDAGOGICO: { rolesCount: 0, quota: 0, filled: 0 },
      CIVICO_MILITAR: { rolesCount: 0, quota: 0, filled: 0 },
      ADMINISTRATIVO_APOIO: { rolesCount: 0, quota: 0, filled: 0 },
      READEQUADOS: { rolesCount: 0, quota: 0, filled: 0 }
    };

    staffRoles.forEach(r => {
      const qty = Math.max(0, Number(r.quantity) || 0);
      const filled = (r.slots || []).filter(s => s.staffName.trim().length > 0).length;
      totalQuota += qty;
      totalFilled += Math.min(filled, qty > 0 ? qty : filled);
      const bucket = byCategory[r.category] || byCategory.APOIO_PEDAGOGICO;
      bucket.rolesCount += 1;
      bucket.quota += qty;
      bucket.filled += Math.min(filled, qty > 0 ? qty : filled);
    });

    const totalOpen = Math.max(0, totalQuota - totalFilled);
    const pctFilled = totalQuota > 0 ? Math.round((totalFilled / totalQuota) * 100) : 0;

    return {
      totalCodes: staffRoles.length,
      totalQuota,
      totalFilled,
      totalOpen,
      pctFilled,
      byCategory
    };
  }, [staffRoles]);

  const filteredStaffRoles = useMemo(() => {
    const q = normalizeText(roleSearch);
    return staffRoles.filter(r => {
      if (roleCategoryFilter !== 'ALL' && r.category !== roleCategoryFilter) return false;
      if (!q) return true;
      const slotsNames = (r.slots || []).map(s => s.staffName).join(' ');
      const hay = normalizeText(`${r.code} ${r.roleName} ${r.fullTitle} ${slotsNames}`);
      return hay.includes(q);
    });
  }, [staffRoles, roleCategoryFilter, roleSearch]);

  const handleUpdateRoleQuantity = (roleId: string, nextQuantity: number) => {
    const safeQty = Math.max(0, Math.min(30, Math.floor(Number(nextQuantity) || 0)));
    mutatePlan(prev => {
      const currentRoles = prev.staffRoles && prev.staffRoles.length > 0 ? prev.staffRoles : createDefaultStaffRoles();
      return {
        ...prev,
        staffRoles: currentRoles.map(r =>
          r.id === roleId
            ? { ...r, quantity: safeQty, slots: resizeRoleSlots(r, safeQty) }
            : r
        )
      };
    });
  };

  const handleUpdateRoleMeta = (roleId: string, patch: Partial<Pick<StaffRoleQuota, 'code' | 'roleName' | 'fullTitle' | 'category'>>) => {
    mutatePlan(prev => {
      const currentRoles = prev.staffRoles && prev.staffRoles.length > 0 ? prev.staffRoles : createDefaultStaffRoles();
      return {
        ...prev,
        staffRoles: currentRoles.map(r => (r.id === roleId ? { ...r, ...patch } : r))
      };
    });
  };

  const handleUpdateRoleSlot = (roleId: string, slotId: string, patch: Partial<StaffRoleSlot>) => {
    mutatePlan(prev => {
      const currentRoles = prev.staffRoles && prev.staffRoles.length > 0 ? prev.staffRoles : createDefaultStaffRoles();
      return {
        ...prev,
        staffRoles: currentRoles.map(r => {
          if (r.id !== roleId) return r;
          return {
            ...r,
            slots: (r.slots || []).map(sl => {
              if (sl.id !== slotId) return sl;
              const merged = { ...sl, ...patch };
              // Se o nome selecionado bater com um servidor do RH, vincula ID, vínculo (Efetivo/Contrato), turno e cargo de origem automaticamente
              if (patch.staffName !== undefined) {
                const match = resolveStaffOption(patch.staffName, undefined, staffOptions);
                if (match) {
                  merged.staffId = match.id;
                  const shUp = match.shift.toUpperCase();
                  if (shUp === 'MATUTINO' || shUp === 'VESPERTINO' || shUp === 'INTEGRAL') {
                    merged.shift = shUp;
                  }
                  if (patch.bondType === undefined) {
                    const rhBond = inferBondTypeFromStaff(match);
                    if (rhBond) {
                      merged.bondType = rhBond;
                    } else if (merged.bondType === 'A_DEFINIR') {
                      merged.bondType = 'EFETIVO';
                    }
                  }
                  if (patch.originRole === undefined && !sl.originRole) {
                    const inferred = inferOriginRoleFromServerType(match.serverType);
                    if (inferred && inferred.toUpperCase() !== r.roleName.toUpperCase()) {
                      merged.originRole = inferred;
                    }
                  }
                } else {
                  merged.staffId = undefined;
                }
              }
              return merged;
            })
          };
        })
      };
    });
  };

  const handleAddStaffRole = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newRoleCode.trim();
    const roleName = newRoleName.trim().toUpperCase();
    if (!code || !roleName) return;

    const id = `role_${code.replace(/[^a-z0-9]/gi, '')}_${Date.now()}`;
    const qty = Math.max(0, Math.min(30, Math.floor(Number(newRoleQty) || 0)));
    const newItem: StaffRoleQuota = {
      id,
      code,
      roleName,
      fullTitle: newRoleFullTitle.trim() || roleName,
      category: newRoleCategory,
      quantity: qty,
      slots: buildEmptySlots(id, qty, 'INTEGRAL')
    };

    mutatePlan(prev => {
      const currentRoles = prev.staffRoles && prev.staffRoles.length > 0 ? prev.staffRoles : createDefaultStaffRoles();
      return {
        ...prev,
        staffRoles: [...currentRoles, newItem]
      };
    });

    setNewRoleCode('');
    setNewRoleName('');
    setNewRoleFullTitle('');
    setNewRoleQty(1);
    setIsAddRoleOpen(false);
  };

  const handleDeleteStaffRole = (role: StaffRoleQuota) => {
    if (!window.confirm(`Remover o cargo "${role.code} — ${role.roleName}" do quadro de lotação?`)) return;
    mutatePlan(prev => {
      const currentRoles = prev.staffRoles && prev.staffRoles.length > 0 ? prev.staffRoles : createDefaultStaffRoles();
      return {
        ...prev,
        staffRoles: currentRoles.filter(r => r.id !== role.id)
      };
    });
  };

  const handleRestoreDefaultStaffRoles = () => {
    if (!window.confirm('Restaurar a tabela oficial com os 18 cargos SEDUC-MT (34 vagas)? Os nomes preenchidos na aba de cargos serão reiniciados.')) {
      return;
    }
    mutatePlan(prev => ({
      ...prev,
      staffRoles: createDefaultStaffRoles()
    }));
  };

  const handleAutoSuggestRolesFromRH = () => {
    if (staffOptions.length === 0) {
      alert('Nenhum servidor ativo carregado do RH no momento.');
      return;
    }

    const matchRule = (roleCode: string, s: StaffOption): boolean => {
      const jf = normalizeText(s.jobFunction);
      const st = normalizeText(s.serverType);
      const combined = `${jf} ${st}`;

      switch (roleCode) {
        case '2':
          return jf.includes('diretor');
        case '3':
          return jf.includes('coordenacao pedagogica') && !jf.includes('auxiliar');
        case '15':
          return jf.includes('secretari');
        case '7':
          return (jf.includes('tae') || st.includes('tecnico') || jf.includes('secretaria') || jf.includes('auxiliar de coordenacao')) && !jf.includes('readeq') && !jf.includes('secretario');
        case '10':
          return combined.includes('nutric') || combined.includes('merend') || combined.includes('cozin');
        case '10851':
          return combined.includes('limpez') || combined.includes('manutenc') || combined.includes('servicos gerais');
        case '10714':
          return combined.includes('vigil') || combined.includes('portar');
        case '11229':
          return jf === 'apa' || jf.includes(' apa') || jf.includes('apa ');
        case '10948':
          return combined.includes('bibliotec');
        case '10770':
          return combined.includes('sala de recursos') || combined.includes('srm') || combined.includes('aee');
        case '11362':
          return combined.includes('pae') || combined.includes('cuidador') || combined.includes('apoio escolar');
        case '11417':
          return combined.includes('mediad') || combined.includes('mediac');
        case '11368':
          return combined.includes('gestor educacional') || combined.includes('gest. educ') || combined.includes('diretor militar');
        case '11369':
          return combined.includes('monitor');
        case '10945':
          return combined.includes('educarte') || combined.includes('banda') || combined.includes('fanfarra');
        case '11260':
          return combined.includes('readeq') && combined.includes('prof');
        case '11261':
          return combined.includes('readeq') && (combined.includes('tae') || combined.includes('tecnic'));
        case '11262':
          return combined.includes('readeq') && (combined.includes('aae') || combined.includes('apoio'));
        default:
          return false;
      }
    };

    const usedNames = new Set<string>();
    staffRoles.forEach(r => {
      (r.slots || []).forEach(sl => {
        if (sl.staffName.trim()) usedNames.add(normalizeText(sl.staffName));
      });
    });

    let filledCount = 0;
    const updatedRoles = staffRoles.map(role => {
      if (role.quantity <= 0) return role;
      const candidates = staffOptions.filter(
        s => !usedNames.has(normalizeText(s.name)) && matchRule(role.code, s)
      );
      if (candidates.length === 0) return role;

      let cIdx = 0;
      const nextSlots = (role.slots || []).map(sl => {
        if (sl.staffName.trim() || cIdx >= candidates.length) return sl;
        const chosen = candidates[cIdx++];
        usedNames.add(normalizeText(chosen.name));
        filledCount++;
        const shUp = chosen.shift.toUpperCase();
        const inferredOrigin = inferOriginRoleFromServerType(chosen.serverType);
        return {
          ...sl,
          staffName: chosen.name,
          staffId: chosen.id,
          originRole:
            inferredOrigin && inferredOrigin.toUpperCase() !== role.roleName.toUpperCase()
              ? inferredOrigin
              : sl.originRole,
          bondType: (inferBondTypeFromStaff(chosen) || 'A_DEFINIR') as TeacherBondType,
          shift: (shUp === 'MATUTINO' || shUp === 'VESPERTINO' || shUp === 'INTEGRAL' ? shUp : sl.shift) as AssignmentShift | 'INTEGRAL'
        };
      });

      return { ...role, slots: nextSlots };
    });

    if (filledCount === 0) {
      alert('Nenhuma nova correspondência automática encontrada no RH para as vagas em aberto.');
      return;
    }

    mutatePlan(prev => ({
      ...prev,
      staffRoles: updatedRoles
    }));
    alert(`${filledCount} vaga(s) preenchida(s) automaticamente a partir do cadastro de Servidores/RH! Revise e clique em "Salvar na Nuvem" para confirmar.`);
  };

  // =========================================================================
  // ATA AUTOMÁTICA DE ATRIBUIÇÃO (PAS SEDUC-MT)
  // =========================================================================
  const ataEntryCount = useMemo(() => {
    return buildAssignmentAtaContent({
      plan,
      activeYear,
      staffRoles,
      packageStats,
      disciplineMap,
      staffOptions
    }).totalEntriesCount;
  }, [plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions]);

  const handleUpdateAtaConfig = (patch: Partial<AssignmentAtaConfig>) => {
    mutatePlan(prev => ({
      ...prev,
      ataConfig: {
        ...createDefaultAtaConfig(activeYear),
        ...(prev.ataConfig || {}),
        ...patch
      }
    }));
  };

  const handlePrintAta = async (opts?: { skipAutoArchive?: boolean }) => {
    if (readOnly) return;
    setPrintingArchivedAta(null);
    setPrintScope('ata');

    if (!opts?.skipAutoArchive) {
      try {
        const preview = buildAssignmentAtaContent({
          plan,
          activeYear,
          staffRoles,
          packageStats,
          disciplineMap,
          staffOptions
        });
        if (preview.totalEntriesCount > 0) {
          const archivePromise = archiveAssignmentAtaToCloud({
            plan,
            activeYear,
            staffRoles,
            packageStats,
            disciplineMap,
            staffOptions,
            user,
            onSavePlanToCloud: () => handleSaveCloud(true)
          });
          await Promise.race([
            archivePromise,
            new Promise<void>(resolve => setTimeout(resolve, 2500))
          ]);
        }
      } catch (err) {
        console.warn('Falha ao arquivar ata automaticamente antes da impressão:', err);
      }
    }

    setTimeout(() => {
      window.print();
    }, 180);
  };

  const handlePrintArchivedAta = (archivedAta: ArchivedAssignmentAta) => {
    if (readOnly) return;
    setPrintingArchivedAta(archivedAta);
    setPrintScope('ata');
    setTimeout(() => {
      window.print();
    }, 180);
  };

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

  // Atribui um professor a uma célula de QUALQUER disciplina (regular ou Aulas Adicionais)
  const assignTeacherToDisciplineCell = (
    teacher: {
      teacherName: string;
      staffId?: string;
      bondType?: TeacherBondType;
      color?: string;
      points?: string;
      originRole?: string;
      exercisedFunction?: string;
    },
    disciplineId: string,
    classroomId: string,
    toggleIfSame: boolean = false,
    isAdditional: boolean = false
  ) => {
    const cleanName = teacher.teacherName.trim();
    if (!cleanName) return;
    const normTarget = normalizeText(cleanName);
    const key = makeAllocationKey(disciplineId, classroomId);

    mutatePlan(prev => {
      const disc = prev.disciplines.find(d => d.id === disciplineId);
      const weeklyHours = disc?.weeklyHours || 2;
      const nextAlloc = { ...prev.allocations };
      let nextPackages = [...prev.packages];

      let targetPkg = nextPackages.find(
        p =>
          p.disciplineId === disciplineId &&
          normalizeText(p.teacherName) === normTarget &&
          Boolean(p.isAdditional) === Boolean(isAdditional)
      );

      if (targetPkg) {
        if (toggleIfSame && nextAlloc[key] === targetPkg.id) {
          delete nextAlloc[key];
          return { ...prev, allocations: nextAlloc };
        }
        nextAlloc[key] = targetPkg.id;
        // Se for pacote complementar ou adicional criado automaticamente, acompanha a carga alocada quando ultrapassar
        if (targetPkg.name.includes('(Compl.)') || targetPkg.isAdditional) {
          const newAllocHours = Object.entries(nextAlloc).reduce((acc, [ak, pid]) => {
            if (pid !== targetPkg!.id) return acc;
            const [dId] = ak.split('::');
            const dObj = prev.disciplines.find(d => d.id === dId);
            return acc + (dObj?.weeklyHours || 0);
          }, 0);
          if (newAllocHours > targetPkg.targetHours) {
            nextPackages = nextPackages.map(p =>
              p.id === targetPkg!.id ? { ...p, targetHours: newAllocHours } : p
            );
          }
        }
        return { ...prev, packages: nextPackages, allocations: nextAlloc };
      }

      const discCount = nextPackages.filter(p => p.disciplineId === disciplineId).length;
      const sameTeacherAnyPkg = nextPackages.find(p => normalizeText(p.teacherName) === normTarget);
      const colorId =
        teacher.color ||
        sameTeacherAnyPkg?.color ||
        PACKAGE_COLOR_PALETTE[(nextPackages.length + discCount) % PACKAGE_COLOR_PALETTE.length].id;

      const matchedRh = resolveStaffOption(
        cleanName,
        teacher.staffId || sameTeacherAnyPkg?.staffId,
        staffOptions
      );
      const resolvedBond: TeacherBondType =
        inferBondTypeFromStaff(matchedRh) ||
        teacher.bondType ||
        sameTeacherAnyPkg?.bondType ||
        'A_DEFINIR';

      const newPkg: AssignmentPackage = {
        id: `pkg_${disciplineId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        disciplineId,
        name: isAdditional ? 'Aulas Adicionais' : `Pacote ${discCount + 1} (Compl.)`,
        targetHours: weeklyHours,
        teacherName: cleanName,
        staffId: matchedRh?.id || teacher.staffId || sameTeacherAnyPkg?.staffId,
        bondType: resolvedBond,
        color: colorId,
        originRole: teacher.originRole || sameTeacherAnyPkg?.originRole,
        exercisedFunction: teacher.exercisedFunction || sameTeacherAnyPkg?.exercisedFunction,
        isAdditional,
        points: teacher.points || sameTeacherAnyPkg?.points
      };

      nextPackages.push(newPkg);
      nextAlloc[key] = newPkg.id;
      return { ...prev, packages: nextPackages, allocations: nextAlloc };
    });
  };

  // Adiciona uma nova disciplina ou um pacote de Aulas Adicionais a um professor já existente
  const handleAddDisciplineToTeacher = (
    teacher: {
      displayName: string;
      staffId?: string;
      color: string;
      points?: string;
      originRole?: string;
      exercisedFunction?: string;
      bondTypes: Set<TeacherBondType>;
    },
    disciplineId: string,
    isAdditional: boolean = false
  ) => {
    if (!disciplineId) return;
    const discStat = disciplineStats.find(d => d.discipline.id === disciplineId);
    const existingInDisc = plan.packages.filter(p => p.disciplineId === disciplineId);
    const alreadyHas = existingInDisc.find(
      p =>
        normalizeText(p.teacherName) === normalizeText(teacher.displayName) &&
        Boolean(p.isAdditional) === Boolean(isAdditional)
    );
    if (alreadyHas) {
      setMatrixDisciplineFilter(disciplineId);
      setBrushPackageId(alreadyHas.id);
      setIsAdditionalBrushMode(isAdditional);
      setIsEraserActive(false);
      setSubTab('matriz');
      return;
    }

    const suggestedHours =
      discStat && discStat.plannedResidualHours > 0
        ? discStat.plannedResidualHours
        : discStat?.discipline.weeklyHours || 4;

    const matchedRh = resolveStaffOption(teacher.displayName, teacher.staffId, staffOptions);
    const primaryBond: TeacherBondType =
      inferBondTypeFromStaff(matchedRh) ||
      (teacher.bondTypes.has('CONTRATO')
        ? 'CONTRATO'
        : teacher.bondTypes.has('EFETIVO')
          ? 'EFETIVO'
          : 'A_DEFINIR');

    const newPkg: AssignmentPackage = {
      id: `pkg_${disciplineId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      disciplineId,
      name: isAdditional ? 'Aulas Adicionais' : `Pacote ${existingInDisc.length + 1} (Compl.)`,
      targetHours: suggestedHours,
      teacherName: teacher.displayName,
      staffId: matchedRh?.id || teacher.staffId,
      bondType: primaryBond,
      color: teacher.color,
      originRole: teacher.originRole,
      exercisedFunction: teacher.exercisedFunction,
      isAdditional,
      points: teacher.points
    };

    mutatePlan(prev => ({
      ...prev,
      packages: [...prev.packages, newPkg]
    }));
  };

  const handleMatrixCellClick = (disciplineId: string, classroomId: string) => {
    if (readOnly) return;
    const key = makeAllocationKey(disciplineId, classroomId);
    const currentPkgId = plan.allocations[key];
    const clickedDisc = disciplineMap.get(disciplineId);
    const clickedHours = clickedDisc?.weeklyHours || 0;

    if (isEraserActive) {
      if (currentPkgId) setCellAllocation(disciplineId, classroomId, null);
      return;
    }

    if (brushPackageId) {
      const brushPkg = packageMap.get(brushPackageId);
      if (brushPkg) {
        const currentPkg = currentPkgId ? packageMap.get(currentPkgId) : null;
        const isSameTeacher =
          !!currentPkg &&
          !!brushPkg.teacherName.trim() &&
          normalizeText(currentPkg.teacherName) === normalizeText(brushPkg.teacherName);

        // Toggle: clicar novamente em célula já atribuída ao mesmo pacote/professor limpa a célula
        if (currentPkgId === brushPackageId || isSameTeacher) {
          setCellAllocation(disciplineId, classroomId, null);
          return;
        }

        // Calcula se a nova turma excede a carga regular do docente -> roteia automaticamente para Aulas Adicionais
        const tCons = brushPkg.teacherName.trim()
          ? teacherConsolidation.find(t => t.key === normalizeText(brushPkg.teacherName))
          : null;
        const primaryRegularPkg = tCons?.packages.find(p => !p.isAdditional && !p.name.includes('(Compl.)'));
        const regularBaseLimit =
          primaryRegularPkg?.targetHours ||
          (!brushPkg.isAdditional ? brushPkg.targetHours : 0) ||
          30;
        const currentRegularAlloc = tCons?.regularAllocatedHours || 0;

        if (brushPkg.disciplineId === disciplineId) {
          if (!brushPkg.isAdditional && brushPkg.teacherName.trim()) {
            const pkgAlloc = packageStats.get(brushPkg.id)?.allocatedHours || 0;
            const exceedsPkgTarget = brushPkg.targetHours > 0 && pkgAlloc + clickedHours > brushPkg.targetHours;
            if (isAdditionalBrushMode || exceedsPkgTarget) {
              assignTeacherToDisciplineCell(brushPkg, disciplineId, classroomId, true, true);
              return;
            }
          }
          setCellAllocation(disciplineId, classroomId, brushPackageId);
          return;
        }

        if (isMultiDisciplineBrush && brushPkg.teacherName.trim()) {
          const exceedsRegularWorkload =
            regularBaseLimit > 0 &&
            (currentRegularAlloc >= regularBaseLimit ||
              currentRegularAlloc + clickedHours > Math.max(regularBaseLimit, 32));
          const shouldBeAdditional = Boolean(
            brushPkg.isAdditional || isAdditionalBrushMode || exceedsRegularWorkload
          );
          assignTeacherToDisciplineCell(brushPkg, disciplineId, classroomId, true, shouldBeAdditional);
          return;
        }
      }
    }

    // Abre seletor rápido modal na célula
    setCellPickerSearch('');
    setCellPickerAssignAsAdditional(isAdditionalBrushMode);
    setActiveCellPicker(prev =>
      prev && prev.disciplineId === disciplineId && prev.classroomId === classroomId
        ? null
        : { disciplineId, classroomId }
    );
  };

  // Separa automaticamente as turmas excedentes de um pacote regular (alloc > targetHours) para um pacote de Aulas Adicionais
  const handleSplitOverflowToAdditional = (pkg: AssignmentPackage) => {
    const disc = disciplineMap.get(pkg.disciplineId);
    const st = packageStats.get(pkg.id);
    if (!disc || !st || st.allocatedHours <= pkg.targetHours) return;

    const maxRegularClasses = Math.max(0, Math.floor(pkg.targetHours / disc.weeklyHours));
    const overflowClasses = st.classrooms.slice(maxRegularClasses);
    if (overflowClasses.length === 0) return;

    const overflowHours = overflowClasses.length * disc.weeklyHours;

    mutatePlan(prev => {
      const nextAlloc = { ...prev.allocations };
      let nextPackages = [...prev.packages];
      const normTeacher = normalizeText(pkg.teacherName);

      let adicPkg = nextPackages.find(
        p =>
          p.disciplineId === pkg.disciplineId &&
          normalizeText(p.teacherName) === normTeacher &&
          Boolean(p.isAdditional)
      );

      if (!adicPkg) {
        adicPkg = {
          id: `pkg_${pkg.disciplineId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          disciplineId: pkg.disciplineId,
          name: 'Aulas Adicionais',
          targetHours: overflowHours,
          teacherName: pkg.teacherName,
          staffId: pkg.staffId,
          bondType: pkg.bondType === 'A_DEFINIR' ? 'EFETIVO' : pkg.bondType,
          color: pkg.color,
          originRole: pkg.originRole,
          exercisedFunction: pkg.exercisedFunction,
          isAdditional: true,
          points: pkg.points
        };
        nextPackages.push(adicPkg);
      } else {
        const existingAdicAlloc = Object.entries(nextAlloc).reduce((acc, [ak, pid]) => {
          if (pid !== adicPkg!.id) return acc;
          const [dId] = ak.split('::');
          return acc + (prev.disciplines.find(d => d.id === dId)?.weeklyHours || 0);
        }, 0);
        const newTarget = Math.max(adicPkg.targetHours, existingAdicAlloc + overflowHours);
        nextPackages = nextPackages.map(p =>
          p.id === adicPkg!.id ? { ...p, targetHours: newTarget } : p
        );
      }

      overflowClasses.forEach(cls => {
        nextAlloc[makeAllocationKey(pkg.disciplineId, cls.id)] = adicPkg!.id;
      });

      return { ...prev, packages: nextPackages, allocations: nextAlloc };
    });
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

  const handleAddPackage = (disciplineId: string, isAdditional: boolean = false) => {
    const existing = plan.packages.filter(p => p.disciplineId === disciplineId);
    const nextNum = existing.length + 1;
    const discStat = disciplineStats.find(d => d.discipline.id === disciplineId);
    const suggestedHours =
      discStat && discStat.plannedResidualHours > 0
        ? discStat.plannedResidualHours
        : isAdditional
          ? discStat?.discipline.weeklyHours || 4
          : 24;
    const colorIdx = (plan.packages.length + nextNum) % PACKAGE_COLOR_PALETTE.length;

    const newPkg: AssignmentPackage = {
      id: `pkg_${disciplineId}_${Date.now()}`,
      disciplineId,
      name: isAdditional ? 'Aulas Adicionais' : `Pacote ${nextNum}`,
      targetHours: suggestedHours,
      teacherName: '',
      bondType: isAdditional ? 'EFETIVO' : 'A_DEFINIR',
      isAdditional,
      color: PACKAGE_COLOR_PALETTE[colorIdx].id
    };

    mutatePlan(prev => ({
      ...prev,
      packages: [...prev.packages, newPkg]
    }));
  };

  const handleUpdatePackage = (pkgId: string, patch: Partial<AssignmentPackage>) => {
    mutatePlan(prev => {
      let enrichedPatch = { ...patch };
      // Se o professor informado já possui pacote em outra disciplina ou cadastro no RH, mantém cor e vínculo consistentes
      if (patch.teacherName && patch.teacherName.trim()) {
        const normName = normalizeText(patch.teacherName);
        const sibling = prev.packages.find(
          p => p.id !== pkgId && normalizeText(p.teacherName) === normName
        );
        const matchedRh = resolveStaffOption(patch.teacherName, patch.staffId || sibling?.staffId, staffOptions);
        const rhBond = inferBondTypeFromStaff(matchedRh);
        if (matchedRh) {
          if (patch.staffId === undefined) enrichedPatch.staffId = matchedRh.id;
          if (rhBond) enrichedPatch.bondType = rhBond;
        }
        if (sibling) {
          if (patch.color === undefined) enrichedPatch.color = sibling.color;
          if (enrichedPatch.staffId === undefined && sibling.staffId) enrichedPatch.staffId = sibling.staffId;
          if (patch.originRole === undefined && sibling.originRole) enrichedPatch.originRole = sibling.originRole;
          if (patch.exercisedFunction === undefined && sibling.exercisedFunction) {
            enrichedPatch.exercisedFunction = sibling.exercisedFunction;
          }
        }
      }
      return {
        ...prev,
        packages: prev.packages.map(p => (p.id === pkgId ? { ...p, ...enrichedPatch } : p))
      };
    });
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
    if (readOnly) return;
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
    if (readOnly) return;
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
            const matchedRh = teacherName ? resolveStaffOption(teacherName, undefined, staffOptions) : null;
            parsedPackages.push({
              id: `pkg_imp_${parsedPackages.length + 1}_${Date.now()}`,
              disciplineId: disc.id,
              name: pkgName,
              targetHours,
              teacherName,
              staffId: matchedRh?.id,
              bondType: teacherName ? (inferBondTypeFromStaff(matchedRh) || 'A_DEFINIR') : 'A_DEFINIR',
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
    if (readOnly) return;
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
          Pacote: pkg.isAdditional ? `${pkg.name} [ADICIONAL]` : pkg.name,
          Tipo: pkg.isAdditional ? 'Aulas Adicionais' : 'Regular',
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
      Regulares_Alocado_h: t.regularAllocatedHours,
      Adicionais_Alocado_h: t.additionalAllocatedHours,
      Matutino_h: t.matutinoHours,
      Vespertino_h: t.vespertinoHours,
      Total_Alocado_h: t.allocatedHoursTotal,
      Turmas: t.classrooms
        .map(c => `${c.classroom.label} (${c.disciplineName}${c.isAdditional ? ' - ADICIONAL' : ''})`)
        .join(' | ')
    }));
    const wsProf = XLSX.utils.json_to_sheet(profRows);
    XLSX.utils.book_append_sheet(wb, wsProf, 'Resumo por Professor');

    // Aba 4: Quadro de Cargos (SEDUC-MT)
    const cargosRows = staffRoles.map(r => {
      const filledSlots = (r.slots || []).filter(s => s.staffName.trim());
      const openCount = Math.max(0, r.quantity - filledSlots.length);
      return {
        Codigo: r.code,
        Cargo: r.roleName,
        Descricao: r.fullTitle,
        Categoria: getStaffRoleCategoryMeta(r.category).label,
        Quantidade: r.quantity,
        Preenchidas: filledSlots.length,
        Em_Aberto: openCount,
        Servidores_Lotados:
          filledSlots
            .map(s => {
              const dual = resolveDualRoleInfo({
                originRole: s.originRole,
                exercisedFunction: s.exercisedFunction,
                slotRoleName: r.roleName
              });
              const dualTxt = dual.badgeLabel ? ` [${dual.badgeLabel}]` : '';
              return `${s.staffName}${dualTxt} (${s.shift} • ${BOND_LABELS[s.bondType]?.label || s.bondType})`;
            })
            .join(' | ') || (r.quantity === 0 ? 'Sem vaga prevista' : 'Vaga(s) em aberto')
      };
    });
    cargosRows.push({
      Codigo: 'TOTAL',
      Cargo: `${staffRolesSummary.totalCodes} CARGOS`,
      Descricao: 'Total Geral do Quadro de Pessoal',
      Categoria: 'TODOS',
      Quantidade: staffRolesSummary.totalQuota,
      Preenchidas: staffRolesSummary.totalFilled,
      Em_Aberto: staffRolesSummary.totalOpen,
      Servidores_Lotados: `${staffRolesSummary.pctFilled}% preenchido`
    });
    const wsCargos = XLSX.utils.json_to_sheet(cargosRows);
    XLSX.utils.book_append_sheet(wb, wsCargos, 'Quadro de Cargos');

    XLSX.writeFile(wb, `Atribuicao_Aulas_e_Cargos_${activeYear}_EE_Andre_Maggi.xlsx`);
  };

  // =========================================================================
  // RENDERIZADOR DA MATRIZ INTERATIVA POR TURNO
  // =========================================================================
  const renderInteractiveMatrix = (shift: AssignmentShift, classes: AssignmentClassroom[]) => {
    const visibleDisciplines =
      matrixDisciplineFilter === 'ALL'
        ? plan.disciplines
        : plan.disciplines.filter(d => d.id === matrixDisciplineFilter);

    const activeBrushPkg = !readOnly && brushPackageId ? packageMap.get(brushPackageId) : null;
    const teacherHighlightQuery = readOnly ? normalizeText(matrixTeacherSearch) : '';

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
          <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
            {readOnly ? (
              <>
                <Lock size={12} className="text-slate-400" /> Modo Consulta — Somente Leitura
              </>
            ) : isEraserActive
              ? 'Modo Borracha ativo: clique nas células para limpar'
              : activeBrushPkg
                ? (isAdditionalBrushMode || activeBrushPkg.isAdditional) && activeBrushPkg.teacherName.trim()
                  ? `Modo Aulas Adicionais: clique nas turmas para atribuir AULAS ADICIONAIS a ${activeBrushPkg.teacherName}`
                  : isMultiDisciplineBrush && activeBrushPkg.teacherName.trim()
                    ? `Modo Multidisciplinar: clique em qualquer turma de qualquer disciplina para atribuir a ${activeBrushPkg.teacherName}`
                    : `Modo Pincel: clique nas turmas de ${disciplineMap.get(activeBrushPkg.disciplineId)?.name} para atribuir a ${activeBrushPkg.teacherName || activeBrushPkg.name}`
                : 'Clique em qualquer célula para atribuir aulas regulares ou adicionais'}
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
                const isBrushMatch = activeBrushPkg
                  ? activeBrushPkg.disciplineId === disc.id ||
                    (isMultiDisciplineBrush && !!activeBrushPkg.teacherName.trim())
                  : false;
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

                      const isTeacherMatch =
                        Boolean(teacherHighlightQuery) &&
                        Boolean(pkg?.teacherName) &&
                        normalizeText(pkg!.teacherName).includes(teacherHighlightQuery);
                      const isDimmed = Boolean(teacherHighlightQuery) && !isTeacherMatch;

                      if (readOnly) {
                        return (
                          <td key={cls.id} className="p-1.5 text-center">
                            <div
                              className={`w-full min-h-[42px] px-1.5 py-1 rounded-xl border text-[10px] font-black leading-tight transition-all flex flex-col items-center justify-center cursor-default select-none ${
                                pkg && colorMeta
                                  ? `${colorMeta.bg} ${colorMeta.border} ${colorMeta.text} shadow-2xs`
                                  : 'bg-slate-50/70 border-dashed border-slate-200 text-slate-300'
                              } ${isTeacherMatch ? 'ring-2 ring-indigo-600 ring-offset-1 scale-[1.02]' : ''} ${
                                isDimmed ? 'opacity-30' : ''
                              }`}
                              title={
                                pkg
                                  ? `${disc.name} • ${cls.label} (${shift})\n${pkg.name}: ${pkg.teacherName || 'Vaga Aberta'} (${disc.weeklyHours}h)`
                                  : `${disc.name} • ${cls.label} (${shift}) — Vaga livre (${disc.weeklyHours}h)`
                              }
                            >
                              {pkg ? (
                                <>
                                  <span className="truncate max-w-[82px] uppercase">
                                    {shortTeacherLabel(pkg.teacherName)}
                                  </span>
                                  {pkg.isAdditional ? (
                                    <span className="px-1 py-0 rounded bg-orange-600 text-white text-[7.5px] font-black uppercase tracking-tight">
                                      + ADICIONAL
                                    </span>
                                  ) : (
                                    <span className="text-[8px] font-bold opacity-75">
                                      {pkg.name}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="text-[9px] font-bold">—</span>
                              )}
                            </div>
                          </td>
                        );
                      }

                      return (
                        <td key={cls.id} className="p-1.5 text-center">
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
                                {pkg.isAdditional ? (
                                  <span className="px-1 py-0 rounded bg-orange-600 text-white text-[7.5px] font-black uppercase tracking-tight">
                                    + ADICIONAL
                                  </span>
                                ) : (
                                  <span className="text-[8px] font-bold opacity-75">
                                    {pkg.name}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-[9px] font-bold">+ {disc.weeklyHours}h</span>
                            )}
                          </button>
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
              {plan.title} — {printScope === 'cargos' ? 'Quadro de Cargos & Funções (SEDUC-MT)' : printScope === 'aulas' ? 'Atribuição de Aulas e Pacotes' : 'Atribuição de Aulas, Pacotes e Quadro de Cargos'}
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
          {printScope !== 'cargos' && (
            <>
              <span>
                Turmas: <strong>{plan.classrooms.length}</strong> ({matutinoClasses.length} Mat / {vespertinoClasses.length} Vesp)
              </span>
              <span>
                Carga Total: <strong>{schoolSummary.totalSchoolHours}h</strong> • Alocadas: <strong>{schoolSummary.totalAllocatedHours}h ({schoolSummary.pctAllocated}%)</strong>
              </span>
            </>
          )}
          {printScope !== 'aulas' && (
            <span>
              Cargos SEDUC: <strong>{staffRolesSummary.totalCodes} códigos</strong> • Vagas: <strong>{staffRolesSummary.totalQuota}</strong> ({staffRolesSummary.totalFilled} lotadas / {staffRolesSummary.totalOpen} abertas)
            </span>
          )}
          <span>
            Emissão: {new Date().toLocaleDateString('pt-BR')}
          </span>
        </div>

        {/* Matrizes MATUTINO e VESPERTINO + Pacotes */}
        {printScope !== 'cargos' && (
          <>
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
                              {pkg.isAdditional ? ' [ADICIONAL]' : ''}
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
          </>
        )}

        {/* Tabela de QUADRO DE CARGOS & FUNÇÕES (SEDUC-MT) */}
        {printScope !== 'aulas' && (
          <div className="atribuicao-block mt-4">
            <div className="atribuicao-shift-bar bg-slate-100 border border-slate-400 border-b-0 px-3 py-1 font-black text-[11px] uppercase tracking-widest text-slate-900 flex justify-between">
              <span>Quadro de Cargos & Funções — Códigos SEDUC-MT</span>
              <span>
                {staffRolesSummary.totalCodes} cargos • {staffRolesSummary.totalQuota} vagas ({staffRolesSummary.totalFilled} lotadas)
              </span>
            </div>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 text-[9px] font-black uppercase text-slate-800">
                  <th className="border border-slate-400 px-2 py-1 text-center w-16">Código</th>
                  <th className="border border-slate-400 px-2 py-1 w-36">Cargo</th>
                  <th className="border border-slate-400 px-2 py-1 w-32">Setor</th>
                  <th className="border border-slate-400 px-1.5 py-1 text-center w-14">Qtd</th>
                  <th className="border border-slate-400 px-1.5 py-1 text-center w-14">Lotados</th>
                  <th className="border border-slate-400 px-2 py-1">Servidores Vinculados</th>
                </tr>
              </thead>
              <tbody>
                {staffRoles.map(role => {
                  const filledSlots = (role.slots || []).filter(s => s.staffName.trim());
                  const catMeta = getStaffRoleCategoryMeta(role.category);
                  return (
                    <tr key={role.id} className="text-[9.5px]">
                      <td className="border border-slate-300 px-2 py-1 text-center font-black font-mono">
                        {role.code}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 font-black uppercase">
                        {role.roleName}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-[8.5px] font-bold text-slate-600 uppercase">
                        {catMeta.shortLabel}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center font-black">
                        {role.quantity}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center font-bold">
                        {filledSlots.length}/{role.quantity}
                      </td>
                      <td className="border border-slate-300 px-2 py-1 text-[9px]">
                        {filledSlots.length > 0
                          ? filledSlots
                              .map(s => {
                                const dual = resolveDualRoleInfo({
                                  originRole: s.originRole,
                                  exercisedFunction: s.exercisedFunction,
                                  slotRoleName: role.roleName
                                });
                                const dualTxt = dual.badgeLabel ? ` [${dual.badgeLabel}]` : '';
                                return `${s.staffName}${dualTxt} (${s.shift.slice(0, 3)}${s.notes ? ` - ${s.notes}` : ''})`;
                              })
                              .join(' • ')
                          : role.quantity === 0
                            ? '—'
                            : 'Vaga(s) em aberto'}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-slate-100 text-[9.5px] font-black uppercase">
                  <td className="border border-slate-400 px-2 py-1 text-center" colSpan={3}>
                    TOTAL GERAL DO QUADRO DE CARGOS
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center">
                    {staffRolesSummary.totalQuota}
                  </td>
                  <td className="border border-slate-400 px-1.5 py-1 text-center">
                    {staffRolesSummary.totalFilled}
                  </td>
                  <td className="border border-slate-400 px-2 py-1 text-[9px]">
                    {staffRolesSummary.totalOpen} vaga(s) em aberto ({staffRolesSummary.pctFilled}% preenchido)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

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
              <p className="text-[8.5px] uppercase text-slate-500">Conferência de Atribuição de Aulas e Cargos</p>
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
          Carregando Quadro de Atribuição de Aulas e Cargos {activeYear}...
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
                    Atribuição de Aulas e Cargos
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
                  {readOnly && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-black uppercase tracking-wider">
                      <Lock size={12} /> Somente Leitura
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-medium mt-1">
                  {readOnly
                    ? 'Consulta aos quadros de aulas por turno, pacotes docentes, visão por professor e quadro de cargos da unidade escolar.'
                    : 'Quadro de aulas por turno, pacotes docentes, cargos SEDUC-MT, atas PAS automáticas e integração com o RH.'}
                </p>
              </div>
            </div>

            {!readOnly && (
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
                  onClick={() => {
                    setPrintingArchivedAta(null);
                    if (subTab === 'ata') {
                      handlePrintAta();
                    } else {
                      if (printScope === 'ata') setPrintScope('tudo');
                      setTimeout(() => window.print(), 120);
                    }
                  }}
                  title={
                    subTab === 'ata'
                      ? 'Finaliza e arquiva automaticamente a ata na nuvem antes de abrir a impressão A4'
                      : 'Imprimir quadro em folha A4'
                  }
                  className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
                >
                  <Printer size={14} /> {subTab === 'ata' ? 'Finalizar e Imprimir Ata' : 'Imprimir A4'}
                </button>

                <button
                  type="button"
                  onClick={() => handleSaveCloud(false)}
                  disabled={isSaving}
                  className={`px-4 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all disabled:opacity-50 ${
                    hasUnsavedChanges
                      ? 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white'
                      : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                  }`}
                >
                  {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                  {isSaving ? 'Salvando...' : hasUnsavedChanges ? 'Salvar na Nuvem' : 'Salvo na Nuvem'}
                </button>
              </div>
            )}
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
              ['cargos', `Quadro de Cargos (${staffRolesSummary.totalQuota})`, Briefcase],
              ...(!readOnly
                ? ([
                    ['ata', `Ata de Atribuição (${ataEntryCount})`, FileText],
                    ['estrutura', 'Turmas & Disciplinas', Settings2]
                  ] as const)
                : [])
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
            {readOnly ? (
              <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Eye size={16} className="text-indigo-600 shrink-0" />
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Filtros de Visualização
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 flex-1 sm:justify-end">
                  <div className="relative flex-1 sm:flex-initial sm:w-64">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={matrixTeacherSearch}
                      onChange={e => setMatrixTeacherSearch(e.target.value)}
                      placeholder="Destacar professor no quadro..."
                      className="w-full pl-9 pr-8 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:bg-white focus:border-indigo-400"
                    />
                    {matrixTeacherSearch && (
                      <button
                        type="button"
                        onClick={() => setMatrixTeacherSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        title="Limpar busca"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <select
                    value={matrixDisciplineFilter}
                    onChange={e => setMatrixDisciplineFilter(e.target.value)}
                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none"
                  >
                    <option value="ALL">Todas as Disciplinas ({plan.disciplines.length})</option>
                    {plan.disciplines.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.weeklyHours}h/turma)
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
            /* Barra de Ferramentas "Modo Pincel de Pacote" */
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
                      setIsMultiDisciplineBrush(v => !v);
                      setIsEraserActive(false);
                      setActiveCellPicker(null);
                    }}
                    title="Quando ativado, permite pintar o professor selecionado em turmas de qualquer outra disciplina (criando pacote complementar automático)"
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all ${
                      isMultiDisciplineBrush
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                        : 'bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                    }`}
                  >
                    <Layers size={13} /> {isMultiDisciplineBrush ? 'Multidisciplinar: ATIVO' : 'Multidisciplinar'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsAdditionalBrushMode(v => !v);
                      setIsEraserActive(false);
                      setActiveCellPicker(null);
                    }}
                    title="Quando ativado, as células clicadas com o pincel são atribuídas como Aulas Adicionais para o professor selecionado"
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all ${
                      isAdditionalBrushMode
                        ? 'bg-orange-600 text-white border-orange-700 shadow-xs'
                        : 'bg-orange-50/80 hover:bg-orange-100 text-orange-800 border-orange-200'
                    }`}
                  >
                    <Plus size={13} /> {isAdditionalBrushMode ? 'Aulas Adicionais: ATIVO' : 'Pintar Adicional'}
                  </button>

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

                  {(brushPackageId || isEraserActive || isAdditionalBrushMode) && (
                    <button
                      type="button"
                      onClick={() => {
                        setBrushPackageId(null);
                        setIsEraserActive(false);
                        setIsAdditionalBrushMode(false);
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
                        {pkg.isAdditional && (
                          <span className="px-1.5 py-0.5 rounded bg-orange-600 text-white text-[8px] font-black uppercase">
                            ADICIONAL
                          </span>
                        )}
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
            )}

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
                {readOnly
                  ? 'Visualização dos pacotes de aulas por disciplina, docentes atribuídos, turmas e aulas residuais.'
                  : 'Vincule docentes do RH (ou digite livremente) e use os botões rápidos para distribuir as turmas.'}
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

                    {!readOnly && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleAddPackage(ds.discipline.id, true)}
                          className="px-3 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-all"
                          title="Criar pacote de Aulas Adicionais para um professor nesta disciplina"
                        >
                          <Plus size={13} /> Aulas Adicionais
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddPackage(ds.discipline.id, false)}
                          className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-all"
                        >
                          <Plus size={13} /> Novo Pacote
                        </button>
                      </div>
                    )}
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
                        <div
                          key={pkg.id}
                          className={`p-4 sm:p-5 space-y-3 transition-colors ${
                            pkg.isAdditional
                              ? 'bg-orange-50/35 hover:bg-orange-50/60'
                              : 'hover:bg-slate-50/40'
                          }`}
                        >
                          {readOnly ? (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                                  <span
                                    className="w-6 h-6 rounded-xl border-2 border-white shadow-sm shrink-0"
                                    style={{ backgroundColor: cm.swatch }}
                                  />
                                  <span className="text-xs font-black text-slate-900 uppercase">
                                    {pkg.name}
                                  </span>
                                  {pkg.isAdditional && (
                                    <span className="px-2 py-0.5 rounded-lg bg-orange-600 text-white text-[9px] font-black uppercase">
                                      Adicional
                                    </span>
                                  )}
                                  <span
                                    className={`px-2.5 py-1 rounded-xl text-xs font-black uppercase border ${
                                      pkg.teacherName.trim()
                                        ? 'bg-white border-slate-200 text-slate-900'
                                        : 'bg-rose-50 border-rose-200 text-rose-700'
                                    }`}
                                  >
                                    {pkg.teacherName.trim() || 'Vaga Aberta'}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-lg border text-[9px] font-black uppercase ${
                                      BOND_LABELS[pkg.bondType]?.color || 'bg-slate-50 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    {BOND_LABELS[pkg.bondType]?.label || pkg.bondType}
                                  </span>
                                  {pkg.exercisedFunction && (
                                    <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[9px] font-black uppercase">
                                      {(pkg.originRole || 'PROFESSOR')} → {pkg.exercisedFunction}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  {(() => {
                                    if (!pkg.teacherName.trim()) return null;
                                    const tCons = teacherConsolidation.find(
                                      t => t.key === normalizeText(pkg.teacherName)
                                    );
                                    if (!tCons || tCons.disciplines.size <= 1) return null;
                                    const others = Array.from(tCons.disciplines).filter(
                                      dName => dName !== ds.discipline.name
                                    );
                                    return (
                                      <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 border border-purple-200 text-[9px] font-black uppercase">
                                        Multidisciplinar • Também em: {others.join(', ')} (Total {tCons.allocatedHoursTotal}/{tCons.targetHoursTotal}h)
                                      </span>
                                    );
                                  })()}
                                  <span
                                    className={`px-2.5 py-1 rounded-xl text-[10px] font-black whitespace-nowrap border ${
                                      isOver
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : isExact
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {alloc}/{pkg.targetHours}h
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 bg-slate-50/80 border border-slate-100 rounded-2xl px-3.5 py-2.5">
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
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-[11px] font-medium text-slate-400 italic">
                                    Nenhuma turma atribuída na matriz ainda
                                  </span>
                                )}
                              </div>
                            </>
                          ) : (
                          <>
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
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdatePackage(pkg.id, {
                                    isAdditional: !pkg.isAdditional,
                                    name: !pkg.isAdditional
                                      ? pkg.name.startsWith('Pacote')
                                        ? 'Aulas Adicionais'
                                        : pkg.name
                                      : pkg.name === 'Aulas Adicionais'
                                        ? 'Pacote Regular'
                                        : pkg.name
                                  })
                                }
                                title="Alternar entre Aulas Regulares e Aulas Adicionais"
                                className={`px-2 py-1.5 rounded-xl text-[9px] font-black uppercase border shrink-0 transition-all ${
                                  pkg.isAdditional
                                    ? 'bg-orange-600 text-white border-orange-700'
                                    : 'bg-slate-100 hover:bg-orange-50 text-slate-500 hover:text-orange-700 border-slate-200'
                                }`}
                              >
                                {pkg.isAdditional ? 'Adicional' : 'Regular'}
                              </button>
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
                              {isOver && !pkg.isAdditional && pkg.teacherName.trim() && (
                                <button
                                  type="button"
                                  onClick={() => handleSplitOverflowToAdditional(pkg)}
                                  className="px-2 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-[9px] font-black uppercase whitespace-nowrap shadow-xs transition-all"
                                  title={`Mover as ${alloc - pkg.targetHours}h excedentes para um pacote próprio de Aulas Adicionais`}
                                >
                                  Separar +{alloc - pkg.targetHours}h Adic.
                                </button>
                              )}
                            </div>

                            {/* Professor(a) + Pontuação (integrado ao RH staff e à Ata PAS) */}
                            <div className="lg:col-span-4 flex items-center gap-1.5">
                              <input
                                type="text"
                                list={`staff-list-${pkg.id}`}
                                value={pkg.teacherName}
                                onChange={e => {
                                  const val = e.target.value;
                                  const matched = resolveStaffOption(val, undefined, staffOptions);
                                  const rhBond = inferBondTypeFromStaff(matched);
                                  handleUpdatePackage(pkg.id, {
                                    teacherName: val,
                                    staffId: matched?.id,
                                    bondType: val.trim()
                                      ? rhBond || pkg.bondType
                                      : 'A_DEFINIR'
                                  });
                                }}
                                placeholder="Professor(a) (deixe vazio p/ Vaga Aberta)..."
                                className={`flex-1 min-w-0 px-3 py-2 border rounded-xl text-xs font-bold outline-none transition-all ${
                                  pkg.teacherName.trim()
                                    ? 'bg-white border-slate-200 text-slate-900 focus:border-indigo-400'
                                    : 'bg-rose-50/50 border-rose-200 text-rose-800 placeholder:text-rose-400'
                                }`}
                              />
                              <input
                                type="text"
                                value={pkg.points || ''}
                                onChange={e => handleUpdatePackage(pkg.id, { points: e.target.value })}
                                placeholder="Pts"
                                title="Pontuação no Processo de Atribuição (preenche automaticamente na Ata)"
                                className="w-16 px-2 py-2 bg-amber-50/70 border border-amber-200 rounded-xl text-center text-xs font-black text-slate-900 outline-none focus:bg-white focus:border-amber-400 shrink-0"
                              />
                              <datalist id={`staff-list-${pkg.id}`}>
                                {staffOptions.map(stOpt => (
                                  <option key={stOpt.id} value={stOpt.name}>
                                    {[stOpt.entryProfile, stOpt.jobFunction || stOpt.serverType].filter(Boolean).join(' • ')}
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

                          {/* Função Exercida / 2º Cargo do Professor (ex.: Diretor, Coordenador, Biblioteca) */}
                          {pkg.teacherName.trim() && (
                            <div className="flex flex-wrap items-center gap-2 bg-indigo-50/50 border border-indigo-100 rounded-xl px-3 py-1.5">
                              <span className="text-[9px] font-black uppercase tracking-wider text-indigo-700">
                                2º Cargo / Função Exercida (opcional):
                              </span>
                              <select
                                value={pkg.exercisedFunction || ''}
                                onChange={e =>
                                  handleUpdatePackage(pkg.id, {
                                    exercisedFunction: e.target.value,
                                    originRole: e.target.value ? pkg.originRole || 'PROFESSOR' : ''
                                  })
                                }
                                className="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-[10px] font-black uppercase text-slate-800 outline-none"
                              >
                                <option value="">Apenas Regência (Professor)</option>
                                {Array.from(
                                  new Set([...EXERCISED_FUNCTION_PRESETS, ...staffRoles.map(r => r.roleName)])
                                ).map(fn => (
                                  <option key={fn} value={fn}>
                                    Na função de {fn}
                                  </option>
                                ))}
                              </select>
                              {pkg.exercisedFunction && (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[9px] font-black uppercase">
                                  {(pkg.originRole || 'PROFESSOR')} → {pkg.exercisedFunction}
                                </span>
                              )}
                              {(() => {
                                const tCons = teacherConsolidation.find(
                                  t => t.key === normalizeText(pkg.teacherName)
                                );
                                if (!tCons || tCons.disciplines.size <= 1) return null;
                                const others = Array.from(tCons.disciplines).filter(
                                  dName => dName !== ds.discipline.name
                                );
                                return (
                                  <span className="ml-auto px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 border border-purple-200 text-[9px] font-black uppercase">
                                    Multidisciplinar • Também em: {others.join(', ')} (Total {tCons.allocatedHoursTotal}/{tCons.targetHoursTotal}h)
                                  </span>
                                );
                              })()}
                            </div>
                          )}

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
                          </>
                          )}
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
                  const hasAdditional = t.additionalTargetHours > 0 || t.additionalAllocatedHours > 0;
                  const exceedsLimit = hasAdditional
                    ? t.allocatedHoursTotal > 40 || t.targetHoursTotal > 40
                    : t.allocatedHoursTotal > 32 || t.targetHoursTotal > 32;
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
                            {t.disciplines.size > 1 && (
                              <span className="px-2 py-0.5 rounded-md border text-[9px] font-black uppercase bg-purple-50 text-purple-700 border-purple-200">
                                {t.disciplines.size} Disciplinas
                              </span>
                            )}
                            {hasAdditional && (
                              <span className="px-2 py-0.5 rounded-md border text-[9px] font-black uppercase bg-orange-50 text-orange-800 border-orange-200">
                                +{t.additionalAllocatedHours || t.additionalTargetHours}h Adicionais
                              </span>
                            )}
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
                          {hasAdditional && (
                            <div className="text-[10px] font-bold text-orange-700">
                              {t.regularAllocatedHours}h Reg. + {t.additionalAllocatedHours}h Adic.
                            </div>
                          )}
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
                              ? hasAdditional
                                ? 'Atenção: >40h'
                                : 'Atenção: >32h'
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

                      {/* Detalhamento por disciplina do docente */}
                      <div className="space-y-1.5 pt-1">
                        {t.packages.map(pkgItem => {
                          const discObj = disciplineMap.get(pkgItem.disciplineId);
                          const st = packageStats.get(pkgItem.id);
                          return (
                            <div
                              key={pkgItem.id}
                              className={`flex items-center justify-between gap-2 px-3 py-1.5 border rounded-xl text-[11px] ${
                                pkgItem.isAdditional
                                  ? 'bg-orange-50/70 border-orange-200'
                                  : 'bg-slate-50 border-slate-100'
                              }`}
                            >
                              <span className="font-black text-slate-800 truncate flex items-center gap-1.5">
                                {discObj?.name || 'Disciplina'}{' '}
                                <span className="font-semibold text-slate-400">({pkgItem.name})</span>
                                {pkgItem.isAdditional && (
                                  <span className="px-1.5 py-0.2 rounded bg-orange-600 text-white text-[8px] font-black uppercase">
                                    ADICIONAL
                                  </span>
                                )}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-black text-indigo-700">
                                  {st?.allocatedHours || 0}/{pkgItem.targetHours}h
                                </span>
                                {!readOnly && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMatrixDisciplineFilter(pkgItem.disciplineId);
                                      setBrushPackageId(pkgItem.id);
                                      setIsAdditionalBrushMode(!!pkgItem.isAdditional);
                                      setIsEraserActive(false);
                                      setSubTab('matriz');
                                    }}
                                    className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[9px] font-black uppercase"
                                    title="Alocar turmas desta disciplina na Matriz"
                                  >
                                    Alocar
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {t.classrooms.length > 0 ? (
                          t.classrooms.map((item, idx) => (
                            <span
                              key={idx}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                                item.isAdditional
                                  ? 'bg-orange-100 text-orange-900 border border-orange-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {item.classroom.label} ({item.classroom.shift.slice(0, 3)})
                              {t.disciplines.size > 1 ? ` • ${item.disciplineName}` : ''} • {item.hours}h
                              {item.isAdditional ? ' +ADIC' : ''}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">
                            Pacote reservado — turmas ainda não marcadas na matriz
                          </span>
                        )}
                      </div>

                      {/* Atalhos diretos para Aulas Adicionais e Nova Disciplina */}
                      {!readOnly && (
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[9px] font-black uppercase tracking-wider text-orange-700 shrink-0">
                            + Aulas Adicionais:
                          </span>
                          <select
                            defaultValue=""
                            onChange={e => {
                              const discId = e.target.value;
                              if (!discId) return;
                              handleAddDisciplineToTeacher(t, discId, true);
                              e.target.value = '';
                            }}
                            className="flex-1 px-2.5 py-1.5 bg-orange-50/70 border border-orange-200 rounded-xl text-[10px] font-black uppercase text-orange-950 outline-none focus:bg-white"
                          >
                            <option value="">Atribuir aulas adicionais p/ {t.displayName}...</option>
                            {plan.disciplines.map(d => (
                              <option key={d.id} value={d.id}>
                                + Adicionais de {d.name} ({d.weeklyHours}h/turma)
                              </option>
                            ))}
                          </select>
                        </div>

                        {(() => {
                          const availableDiscs = plan.disciplines.filter(d => !t.disciplineIds.has(d.id));
                          if (availableDiscs.length === 0) return null;
                          return (
                            <div className="flex items-center gap-2">
                              <span className="text-[9px] font-black uppercase tracking-wider text-indigo-600 shrink-0">
                                + Nova Disciplina:
                              </span>
                              <select
                                defaultValue=""
                                onChange={e => {
                                  const discId = e.target.value;
                                  if (!discId) return;
                                  handleAddDisciplineToTeacher(t, discId, false);
                                  e.target.value = '';
                                }}
                                className="flex-1 px-2.5 py-1.5 bg-indigo-50/60 border border-indigo-200 rounded-xl text-[10px] font-black uppercase text-indigo-900 outline-none focus:bg-white"
                              >
                                <option value="">Selecionar 2ª disciplina regular p/ {t.displayName}...</option>
                                {availableDiscs.map(d => (
                                  <option key={d.id} value={d.id}>
                                    + {d.name} ({d.weeklyHours}h/turma)
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })()}
                      </div>
                      )}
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
        {/* SUB-ABA 4: QUADRO DE CARGOS & FUNÇÕES (CÓDIGOS SEDUC-MT)          */}
        {/* ================================================================= */}
        {subTab === 'cargos' && (
          <div className="space-y-5">
            {/* Datalist global com todos os servidores ativos do RH */}
            {!readOnly && (
              <datalist id="rh-staff-roles-list">
                {staffOptions.map(so => (
                  <option key={so.id} value={so.name}>
                    {so.jobFunction ? `${so.jobFunction} • ${so.shift || 'INTEGRAL'}` : so.serverType}
                  </option>
                ))}
              </datalist>
            )}

            {/* KPIs do Quadro de Cargos */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm">
                <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                  Códigos de Cargo (SEDUC)
                </span>
                <div className="text-2xl font-black text-slate-900 mt-1">{staffRolesSummary.totalCodes}</div>
                <span className="text-[10px] font-bold text-slate-500">5 setores organizados</span>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-indigo-200/80 shadow-sm">
                <span className="text-[9px] font-black uppercase tracking-widest text-indigo-500 block">
                  Total de Vagas Previstas
                </span>
                <div className="text-2xl font-black text-indigo-900 mt-1">{staffRolesSummary.totalQuota}</div>
                <span className="text-[10px] font-bold text-indigo-600">
                  {staffRolesSummary.pctFilled}% das vagas preenchidas
                </span>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-emerald-200/80 shadow-sm">
                <span className="text-[9px] font-black uppercase tracking-widest text-emerald-600 block">
                  Servidores Lotados
                </span>
                <div className="text-2xl font-black text-emerald-700 mt-1">{staffRolesSummary.totalFilled}</div>
                <span className="text-[10px] font-bold text-emerald-600">Vinculados ao quadro</span>
              </div>

              <div className="bg-white p-4 rounded-2xl border border-amber-200/80 shadow-sm">
                <span className="text-[9px] font-black uppercase tracking-widest text-amber-600 block">
                  Vagas em Aberto
                </span>
                <div className="text-2xl font-black text-amber-800 mt-1">{staffRolesSummary.totalOpen}</div>
                <span className="text-[10px] font-bold text-amber-700">Aguardando lotação / DRE</span>
              </div>
            </div>

            {/* Barra de Ferramentas & Filtros */}
            <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Buscar código, cargo ou servidor..."
                      value={roleSearch}
                      onChange={e => setRoleSearch(e.target.value)}
                      className="pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 w-60"
                    />
                  </div>

                  <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setRoleViewMode('categorias')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                        roleViewMode === 'categorias' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <LayoutGrid size={12} /> Por Setor
                    </button>
                    <button
                      type="button"
                      onClick={() => setRoleViewMode('tabela')}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                        roleViewMode === 'tabela' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Table size={12} /> Tabela SEDUC
                    </button>
                  </div>
                </div>

                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAutoSuggestRolesFromRH}
                      className="px-3.5 py-2 bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                      title="Preencher automaticamente vagas em aberto cruzando com os servidores ativos do RH"
                    >
                      <Sparkles size={13} /> Puxar Sugestões do RH
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPrintScope('cargos');
                        setIsPreviewOpen(true);
                      }}
                      className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                    >
                      <Printer size={13} /> Imprimir Cargos A4
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsAddRoleOpen(v => !v)}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all"
                    >
                      <Plus size={13} /> Novo Cargo
                    </button>

                    <button
                      type="button"
                      onClick={handleRestoreDefaultStaffRoles}
                      className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-all"
                      title="Restaurar os 18 cargos oficiais SEDUC-MT"
                    >
                      <RotateCcw size={12} /> Padrão SEDUC
                    </button>
                  </div>
                )}
              </div>

              {/* Chips de filtro por Setor */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRoleCategoryFilter('ALL')}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all ${
                    roleCategoryFilter === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Todos os Setores ({staffRolesSummary.totalQuota} vagas)
                </button>
                {STAFF_ROLE_CATEGORIES.map(cat => {
                  const st = staffRolesSummary.byCategory[cat.id];
                  const active = roleCategoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setRoleCategoryFilter(cat.id)}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {cat.shortLabel} ({st.filled}/{st.quota})
                    </button>
                  );
                })}
              </div>

              {/* Formulário inline "+ Novo Cargo" */}
              {!readOnly && isAddRoleOpen && (
                <form
                  onSubmit={handleAddStaffRole}
                  className="mt-3 p-4 bg-indigo-50/60 border border-indigo-200 rounded-2xl grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                >
                  <div className="sm:col-span-2">
                    <label className="text-[9px] font-black uppercase text-indigo-800 block mb-1">Código *</label>
                    <input
                      type="text"
                      placeholder="Ex: 11500"
                      value={newRoleCode}
                      onChange={e => setNewRoleCode(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-black font-mono"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[9px] font-black uppercase text-indigo-800 block mb-1">Sigla Cargo *</label>
                    <input
                      type="text"
                      placeholder="Ex: PSICÓLOGO"
                      value={newRoleName}
                      onChange={e => setNewRoleName(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-black uppercase"
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[9px] font-black uppercase text-indigo-800 block mb-1">Descrição</label>
                    <input
                      type="text"
                      placeholder="Descrição completa da função"
                      value={newRoleFullTitle}
                      onChange={e => setNewRoleFullTitle(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-semibold"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[9px] font-black uppercase text-indigo-800 block mb-1">Setor</label>
                    <select
                      value={newRoleCategory}
                      onChange={e => setNewRoleCategory(e.target.value as StaffRoleCategory)}
                      className="w-full px-2.5 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold"
                    >
                      {STAFF_ROLE_CATEGORIES.map(c => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-1">
                    <label className="text-[9px] font-black uppercase text-indigo-800 block mb-1">Qtd</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={newRoleQty}
                      onChange={e => setNewRoleQty(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-black text-center"
                    />
                  </div>
                  <div className="sm:col-span-1 flex gap-1">
                    <button
                      type="submit"
                      className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center"
                      title="Adicionar cargo"
                    >
                      <Plus size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddRoleOpen(false)}
                      className="p-2 bg-white hover:bg-slate-100 text-slate-500 border border-slate-200 rounded-xl"
                      title="Cancelar"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* MODO 1: ORGANIZADO POR SETOR / CATEGORIA */}
            {roleViewMode === 'categorias' ? (
              <div className="space-y-5">
                {STAFF_ROLE_CATEGORIES.filter(
                  cat => roleCategoryFilter === 'ALL' || roleCategoryFilter === cat.id
                ).map(cat => {
                  const catRoles = filteredStaffRoles.filter(r => r.category === cat.id);
                  if (catRoles.length === 0) return null;
                  const catQuota = catRoles.reduce((acc, r) => acc + r.quantity, 0);
                  const catFilled = catRoles.reduce(
                    (acc, r) => acc + (r.slots || []).filter(s => s.staffName.trim()).length,
                    0
                  );

                  return (
                    <div
                      key={cat.id}
                      className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden"
                    >
                      <div className={`px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 ${cat.headerClass}`}>
                        <div className="flex items-center gap-2.5">
                          <span className={`px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-widest border ${cat.badgeClass}`}>
                            {cat.shortLabel}
                          </span>
                          <h3 className="text-xs sm:text-sm font-black uppercase tracking-tight">
                            {cat.label}
                          </h3>
                        </div>
                        <span className="text-[11px] font-black uppercase">
                          {catRoles.length} cargo(s) • {catFilled}/{catQuota} vagas preenchidas
                        </span>
                      </div>

                      <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {catRoles.map(role => {
                          const filledCount = (role.slots || []).filter(s => s.staffName.trim()).length;
                          const isZero = role.quantity === 0;
                          const isComplete = !isZero && filledCount >= role.quantity;

                          return (
                            <div
                              key={role.id}
                              className={`p-4 rounded-2xl border transition-all space-y-3 ${
                                isZero
                                  ? 'bg-slate-50/70 border-slate-200/80'
                                  : isComplete
                                    ? 'bg-emerald-50/30 border-emerald-200'
                                    : 'bg-white border-slate-200 hover:border-indigo-300'
                              }`}
                            >
                              {/* Cabeçalho do Cargo */}
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="px-2 py-0.5 bg-slate-900 text-white rounded-lg text-[10px] font-black font-mono">
                                      CÓD. {role.code}
                                    </span>
                                    <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                                      {role.roleName}
                                    </h4>
                                    {!isZero && (
                                      <span
                                        className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase ${
                                          isComplete
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-amber-100 text-amber-800'
                                        }`}
                                      >
                                        {filledCount}/{role.quantity} lotado(s)
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
                                    {role.fullTitle}
                                  </p>
                                </div>

                                {/* Controle de Quantidade (- / input / +) + Excluir */}
                                {readOnly ? (
                                  <span className="px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-xl text-[10px] font-black uppercase text-slate-700 shrink-0">
                                    {role.quantity} vaga(s)
                                  </span>
                                ) : (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-xl p-0.5">
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateRoleQuantity(role.id, role.quantity - 1)}
                                        className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded-lg transition-colors"
                                        title="Diminuir quantidade"
                                      >
                                        <Minus size={12} />
                                      </button>
                                      <input
                                        type="number"
                                        min={0}
                                        max={30}
                                        value={role.quantity}
                                        onChange={e => handleUpdateRoleQuantity(role.id, Number(e.target.value))}
                                        className="w-9 text-center bg-transparent text-xs font-black text-slate-900 outline-none"
                                        title="Quantidade prevista de vagas"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateRoleQuantity(role.id, role.quantity + 1)}
                                        className="p-1.5 text-slate-600 hover:text-indigo-700 hover:bg-white rounded-lg transition-colors"
                                        title="Aumentar quantidade"
                                      >
                                        <Plus size={12} />
                                      </button>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStaffRole(role)}
                                      className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                      title="Remover cargo"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </div>

                              {/* Vagas / Slots do Cargo */}
                              {role.quantity === 0 ? (
                                <div className="px-3 py-2 bg-white border border-dashed border-slate-200 rounded-xl text-[11px] text-slate-400 font-semibold flex items-center justify-between">
                                  <span>Sem vaga prevista (Quantidade = 0)</span>
                                  {!readOnly && (
                                    <button
                                      type="button"
                                      onClick={() => handleUpdateRoleQuantity(role.id, 1)}
                                      className="text-[10px] font-black uppercase text-indigo-600 hover:underline"
                                    >
                                      + Abrir 1 vaga
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {(role.slots || []).map((slot, sIdx) => {
                                    if (readOnly) {
                                      const dual = resolveDualRoleInfo({
                                        originRole: slot.originRole,
                                        exercisedFunction: slot.exercisedFunction,
                                        slotRoleName: role.roleName
                                      });
                                      const hasName = slot.staffName.trim().length > 0;
                                      return (
                                        <div
                                          key={slot.id}
                                          className="p-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl space-y-1.5"
                                        >
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                              <span className="text-[9px] font-black uppercase text-slate-400 shrink-0">
                                                Vaga {sIdx + 1}
                                              </span>
                                              <span
                                                className={`text-xs font-black uppercase truncate ${
                                                  hasName ? 'text-slate-900' : 'text-amber-700 italic font-bold'
                                                }`}
                                              >
                                                {hasName ? slot.staffName : 'Vaga em aberto'}
                                              </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                              {dual.badgeLabel && (
                                                <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[8.5px] font-black uppercase">
                                                  {dual.badgeLabel}
                                                </span>
                                              )}
                                              <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[9px] font-black uppercase text-slate-600">
                                                {slot.shift}
                                              </span>
                                              <span
                                                className={`px-2 py-0.5 rounded-md border text-[9px] font-black uppercase ${
                                                  BOND_LABELS[slot.bondType]?.color || 'bg-slate-50 text-slate-600 border-slate-200'
                                                }`}
                                              >
                                                {BOND_LABELS[slot.bondType]?.label || slot.bondType}
                                              </span>
                                            </div>
                                          </div>
                                          {slot.notes?.trim() && (
                                            <p className="text-[11px] font-medium text-slate-500 pl-1">
                                              {slot.notes}
                                            </p>
                                          )}
                                        </div>
                                      );
                                    }

                                    return (
                                    <div
                                      key={slot.id}
                                      className="p-2.5 bg-slate-50/90 border border-slate-200/80 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                                    >
                                      <div className="sm:col-span-5">
                                        <div className="flex items-center gap-1.5 mb-0.5">
                                          <span className="text-[9px] font-black uppercase text-slate-400">
                                            Vaga {sIdx + 1}
                                          </span>
                                          {!slot.staffName.trim() && (
                                            <span className="text-[8px] font-black uppercase px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded">
                                              Aberta
                                            </span>
                                          )}
                                        </div>
                                        <input
                                          type="text"
                                          list="rh-staff-roles-list"
                                          placeholder="Selecionar ou digitar servidor..."
                                          value={slot.staffName}
                                          onChange={e =>
                                            handleUpdateRoleSlot(role.id, slot.id, { staffName: e.target.value })
                                          }
                                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500/20"
                                        />
                                      </div>

                                      <div className="sm:col-span-2">
                                        <span className="text-[9px] font-black uppercase text-amber-700 block mb-0.5">
                                          Pontos
                                        </span>
                                        <input
                                          type="text"
                                          placeholder="Ex: 42"
                                          value={slot.points || ''}
                                          onChange={e =>
                                            handleUpdateRoleSlot(role.id, slot.id, { points: e.target.value })
                                          }
                                          title="Pontuação no PAS (preenche automaticamente na Ata)"
                                          className="w-full px-2 py-1.5 bg-amber-50/70 border border-amber-200 rounded-lg text-center text-xs font-black text-slate-900 outline-none focus:bg-white focus:border-amber-400"
                                        />
                                      </div>

                                      <div className="sm:col-span-3">
                                        <span className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">
                                          Turno
                                        </span>
                                        <select
                                          value={slot.shift}
                                          onChange={e =>
                                            handleUpdateRoleSlot(role.id, slot.id, {
                                              shift: e.target.value as AssignmentShift | 'INTEGRAL'
                                            })
                                          }
                                          className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-black uppercase text-slate-700 outline-none"
                                        >
                                          <option value="INTEGRAL">Integral</option>
                                          <option value="MATUTINO">Matutino</option>
                                          <option value="VESPERTINO">Vespertino</option>
                                        </select>
                                      </div>

                                      <div className="sm:col-span-2">
                                        <span className="text-[9px] font-black uppercase text-slate-400 block mb-0.5">
                                          Vínculo
                                        </span>
                                        <select
                                          value={slot.bondType}
                                          onChange={e =>
                                            handleUpdateRoleSlot(role.id, slot.id, {
                                              bondType: e.target.value as TeacherBondType
                                            })
                                          }
                                          className="w-full px-1.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-black uppercase text-slate-700 outline-none"
                                        >
                                          <option value="EFETIVO">Efetivo</option>
                                          <option value="CONTRATO">Contrato</option>
                                          <option value="A_DEFINIR">A Definir</option>
                                        </select>
                                      </div>

                                      {slot.staffName.trim() && (
                                        <>
                                          <div className="sm:col-span-6">
                                            <span className="text-[9px] font-black uppercase text-indigo-700 block mb-0.5">
                                              1º Cargo (Origem / Efetivo)
                                            </span>
                                            <select
                                              value={slot.originRole || ''}
                                              onChange={e =>
                                                handleUpdateRoleSlot(role.id, slot.id, { originRole: e.target.value })
                                              }
                                              className="w-full px-2 py-1.5 bg-indigo-50/50 border border-indigo-200/80 rounded-lg text-[10px] font-black uppercase text-slate-800 outline-none focus:bg-white"
                                            >
                                              <option value="">Mesmo da vaga ({role.roleName})</option>
                                              {Array.from(
                                                new Set([...ORIGIN_CARGO_PRESETS, ...staffRoles.map(r => r.roleName)])
                                              ).map(opt => (
                                                <option key={opt} value={opt}>
                                                  Cargo: {opt}
                                                </option>
                                              ))}
                                            </select>
                                          </div>

                                          <div className="sm:col-span-6">
                                            <div className="flex items-center justify-between mb-0.5">
                                              <span className="text-[9px] font-black uppercase text-indigo-700">
                                                2º Cargo / Função Exercida
                                              </span>
                                              {(() => {
                                                const dual = resolveDualRoleInfo({
                                                  originRole: slot.originRole,
                                                  exercisedFunction: slot.exercisedFunction,
                                                  slotRoleName: role.roleName
                                                });
                                                return dual.badgeLabel ? (
                                                  <span className="px-1.5 py-0.2 rounded bg-indigo-600 text-white text-[8px] font-black uppercase">
                                                    {dual.badgeLabel}
                                                  </span>
                                                ) : null;
                                              })()}
                                            </div>
                                            <select
                                              value={slot.exercisedFunction || ''}
                                              onChange={e =>
                                                handleUpdateRoleSlot(role.id, slot.id, {
                                                  exercisedFunction: e.target.value
                                                })
                                              }
                                              className="w-full px-2 py-1.5 bg-indigo-50/50 border border-indigo-200/80 rounded-lg text-[10px] font-black uppercase text-slate-800 outline-none focus:bg-white"
                                            >
                                              <option value="">Mesmo da vaga ({role.roleName})</option>
                                              {Array.from(
                                                new Set([...EXERCISED_FUNCTION_PRESETS, ...staffRoles.map(r => r.roleName)])
                                              ).map(opt => (
                                                <option key={opt} value={opt}>
                                                  Função: {opt}
                                                </option>
                                              ))}
                                            </select>
                                          </div>

                                          <div className="sm:col-span-12">
                                            <input
                                              type="text"
                                              placeholder="Observação opcional (ex: afastamento, turno específico, setor de readequação...)"
                                              value={slot.notes || ''}
                                              onChange={e =>
                                                handleUpdateRoleSlot(role.id, slot.id, { notes: e.target.value })
                                              }
                                              className="w-full px-2.5 py-1 bg-white/80 border border-slate-200/70 rounded-lg text-[11px] font-medium text-slate-600 outline-none"
                                            />
                                          </div>
                                        </>
                                      )}
                                    </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* MODO 2: TABELA OFICIAL NA ORDEM SEDUC (CÓDIGO | CARGO | QUANTIDADE) */
              <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Tabela Oficial SEDUC-MT — Ordem dos Códigos ({filteredStaffRoles.length} cargos)
                  </span>
                  <span className="text-xs font-black text-indigo-700">
                    Total: {filteredStaffRoles.reduce((a, r) => a + r.quantity, 0)} vagas
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[760px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                        <th className="py-3 pl-5 pr-3 w-24 text-center">Código</th>
                        <th className="py-3 px-3 w-44">Cargo</th>
                        <th className="py-3 px-3 w-40">Setor</th>
                        <th className="py-3 px-3 w-32 text-center">Quantidade</th>
                        <th className="py-3 px-3 w-24 text-center">Status</th>
                        <th className="py-3 pl-3 pr-5">Servidores Lotados</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStaffRoles.map(role => {
                        const catMeta = getStaffRoleCategoryMeta(role.category);
                        const filledSlots = (role.slots || []).filter(s => s.staffName.trim());
                        return (
                          <tr key={role.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 pl-5 pr-3 text-center font-mono font-black text-xs text-slate-900">
                              {role.code}
                            </td>
                            <td className="py-3 px-3">
                              <div className="text-xs font-black text-slate-900 uppercase">{role.roleName}</div>
                              <div className="text-[10px] font-semibold text-slate-400">{role.fullTitle}</div>
                            </td>
                            <td className="py-3 px-3">
                              {readOnly ? (
                                <span className={`inline-block px-2 py-1 rounded-lg text-[10px] font-black uppercase border ${catMeta.badgeClass}`}>
                                  {catMeta.shortLabel}
                                </span>
                              ) : (
                                <select
                                  value={role.category}
                                  onChange={e =>
                                    handleUpdateRoleMeta(role.id, { category: e.target.value as StaffRoleCategory })
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase border outline-none ${catMeta.badgeClass}`}
                                >
                                  {STAFF_ROLE_CATEGORIES.map(c => (
                                    <option key={c.id} value={c.id}>{c.shortLabel}</option>
                                  ))}
                                </select>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {readOnly ? (
                                <span className="inline-block px-2.5 py-1 bg-slate-100 border border-slate-200 rounded-xl text-xs font-black text-slate-900">
                                  {role.quantity}
                                </span>
                              ) : (
                                <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-xl p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateRoleQuantity(role.id, role.quantity - 1)}
                                    className="p-1 text-slate-600 hover:bg-white rounded-lg"
                                  >
                                    <Minus size={11} />
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    max={30}
                                    value={role.quantity}
                                    onChange={e => handleUpdateRoleQuantity(role.id, Number(e.target.value))}
                                    className="w-9 text-center bg-transparent text-xs font-black text-slate-900 outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateRoleQuantity(role.id, role.quantity + 1)}
                                    className="p-1 text-slate-600 hover:bg-white rounded-lg"
                                  >
                                    <Plus size={11} />
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center">
                              <span
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                                  role.quantity === 0
                                    ? 'bg-slate-100 text-slate-400'
                                    : filledSlots.length >= role.quantity
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {filledSlots.length}/{role.quantity}
                              </span>
                            </td>
                            <td className="py-3 pl-3 pr-5">
                              {role.quantity === 0 ? (
                                <span className="text-[11px] text-slate-400 italic">Sem vaga prevista</span>
                              ) : readOnly ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {(role.slots || []).map((slot, idx) => (
                                    <span
                                      key={slot.id}
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                                        slot.staffName.trim()
                                          ? 'bg-emerald-50/50 border-emerald-200 text-slate-900'
                                          : 'bg-slate-50 border-dashed border-slate-300 text-slate-400 italic'
                                      }`}
                                    >
                                      {slot.staffName.trim() || `Vaga ${idx + 1} (Aberta)`}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {(role.slots || []).map((slot, idx) => (
                                    <input
                                      key={slot.id}
                                      type="text"
                                      list="rh-staff-roles-list"
                                      placeholder={`Vaga ${idx + 1}...`}
                                      value={slot.staffName}
                                      onChange={e =>
                                        handleUpdateRoleSlot(role.id, slot.id, { staffName: e.target.value })
                                      }
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold outline-none w-44 ${
                                        slot.staffName.trim()
                                          ? 'bg-emerald-50/50 border-emerald-200 text-slate-900'
                                          : 'bg-slate-50 border-dashed border-slate-300 text-slate-600'
                                      }`}
                                    />
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t-2 border-slate-200 text-xs font-black uppercase text-slate-900">
                        <td className="py-3 pl-5 pr-3 text-center" colSpan={3}>
                          Total Geral
                        </td>
                        <td className="py-3 px-3 text-center text-indigo-700 text-sm">
                          {filteredStaffRoles.reduce((a, r) => a + r.quantity, 0)}
                        </td>
                        <td className="py-3 px-3 text-center text-emerald-700">
                          {filteredStaffRoles.reduce((a, r) => a + (r.slots || []).filter(s => s.staffName.trim()).length, 0)}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-[11px] text-slate-500">
                          {filteredStaffRoles.reduce(
                            (a, r) => a + Math.max(0, r.quantity - (r.slots || []).filter(s => s.staffName.trim()).length),
                            0
                          )}{' '}
                          vaga(s) em aberto
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-ABA 5: ATA AUTOMÁTICA DE ATRIBUIÇÃO (MODELO PAS SEDUC-MT)     */}
        {/* ================================================================= */}
        {!readOnly && subTab === 'ata' && (
          <AssignmentAtaPanel
            plan={plan}
            activeYear={activeYear}
            staffRoles={staffRoles}
            packageStats={packageStats}
            disciplineMap={disciplineMap}
            staffOptions={staffOptions}
            user={user}
            onUpdateAtaConfig={handleUpdateAtaConfig}
            onUpdateRoleSlot={handleUpdateRoleSlot}
            onUpdatePackage={handleUpdatePackage}
            onPrintAta={handlePrintAta}
            onPrintArchivedAta={handlePrintArchivedAta}
            onSavePlanToCloud={() => handleSaveCloud(true)}
          />
        )}

        {/* ================================================================= */}
        {/* SUB-ABA 6: ESTRUTURA (TURMAS, DISCIPLINAS & RESET)                */}
        {/* ================================================================= */}
        {!readOnly && subTab === 'estrutura' && (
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
      {!readOnly && isPreviewOpen && (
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
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center bg-white/10 p-1 rounded-xl border border-white/10">
                  {([
                    ['tudo', 'Tudo'],
                    ['aulas', 'Só Aulas'],
                    ['cargos', 'Só Cargos'],
                    ['ata', 'Ata PAS']
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPrintScope(key)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                        printScope === key ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (printScope === 'ata') {
                      handlePrintAta();
                    } else {
                      window.print();
                    }
                  }}
                  className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
                >
                  <Printer size={14} /> {printScope === 'ata' ? 'Finalizar e Imprimir PDF' : 'Imprimir / Salvar PDF'}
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
                {printScope === 'ata' ? (
                  <AssignmentAtaDocument
                    plan={plan}
                    activeYear={activeYear}
                    staffRoles={staffRoles}
                    packageStats={packageStats}
                    disciplineMap={disciplineMap}
                    staffOptions={staffOptions}
                    onUpdateAtaConfig={handleUpdateAtaConfig}
                    onUpdateRoleSlot={handleUpdateRoleSlot}
                    onUpdatePackage={handleUpdatePackage}
                  />
                ) : (
                  renderOfficialPrintDocument()
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL SELETOR RÁPIDO DE CÉLULA (SEM RECORTE + MULTIDISCIPLINAR)   */}
      {/* ================================================================= */}
      {!readOnly && activeCellPicker && (() => {
        const pickerDisc = disciplineMap.get(activeCellPicker.disciplineId);
        const pickerCls = classroomMap.get(activeCellPicker.classroomId);
        if (!pickerDisc || !pickerCls) return null;

        const currentKey = makeAllocationKey(pickerDisc.id, pickerCls.id);
        const currentPkgId = plan.allocations[currentKey];
        const discPkgs = plan.packages.filter(p => p.disciplineId === pickerDisc.id);
        const q = normalizeText(cellPickerSearch);

        const filteredDiscPkgs = discPkgs.filter(p => {
          if (!q) return true;
          return (
            normalizeText(p.teacherName).includes(q) ||
            normalizeText(p.name).includes(q)
          );
        });

        const otherDiscTeachers = teacherConsolidation.filter(t => {
          if (t.disciplineIds.has(pickerDisc.id)) return false;
          if (!q) return true;
          return (
            normalizeText(t.displayName).includes(q) ||
            (Array.from(t.disciplines) as string[]).some(d => normalizeText(d).includes(q))
          );
        });

        const existingTeacherNames = new Set(teacherConsolidation.map(t => t.key));
        const rhCandidates = staffOptions.filter(s => {
          if (existingTeacherNames.has(normalizeText(s.name))) return false;
          if (!q) return true;
          return (
            normalizeText(s.name).includes(q) ||
            normalizeText(s.jobFunction).includes(q) ||
            normalizeText(s.serverType).includes(q)
          );
        });

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden"
            onClick={() => setActiveCellPicker(null)}
          >
            <div
              className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden flex flex-col max-h-[85vh]"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300 block">
                    Atribuir Professor à Turma
                  </span>
                  <h4 className="text-sm font-black uppercase">
                    {pickerDisc.name} • {pickerCls.label} ({pickerCls.shift}) — {pickerDisc.weeklyHours}h
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCellPicker(null)}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-3 border-b border-slate-100 bg-slate-50 space-y-2">
                {/* Alternador Regular vs Aulas Adicionais */}
                <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setCellPickerAssignAsAdditional(false)}
                    className={`py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                      !cellPickerAssignAsAdditional
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Aulas Regulares
                  </button>
                  <button
                    type="button"
                    onClick={() => setCellPickerAssignAsAdditional(true)}
                    className={`py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all ${
                      cellPickerAssignAsAdditional
                        ? 'bg-orange-600 text-white shadow-xs'
                        : 'text-orange-800 hover:bg-orange-100/70'
                    }`}
                  >
                    + Aulas Adicionais
                  </button>
                </div>

                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    value={cellPickerSearch}
                    onChange={e => setCellPickerSearch(e.target.value)}
                    placeholder="Buscar professor (ex.: Marcos, Denielle, Heloiza...)"
                    className="w-full pl-8 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="p-3 overflow-y-auto custom-scrollbar space-y-3 flex-1">
                {/* 1. Pacotes da disciplina atual */}
                <div className="space-y-1">
                  <span className="px-2 text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                    {cellPickerAssignAsAdditional
                      ? `Atribuir como AULA ADICIONAL em ${pickerDisc.name}`
                      : `Pacotes de ${pickerDisc.name}`}
                  </span>
                  {filteredDiscPkgs.length === 0 ? (
                    <p className="px-2 text-[11px] text-slate-400 italic">Nenhum pacote correspondente.</p>
                  ) : (
                    filteredDiscPkgs.map(optPkg => {
                      const cm = getPackageColorMeta(optPkg.color);
                      const st = packageStats.get(optPkg.id);
                      const isSelected = currentPkgId === optPkg.id;
                      return (
                        <button
                          key={optPkg.id}
                          type="button"
                          onClick={() => {
                            if (cellPickerAssignAsAdditional && !optPkg.isAdditional && optPkg.teacherName.trim()) {
                              assignTeacherToDisciplineCell(optPkg, pickerDisc.id, pickerCls.id, false, true);
                            } else {
                              setCellAllocation(pickerDisc.id, pickerCls.id, optPkg.id);
                            }
                            setActiveCellPicker(null);
                          }}
                          className={`w-full px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between gap-2 border transition-all ${
                            cellPickerAssignAsAdditional
                              ? 'bg-orange-50/50 border-orange-200 hover:bg-orange-100/70 text-slate-900'
                              : isSelected
                                ? 'bg-indigo-50 border-indigo-300 text-indigo-900'
                                : 'bg-white border-slate-100 hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: cm.swatch }}
                            />
                            <span className="truncate uppercase">
                              {optPkg.teacherName.trim() || `${optPkg.name} (Vaga)`}
                            </span>
                            {optPkg.isAdditional ? (
                              <span className="px-1.5 py-0.2 rounded bg-orange-600 text-white text-[8px] font-black uppercase">
                                ADICIONAL
                              </span>
                            ) : (
                              <span className="text-[10px] font-semibold text-slate-400">({optPkg.name})</span>
                            )}
                          </span>
                          <span className="text-[10px] font-black text-slate-500 shrink-0">
                            {cellPickerAssignAsAdditional && !optPkg.isAdditional
                              ? '+ Adicional'
                              : `${st?.allocatedHours || 0}/${optPkg.targetHours}h`}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* 2. Professores de outras disciplinas (atribuição multidisciplinar em 1 clique) */}
                {otherDiscTeachers.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    <span className="px-2 text-[9px] font-black uppercase tracking-wider text-indigo-600 block">
                      Professores de Outras Disciplinas ({cellPickerAssignAsAdditional ? 'Como Aula Adicional' : 'Multidisciplinar'})
                    </span>
                    {otherDiscTeachers.map(t => {
                      const cm = getPackageColorMeta(t.color);
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => {
                            assignTeacherToDisciplineCell(
                              {
                                teacherName: t.displayName,
                                staffId: t.staffId,
                                color: t.color,
                                points: t.points,
                                originRole: t.originRole,
                                exercisedFunction: t.exercisedFunction,
                                bondType:
                                  inferBondTypeFromStaff(
                                    resolveStaffOption(t.displayName, t.staffId, staffOptions)
                                  ) ||
                                  (t.bondTypes.has('CONTRATO')
                                    ? 'CONTRATO'
                                    : t.bondTypes.has('EFETIVO')
                                      ? 'EFETIVO'
                                      : 'A_DEFINIR')
                              },
                              pickerDisc.id,
                              pickerCls.id,
                              false,
                              cellPickerAssignAsAdditional
                            );
                            setActiveCellPicker(null);
                          }}
                          className={`w-full px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between gap-2 border text-slate-800 transition-all ${
                            cellPickerAssignAsAdditional
                              ? 'bg-orange-50/40 hover:bg-orange-100/70 border-orange-200'
                              : 'bg-indigo-50/40 hover:bg-indigo-100/70 border-indigo-100'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: cm.swatch }}
                            />
                            <span className="truncate">
                              <span className="uppercase">{t.displayName}</span>{' '}
                              <span className="text-[10px] font-semibold text-indigo-600">
                                ({Array.from(t.disciplines).join(', ')})
                              </span>
                            </span>
                          </span>
                          <span
                            className={`text-[10px] font-black shrink-0 ${
                              cellPickerAssignAsAdditional ? 'text-orange-700' : 'text-indigo-700'
                            }`}
                          >
                            {cellPickerAssignAsAdditional ? '+ Adicional' : `+ Atribuir (${t.allocatedHoursTotal}h)`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 3. Outros servidores / professores do RH */}
                {rhCandidates.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-100">
                    <span className="px-2 text-[9px] font-black uppercase tracking-wider text-emerald-700 block">
                      Outros Professores / Servidores do RH
                    </span>
                    <div className="space-y-1 max-h-40 overflow-y-auto custom-scrollbar">
                      {rhCandidates.slice(0, 25).map(s => {
                        const rhBond = inferBondTypeFromStaff(s);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              assignTeacherToDisciplineCell(
                                {
                                  teacherName: s.name,
                                  staffId: s.id,
                                  bondType: rhBond || 'A_DEFINIR'
                                },
                                pickerDisc.id,
                                pickerCls.id,
                                false,
                                cellPickerAssignAsAdditional
                              );
                              setActiveCellPicker(null);
                            }}
                            className="w-full px-3 py-1.5 rounded-xl text-left text-[11px] font-bold flex items-center justify-between gap-2 hover:bg-emerald-50 border border-transparent hover:border-emerald-200 text-slate-700 transition-all"
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate uppercase">{s.name}</span>
                              {rhBond && (
                                <span
                                  className={`px-1.5 py-0.2 rounded border text-[8px] font-black uppercase shrink-0 ${BOND_LABELS[rhBond].color}`}
                                >
                                  {rhBond === 'CONTRATO' ? 'Contrato' : 'Efetivo'}
                                </span>
                              )}
                            </span>
                            <span className="text-[9px] font-bold text-slate-400 shrink-0 uppercase">
                              {s.jobFunction || s.serverType}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {currentPkgId && (
                <div className="p-3 border-t border-slate-100 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => {
                      setCellAllocation(pickerDisc.id, pickerCls.id, null);
                      setActiveCellPicker(null);
                    }}
                    className="w-full py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-black uppercase flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Eraser size={13} /> Remover Atribuição desta Célula
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* ÁREA EXCLUSIVA DE IMPRESSÃO A4                                    */}
      {/* ================================================================= */}
      {!readOnly && (
      <div className="hidden print:block">
        {printingArchivedAta ? (
          <ArchivedAssignmentAtaDocument ata={printingArchivedAta} />
        ) : printScope === 'ata' ? (
          <AssignmentAtaDocument
            plan={plan}
            activeYear={activeYear}
            staffRoles={staffRoles}
            packageStats={packageStats}
            disciplineMap={disciplineMap}
            staffOptions={staffOptions}
          />
        ) : (
          renderOfficialPrintDocument()
        )}
      </div>
      )}

      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 10mm;
          }
          .atribuicao-ata-print-root {
            color: #000000 !important;
            background: #ffffff !important;
            padding-bottom: 0 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .atribuicao-ata-print-root .ata-print-footer {
            position: fixed !important;
            bottom: 0 !important;
            left: 0 !important;
            right: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
            padding-top: 6px !important;
            border-top: 1px solid rgba(0, 0, 0, 0.4) !important;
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
