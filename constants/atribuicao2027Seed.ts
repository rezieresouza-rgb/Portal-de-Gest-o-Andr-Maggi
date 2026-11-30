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
  notes?: string;
}

export interface ClassAssignmentPlan {
  year: number;
  title: string;
  schoolName: string;
  classrooms: AssignmentClassroom[];
  disciplines: AssignmentDiscipline[];
  packages: AssignmentPackage[];
  /** Chave: `${disciplineId}::${classroomId}` -> Valor: `packageId` */
  allocations: Record<string, string>;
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
    { id: 'pkg_mat_4', disciplineId: 'matematica', name: 'Pacote 4', targetHours: 24, teacherName: 'Ana Paula', bondType: 'EFETIVO', color: 'rose' },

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
    updatedAt: new Date().toISOString()
  };
};
