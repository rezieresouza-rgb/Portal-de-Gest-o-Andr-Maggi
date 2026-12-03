export type AssignmentShift = 'MATUTINO' | 'VESPERTINO';
export type TeacherBondType = 'EFETIVO' | 'CONTRATO' | 'A_DEFINIR';

export interface AssignmentClassroom {
  id: string;
  grade: string;   // ex: '6º ANO'
  section: string; // ex: 'A'
  label: string;   // ex: '6º A'
  shift: AssignmentShift;
}

export interface AssignmentDiscipline {
  id: string;
  name: string;
  weeklyHours: number;
}

export interface AssignmentPackage {
  id: string;
  disciplineId: string;
  name: string;        // ex: 'Pacote 1'
  targetHours: number; // ex: 24, 30, 32
  teacherName: string; // '' quando vaga aberta
  staffId?: string;
  bondType: TeacherBondType;
  color: string;       // hex color key from PACKAGE_COLOR_PALETTE
  originRole?: string;         // cargo efetivo / de origem (padrão 'PROFESSOR' quando há função vinculada)
  exercisedFunction?: string;  // 2º cargo / função exercida (ex: 'DIRETOR', 'COORD. PED.', 'BIBLIOTECA')
  isAdditional?: boolean;      // true quando se trata de Aulas Adicionais (extensão de jornada)
  points?: string;     // pontuação do servidor no processo de atribuição (PAS)
  notes?: string;
}

export type StaffRoleCategory =
  | 'GESTAO'
  | 'APOIO_PEDAGOGICO'
  | 'CIVICO_MILITAR'
  | 'ADMINISTRATIVO_APOIO'
  | 'READEQUADOS';

export interface StaffRoleCategoryMeta {
  id: StaffRoleCategory;
  label: string;
  shortLabel: string;
  badgeClass: string;
  headerClass: string;
  borderClass: string;
}

export const STAFF_ROLE_CATEGORIES: StaffRoleCategoryMeta[] = [
  {
    id: 'GESTAO',
    label: 'Gestão Escolar & Direção',
    shortLabel: 'Gestão',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    headerClass: 'bg-indigo-50/80 text-indigo-950',
    borderClass: 'border-indigo-200'
  },
  {
    id: 'APOIO_PEDAGOGICO',
    label: 'Apoio Pedagógico, Educação Especial & Projetos',
    shortLabel: 'Pedagógico & Projetos',
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
    headerClass: 'bg-violet-50/80 text-violet-950',
    borderClass: 'border-violet-200'
  },
  {
    id: 'CIVICO_MILITAR',
    label: 'Gestão Cívico-Militar',
    shortLabel: 'Cívico-Militar',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
    headerClass: 'bg-amber-50/80 text-amber-950',
    borderClass: 'border-amber-200'
  },
  {
    id: 'ADMINISTRATIVO_APOIO',
    label: 'Administrativo & Apoio Escolar (TAE / AAE)',
    shortLabel: 'Admin. & Apoio',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    headerClass: 'bg-emerald-50/80 text-emerald-950',
    borderClass: 'border-emerald-200'
  },
  {
    id: 'READEQUADOS',
    label: 'Servidores em Readequação Funcional',
    shortLabel: 'Readequados',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    headerClass: 'bg-rose-50/80 text-rose-950',
    borderClass: 'border-rose-200'
  }
];

export const getStaffRoleCategoryMeta = (cat?: StaffRoleCategory): StaffRoleCategoryMeta =>
  STAFF_ROLE_CATEGORIES.find(c => c.id === cat) || STAFF_ROLE_CATEGORIES[0];

export interface StaffRoleSlot {
  id: string;
  staffName: string; // '' quando vaga aberta
  staffId?: string;
  bondType: TeacherBondType;
  shift: AssignmentShift | 'INTEGRAL';
  originRole?: string;        // cargo efetivo / de origem (ex: 'TAE', 'PROFESSOR', 'AAE')
  exercisedFunction?: string; // 2º cargo ou função exercida (ex: 'SECRETÁRIO', 'DIRETOR', 'COORD. PED.', 'BIBLIOTECA')
  points?: string; // pontuação no processo de atribuição (PAS)
  notes?: string;
}

export const ORIGIN_CARGO_PRESETS: string[] = [
  'PROFESSOR',
  'TAE',
  'AAE',
  'AAE / NUTRIÇÃO',
  'AAE / LIMPEZA',
  'AAE / VIGILÂNCIA',
  'MILITAR / GESTÃO'
];

export const EXERCISED_FUNCTION_PRESETS: string[] = [
  'DIRETOR',
  'COORD. PED.',
  'SECRETÁRIO',
  'BIBLIOTECA',
  'APA',
  'SRM/PROF',
  'PAE 02',
  'MEDIAÇÃO',
  'GEST. EDUC.',
  'MONITOR',
  'EDUCARTE/PROF',
  'TAE',
  'NUTRIÇÃO',
  'LIMPEZA',
  'VIGILÂNCIA',
  'READEQ./PROF',
  'READEQ/TAE',
  'READEQ./AAE',
  'REGÊNCIA DE CLASSE'
];

export const resolveDualRoleInfo = (params: {
  originRole?: string;
  exercisedFunction?: string;
  slotRoleName?: string;
  isTeacherPackage?: boolean;
}): { origin: string; fn: string; ataPhrase: string; badgeLabel: string } => {
  const rawOrigin = String(params.originRole || '').trim();
  const rawFn = String(params.exercisedFunction || '').trim();
  const slotRole = String(params.slotRoleName || '').trim();

  let origin = rawOrigin;
  let fn = rawFn;

  if (params.isTeacherPackage) {
    if (!origin && fn) {
      origin = 'PROFESSOR';
    }
  } else {
    if (origin && !fn && slotRole && origin.toUpperCase() !== slotRole.toUpperCase()) {
      fn = slotRole;
    }
    if (!origin && fn && slotRole && fn.toUpperCase() !== slotRole.toUpperCase()) {
      origin = slotRole;
    }
  }

  if (origin && fn && origin.toUpperCase() !== fn.toUpperCase()) {
    return {
      origin,
      fn,
      ataPhrase: `, cargo ${origin} na função de ${fn}`,
      badgeLabel: `${origin} → ${fn}`
    };
  }
  if (origin && (!slotRole || origin.toUpperCase() !== slotRole.toUpperCase())) {
    return {
      origin,
      fn: '',
      ataPhrase: `, cargo ${origin}`,
      badgeLabel: origin
    };
  }
  if (fn && (!slotRole || fn.toUpperCase() !== slotRole.toUpperCase())) {
    return {
      origin: '',
      fn,
      ataPhrase: `, na função de ${fn}`,
      badgeLabel: fn
    };
  }
  return { origin: '', fn: '', ataPhrase: '', badgeLabel: '' };
};

export interface StaffRoleQuota {
  id: string;
  code: string;        // Código SEDUC-MT (ex: '2', '3', '10851', '11417')
  roleName: string;    // Sigla oficial da planilha (ex: 'DIRETOR', 'COORD. PED.')
  fullTitle: string;   // Descrição amigável do cargo
  category: StaffRoleCategory;
  quantity: number;    // Quantidade prevista de vagas
  slots: StaffRoleSlot[];
}

export const buildEmptySlots = (roleId: string, quantity: number, defaultShift: AssignmentShift | 'INTEGRAL' = 'INTEGRAL'): StaffRoleSlot[] => {
  const safeQty = Math.max(0, Math.floor(quantity || 0));
  return Array.from({ length: safeQty }, (_, idx) => ({
    id: `${roleId}_slot_${idx + 1}`,
    staffName: '',
    bondType: 'A_DEFINIR',
    shift: defaultShift,
    notes: ''
  }));
};

export const resizeRoleSlots = (role: StaffRoleQuota, nextQuantity: number): StaffRoleSlot[] => {
  const safeQty = Math.max(0, Math.floor(nextQuantity || 0));
  const current = Array.isArray(role.slots) ? [...role.slots] : [];
  if (safeQty === current.length) return current;
  if (safeQty > current.length) {
    const added: StaffRoleSlot[] = [];
    for (let i = current.length; i < safeQty; i++) {
      added.push({
        id: `${role.id}_slot_${i + 1}_${Date.now()}`,
        staffName: '',
        bondType: 'A_DEFINIR',
        shift: 'INTEGRAL',
        notes: ''
      });
    }
    return [...current, ...added];
  }
  // Ao reduzir, prioriza manter os slots já preenchidos
  const filled = current.filter(s => s.staffName.trim().length > 0);
  const empty = current.filter(s => !s.staffName.trim());
  return [...filled, ...empty].slice(0, safeQty);
};

/**
 * Quadro oficial de Cargos & Funções (Códigos SEDUC-MT) — E.E. André Antônio Maggi.
 */
export const createDefaultStaffRoles = (): StaffRoleQuota[] => {
  const defs: Array<{
    code: string;
    roleName: string;
    fullTitle: string;
    category: StaffRoleCategory;
    quantity: number;
    defaultShift?: AssignmentShift | 'INTEGRAL';
  }> = [
    { code: '2',     roleName: 'DIRETOR',       fullTitle: 'Diretor(a) Escolar',                           category: 'GESTAO',               quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '3',     roleName: 'COORD. PED.',   fullTitle: 'Coordenador(a) Pedagógico(a)',                 category: 'GESTAO',               quantity: 2, defaultShift: 'INTEGRAL' },
    { code: '7',     roleName: 'TAE',           fullTitle: 'Técnico Administrativo Educacional (TAE)',     category: 'ADMINISTRATIVO_APOIO', quantity: 2, defaultShift: 'INTEGRAL' },
    { code: '10',    roleName: 'NUTRIÇÃO',      fullTitle: 'Apoio Administrativo — Nutrição Escolar',      category: 'ADMINISTRATIVO_APOIO', quantity: 3, defaultShift: 'MATUTINO' },
    { code: '15',    roleName: 'SECRETÁRIO',    fullTitle: 'Secretário(a) Escolar',                        category: 'GESTAO',               quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '10851', roleName: 'LIMPEZA',       fullTitle: 'Apoio Administrativo — Limpeza / Manutenção',  category: 'ADMINISTRATIVO_APOIO', quantity: 5, defaultShift: 'INTEGRAL' },
    { code: '10714', roleName: 'VIGILÂNCIA',    fullTitle: 'Apoio Administrativo — Vigilância Patrimonial',category: 'ADMINISTRATIVO_APOIO', quantity: 3, defaultShift: 'INTEGRAL' },
    { code: '11229', roleName: 'APA',           fullTitle: 'Apoio Pedagógico à Aprendizagem (APA)',        category: 'APOIO_PEDAGOGICO',     quantity: 1, defaultShift: 'MATUTINO' },
    { code: '10948', roleName: 'BIBLIOTECA',    fullTitle: 'Biblioteca / Sala de Leitura',                 category: 'APOIO_PEDAGOGICO',     quantity: 0, defaultShift: 'INTEGRAL' },
    { code: '10770', roleName: 'SRM/PROF',      fullTitle: 'Sala de Recursos Multifuncionais (SRM)',       category: 'APOIO_PEDAGOGICO',     quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '11362', roleName: 'PAE 02',        fullTitle: 'Profissional de Apoio Escolar (PAE 02)',       category: 'APOIO_PEDAGOGICO',     quantity: 0, defaultShift: 'MATUTINO' },
    { code: '11417', roleName: 'MEDIAÇÃO',      fullTitle: 'Mediação Escolar / Justiça Restaurativa',      category: 'APOIO_PEDAGOGICO',     quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '11368', roleName: 'GEST. EDUC.',   fullTitle: 'Gestor(a) Educacional (Cívico-Militar)',       category: 'CIVICO_MILITAR',       quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '11369', roleName: 'MONITOR',       fullTitle: 'Monitor(a) Cívico-Militar',                    category: 'CIVICO_MILITAR',       quantity: 3, defaultShift: 'INTEGRAL' },
    { code: '10945', roleName: 'EDUCARTE/PROF', fullTitle: 'Projeto Educarte (Professor)',                 category: 'APOIO_PEDAGOGICO',     quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '11260', roleName: 'READEQ./PROF',  fullTitle: 'Professor(a) em Readequação Funcional',        category: 'READEQUADOS',          quantity: 4, defaultShift: 'INTEGRAL' },
    { code: '11261', roleName: 'READEQ/TAE',    fullTitle: 'Técnico Administrativo (TAE) Readequado',      category: 'READEQUADOS',          quantity: 1, defaultShift: 'INTEGRAL' },
    { code: '11262', roleName: 'READEQ./AAE',   fullTitle: 'Apoio Administrativo (AAE) Readequado',        category: 'READEQUADOS',          quantity: 4, defaultShift: 'INTEGRAL' }
  ];

  return defs.map(d => {
    const id = `role_${d.code}`;
    return {
      id,
      code: d.code,
      roleName: d.roleName,
      fullTitle: d.fullTitle,
      category: d.category,
      quantity: d.quantity,
      slots: buildEmptySlots(id, d.quantity, d.defaultShift || 'INTEGRAL')
    };
  });
};

export type AtaScopeMode = 'CARGOS' | 'AULAS' | 'COMPLETA';

export interface AssignmentAtaConfig {
  ataNumber: string;                // ex: '001/2026/PAS 2027'
  title: string;                    // ex: 'PROCESSO DE ATRIBUIÇÃO DE AULAS – ANO LETIVO DE 2027'
  meetingDate: string;              // YYYY-MM-DD
  meetingTime: string;              // HH:MM
  schoolAddress: string;            // endereço completo na cláusula inicial
  normativeRef: string;             // Portaria e Instrução Normativa SEDUC-MT
  scopeMode: AtaScopeMode;          // 'CARGOS' | 'AULAS' | 'COMPLETA'
  selectedRoleFilter: string;       // 'ALL' | 'MULTI' | 'CAT:READEQUADOS' | ... | role.id
  selectedRoleIds?: string[];       // lista de role.id quando selectedRoleFilter === 'MULTI'
  selectedDisciplineFilter: string; // 'ALL' | 'MULTI' | discipline.id
  selectedDisciplineIds?: string[]; // lista de discipline.id quando selectedDisciplineFilter === 'MULTI'
  classFilterMode?: 'ALL' | 'REGULAR' | 'ADICIONAL'; // filtra regulares vs aulas adicionais na Ata
  audienceClause: string;           // ex: 'que estão atribuídos em cargos de Readequação no ano de 2026,'
  introStartClause: string;         // opcional customização da frase "A atribuição iniciou..."
  extraNotes: string;               // observações/deliberações extras antes do encerramento
  secretaryName: string;            // ex: 'Jaime de Souza Costa'
  secretaryRole: string;            // ex: 'secretário escolar'
  signatureLinesCount: number;      // número de linhas em branco para assinaturas (padrão 6)
  includeNamedSignatures: boolean;  // se inclui nomes abaixo das linhas de assinatura
  sortByPoints: boolean;            // ordena servidores por maior pontuação
  showPointsPlaceholder: boolean;   // exibe "com ____ pontos" quando sem pontuação informada
}

export const createDefaultAtaConfig = (year: number = 2027): AssignmentAtaConfig => {
  const prevYear = year - 1;
  return {
    ataNumber: `001/${prevYear}/PAS ${year}`,
    title: `PROCESSO DE ATRIBUIÇÃO DE AULAS – ANO LETIVO DE ${year}`,
    meetingDate: new Date().toLocaleDateString('sv-SE'),
    meetingTime: '08:00',
    schoolAddress: 'Rua Borba Gato, número 80, Bairro da Torre, município de Colíder',
    normativeRef: `PORTARIA Nº 878/${prevYear}/GS/SEDUC/MT e INSTRUÇÃO NORMATIVA nº 008/${prevYear}/GS/SEDUC/MT`,
    scopeMode: 'COMPLETA',
    selectedRoleFilter: 'ALL',
    selectedRoleIds: [],
    selectedDisciplineFilter: 'ALL',
    selectedDisciplineIds: [],
    classFilterMode: 'ALL',
    audienceClause: '',
    introStartClause: '',
    extraNotes: '',
    secretaryName: 'Jaime de Souza Costa',
    secretaryRole: 'secretário escolar',
    signatureLinesCount: 6,
    includeNamedSignatures: false,
    sortByPoints: true,
    showPointsPlaceholder: false
  };
};

export interface ClassAssignmentPlan {
  year: number;
  title: string;
  schoolName: string;
  classrooms: AssignmentClassroom[];
  disciplines: AssignmentDiscipline[];
  packages: AssignmentPackage[];
  /** Chave: `${disciplineId}::${classroomId}` -> Valor: `packageId` */
  allocations: Record<string, string>;
  /** Quadro de Cargos & Funções (Gestão, Apoio Pedagógico, Cívico-Militar, TAE/AAE e Readequados) */
  staffRoles?: StaffRoleQuota[];
  /** Configuração e preenchimento em tempo real da Ata de Atribuição (PAS) */
  ataConfig?: AssignmentAtaConfig;
  updatedAt: string;
  updatedBy?: string;
}

export interface PackageColorOption {
  id: string;
  name: string;
  bg: string;
  border: string;
  text: string;
  swatch: string;
  printBg: string;
}

export const PACKAGE_COLOR_PALETTE: PackageColorOption[] = [
  { id: 'sky', name: 'Azul Celeste', bg: 'bg-sky-100', border: 'border-sky-300', text: 'text-sky-900', swatch: '#0ea5e9', printBg: '#e0f2fe' },
  { id: 'indigo', name: 'Índigo', bg: 'bg-indigo-100', border: 'border-indigo-300', text: 'text-indigo-900', swatch: '#6366f1', printBg: '#e0e7ff' },
  { id: 'emerald', name: 'Verde Esmeralda', bg: 'bg-emerald-100', border: 'border-emerald-300', text: 'text-emerald-900', swatch: '#10b981', printBg: '#d1fae5' },
  { id: 'amber', name: 'Âmbar', bg: 'bg-amber-100', border: 'border-amber-300', text: 'text-amber-900', swatch: '#f59e0b', printBg: '#fef3c7' },
  { id: 'rose', name: 'Rosa', bg: 'bg-rose-100', border: 'border-rose-300', text: 'text-rose-900', swatch: '#f43f5e', printBg: '#ffe4e6' },
  { id: 'violet', name: 'Violeta', bg: 'bg-violet-100', border: 'border-violet-300', text: 'text-violet-900', swatch: '#8b5cf6', printBg: '#ede9fe' },
  { id: 'teal', name: 'Turquesa', bg: 'bg-teal-100', border: 'border-teal-300', text: 'text-teal-900', swatch: '#14b8a6', printBg: '#ccfbf1' },
  { id: 'orange', name: 'Laranja', bg: 'bg-orange-100', border: 'border-orange-300', text: 'text-orange-900', swatch: '#f97316', printBg: '#ffedd5' },
  { id: 'fuchsia', name: 'Magenta', bg: 'bg-fuchsia-100', border: 'border-fuchsia-300', text: 'text-fuchsia-900', swatch: '#d946ef', printBg: '#fae8ff' },
  { id: 'lime', name: 'Lima', bg: 'bg-lime-100', border: 'border-lime-300', text: 'text-lime-900', swatch: '#84cc16', printBg: '#ecfccb' },
  { id: 'cyan', name: 'Ciano', bg: 'bg-cyan-100', border: 'border-cyan-300', text: 'text-cyan-900', swatch: '#06b6d4', printBg: '#cffafe' },
  { id: 'slate', name: 'Cinza Ardósia', bg: 'bg-slate-200', border: 'border-slate-400', text: 'text-slate-900', swatch: '#64748b', printBg: '#e2e8f0' }
];

export const getPackageColorMeta = (colorId?: string): PackageColorOption => {
  return PACKAGE_COLOR_PALETTE.find(c => c.id === colorId) || PACKAGE_COLOR_PALETTE[0];
};

export const makeAllocationKey = (disciplineId: string, classroomId: string) =>
  `${disciplineId}::${classroomId}`;

/**
 * Prévia Oficial de Atribuição 2027 baseada na planilha
 * "Prévia Atribuição 2027 - EE Andre Maggi - Colider.xlsx"
 * (16 turmas: 8 Matutino + 8 Vespertino • 8 disciplinas × 25h/turma = 400h totais).
 */
export const createDefaultAssignmentPlan = (year: number = 2027): ClassAssignmentPlan => {
  const classrooms: AssignmentClassroom[] = [
    // MATUTINO (8 turmas)
    { id: 'mat_6a', grade: '6º ANO', section: 'A', label: '6º A', shift: 'MATUTINO' },
    { id: 'mat_6b', grade: '6º ANO', section: 'B', label: '6º B', shift: 'MATUTINO' },
    { id: 'mat_7a', grade: '7º ANO', section: 'A', label: '7º A', shift: 'MATUTINO' },
    { id: 'mat_7b', grade: '7º ANO', section: 'B', label: '7º B', shift: 'MATUTINO' },
    { id: 'mat_8a', grade: '8º ANO', section: 'A', label: '8º A', shift: 'MATUTINO' },
    { id: 'mat_8b', grade: '8º ANO', section: 'B', label: '8º B', shift: 'MATUTINO' },
    { id: 'mat_9a', grade: '9º ANO', section: 'A', label: '9º A', shift: 'MATUTINO' },
    { id: 'mat_9b', grade: '9º ANO', section: 'B', label: '9º B', shift: 'MATUTINO' },
    // VESPERTINO (8 turmas)
    { id: 'vesp_6d', grade: '6º ANO', section: 'D', label: '6º D', shift: 'VESPERTINO' },
    { id: 'vesp_6e', grade: '6º ANO', section: 'E', label: '6º E', shift: 'VESPERTINO' },
    { id: 'vesp_7d', grade: '7º ANO', section: 'D', label: '7º D', shift: 'VESPERTINO' },
    { id: 'vesp_7e', grade: '7º ANO', section: 'E', label: '7º E', shift: 'VESPERTINO' },
    { id: 'vesp_8d', grade: '8º ANO', section: 'D', label: '8º D', shift: 'VESPERTINO' },
    { id: 'vesp_8e', grade: '8º ANO', section: 'E', label: '8º E', shift: 'VESPERTINO' },
    { id: 'vesp_9d', grade: '9º ANO', section: 'D', label: '9º D', shift: 'VESPERTINO' },
    { id: 'vesp_9e', grade: '9º ANO', section: 'E', label: '9º E', shift: 'VESPERTINO' }
  ];

  const disciplines: AssignmentDiscipline[] = [
    { id: 'ed_fisica', name: 'Educação Física', weeklyHours: 2 },
    { id: 'ingles', name: 'Inglês', weeklyHours: 2 },
    { id: 'lingua_port', name: 'Língua Port.', weeklyHours: 6 },
    { id: 'arte', name: 'Arte', weeklyHours: 2 },
    { id: 'matematica', name: 'Matemática', weeklyHours: 6 },
    { id: 'geografia', name: 'Geografia', weeklyHours: 2 },
    { id: 'historia', name: 'História', weeklyHours: 2 },
    { id: 'ciencias', name: 'Ciências da Nat.', weeklyHours: 3 }
  ];

  const packages: AssignmentPackage[] = [
    // Educação Física (32h totais)
    { id: 'pkg_ef_1', disciplineId: 'ed_fisica', name: 'Pacote 1', targetHours: 32, teacherName: 'Adriano', bondType: 'EFETIVO', color: 'sky' },

    // Inglês (32h totais -> 24h + 8h Residuais)
    { id: 'pkg_ing_1', disciplineId: 'ingles', name: 'Pacote 1', targetHours: 24, teacherName: 'Loide', bondType: 'EFETIVO', color: 'teal' },

    // Língua Portuguesa (96h totais -> 24h + 30h + 24h + 18h Residuais)
    { id: 'pkg_lp_1', disciplineId: 'lingua_port', name: 'Pacote 1', targetHours: 24, teacherName: 'Heloiza', bondType: 'EFETIVO', color: 'indigo' },
    { id: 'pkg_lp_2', disciplineId: 'lingua_port', name: 'Pacote 2', targetHours: 30, teacherName: 'Vagner', bondType: 'EFETIVO', color: 'violet' },
    { id: 'pkg_lp_3', disciplineId: 'lingua_port', name: 'Pacote 3', targetHours: 24, teacherName: '', bondType: 'A_DEFINIR', color: 'amber' },

    // Arte (32h totais)
    { id: 'pkg_art_1', disciplineId: 'arte', name: 'Pacote 1', targetHours: 32, teacherName: 'Danubia', bondType: 'EFETIVO', color: 'fuchsia' },

    // Matemática (96h totais -> 24h × 4)
    { id: 'pkg_mat_1', disciplineId: 'matematica', name: 'Pacote 1', targetHours: 24, teacherName: 'M. Andreia', bondType: 'EFETIVO', color: 'emerald' },
    { id: 'pkg_mat_2', disciplineId: 'matematica', name: 'Pacote 2', targetHours: 24, teacherName: 'Edna Matta', bondType: 'EFETIVO', color: 'cyan' },
    { id: 'pkg_mat_3', disciplineId: 'matematica', name: 'Pacote 3', targetHours: 24, teacherName: 'Elizaine', bondType: 'EFETIVO', color: 'orange' },
    { id: 'pkg_mat_4', disciplineId: 'matematica', name: 'Pacote 4', targetHours: 24, teacherName: 'Ana Paula', bondType: 'CONTRATO', color: 'rose' },

    // Geografia (32h totais -> 24h + 8h Residuais)
    { id: 'pkg_geo_1', disciplineId: 'geografia', name: 'Pacote 1', targetHours: 24, teacherName: 'Denielle', bondType: 'EFETIVO', color: 'lime' },

    // História (32h totais -> 24h + 8h Residuais)
    { id: 'pkg_his_1', disciplineId: 'historia', name: 'Pacote 1', targetHours: 24, teacherName: 'Marcos', bondType: 'EFETIVO', color: 'amber' },

    // Ciências da Natureza (48h totais -> 24h + 24h)
    { id: 'pkg_cie_1', disciplineId: 'ciencias', name: 'Pacote 1', targetHours: 24, teacherName: 'Fabiana', bondType: 'EFETIVO', color: 'teal' },
    { id: 'pkg_cie_2', disciplineId: 'ciencias', name: 'Pacote 2', targetHours: 24, teacherName: 'Edilson', bondType: 'EFETIVO', color: 'sky' }
  ];

  // Pacotes de 32h integrais (todas as 16 turmas: Educação Física e Arte) podem começar já prontos ou livres;
  // mantemos allocations vazio inicialmente para fiel correspondência à prévia, com botão de 1 clique "Alocar Todas" em cada pacote!
  return {
    year,
    title: `QUADRO DE AULAS ${year}`,
    schoolName: 'ESCOLA ESTADUAL CÍVICO-MILITAR ANDRÉ ANTÔNIO MAGGI - COLÍDER',
    classrooms,
    disciplines,
    packages,
    allocations: {},
    staffRoles: createDefaultStaffRoles(),
    ataConfig: createDefaultAtaConfig(year),
    updatedAt: new Date().toISOString()
  };
};
