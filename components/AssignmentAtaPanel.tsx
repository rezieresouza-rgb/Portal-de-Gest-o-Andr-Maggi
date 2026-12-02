import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Printer,
  Copy,
  Check,
  BookMarked,
  Sparkles,
  Loader2,
  CheckCircle2,
  Users,
  Briefcase,
  Layers,
  Award,
  Edit3,
  Eye,
  Trash2,
  RefreshCw,
  X,
  Calendar,
  Clock,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import {
  AssignmentAtaConfig,
  AssignmentClassroom,
  AssignmentDiscipline,
  AssignmentPackage,
  AssignmentShift,
  AtaScopeMode,
  ClassAssignmentPlan,
  STAFF_ROLE_CATEGORIES,
  ORIGIN_CARGO_PRESETS,
  EXERCISED_FUNCTION_PRESETS,
  StaffRoleCategory,
  StaffRoleQuota,
  StaffRoleSlot,
  createDefaultAtaConfig,
  getStaffRoleCategoryMeta,
  resolveDualRoleInfo
} from '../constants/atribuicao2027Seed';

export interface AtaStaffDirectoryEntry {
  id: string;
  name: string;
  cpf?: string;
  registration?: string;
  jobFunction: string;
  serverType: string;
  shift: string;
}

export interface PackageAllocatedStats {
  allocatedHours: number;
  classrooms: AssignmentClassroom[];
  matutinoHours: number;
  vespertinoHours: number;
}

export interface AtaRenderedLine {
  key: string;
  kind: 'ROLE' | 'PACKAGE';
  parentId: string;
  itemId: string;
  slotRoleName?: string;
  name: string;
  docsPhrase: string;
  originRole: string;
  exercisedFunction: string;
  dualRolePhrase: string;
  points: string;
  afterPointsText: string;
  text: string;
}

export interface AtaRenderedGroup {
  groupKey: string;
  groupTitle: string;
  isCargo: boolean;
  lines: AtaRenderedLine[];
}

// =========================================================================
// UTILITÁRIOS DE DATA, HORA E TEXTO POR EXTENSO (PT-BR OFICIAL)
// =========================================================================
const UNITS_PT = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
  'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'
];
const TENS_PT = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const MONTHS_PT = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
];

const intToWordsPt = (n: number): string => {
  if (n < 0 || !Number.isFinite(n)) return String(n);
  if (n < 20) return UNITS_PT[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const u = n % 10;
    return u === 0 ? TENS_PT[t] : `${TENS_PT[t]} e ${UNITS_PT[u]}`;
  }
  if (n >= 2000 && n < 2100) {
    const rem = n - 2000;
    return rem === 0 ? 'dois mil' : `dois mil e ${intToWordsPt(rem)}`;
  }
  return String(n);
};

export const formatDateOpeningPt = (dateStr: string): string => {
  const clean = String(dateStr || '').split('T')[0];
  const parts = clean.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    return 'Aos ____ dias do mês de ____________ de dois mil e vinte e seis';
  }
  const [year, month, day] = parts;
  const monthName = MONTHS_PT[month - 1] || 'dezembro';
  const yearWords = intToWordsPt(year);
  if (day === 1) {
    return `Ao primeiro dia do mês de ${monthName} de ${yearWords}`;
  }
  return `Aos ${intToWordsPt(day)} dias do mês de ${monthName} de ${yearWords}`;
};

export const formatTimeWordsPt = (timeStr: string): string => {
  const m = String(timeStr || '08:00').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 'às oito horas';
  const h = Number(m[1]);
  const min = Number(m[2]);

  const hourWord = h === 1 ? 'uma hora' : h === 2 ? 'duas horas' : `${intToWordsPt(h)} horas`;
  const prep = h === 1 ? 'à' : 'às';
  if (min === 0) return `${prep} ${hourWord}`;
  const minWord = min === 1 ? 'um minuto' : `${intToWordsPt(min)} minutos`;
  return `${prep} ${hourWord} e ${minWord}`;
};

const formatShiftWords = (shift: AssignmentShift | 'INTEGRAL'): string => {
  if (shift === 'MATUTINO') return 'o turno matutino';
  if (shift === 'VESPERTINO') return 'o turno vespertino';
  return 'o período integral (matutino e vespertino)';
};

const parsePointsNumeric = (pts?: string): number => {
  if (!pts) return -1;
  const cleaned = String(pts).replace(/\s/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isNaN(num) ? -1 : num;
};

const formatPointsPhrase = (points?: string, showPlaceholder?: boolean): string => {
  const clean = String(points || '').trim();
  if (!clean) {
    return showPlaceholder ? ', com ____ pontos' : '';
  }
  const num = parsePointsNumeric(clean);
  const unit = num === 1 ? 'ponto' : 'pontos';
  return `, com ${clean} ${unit}`;
};

const normalizeNameForLookup = (s?: string): string =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .trim();

const formatCpfDisplay = (raw?: string): string => {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 9 && digits.length <= 11) {
    const padded = digits.padStart(11, '0');
    return `${padded.slice(0, 3)}.${padded.slice(3, 6)}.${padded.slice(6, 9)}-${padded.slice(9, 11)}`;
  }
  return clean;
};

const resolveStaffFromDirectory = (
  rawName: string,
  staffId: string | undefined,
  staffOptions: AtaStaffDirectoryEntry[]
): AtaStaffDirectoryEntry | null => {
  if (!staffOptions || staffOptions.length === 0) return null;

  // 1. Correspondência exata por ID do RH
  if (staffId) {
    const byId = staffOptions.find(s => String(s.id) === String(staffId));
    if (byId) return byId;
  }

  const targetNorm = normalizeNameForLookup(rawName);
  if (!targetNorm) return null;

  // 2. Correspondência exata por nome completo normalizado
  const exact = staffOptions.find(s => normalizeNameForLookup(s.name) === targetNorm);
  if (exact) return exact;

  // 3. Correspondência inequívoca por primeiro nome / iniciais (ex: "Heloiza", "M. Andreia", "Edna Matta")
  const tokens = targetNorm.split(' ').filter(Boolean);
  if (tokens.length === 0) return null;

  const candidates = staffOptions.filter(s => {
    const staffTokens = normalizeNameForLookup(s.name).split(' ').filter(Boolean);
    return tokens.every(tk => {
      if (tk.length === 1) {
        // Inicial como "M" em "M. Andreia"
        return staffTokens.some(st => st.startsWith(tk));
      }
      return staffTokens.some(st => st === tk || st.startsWith(tk));
    });
  });

  if (candidates.length === 1) return candidates[0];

  // Se houver mais de um, tenta casar exatamente pelo primeiro nome completo
  if (candidates.length > 1 && tokens[0].length > 1) {
    const firstExact = candidates.filter(s => normalizeNameForLookup(s.name).startsWith(tokens[0] + ' '));
    if (firstExact.length === 1) return firstExact[0];
  }

  return null;
};

const formatIdentityDocsPhrase = (staff: AtaStaffDirectoryEntry | null): string => {
  if (!staff) return '';
  const cpf = formatCpfDisplay(staff.cpf);
  const reg = String(staff.registration || '').trim();
  const parts: string[] = [];
  if (cpf) parts.push(`CPF nº ${cpf}`);
  if (reg) parts.push(`matrícula nº ${reg}`);
  return parts.length > 0 ? `, ${parts.join(', ')}` : '';
};

// =========================================================================
// CONSTRUTOR REATIVO DOS DADOS DA ATA (COMPARTILHADO ENTRE TELA E PRINT)
// =========================================================================
export const buildAssignmentAtaContent = (params: {
  plan: ClassAssignmentPlan;
  activeYear: number;
  staffRoles: StaffRoleQuota[];
  packageStats: Map<string, PackageAllocatedStats>;
  disciplineMap: Map<string, AssignmentDiscipline>;
  staffOptions?: AtaStaffDirectoryEntry[];
}) => {
  const { plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions = [] } = params;
  const cfg: AssignmentAtaConfig = {
    ...createDefaultAtaConfig(activeYear),
    ...(plan.ataConfig || {})
  };

  const groups: AtaRenderedGroup[] = [];
  const participantNames: Array<{ name: string; role: string; cpf?: string; registration?: string }> = [];
  const participantIndexByKey = new Map<string, number>();

  const registerParticipant = (name: string, role: string, staff: AtaStaffDirectoryEntry | null) => {
    const displayName = staff?.name ? staff.name.trim() : name.trim();
    const k = displayName.toUpperCase();
    if (!k) return;
    const existingIdx = participantIndexByKey.get(k);
    if (existingIdx !== undefined) {
      const existing = participantNames[existingIdx];
      if (role && !existing.role.toUpperCase().includes(role.toUpperCase())) {
        // Mescla segunda disciplina / cargo no mesmo signatário sem duplicar linha de assinatura
        const cleanAdd = role.replace(/^Professor\(a\)\s*—\s*/i, '');
        if (existing.role.startsWith('Professor(a) —') && role.startsWith('Professor(a) —')) {
          existing.role = `${existing.role} / ${cleanAdd}`;
        } else {
          existing.role = `${existing.role} • ${role}`;
        }
      }
      return;
    }
    participantIndexByKey.set(k, participantNames.length);
    participantNames.push({
      name: displayName,
      role,
      cpf: formatCpfDisplay(staff?.cpf),
      registration: String(staff?.registration || '').trim()
    });
  };

  // 1) CARGOS & FUNÇÕES
  if (cfg.scopeMode === 'CARGOS' || cfg.scopeMode === 'COMPLETA') {
    const selectedMultiIds = new Set(cfg.selectedRoleIds || []);
    const targetRoles = staffRoles.filter(r => {
      if (cfg.selectedRoleFilter === 'ALL') return true;
      if (cfg.selectedRoleFilter === 'MULTI') {
        return selectedMultiIds.size === 0 ? true : selectedMultiIds.has(r.id);
      }
      if (cfg.selectedRoleFilter.startsWith('CAT:')) {
        const cat = cfg.selectedRoleFilter.replace('CAT:', '') as StaffRoleCategory;
        return r.category === cat;
      }
      return r.id === cfg.selectedRoleFilter;
    });

    targetRoles.forEach(role => {
      const filled = (role.slots || []).filter(s => s.staffName.trim().length > 0);
      if (filled.length === 0) return;

      const ordered = cfg.sortByPoints
        ? [...filled].sort((a, b) => parsePointsNumeric(b.points) - parsePointsNumeric(a.points))
        : filled;

      const lines = ordered.map(slot => {
        const matchedStaff = resolveStaffFromDirectory(slot.staffName, slot.staffId, staffOptions);
        const fullName = matchedStaff?.name ? matchedStaff.name.trim() : slot.staffName.trim();
        const docsPhrase = formatIdentityDocsPhrase(matchedStaff);
        const dual = resolveDualRoleInfo({
          originRole: slot.originRole,
          exercisedFunction: slot.exercisedFunction,
          slotRoleName: role.roleName,
          isTeacherPackage: false
        });
        const ptsPhrase = formatPointsPhrase(slot.points, cfg.showPointsPlaceholder);
        const shiftText = formatShiftWords(slot.shift);
        const notesText = slot.notes?.trim() ? ` (${slot.notes.trim()})` : '';
        const afterPointsText = `, atribuiu para ${shiftText}${notesText};`;
        const participantRoleLabel = dual.badgeLabel
          ? `${dual.origin || role.roleName}${dual.fn ? ` — Função: ${dual.fn}` : ''} (Cód. ${role.code})`
          : `${role.roleName} (Cód. ${role.code})`;
        registerParticipant(fullName, participantRoleLabel, matchedStaff);
        return {
          key: `${role.id}_${slot.id}`,
          kind: 'ROLE' as const,
          parentId: role.id,
          itemId: slot.id,
          slotRoleName: role.roleName,
          name: fullName,
          docsPhrase,
          originRole: slot.originRole || '',
          exercisedFunction: slot.exercisedFunction || '',
          dualRolePhrase: dual.ataPhrase,
          points: slot.points || '',
          afterPointsText,
          text: `${fullName}${docsPhrase}${dual.ataPhrase}${ptsPhrase}${afterPointsText}`
        };
      });

      groups.push({
        groupKey: role.id,
        groupTitle: `${role.roleName} (${role.fullTitle} — Cód. ${role.code})`,
        isCargo: true,
        lines
      });
    });
  }

  // 2) AULAS / PROFESSORES
  if (cfg.scopeMode === 'AULAS' || cfg.scopeMode === 'COMPLETA') {
    const selectedMultiDiscIds = new Set(cfg.selectedDisciplineIds || []);
    const targetDisciplines = plan.disciplines.filter(d => {
      if (cfg.selectedDisciplineFilter === 'ALL') return true;
      if (cfg.selectedDisciplineFilter === 'MULTI') {
        return selectedMultiDiscIds.size === 0 ? true : selectedMultiDiscIds.has(d.id);
      }
      return d.id === cfg.selectedDisciplineFilter;
    });

    const classFilter = cfg.classFilterMode || 'ALL';
    targetDisciplines.forEach(disc => {
      const discPackages = plan.packages.filter(p => {
        if (p.disciplineId !== disc.id || p.teacherName.trim().length === 0) return false;
        const stCheck = packageStats.get(p.id);
        const allocCheck = stCheck?.allocatedHours || 0;
        // Só inclui na Ata professores que de fato receberam aulas/turmas na matriz
        if (allocCheck <= 0) return false;
        const hasOverflowAdditional = !p.isAdditional && p.targetHours > 0 && allocCheck > p.targetHours;
        if (classFilter === 'REGULAR') return !p.isAdditional;
        if (classFilter === 'ADICIONAL') return !!p.isAdditional || hasOverflowAdditional;
        return true;
      });
      if (discPackages.length === 0) return;

      const orderedPkgs = cfg.sortByPoints
        ? [...discPackages].sort((a, b) => parsePointsNumeric(b.points) - parsePointsNumeric(a.points))
        : discPackages;

      const lines = orderedPkgs.map(pkg => {
        const matchedStaff = resolveStaffFromDirectory(pkg.teacherName, pkg.staffId, staffOptions);
        const fullName = matchedStaff?.name ? matchedStaff.name.trim() : pkg.teacherName.trim();
        const docsPhrase = formatIdentityDocsPhrase(matchedStaff);
        const dual = resolveDualRoleInfo({
          originRole: pkg.originRole,
          exercisedFunction: pkg.exercisedFunction,
          isTeacherPackage: true
        });
        const st = packageStats.get(pkg.id);
        const ptsPhrase = formatPointsPhrase(pkg.points, cfg.showPointsPlaceholder);
        const matClasses = (st?.classrooms || []).filter(c => c.shift === 'MATUTINO').map(c => c.label);
        const vespClasses = (st?.classrooms || []).filter(c => c.shift === 'VESPERTINO').map(c => c.label);
        const totalAlloc = st?.allocatedHours || 0;
        const overflowAdditional =
          !pkg.isAdditional && pkg.targetHours > 0 && totalAlloc > pkg.targetHours
            ? totalAlloc - pkg.targetHours
            : 0;

        let hoursDesc = '';
        if (pkg.isAdditional) {
          hoursDesc = `${totalAlloc} aulas adicionais de ${disc.name}`;
        } else if (overflowAdditional > 0) {
          if (classFilter === 'ADICIONAL') {
            hoursDesc = `${overflowAdditional} aulas adicionais de ${disc.name}`;
          } else if (classFilter === 'REGULAR') {
            hoursDesc = `${pkg.targetHours} aulas regulares de ${disc.name}`;
          } else {
            hoursDesc = `${pkg.targetHours} aulas regulares e ${overflowAdditional} aulas adicionais de ${disc.name}`;
          }
        } else {
          hoursDesc = `${totalAlloc} aulas de ${disc.name}`;
        }

        let assignmentPhrase = '';
        if (totalAlloc > 0) {
          if (matClasses.length > 0 && vespClasses.length > 0) {
            assignmentPhrase = `atribuiu ${hoursDesc}, sendo ${st?.matutinoHours || 0}h no turno matutino (${matClasses.join(', ')}) e ${st?.vespertinoHours || 0}h no turno vespertino (${vespClasses.join(', ')})`;
          } else if (matClasses.length > 0) {
            assignmentPhrase = `atribuiu ${hoursDesc} para o turno matutino (${matClasses.join(', ')})`;
          } else {
            assignmentPhrase = `atribuiu ${hoursDesc} para o turno vespertino (${vespClasses.join(', ')})`;
          }
        } else {
          assignmentPhrase = pkg.isAdditional
            ? `atribuiu ${pkg.targetHours} aulas adicionais (${pkg.name}) de ${disc.name}`
            : `atribuiu o ${pkg.name} (${pkg.targetHours}h) de ${disc.name}`;
        }

        const notesText = pkg.notes?.trim() ? ` — ${pkg.notes.trim()}` : '';
        const afterPointsText = `, ${assignmentPhrase}${notesText};`;
        const discLabel =
          pkg.isAdditional || (classFilter === 'ADICIONAL' && overflowAdditional > 0)
            ? `${disc.name} (Adicionais)`
            : overflowAdditional > 0
              ? `${disc.name} (Reg. + Adicionais)`
              : disc.name;
        const participantRoleLabel = dual.fn
          ? `Professor(a) — ${discLabel} • Função: ${dual.fn}`
          : `Professor(a) — ${discLabel}`;
        registerParticipant(fullName, participantRoleLabel, matchedStaff);

        return {
          key: pkg.id,
          kind: 'PACKAGE' as const,
          parentId: disc.id,
          itemId: pkg.id,
          name: fullName,
          docsPhrase,
          originRole: pkg.originRole || '',
          exercisedFunction: pkg.exercisedFunction || '',
          dualRolePhrase: dual.ataPhrase,
          points: pkg.points || '',
          afterPointsText,
          text: `${fullName}${docsPhrase}${dual.ataPhrase}${ptsPhrase}${afterPointsText}`
        };
      });

      groups.push({
        groupKey: disc.id,
        groupTitle: `Disciplina de ${disc.name}`,
        isCargo: false,
        lines
      });
    });
  }

  // Determinar texto automático da frase "A atribuição iniciou..."
  let autoIntroStart = '';
  if (cfg.introStartClause.trim()) {
    autoIntroStart = cfg.introStartClause.trim();
  } else if (cfg.scopeMode === 'CARGOS') {
    if (cfg.selectedRoleFilter === 'MULTI' && (cfg.selectedRoleIds || []).length > 0) {
      const names = staffRoles
        .filter(r => (cfg.selectedRoleIds || []).includes(r.id))
        .map(r => r.roleName);
      const joinedNames =
        names.length > 1
          ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
          : names[0] || 'lotação escolar';
      autoIntroStart = `A atribuição iniciou pelos(as) servidores(as) dos cargos de ${joinedNames}, ficando da seguinte maneira:`;
    } else if (cfg.selectedRoleFilter.startsWith('CAT:')) {
      const cat = cfg.selectedRoleFilter.replace('CAT:', '') as StaffRoleCategory;
      const catMeta = getStaffRoleCategoryMeta(cat);
      autoIntroStart = `A atribuição iniciou pelos(as) servidores(as) do setor de ${catMeta.label}, ficando da seguinte maneira:`;
    } else if (cfg.selectedRoleFilter !== 'ALL' && cfg.selectedRoleFilter !== 'MULTI') {
      const roleObj = staffRoles.find(r => r.id === cfg.selectedRoleFilter);
      autoIntroStart = `A atribuição iniciou pelos(as) servidores(as) do cargo de ${roleObj ? roleObj.roleName : 'lotação escolar'}, ficando da seguinte maneira:`;
    } else {
      autoIntroStart = 'A atribuição dos cargos e funções da unidade escolar ocorreu conforme a classificação e escolha dos profissionais, ficando da seguinte maneira:';
    }
  } else if (cfg.scopeMode === 'AULAS') {
    const isAdic = cfg.classFilterMode === 'ADICIONAL';
    const prefix = isAdic ? 'A atribuição de aulas adicionais' : 'A atribuição';
    if (cfg.selectedDisciplineFilter === 'MULTI' && (cfg.selectedDisciplineIds || []).length > 0) {
      const names = plan.disciplines
        .filter(d => (cfg.selectedDisciplineIds || []).includes(d.id))
        .map(d => d.name);
      const joinedNames =
        names.length > 1
          ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`
          : names[0] || 'regência';
      autoIntroStart = `${prefix} iniciou pelos(as) professores(as) das disciplinas de ${joinedNames}, ficando da seguinte maneira:`;
    } else if (cfg.selectedDisciplineFilter !== 'ALL' && cfg.selectedDisciplineFilter !== 'MULTI') {
      const dObj = disciplineMap.get(cfg.selectedDisciplineFilter);
      autoIntroStart = `${prefix} iniciou pelos(as) professores(as) da disciplina de ${dObj?.name || 'regência'}, ficando da seguinte maneira:`;
    } else {
      autoIntroStart = isAdic
        ? 'A atribuição de aulas adicionais por disciplina e turno ocorreu conforme a classificação dos docentes, ficando da seguinte maneira:'
        : 'A atribuição de aulas por disciplina e turno ocorreu conforme a classificação dos docentes, ficando da seguinte maneira:';
    }
  } else {
    autoIntroStart = 'A atribuição de cargos e aulas na unidade escolar ocorreu conforme a classificação dos profissionais presentes, ficando da seguinte maneira:';
  }

  const dateOpening = formatDateOpeningPt(cfg.meetingDate);
  const timeOpening = formatTimeWordsPt(cfg.meetingTime);
  const audiencePart = cfg.audienceClause.trim()
    ? ` ${cfg.audienceClause.trim().replace(/,?\s*$/, ',')}`
    : '';

  const openingParagraph =
    `${dateOpening}, ${timeOpening}, na Escola Estadual Cívico-Militar André Antônio Maggi, situada na ${cfg.schoolAddress}, ` +
    `reuniram-se a Comissão de Atribuição, juntamente com os profissionais efetivos lotados na unidade escolar,${audiencePart} ` +
    `para realizar o Processo de Atribuição de Cargos/Aulas para o ano letivo de ${activeYear}, em consonância com a ${cfg.normativeRef} ` +
    `e demais documentos orientativos, que regulamentam o processo de atribuição aos profissionais da educação da Rede Estadual de Ensino de Mato Grosso. ` +
    `O procedimento consiste na escolha dos horários pelos profissionais, conforme cronograma previamente divulgado. ${autoIntroStart}`;

  const closingParagraph = `Nada mais havendo, eu ${cfg.secretaryName || 'Jaime de Souza Costa'}, ${cfg.secretaryRole || 'secretário escolar'}, lavrei a presente ata, que segue assinada pela Comissão de Atribuição e pelos profissionais presentes.`;

  const totalEntriesCount = groups.reduce((acc, g) => acc + g.lines.length, 0);

  // Texto plano para copiar ou salvar em school_atas
  const bodyLinesText = groups
    .map(g => {
      const header = groups.length > 1 ? `${g.groupTitle}:\n` : '';
      return header + g.lines.map(l => l.text).join('\n');
    })
    .join('\n\n');

  const plainText = [
    `ATA Nº ${cfg.ataNumber}`,
    cfg.title,
    '',
    openingParagraph,
    '',
    bodyLinesText || '(Nenhum servidor atribuído ainda neste recorte.)',
    ...(cfg.extraNotes.trim() ? ['', cfg.extraNotes.trim()] : []),
    '',
    closingParagraph
  ].join('\n');

  return {
    cfg,
    groups,
    totalEntriesCount,
    participantNames,
    openingParagraph,
    closingParagraph,
    bodyLinesText,
    plainText
  };
};

// =========================================================================
// DOCUMENTO OFICIAL A4 DA ATA (CABEÇALHO E RODAPÉ PADRÃO OFÍCIOS/ATAS)
// =========================================================================
interface AssignmentAtaDocumentProps {
  plan: ClassAssignmentPlan;
  activeYear: number;
  staffRoles: StaffRoleQuota[];
  packageStats: Map<string, PackageAllocatedStats>;
  disciplineMap: Map<string, AssignmentDiscipline>;
  staffOptions?: AtaStaffDirectoryEntry[];
  onUpdateAtaConfig?: (patch: Partial<AssignmentAtaConfig>) => void;
  onUpdateRoleSlot?: (roleId: string, slotId: string, patch: Partial<StaffRoleSlot>) => void;
  onUpdatePackage?: (pkgId: string, patch: Partial<AssignmentPackage>) => void;
}

export const AssignmentAtaDocument: React.FC<AssignmentAtaDocumentProps> = ({
  plan,
  activeYear,
  staffRoles,
  packageStats,
  disciplineMap,
  staffOptions = [],
  onUpdateAtaConfig,
  onUpdateRoleSlot,
  onUpdatePackage
}) => {
  const ata = useMemo(
    () => buildAssignmentAtaContent({ plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions }),
    [plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions]
  );

  // Congela a ordem das linhas enquanto o usuário digita a pontuação diretamente na Ata
  // para evitar que a reordenação por maior pontuação faça o campo perder o foco.
  const [focusedLineKey, setFocusedLineKey] = useState<string | null>(null);
  const [frozenOrderByGroup, setFrozenOrderByGroup] = useState<Record<string, string[]>>({});
  const [editingDualRoleKey, setEditingDualRoleKey] = useState<string | null>(null);

  const originCargoOptions = useMemo(() => {
    const set = new Set<string>(ORIGIN_CARGO_PRESETS);
    staffRoles.forEach(r => set.add(r.roleName));
    return Array.from(set);
  }, [staffRoles]);

  const exercisedFunctionOptions = useMemo(() => {
    const set = new Set<string>(EXERCISED_FUNCTION_PRESETS);
    staffRoles.forEach(r => set.add(r.roleName));
    return Array.from(set);
  }, [staffRoles]);

  const handlePointsFocus = (lineKey: string) => {
    setFocusedLineKey(lineKey);
    setFrozenOrderByGroup(prev => {
      if (Object.keys(prev).length > 0) return prev;
      const snapshot: Record<string, string[]> = {};
      ata.groups.forEach(g => {
        snapshot[g.groupKey] = g.lines.map(l => l.key);
      });
      return snapshot;
    });
  };

  const handlePointsBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const next = e.relatedTarget as HTMLElement | null;
    if (next && next.getAttribute('data-ata-points-input') === 'true') {
      return;
    }
    setFocusedLineKey(null);
    setFrozenOrderByGroup({});
  };

  const displayedGroups = useMemo(() => {
    if (!focusedLineKey || Object.keys(frozenOrderByGroup).length === 0) {
      return ata.groups;
    }
    return ata.groups.map(group => {
      const frozenKeys = frozenOrderByGroup[group.groupKey];
      if (!frozenKeys || frozenKeys.length === 0) return group;
      const lineByKey = new Map<string, AtaRenderedLine>(group.lines.map(l => [l.key, l]));
      const ordered: AtaRenderedLine[] = [];
      frozenKeys.forEach(k => {
        const found = lineByKey.get(k);
        if (found) {
          ordered.push(found);
          lineByKey.delete(k);
        }
      });
      lineByKey.forEach(remaining => ordered.push(remaining));
      return { ...group, lines: ordered };
    });
  }, [ata.groups, focusedLineKey, frozenOrderByGroup]);

  const blankLines = Math.max(2, Math.min(20, Number(ata.cfg.signatureLinesCount) || 6));

  return (
    <div
      className="atribuicao-ata-print-root bg-white text-black flex flex-col justify-between min-h-[268mm] print:min-h-0 print:block"
      style={{ fontFamily: 'Times New Roman, Georgia, serif', color: '#000000' }}
    >
      <table className="w-full border-collapse flex-1">
        <tbody>
          <tr>
            <td className="p-0 align-top">
      <div className="flex-1 flex flex-col justify-start">
        {/* CABEÇALHO OFICIAL PADRÃO DOS OFÍCIOS E ATAS DO SISTEMA */}
        <div className="flex items-center justify-between border-b-2 border-black pb-3 mb-5">
          <img
            src="/brasao_mt.png"
            alt="Brasão do Estado de Mato Grosso"
            className="h-20 w-auto object-contain shrink-0 max-h-[84px]"
            onError={e => (e.currentTarget.src = '/SEDUC 2.jpg')}
          />
          <div className="text-center flex-1 mx-2 space-y-0.5" style={{ fontFamily: 'Arial, sans-serif' }}>
            <h1 className="text-[11px] font-bold uppercase text-black leading-tight">
              Governo do Estado de Mato Grosso
            </h1>
            <h2 className="text-[10px] font-bold uppercase text-black leading-tight">
              Secretaria de Estado de Educação
            </h2>
            <h3 className="text-[10px] font-bold uppercase text-black leading-tight">
              Secretaria Adjunta de Gestão Regional
            </h3>
            <h4 className="text-[9px] font-bold uppercase text-black leading-tight">
              Superintendência de Gestão das Diretorias Regionais
            </h4>
            <h5 className="text-[9px] font-bold uppercase text-black leading-tight">
              Diretoria Regional de Educação de Sinop
            </h5>
            <h6 className="text-[11px] font-black uppercase text-black leading-tight pt-0.5">
              Escola Estadual Cívico-Militar André Antônio Maggi
            </h6>
          </div>
          <img
            src="/logo-escola-oficial.png"
            alt="Escola Cívico-Militar"
            className="h-24 w-auto object-contain shrink-0 max-h-[96px]"
            onError={e => (e.currentTarget.src = '/logo-escola.png')}
          />
        </div>

        {/* TÍTULO CENTRALIZADO DA ATA (MODELO PAS SEDUC-MT) */}
        <div className="text-center mb-5 space-y-1.5">
          <div className="text-[13.5px] font-bold uppercase tracking-wide text-black flex items-center justify-center gap-1.5 flex-wrap">
            <span>ATA Nº</span>
            {onUpdateAtaConfig ? (
              <>
                <span className="inline-flex items-center gap-1 print:hidden">
                  <input
                    type="text"
                    aria-label="Numeração da Ata"
                    value={ata.cfg.ataNumber}
                    onChange={e => onUpdateAtaConfig({ ataNumber: e.target.value })}
                    placeholder={`001/${activeYear - 1}/PAS ${activeYear}`}
                    title="Clique para editar a numeração da Ata diretamente na folha"
                    style={{
                      width: `${Math.max(20, (ata.cfg.ataNumber || '').length + 4)}ch`,
                      minWidth: '170px',
                      maxWidth: '100%'
                    }}
                    className="px-2 py-0.5 text-center text-[13.5px] font-bold uppercase tracking-wide text-black bg-indigo-50/80 hover:bg-indigo-100/80 focus:bg-white border border-dashed border-indigo-400 focus:border-solid focus:border-indigo-600 rounded-md outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
                  />
                </span>
                <span className="hidden print:inline">{ata.cfg.ataNumber}</span>
              </>
            ) : (
              <span>{ata.cfg.ataNumber}</span>
            )}
          </div>
          <p className="text-[13px] font-bold uppercase tracking-wide text-black">
            {ata.cfg.title}
          </p>
        </div>

        {/* PREÂMBULO JUSTIFICADO */}
        <div className="text-[13.5px] leading-[1.65] text-justify text-black space-y-3">
          <p>{ata.openingParagraph}</p>

          {/* LISTA PREENCHIDA AUTOMATICAMENTE CONFORME ATRIBUIÇÕES */}
          {displayedGroups.length === 0 ? (
            <div className="my-4 p-4 border border-dashed border-slate-300 bg-slate-50 rounded-xl text-center text-xs text-slate-500 italic font-sans print:hidden">
              Nenhuma atribuição preenchida neste recorte ainda. Ao atribuir servidores em{' '}
              <strong>Quadro de Cargos</strong> ou professores na <strong>Matriz / Pacotes</strong>, as linhas
              aparecerão automaticamente aqui no padrão da Ata.
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {displayedGroups.map(group => (
                <div key={group.groupKey} className="space-y-2">
                  {displayedGroups.length > 1 && (
                    <p className="font-bold text-[13px] pt-1">{group.groupTitle}:</p>
                  )}
                  {group.lines.map(line => {
                    const canEditPoints =
                      (line.kind === 'ROLE' && !!onUpdateRoleSlot) ||
                      (line.kind === 'PACKAGE' && !!onUpdatePackage);

                    if (!canEditPoints) {
                      return (
                        <p key={line.key} className="leading-[1.6]">
                          {line.text}
                        </p>
                      );
                    }

                    const numPts = parsePointsNumeric(line.points);
                    const unitLabel = numPts === 1 ? 'ponto' : 'pontos';
                    const isEditingRoles = editingDualRoleKey === line.key;

                    return (
                      <div key={line.key} className="space-y-1">
                        <p className="leading-[1.75]">
                          <span className="print:hidden">
                            <span>
                              {line.name}
                              {line.docsPhrase}
                            </span>
                            {line.dualRolePhrase ? (
                              <button
                                type="button"
                                onClick={() => setEditingDualRoleKey(isEditingRoles ? null : line.key)}
                                title="Clique para ajustar o 1º cargo (origem) e o 2º cargo / função exercida"
                                className="inline mx-0.5 px-1 py-0 rounded bg-indigo-50/90 hover:bg-indigo-100 border border-dashed border-indigo-300 text-black font-normal text-left transition-colors"
                              >
                                {line.dualRolePhrase}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setEditingDualRoleKey(isEditingRoles ? null : line.key)}
                                title="Vincular 2º cargo / função (ex.: TAE na função de Secretário, Professor na função de Diretor)"
                                className="inline-block mx-1 px-1.5 py-0 rounded bg-indigo-50/70 hover:bg-indigo-100 border border-dashed border-indigo-300 text-indigo-700 text-[10px] font-sans font-bold align-baseline transition-colors"
                              >
                                + 2º cargo
                              </button>
                            )}
                            <span>, com </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              data-ata-points-input="true"
                              aria-label={`Pontuação de ${line.name}`}
                              placeholder="pontuação"
                              title="Digite a pontuação do(a) servidor(a) diretamente na Ata"
                              value={line.points}
                              onFocus={() => handlePointsFocus(line.key)}
                              onBlur={handlePointsBlur}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.currentTarget.blur();
                                }
                              }}
                              onChange={e => {
                                const val = e.target.value;
                                if (line.kind === 'ROLE' && onUpdateRoleSlot) {
                                  onUpdateRoleSlot(line.parentId, line.itemId, { points: val });
                                } else if (line.kind === 'PACKAGE' && onUpdatePackage) {
                                  onUpdatePackage(line.itemId, { points: val });
                                }
                              }}
                              style={{
                                width: `${Math.max(10, (line.points || '').length + 3)}ch`,
                                minWidth: '82px'
                              }}
                              className="inline-block mx-0.5 px-1.5 py-0 text-center text-[12.5px] font-bold text-black bg-amber-50 hover:bg-amber-100/90 focus:bg-white border border-dashed border-amber-400 focus:border-solid focus:border-amber-600 rounded outline-none focus:ring-2 focus:ring-amber-500/20 align-baseline transition-all placeholder:text-amber-700/65 placeholder:font-semibold placeholder:text-[10.5px] font-sans"
                            />
                            <span>
                              {' '}
                              {unitLabel}
                              {line.afterPointsText}
                            </span>
                          </span>
                          <span className="hidden print:inline">{line.text}</span>
                        </p>

                        {/* Editor inline discreto de 1º Cargo (Origem) + 2º Cargo (Função) */}
                        {isEditingRoles && (
                          <div className="print:hidden font-sans bg-indigo-50/90 border border-indigo-200 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="text-[9px] font-black uppercase text-indigo-800">
                              Dois Cargos / Função:
                            </span>
                            <select
                              value={line.originRole}
                              onChange={e => {
                                const val = e.target.value;
                                if (line.kind === 'ROLE' && onUpdateRoleSlot) {
                                  onUpdateRoleSlot(line.parentId, line.itemId, { originRole: val });
                                } else if (line.kind === 'PACKAGE' && onUpdatePackage) {
                                  onUpdatePackage(line.itemId, { originRole: val });
                                }
                              }}
                              className="px-2 py-1 bg-white border border-indigo-200 rounded-lg text-[11px] font-bold text-slate-800 outline-none"
                            >
                              <option value="">
                                {line.kind === 'PACKAGE'
                                  ? '1º Cargo: PROFESSOR (padrão)'
                                  : `1º Cargo: ${line.slotRoleName || 'Da vaga'} (padrão)`}
                              </option>
                              {originCargoOptions.map(opt => (
                                <option key={opt} value={opt}>
                                  Cargo: {opt}
                                </option>
                              ))}
                            </select>

                            <span className="text-[10px] font-bold text-indigo-600">na função de</span>

                            <select
                              value={line.exercisedFunction}
                              onChange={e => {
                                const val = e.target.value;
                                if (line.kind === 'ROLE' && onUpdateRoleSlot) {
                                  onUpdateRoleSlot(line.parentId, line.itemId, { exercisedFunction: val });
                                } else if (line.kind === 'PACKAGE' && onUpdatePackage) {
                                  onUpdatePackage(line.itemId, { exercisedFunction: val });
                                }
                              }}
                              className="px-2 py-1 bg-white border border-indigo-200 rounded-lg text-[11px] font-bold text-slate-800 outline-none"
                            >
                              <option value="">
                                {line.kind === 'PACKAGE'
                                  ? '2º Cargo / Função: Nenhuma (só regência)'
                                  : `2º Cargo / Função: ${line.slotRoleName || 'Da vaga'}`}
                              </option>
                              {exercisedFunctionOptions.map(opt => (
                                <option key={opt} value={opt}>
                                  Função: {opt}
                                </option>
                              ))}
                            </select>

                            {(line.originRole || line.exercisedFunction) && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (line.kind === 'ROLE' && onUpdateRoleSlot) {
                                    onUpdateRoleSlot(line.parentId, line.itemId, {
                                      originRole: '',
                                      exercisedFunction: ''
                                    });
                                  } else if (line.kind === 'PACKAGE' && onUpdatePackage) {
                                    onUpdatePackage(line.itemId, {
                                      originRole: '',
                                      exercisedFunction: ''
                                    });
                                  }
                                }}
                                className="px-2 py-1 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-[10px] font-black uppercase"
                              >
                                Limpar
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setEditingDualRoleKey(null)}
                              className="ml-auto px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase"
                            >
                              OK
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* OBSERVAÇÕES ADICIONAIS OPCIONAIS */}
          {ata.cfg.extraNotes.trim() && (
            <p className="whitespace-pre-line pt-1">{ata.cfg.extraNotes.trim()}</p>
          )}

          {/* FECHO OFICIAL */}
          <p className="pt-4">{ata.closingParagraph}</p>
        </div>

        {/* LINHAS DE ASSINATURA */}
        <div className="mt-8">
          {ata.cfg.includeNamedSignatures && ata.participantNames.length > 0 ? (
            <div
              className="grid grid-cols-2 gap-x-10 gap-y-8 pt-6 text-center text-black"
              style={{ fontFamily: 'Arial, sans-serif' }}
            >
              <div className="border-t border-black pt-1">
                <p className="font-bold uppercase text-[10.5px]">{ata.cfg.secretaryName}</p>
                <p className="text-[9px] uppercase">{ata.cfg.secretaryRole}</p>
              </div>
              <div className="border-t border-black pt-1">
                <p className="font-bold uppercase text-[10.5px]">Comissão de Atribuição</p>
                <p className="text-[9px] uppercase">EE Cívico-Militar André Antônio Maggi</p>
              </div>
              {ata.participantNames.map((p, idx) => (
                <div key={idx} className="border-t border-black pt-1">
                  <p className="font-bold uppercase text-[10.5px]">{p.name}</p>
                  <p className="text-[8.5px] uppercase text-black/80">{p.role}</p>
                  {(p.cpf || p.registration) && (
                    <p className="text-[8px] text-black/75">
                      {[p.cpf ? `CPF: ${p.cpf}` : '', p.registration ? `Mat.: ${p.registration}` : '']
                        .filter(Boolean)
                        .join(' • ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-7 pt-5">
              {Array.from({ length: blankLines }).map((_, i) => (
                <div key={i} className="border-b border-black w-full h-3" />
              ))}
            </div>
          )}
        </div>
      </div>
            </td>
          </tr>
        </tbody>
        <tfoot className="hidden print:table-footer-group">
          <tr>
            <td className="p-0" style={{ height: '21mm' }} />
          </tr>
        </tfoot>
      </table>

      {/* RODAPÉ OFICIAL PADRÃO DOS OFÍCIOS E ATAS DO SISTEMA */}
      <div
        className="ata-print-footer mt-10 pt-3 border-t border-black/40 grid grid-cols-2 gap-4 text-[8.5px] leading-tight text-black"
        style={{ color: '#000000', fontFamily: 'Arial, sans-serif' }}
      >
        <div className="text-left space-y-0.5">
          <p>Rua Engenheiro Edgar Prado Arze, Quadra 01, Lote 05, Setor A, Centro Político Administrativo,</p>
          <p>CEP: 78049-906 – Cuiabá-MT Fone (65) 3613-6300</p>
          <p>Site: www.seduc.mt.gov.br</p>
        </div>
        <div className="text-left space-y-0.5 pl-6">
          <p>Rua Borba Gato, nº 80, Bairro Torre</p>
          <p>CEP: 78500-000 – Colíder-MT Fones +55 (66) 99682-7608</p>
          <p>Email: escola.158330@edu.mt.gov.br</p>
        </div>
      </div>
    </div>
  );
};

export interface ArchivedAssignmentAta {
  id: string;
  number: number;
  year: number;
  formatted_number: string;
  module_source: string;
  category: string;
  pauta_assunto: string;
  meeting_date: string;
  meeting_time_start: string;
  meeting_time_end: string;
  location: string;
  participants: Array<{ name: string; role?: string; cpf?: string; registration?: string }>;
  objectives: string;
  content_deliberations: string;
  forwarding_actions: string;
  signatory_name: string;
  signatory_role: string;
  signatories: Array<{ name: string; role?: string; cpf?: string; registration?: string }>;
  created_at: string;
}

const ensureValidAtaUuid = (raw?: string): string => {
  const s = String(raw || '').trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return s;
  if (!s) return crypto.randomUUID();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (s.charCodeAt(i) + i), 0x85ebca6b) >>> 0;
  }
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  const a = hex(h1);
  const b = hex(h2);
  const c = hex((h1 ^ (h2 >>> 1)) >>> 0);
  const d = hex((h2 ^ (h1 >>> 1)) >>> 0);
  return `${a}-${b.slice(0, 4)}-4${b.slice(5, 8)}-8${c.slice(1, 4)}-${c.slice(4, 8)}${d}`;
};

const sanitizeAtaRecordForDb = (item: Partial<ArchivedAssignmentAta>): ArchivedAssignmentAta => {
  const todayIso = new Date().toLocaleDateString('sv-SE');
  const rawDate = String(item.meeting_date || '').split('T')[0].trim();
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayIso;
  const safeNum = Number.isFinite(Number(item.number)) && Number(item.number) > 0 ? Math.floor(Number(item.number)) : 1;
  const parsedYear = Number(item.year) || parseInt(safeDate.slice(0, 4), 10) || new Date().getFullYear();

  return {
    id: ensureValidAtaUuid(item.id),
    number: safeNum,
    year: parsedYear,
    formatted_number: String(item.formatted_number || '').trim() || `${String(safeNum).padStart(3, '0')}/${parsedYear}`,
    module_source: String(item.module_source || 'SECRETARIA').trim(),
    category: String(item.category || 'GESTAO_ALINHAMENTO').trim(),
    pauta_assunto: String(item.pauta_assunto || '').trim() || 'Ata Escolar',
    meeting_date: safeDate,
    meeting_time_start: String(item.meeting_time_start || '08:00').trim(),
    meeting_time_end: String(item.meeting_time_end || item.meeting_time_start || '08:00').trim(),
    location: String(item.location || 'Escola Estadual Cívico-Militar André Antônio Maggi').trim(),
    participants: Array.isArray(item.participants) ? item.participants : [],
    objectives: String(item.objectives || '').trim(),
    content_deliberations: String(item.content_deliberations || '').trim(),
    forwarding_actions: String(item.forwarding_actions || '').trim(),
    signatory_name: String(item.signatory_name || 'Secretaria Escolar').trim(),
    signatory_role: String(item.signatory_role || 'Secretário Escolar').trim(),
    signatories: Array.isArray(item.signatories) ? item.signatories : [],
    created_at: item.created_at || new Date().toISOString()
  };
};

const isPasAssignmentAtaRecord = (a: Partial<ArchivedAssignmentAta>): boolean => {
  const cat = String(a.category || '').toUpperCase();
  const mod = String(a.module_source || '').toUpperCase();
  if (
    mod === 'CIVICO_MILITAR' ||
    cat === 'DISCIPLINAR' ||
    cat === 'PAIS_RESPONSAVEIS' ||
    cat === 'CONSELHO_CLASSE'
  ) {
    return false;
  }
  const num = String(a.formatted_number || '');
  const pauta = String(a.pauta_assunto || '');
  const obj = String(a.objectives || '');
  return (
    /\bPAS\b/i.test(num) ||
    /ATRIBUI[ÇC][ÃA]O\s+DE\s+(AULAS|CARGOS|FUN[ÇC][ÕO]ES)/i.test(pauta) ||
    /PROCESSO\s+DE\s+ATRIBUI[ÇC][ÃA]O/i.test(pauta) ||
    /PROCESSO\s+DE\s+ATRIBUI[ÇC][ÃA]O\s+DE\s+CARGOS\/AULAS/i.test(obj)
  );
};

export const computeNextAtaNumber = (current: string, activeYear: number): string => {
  const clean = String(current || '').trim();
  const match = clean.match(/^(\d+)(.*)$/);
  if (match) {
    const nextNum = parseInt(match[1], 10) + 1;
    const padLen = Math.max(3, match[1].length);
    return `${String(nextNum).padStart(padLen, '0')}${match[2]}`;
  }
  return `002/${activeYear - 1}/PAS ${activeYear}`;
};

const normalizeAtaBodyForDedupe = (text?: string): string =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

export interface ArchiveAtaResult {
  record: ArchivedAssignmentAta;
  savedInCloud: boolean;
  alreadyArchived: boolean;
  errorDetail?: string;
}

export const archiveAssignmentAtaToCloud = async (params: {
  plan: ClassAssignmentPlan;
  activeYear: number;
  staffRoles: StaffRoleQuota[];
  packageStats: Map<string, PackageAllocatedStats>;
  disciplineMap: Map<string, AssignmentDiscipline>;
  staffOptions?: AtaStaffDirectoryEntry[];
  user?: any;
  existingArchivedAtas?: ArchivedAssignmentAta[];
  onSavePlanToCloud?: () => Promise<void> | void;
}): Promise<ArchiveAtaResult> => {
  const {
    plan,
    activeYear,
    staffRoles,
    packageStats,
    disciplineMap,
    staffOptions = [],
    user,
    existingArchivedAtas = [],
    onSavePlanToCloud
  } = params;

  const built = buildAssignmentAtaContent({
    plan,
    activeYear,
    staffRoles,
    packageStats,
    disciplineMap,
    staffOptions
  });
  const cfg = built.cfg;
  const safeAtaNumber = cfg.ataNumber.trim() || createDefaultAtaConfig(activeYear).ataNumber;
  const numMatch = safeAtaNumber.match(/(\d+)/);
  const seqNum = numMatch ? parseInt(numMatch[1], 10) : 1;
  const yearNum = new Date(`${cfg.meetingDate}T12:00:00`).getFullYear() || activeYear - 1;

  const participants = [
    {
      name: cfg.secretaryName || user?.name || 'Secretaria Escolar',
      role: cfg.secretaryRole || 'Secretário Escolar'
    },
    ...built.participantNames
  ];

  const fullDeliberations = [
    built.openingParagraph,
    built.bodyLinesText,
    cfg.extraNotes.trim()
  ]
    .filter(Boolean)
    .join('\n\n');

  // Deduplicação inteligente: evita duplicar se já existir ata arquivada com o MESMO número e MESMO texto
  const targetNumNorm = safeAtaNumber.toUpperCase();
  const targetBodyNorm = normalizeAtaBodyForDedupe(fullDeliberations);

  let localExisting: ArchivedAssignmentAta[] = [];
  try {
    const rawLocal = JSON.parse(localStorage.getItem('portal_school_atas_v1') || '[]');
    if (Array.isArray(rawLocal)) localExisting = rawLocal;
  } catch {}

  const candidates = [...existingArchivedAtas, ...localExisting];
  const identicalExisting = candidates.find(
    a =>
      a?.id &&
      String(a.formatted_number || '').trim().toUpperCase() === targetNumNorm &&
      normalizeAtaBodyForDedupe(a.content_deliberations) === targetBodyNorm
  );

  const alreadyArchived = Boolean(identicalExisting);
  const ataId = identicalExisting ? ensureValidAtaUuid(identicalExisting.id) : crypto.randomUUID();
  const createdAt = identicalExisting?.created_at || new Date().toISOString();

  const record = sanitizeAtaRecordForDb({
    id: ataId,
    number: seqNum,
    year: yearNum,
    formatted_number: safeAtaNumber,
    module_source: 'SECRETARIA',
    category: 'GESTAO_ALINHAMENTO',
    pauta_assunto: cfg.title,
    meeting_date: cfg.meetingDate,
    meeting_time_start: cfg.meetingTime,
    meeting_time_end: cfg.meetingTime,
    location: `Escola Estadual Cívico-Militar André Antônio Maggi — ${cfg.schoolAddress}`,
    participants,
    objectives: `Processo de Atribuição de Cargos/Aulas — Ano Letivo ${activeYear} (${cfg.normativeRef}).`,
    content_deliberations: fullDeliberations,
    forwarding_actions: built.closingParagraph,
    signatory_name: cfg.secretaryName || user?.name || 'Secretaria Escolar',
    signatory_role: cfg.secretaryRole || 'Secretário Escolar',
    signatories: participants,
    created_at: createdAt
  });

  const { error: primaryErr } = await supabase
    .from('school_atas')
    .upsert([record], { onConflict: 'id' });
  if (primaryErr) {
    console.error('Erro ao gravar em school_atas:', primaryErr);
  }

  let mirrorErr: any = null;
  try {
    const resMirror = await supabase.from('civic_documents').upsert(
      [
        {
          id: record.id,
          template: 'official_ata',
          date: record.created_at,
          timestamp: Date.now(),
          student_name: safeAtaNumber,
          student_class: 'SECRETARIA',
          content: record
        }
      ],
      { onConflict: 'id' }
    );
    mirrorErr = resMirror.error;
  } catch (e) {
    mirrorErr = e;
  }

  try {
    const existingLocal = JSON.parse(localStorage.getItem('portal_school_atas_v1') || '[]');
    localStorage.setItem(
      'portal_school_atas_v1',
      JSON.stringify([record, ...(Array.isArray(existingLocal) ? existingLocal.filter((a: any) => a?.id !== record.id) : [])])
    );
  } catch {}

  try {
    await onSavePlanToCloud?.();
  } catch {}

  const savedInCloud = !primaryErr || !mirrorErr;
  const errorDetail = savedInCloud
    ? undefined
    : primaryErr?.message || mirrorErr?.message || 'Falha de conexão com o banco de dados';

  try {
    window.dispatchEvent(
      new CustomEvent('portal-pas-ata-archived', {
        detail: { record, savedInCloud, alreadyArchived }
      })
    );
  } catch {}

  return { record, savedInCloud, alreadyArchived, errorDetail };
};

// =========================================================================
// DOCUMENTO OFICIAL A4 DE UMA ATA ARQUIVADA (VISUALIZAÇÃO & REIMPRESSÃO)
// =========================================================================
export const ArchivedAssignmentAtaDocument: React.FC<{ ata: ArchivedAssignmentAta }> = ({ ata }) => {
  const paragraphs = String(ata.content_deliberations || '')
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean);

  return (
    <div
      className="atribuicao-ata-print-root bg-white text-black flex flex-col justify-between min-h-[268mm] print:min-h-0 print:block"
      style={{ fontFamily: 'Times New Roman, Georgia, serif', color: '#000000' }}
    >
      <table className="w-full border-collapse flex-1">
        <tbody>
          <tr>
            <td className="p-0 align-top">
      <div className="flex-1 flex flex-col justify-start">
        {/* CABEÇALHO OFICIAL PADRÃO DOS OFÍCIOS E ATAS DO SISTEMA */}
        <div className="flex items-center justify-between border-b-2 border-black pb-3 mb-5">
          <img
            src="/brasao_mt.png"
            alt="Brasão do Estado de Mato Grosso"
            className="h-20 w-auto object-contain shrink-0 max-h-[84px]"
            onError={e => (e.currentTarget.src = '/SEDUC 2.jpg')}
          />
          <div className="text-center flex-1 mx-2 space-y-0.5" style={{ fontFamily: 'Arial, sans-serif' }}>
            <h1 className="text-[11px] font-bold uppercase text-black leading-tight">
              Governo do Estado de Mato Grosso
            </h1>
            <h2 className="text-[10px] font-bold uppercase text-black leading-tight">
              Secretaria de Estado de Educação
            </h2>
            <h3 className="text-[10px] font-bold uppercase text-black leading-tight">
              Secretaria Adjunta de Gestão Regional
            </h3>
            <h4 className="text-[9px] font-bold uppercase text-black leading-tight">
              Superintendência de Gestão das Diretorias Regionais
            </h4>
            <h5 className="text-[9px] font-bold uppercase text-black leading-tight">
              Diretoria Regional de Educação de Sinop
            </h5>
            <h6 className="text-[11px] font-black uppercase text-black leading-tight pt-0.5">
              Escola Estadual Cívico-Militar André Antônio Maggi
            </h6>
          </div>
          <img
            src="/logo-escola-oficial.png"
            alt="Escola Cívico-Militar"
            className="h-24 w-auto object-contain shrink-0 max-h-[96px]"
            onError={e => (e.currentTarget.src = '/logo-escola.png')}
          />
        </div>

        {/* TÍTULO CENTRALIZADO DA ATA */}
        <div className="text-center mb-5 space-y-1.5">
          <p className="text-[13.5px] font-bold uppercase tracking-wide text-black">
            ATA Nº {ata.formatted_number}
          </p>
          <p className="text-[13px] font-bold uppercase tracking-wide text-black">
            {ata.pauta_assunto}
          </p>
        </div>

        {/* CORPO DA ATA ARQUIVADA */}
        <div className="text-[13.5px] leading-[1.65] text-justify text-black space-y-3">
          {paragraphs.map((block, idx) => (
            <div key={idx} className="space-y-1.5">
              {block.split('\n').map((line, lIdx) => {
                const isGroupHeading = idx > 0 && lIdx === 0 && line.trim().endsWith(':');
                return (
                  <p
                    key={lIdx}
                    className={isGroupHeading ? 'font-bold text-[13px] pt-1' : 'leading-[1.6]'}
                  >
                    {line}
                  </p>
                );
              })}
            </div>
          ))}

          {ata.forwarding_actions?.trim() && (
            <p className="pt-4">{ata.forwarding_actions.trim()}</p>
          )}
        </div>

        {/* LINHAS DE ASSINATURA */}
        <div className="mt-8 space-y-7 pt-5">
          {Array.from({ length: Math.max(6, Math.min(12, (ata.participants?.length || 6))) }).map((_, i) => (
            <div key={i} className="border-b border-black w-full h-3" />
          ))}
        </div>
      </div>
            </td>
          </tr>
        </tbody>
        <tfoot className="hidden print:table-footer-group">
          <tr>
            <td className="p-0" style={{ height: '21mm' }} />
          </tr>
        </tfoot>
      </table>

      {/* RODAPÉ OFICIAL PADRÃO DOS OFÍCIOS E ATAS DO SISTEMA */}
      <div
        className="ata-print-footer mt-10 pt-3 border-t border-black/40 grid grid-cols-2 gap-4 text-[8.5px] leading-tight text-black"
        style={{ color: '#000000', fontFamily: 'Arial, sans-serif' }}
      >
        <div className="text-left space-y-0.5">
          <p>Rua Engenheiro Edgar Prado Arze, Quadra 01, Lote 05, Setor A, Centro Político Administrativo,</p>
          <p>CEP: 78049-906 – Cuiabá-MT Fone (65) 3613-6300</p>
          <p>Site: www.seduc.mt.gov.br</p>
        </div>
        <div className="text-left space-y-0.5 pl-6">
          <p>Rua Borba Gato, nº 80, Bairro Torre</p>
          <p>CEP: 78500-000 – Colíder-MT Fones +55 (66) 99682-7608</p>
          <p>Email: escola.158330@edu.mt.gov.br</p>
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// PAINEL INTERATIVO DA SUB-ABA "ATA DE ATRIBUIÇÃO"
// =========================================================================
interface AssignmentAtaPanelProps {
  plan: ClassAssignmentPlan;
  activeYear: number;
  staffRoles: StaffRoleQuota[];
  packageStats: Map<string, PackageAllocatedStats>;
  disciplineMap: Map<string, AssignmentDiscipline>;
  staffOptions: AtaStaffDirectoryEntry[];
  user?: any;
  onUpdateAtaConfig: (patch: Partial<AssignmentAtaConfig>) => void;
  onUpdateRoleSlot: (roleId: string, slotId: string, patch: Partial<StaffRoleSlot>) => void;
  onUpdatePackage: (pkgId: string, patch: Partial<AssignmentPackage>) => void;
  onPrintAta: (opts?: { skipAutoArchive?: boolean }) => void;
  onPrintArchivedAta?: (ata: ArchivedAssignmentAta) => void;
  onSavePlanToCloud?: () => Promise<void> | void;
}

const AssignmentAtaPanel: React.FC<AssignmentAtaPanelProps> = ({
  plan,
  activeYear,
  staffRoles,
  packageStats,
  disciplineMap,
  staffOptions,
  user,
  onUpdateAtaConfig,
  onUpdateRoleSlot,
  onUpdatePackage,
  onPrintAta,
  onPrintArchivedAta,
  onSavePlanToCloud
}) => {
  const [copied, setCopied] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveSuccess, setArchiveSuccess] = useState<string | null>(null);
  const [lastFinalizedNextNumber, setLastFinalizedNextNumber] = useState<string | null>(null);
  const [showQuickPointsEditor, setShowQuickPointsEditor] = useState(false);

  // Histórico de Atas de Atribuição (PAS) arquivadas no Livro de Atas
  const [archivedAtas, setArchivedAtas] = useState<ArchivedAssignmentAta[]>([]);
  const [loadingArchived, setLoadingArchived] = useState(false);
  const [showArchivedPanel, setShowArchivedPanel] = useState(true);
  const [viewingArchivedAta, setViewingArchivedAta] = useState<ArchivedAssignmentAta | null>(null);
  const [copiedArchivedId, setCopiedArchivedId] = useState<string | null>(null);
  const [deletingArchivedId, setDeletingArchivedId] = useState<string | null>(null);
  const [cloudSyncedIds, setCloudSyncedIds] = useState<Set<string>>(new Set());
  const [syncWarning, setSyncWarning] = useState<string | null>(null);

  const loadArchivedAtas = useCallback(async () => {
    setLoadingArchived(true);
    try {
      const merged = new Map<string, ArchivedAssignmentAta>();
      const cloudIds = new Set<string>();
      const allCloudIds = new Set<string>();

      // 1. Tabela principal school_atas no Supabase
      const { data: primaryData, error: primaryErr } = await supabase
        .from('school_atas')
        .select('*')
        .order('created_at', { ascending: false });

      if (!primaryErr && Array.isArray(primaryData)) {
        primaryData.forEach((d: any) => {
          if (!d?.id) return;
          allCloudIds.add(d.id);
          if (!isPasAssignmentAtaRecord(d)) return;
          cloudIds.add(d.id);
          merged.set(d.id, {
            ...d,
            participants: Array.isArray(d.participants)
              ? d.participants
              : typeof d.participants === 'string'
                ? JSON.parse(d.participants || '[]')
                : [],
            signatories: Array.isArray(d.signatories)
              ? d.signatories
              : typeof d.signatories === 'string'
                ? JSON.parse(d.signatories || '[]')
                : []
          });
        });
      }

      // 2. Espelho civic_documents (official_ata e legado official_school_ata)
      try {
        const { data: mirrorData, error: mirrorErr } = await supabase
          .from('civic_documents')
          .select('id, template, date, student_name, student_class, content')
          .in('template', ['official_ata', 'official_school_ata']);

        if (!mirrorErr && Array.isArray(mirrorData)) {
          mirrorData.forEach((d: any) => {
            if (!d?.id) return;
            allCloudIds.add(d.id);
            const c = d.content || {};
            const normalized = sanitizeAtaRecordForDb({
              id: d.id,
              number: c.number || 1,
              year: c.year || new Date().getFullYear(),
              formatted_number: c.formatted_number || String(d.student_name || '').replace(/^ATA\s+/i, ''),
              module_source: c.module_source || d.student_class || 'SECRETARIA',
              category: c.category || 'GESTAO_ALINHAMENTO',
              pauta_assunto: c.pauta_assunto || '',
              meeting_date: c.meeting_date || String(d.date || '').split('T')[0] || '',
              meeting_time_start: c.meeting_time_start || '08:00',
              meeting_time_end: c.meeting_time_end || '08:00',
              location: c.location || '',
              participants: Array.isArray(c.participants) ? c.participants : [],
              objectives: c.objectives || '',
              content_deliberations: c.content_deliberations || '',
              forwarding_actions: c.forwarding_actions || '',
              signatory_name: c.signatory_name || '',
              signatory_role: c.signatory_role || '',
              signatories: Array.isArray(c.signatories) ? c.signatories : [],
              created_at: c.created_at || d.date || new Date().toISOString()
            });
            if (isPasAssignmentAtaRecord(normalized)) {
              cloudIds.add(normalized.id);
              if (!merged.has(normalized.id)) {
                merged.set(normalized.id, normalized);
              }
            }
          });
        }
      } catch {}

      // 3. Leitura local + AUTO-RESGATE: se houver atas salvas apenas neste PC (localStorage), sobe para o Supabase!
      try {
        const localRaw = JSON.parse(localStorage.getItem('portal_school_atas_v1') || '[]');
        if (Array.isArray(localRaw)) {
          for (const rawItem of localRaw) {
            if (!rawItem?.id || String(rawItem.id).startsWith('seed-')) continue;
            const cleanItem = sanitizeAtaRecordForDb(rawItem);

            // Se ainda não está na nuvem, reenvia automaticamente (resgata atas que ficaram só no computador local)
            if (!allCloudIds.has(cleanItem.id)) {
              try {
                const { error: upPrimaryErr } = await supabase
                  .from('school_atas')
                  .upsert([cleanItem], { onConflict: 'id' });

                const { error: upMirrorErr } = await supabase
                  .from('civic_documents')
                  .upsert(
                    [
                      {
                        id: cleanItem.id,
                        template: 'official_ata',
                        date: cleanItem.created_at,
                        timestamp: Date.now(),
                        student_name: cleanItem.formatted_number,
                        student_class: cleanItem.module_source,
                        content: cleanItem
                      }
                    ],
                    { onConflict: 'id' }
                  );

                if (!upPrimaryErr || !upMirrorErr) {
                  allCloudIds.add(cleanItem.id);
                  if (isPasAssignmentAtaRecord(cleanItem)) {
                    cloudIds.add(cleanItem.id);
                  }
                }
              } catch {}
            }

            if (isPasAssignmentAtaRecord(cleanItem) && !merged.has(cleanItem.id)) {
              merged.set(cleanItem.id, cleanItem);
            }
          }
        }
      } catch {}

      const list = Array.from(merged.values()).sort((a, b) => {
        const dtB = String(b.created_at || b.meeting_date || '');
        const dtA = String(a.created_at || a.meeting_date || '');
        return dtB.localeCompare(dtA);
      });
      setCloudSyncedIds(cloudIds);
      setArchivedAtas(list);
    } catch (err) {
      console.warn('Erro ao carregar atas de atribuição arquivadas:', err);
    } finally {
      setLoadingArchived(false);
    }
  }, []);

  useEffect(() => {
    loadArchivedAtas();

    // Escuta em tempo real qualquer nova ata arquivada por outro servidor/perfil
    const channel = supabase
      .channel('pas_assignment_atas_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'school_atas' }, () => {
        loadArchivedAtas();
      })
      .subscribe();

    const handleLocalArchivedEvent = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.record?.id) {
        const rec = detail.record as ArchivedAssignmentAta;
        setArchivedAtas(prev => [rec, ...prev.filter(a => a.id !== rec.id)]);
        if (detail.savedInCloud) {
          setCloudSyncedIds(prev => new Set(prev).add(rec.id));
        }
        setShowArchivedPanel(true);
      }
    };
    window.addEventListener('portal-pas-ata-archived', handleLocalArchivedEvent);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('portal-pas-ata-archived', handleLocalArchivedEvent);
    };
  }, [loadArchivedAtas]);

  const handleCopyArchivedAta = async (item: ArchivedAssignmentAta) => {
    const txt = [
      `ATA Nº ${item.formatted_number}`,
      item.pauta_assunto,
      '',
      item.content_deliberations,
      '',
      item.forwarding_actions
    ]
      .filter(s => s !== undefined && s !== null)
      .join('\n');
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedArchivedId(item.id);
      setTimeout(() => setCopiedArchivedId(null), 2200);
    } catch {
      alert('Não foi possível copiar o texto automaticamente.');
    }
  };

  const handleDeleteArchivedAta = async (item: ArchivedAssignmentAta) => {
    if (
      !window.confirm(
        `Excluir permanentemente a ATA Nº ${item.formatted_number} do Livro de Atas da Secretaria?`
      )
    ) {
      return;
    }
    setDeletingArchivedId(item.id);
    try {
      await supabase.from('school_atas').delete().eq('id', item.id);
      await supabase.from('civic_documents').delete().eq('id', item.id);
      try {
        const existingLocal = JSON.parse(localStorage.getItem('portal_school_atas_v1') || '[]');
        if (Array.isArray(existingLocal)) {
          localStorage.setItem(
            'portal_school_atas_v1',
            JSON.stringify(existingLocal.filter((a: any) => a?.id !== item.id))
          );
        }
      } catch {}
      setArchivedAtas(prev => prev.filter(a => a.id !== item.id));
      if (viewingArchivedAta?.id === item.id) {
        setViewingArchivedAta(null);
      }
    } catch (err: any) {
      alert('Erro ao excluir a ata: ' + (err?.message || 'Erro desconhecido'));
    } finally {
      setDeletingArchivedId(null);
    }
  };

  const ata = useMemo(
    () => buildAssignmentAtaContent({ plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions }),
    [plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions]
  );

  const cfg = ata.cfg;

  // Aplica presets rápidos de 1 clique
  const applyPreset = (preset: 'READEQUADOS' | 'CARGOS' | 'AULAS' | 'ADICIONAIS' | 'COMPLETA') => {
    const prevYear = activeYear - 1;
    if (preset === 'READEQUADOS') {
      onUpdateAtaConfig({
        scopeMode: 'CARGOS',
        selectedRoleFilter: 'CAT:READEQUADOS',
        audienceClause: `que estão atribuídos em cargos de Readequação no ano de ${prevYear},`,
        introStartClause: ''
      });
    } else if (preset === 'CARGOS') {
      onUpdateAtaConfig({
        scopeMode: 'CARGOS',
        selectedRoleFilter: 'ALL',
        audienceClause: '',
        introStartClause: ''
      });
    } else if (preset === 'AULAS') {
      onUpdateAtaConfig({
        scopeMode: 'AULAS',
        selectedDisciplineFilter: 'ALL',
        classFilterMode: 'ALL',
        audienceClause: '',
        introStartClause: ''
      });
    } else if (preset === 'ADICIONAIS') {
      onUpdateAtaConfig({
        scopeMode: 'AULAS',
        selectedDisciplineFilter: 'ALL',
        classFilterMode: 'ADICIONAL',
        audienceClause: '',
        introStartClause: ''
      });
    } else {
      onUpdateAtaConfig({
        scopeMode: 'COMPLETA',
        selectedRoleFilter: 'ALL',
        selectedDisciplineFilter: 'ALL',
        classFilterMode: 'ALL',
        audienceClause: '',
        introStartClause: ''
      });
    }
  };

  const handleCopyPlainText = async () => {
    try {
      await navigator.clipboard.writeText(ata.plainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      alert('Não foi possível copiar automaticamente. Selecione o texto na prévia abaixo.');
    }
  };

  // Finaliza e arquiva automaticamente a Ata na nuvem (Livro de Atas da Secretaria) + opcionalmente imprime A4
  const handleFinalizeAndSaveAta = async (options?: { alsoPrint?: boolean }) => {
    const alsoPrint = Boolean(options?.alsoPrint);

    if (ata.totalEntriesCount === 0) {
      if (alsoPrint) {
        // Não suja o Livro de Atas com ata vazia; apenas imprime a prévia
        onPrintAta({ skipAutoArchive: true });
        return;
      }
      if (
        !window.confirm(
          'A ata ainda não possui profissionais atribuídos listados. Deseja finalizar e salvar mesmo assim no Livro de Atas da Secretaria?'
        )
      ) {
        return;
      }
    }

    setIsArchiving(true);
    setArchiveSuccess(null);
    setSyncWarning(null);
    setLastFinalizedNextNumber(null);

    const archiveTask = (async () => {
      try {
        const res = await archiveAssignmentAtaToCloud({
          plan,
          activeYear,
          staffRoles,
          packageStats,
          disciplineMap,
          staffOptions,
          user,
          existingArchivedAtas: archivedAtas,
          onSavePlanToCloud
        });

        const safeAtaNumber = res.record.formatted_number;
        const suggestedNext = computeNextAtaNumber(safeAtaNumber, activeYear);

        if (res.savedInCloud) {
          setCloudSyncedIds(prev => new Set(prev).add(res.record.id));
          setLastFinalizedNextNumber(suggestedNext);
          setArchiveSuccess(
            res.alreadyArchived
              ? `ATA Nº ${safeAtaNumber} já está finalizada e sincronizada na nuvem (visível para todos os perfis)!`
              : `ATA Nº ${safeAtaNumber} finalizada e salva na nuvem (visível para todos os perfis e no Livro de Atas)!`
          );
        } else {
          setSyncWarning(
            `Atenção: a ATA Nº ${safeAtaNumber} foi salva apenas neste computador porque houve erro ao enviar para a nuvem (${res.errorDetail || 'Erro de conexão'}). Clique em "Atualizar" no painel abaixo assim que a conexão normalizar para sincronizar com todos os perfis.`
          );
        }

        setArchivedAtas(prev => [res.record, ...prev.filter(a => a.id !== res.record.id)]);
        setShowArchivedPanel(true);
      } catch (err: any) {
        console.error('Erro ao finalizar/arquivar ata:', err);
        if (!alsoPrint) {
          alert('Erro ao salvar a Ata no Livro de Atas: ' + (err?.message || 'Erro desconhecido'));
        }
      } finally {
        setIsArchiving(false);
      }
    })();

    if (alsoPrint) {
      // Aguarda o salvamento (com limite de 2,5s para não travar a impressão caso a internet oscile)
      await Promise.race([archiveTask, new Promise<void>(resolve => setTimeout(resolve, 2500))]);
      onPrintAta({ skipAutoArchive: true });
    } else {
      await archiveTask;
    }
  };

  const originCargoOptions = useMemo(() => {
    const set = new Set<string>(ORIGIN_CARGO_PRESETS);
    staffRoles.forEach(r => set.add(r.roleName));
    return Array.from(set);
  }, [staffRoles]);

  const exercisedFunctionOptions = useMemo(() => {
    const set = new Set<string>(EXERCISED_FUNCTION_PRESETS);
    staffRoles.forEach(r => set.add(r.roleName));
    return Array.from(set);
  }, [staffRoles]);

  // Lista rápida de atribuídos no recorte atual para edição direta de Cargos/Funções e Pontuação
  const quickPointsItems = useMemo(() => {
    const list: Array<{
      kind: 'ROLE' | 'PACKAGE';
      id: string;
      parentId: string;
      slotRoleName?: string;
      name: string;
      context: string;
      docsSummary: string;
      originRole: string;
      exercisedFunction: string;
      points: string;
    }> = [];

    if (cfg.scopeMode === 'CARGOS' || cfg.scopeMode === 'COMPLETA') {
      const multiSet = new Set(cfg.selectedRoleIds || []);
      staffRoles
        .filter(r => {
          if (cfg.selectedRoleFilter === 'ALL') return true;
          if (cfg.selectedRoleFilter === 'MULTI') {
            return multiSet.size === 0 ? true : multiSet.has(r.id);
          }
          if (cfg.selectedRoleFilter.startsWith('CAT:')) {
            return r.category === cfg.selectedRoleFilter.replace('CAT:', '');
          }
          return r.id === cfg.selectedRoleFilter;
        })
        .forEach(r => {
          (r.slots || []).forEach(sl => {
            if (!sl.staffName.trim()) return;
            const st = resolveStaffFromDirectory(sl.staffName, sl.staffId, staffOptions);
            const docs = [
              st?.cpf ? `CPF ${formatCpfDisplay(st.cpf)}` : '',
              st?.registration ? `Mat. ${st.registration}` : ''
            ]
              .filter(Boolean)
              .join(' • ');
            list.push({
              kind: 'ROLE',
              id: sl.id,
              parentId: r.id,
              slotRoleName: r.roleName,
              name: st?.name || sl.staffName,
              context: `${r.roleName} (${sl.shift})`,
              docsSummary: docs,
              originRole: sl.originRole || '',
              exercisedFunction: sl.exercisedFunction || '',
              points: sl.points || ''
            });
          });
        });
    }

    if (cfg.scopeMode === 'AULAS' || cfg.scopeMode === 'COMPLETA') {
      const multiDiscSet = new Set(cfg.selectedDisciplineIds || []);
      const classFilter = cfg.classFilterMode || 'ALL';
      plan.packages
        .filter(p => {
          if (!p.teacherName.trim()) return false;
          const allocCheck = packageStats.get(p.id)?.allocatedHours || 0;
          if (allocCheck <= 0) return false;
          const hasOverflow = !p.isAdditional && p.targetHours > 0 && allocCheck > p.targetHours;
          if (classFilter === 'REGULAR' && p.isAdditional) return false;
          if (classFilter === 'ADICIONAL' && !p.isAdditional && !hasOverflow) return false;
          if (cfg.selectedDisciplineFilter === 'ALL') return true;
          if (cfg.selectedDisciplineFilter === 'MULTI') {
            return multiDiscSet.size === 0 ? true : multiDiscSet.has(p.disciplineId);
          }
          return p.disciplineId === cfg.selectedDisciplineFilter;
        })
        .forEach(p => {
          const st = resolveStaffFromDirectory(p.teacherName, p.staffId, staffOptions);
          const docs = [
            st?.cpf ? `CPF ${formatCpfDisplay(st.cpf)}` : '',
            st?.registration ? `Mat. ${st.registration}` : ''
          ]
            .filter(Boolean)
            .join(' • ');
          list.push({
            kind: 'PACKAGE',
            id: p.id,
            parentId: p.disciplineId,
            name: st?.name || p.teacherName,
            context: `${disciplineMap.get(p.disciplineId)?.name || ''} • ${p.name}${p.isAdditional ? ' (ADICIONAL)' : ''}`,
            docsSummary: docs,
            originRole: p.originRole || '',
            exercisedFunction: p.exercisedFunction || '',
            points: p.points || ''
          });
        });
    }

    return list;
  }, [cfg.scopeMode, cfg.selectedRoleFilter, cfg.selectedRoleIds, cfg.selectedDisciplineFilter, cfg.selectedDisciplineIds, cfg.classFilterMode, staffRoles, plan.packages, disciplineMap, staffOptions]);

  return (
    <div className="space-y-5">
      {/* BARRA SUPERIOR DE AÇÕES E PRESETS */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-50 text-indigo-700 rounded-2xl border border-indigo-100">
              <FileText size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-black uppercase tracking-tight text-slate-900">
                  Ata Automática de Atribuição (PAS {activeYear})
                </h3>
                <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[9px] font-black uppercase">
                  {ata.totalEntriesCount} registro(s) preenchido(s) ao vivo
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Preenchida automaticamente conforme você atribui cargos ou aulas — cabeçalho e rodapé oficiais SEDUC-MT.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQuickPointsEditor(v => !v)}
              className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all ${
                showQuickPointsEditor
                  ? 'bg-amber-500 text-white border-amber-600'
                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
              }`}
            >
              <Award size={13} /> Cargos & Pontuações ({quickPointsItems.length})
            </button>

            <button
              type="button"
              onClick={handleCopyPlainText}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
            >
              {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              {copied ? 'Copiado!' : 'Copiar Texto'}
            </button>

            <button
              type="button"
              onClick={() => handleFinalizeAndSaveAta({ alsoPrint: false })}
              disabled={isArchiving}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
              title="Finaliza a ata, salva automaticamente na nuvem (visível para todos os perfis) e registra no Livro de Atas"
            >
              {isArchiving ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
              {isArchiving ? 'Salvando Ata...' : 'Finalizar e Salvar Ata'}
            </button>

            <button
              type="button"
              onClick={() => handleFinalizeAndSaveAta({ alsoPrint: true })}
              disabled={isArchiving}
              className="px-4 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all disabled:opacity-50"
              title="Salva e arquiva automaticamente na nuvem antes de abrir a impressão A4"
            >
              <Printer size={13} /> Finalizar e Imprimir A4
            </button>
          </div>
        </div>

        {archiveSuccess && (
          <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
              {archiveSuccess}
            </span>
            <div className="flex items-center gap-2">
              {lastFinalizedNextNumber && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateAtaConfig({ ataNumber: lastFinalizedNextNumber });
                    setLastFinalizedNextNumber(null);
                    setArchiveSuccess(`Numeração avançada para ATA Nº ${lastFinalizedNextNumber}.`);
                  }}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition-all"
                >
                  Avançar para Nº {lastFinalizedNextNumber}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setArchiveSuccess(null);
                  setLastFinalizedNextNumber(null);
                }}
                className="text-emerald-600 hover:text-emerald-900 p-0.5"
                title="Fechar aviso"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {syncWarning && (
          <div className="px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
            <span>{syncWarning}</span>
            <button
              type="button"
              onClick={() => setSyncWarning(null)}
              className="text-rose-500 hover:text-rose-800 shrink-0"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* PRESETS DE 1 CLIQUE (ETAPAS DO CRONOGRAMA PAS) */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1 mr-1">
            <Sparkles size={12} className="text-indigo-500" /> Modelos Rápidos:
          </span>
          <button
            type="button"
            onClick={() => applyPreset('READEQUADOS')}
            className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all ${
              cfg.scopeMode === 'CARGOS' && cfg.selectedRoleFilter === 'CAT:READEQUADOS'
                ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
            }`}
          >
            Readequados (Modelo Anexo)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('CARGOS')}
            className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
              cfg.scopeMode === 'CARGOS' && cfg.selectedRoleFilter !== 'CAT:READEQUADOS'
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Briefcase size={11} /> Cargos & Funções
          </button>
          <button
            type="button"
            onClick={() => applyPreset('AULAS')}
            className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
              cfg.scopeMode === 'AULAS' && cfg.classFilterMode !== 'ADICIONAL'
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Users size={11} /> Aulas / Professores
          </button>
          <button
            type="button"
            onClick={() => applyPreset('ADICIONAIS')}
            className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
              cfg.scopeMode === 'AULAS' && cfg.classFilterMode === 'ADICIONAL'
                ? 'bg-orange-600 text-white border-orange-700 shadow-xs'
                : 'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100'
            }`}
          >
            <Sparkles size={11} /> Aulas Adicionais
          </button>
          <button
            type="button"
            onClick={() => applyPreset('COMPLETA')}
            className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
              cfg.scopeMode === 'COMPLETA'
                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Layers size={11} /> Ata Completa (Cargos + Aulas)
          </button>
        </div>

        {/* FORMULÁRIO COMPACTO DE CAMPOS DA ATA */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="text-[9px] font-black uppercase text-indigo-600 flex items-center gap-1 mb-1">
              <Edit3 size={10} /> Numeração da Ata (editável)
            </label>
            <input
              type="text"
              placeholder={`Ex: 001/${activeYear - 1}/PAS ${activeYear}`}
              value={cfg.ataNumber}
              onChange={e => onUpdateAtaConfig({ ataNumber: e.target.value })}
              className="w-full px-3 py-2 bg-indigo-50/60 border border-indigo-200 rounded-xl text-xs font-black font-mono text-slate-900 outline-none focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">Data da Sessão (gera extenso)</label>
            <input
              type="date"
              value={cfg.meetingDate}
              onChange={e => onUpdateAtaConfig({ meetingDate: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">Horário (gera extenso)</label>
            <input
              type="time"
              value={cfg.meetingTime}
              onChange={e => onUpdateAtaConfig({ meetingTime: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">Escopo desta Ata</label>
            <select
              value={cfg.scopeMode}
              onChange={e => onUpdateAtaConfig({ scopeMode: e.target.value as AtaScopeMode })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800 outline-none"
            >
              <option value="CARGOS">Apenas Cargos / Funções</option>
              <option value="AULAS">Apenas Aulas (Professores)</option>
              <option value="COMPLETA">Completa (Cargos + Aulas)</option>
            </select>
          </div>

          {/* Filtro específico de Cargo (quando CARGOS ou COMPLETA) */}
          {(cfg.scopeMode === 'CARGOS' || cfg.scopeMode === 'COMPLETA') && (
            <div className="sm:col-span-2 space-y-2">
              <div>
                <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
                  Filtrar Cargo / Setor na Ata
                </label>
                <select
                  value={cfg.selectedRoleFilter}
                  onChange={e => onUpdateAtaConfig({ selectedRoleFilter: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
                >
                  <option value="ALL">Todos os Cargos preenchidos</option>
                  <option value="MULTI">Selecionar 2 ou mais cargos específicos...</option>
                  <optgroup label="Por Setor">
                    {STAFF_ROLE_CATEGORIES.map(c => (
                      <option key={c.id} value={`CAT:${c.id}`}>
                        Setor: {c.label}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Cargo Específico (Código SEDUC)">
                    {staffRoles.map(r => (
                      <option key={r.id} value={r.id}>
                        Cód. {r.code} — {r.roleName} ({(r.slots || []).filter(s => s.staffName.trim()).length}/{r.quantity} lotado(s))
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {cfg.selectedRoleFilter === 'MULTI' && (
                <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-black uppercase text-indigo-800">
                      Marque os cargos que sairão juntos nesta Ata ({(cfg.selectedRoleIds || []).length} selecionado(s))
                    </span>
                    {(cfg.selectedRoleIds || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateAtaConfig({ selectedRoleIds: [] })}
                        className="text-[9px] font-black uppercase text-indigo-600 hover:underline"
                      >
                        Limpar seleção
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {staffRoles.map(r => {
                      const activeIds = cfg.selectedRoleIds || [];
                      const isSelected = activeIds.includes(r.id);
                      const filledCount = (r.slots || []).filter(s => s.staffName.trim()).length;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            const next = isSelected
                              ? activeIds.filter(id => id !== r.id)
                              : [...activeIds, r.id];
                            onUpdateAtaConfig({ selectedRoleIds: next });
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase border transition-all ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          {r.roleName} ({filledCount})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Filtro específico de Disciplina e Tipo de Aula (quando AULAS ou COMPLETA) */}
          {(cfg.scopeMode === 'AULAS' || cfg.scopeMode === 'COMPLETA') && (
            <div className="sm:col-span-2 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
                    Filtrar Disciplina na Ata
                  </label>
                  <select
                    value={cfg.selectedDisciplineFilter}
                    onChange={e => onUpdateAtaConfig({ selectedDisciplineFilter: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
                  >
                    <option value="ALL">Todas as Disciplinas ({plan.disciplines.length})</option>
                    <option value="MULTI">Selecionar 2 ou mais disciplinas...</option>
                    {plan.disciplines.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.weeklyHours}h/turma)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[9px] font-black uppercase text-orange-600 block mb-1">
                    Tipo de Aulas na Ata
                  </label>
                  <select
                    value={cfg.classFilterMode || 'ALL'}
                    onChange={e =>
                      onUpdateAtaConfig({
                        classFilterMode: e.target.value as 'ALL' | 'REGULAR' | 'ADICIONAL'
                      })
                    }
                    className="w-full px-3 py-2 bg-orange-50/50 border border-orange-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
                  >
                    <option value="ALL">Todas (Regulares + Adicionais)</option>
                    <option value="REGULAR">Apenas Aulas Regulares</option>
                    <option value="ADICIONAL">Apenas Aulas Adicionais</option>
                  </select>
                </div>
              </div>

              {cfg.selectedDisciplineFilter === 'MULTI' && (
                <div className="p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-black uppercase text-indigo-800">
                      Marque as disciplinas desta Ata ({(cfg.selectedDisciplineIds || []).length} selecionada(s))
                    </span>
                    {(cfg.selectedDisciplineIds || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateAtaConfig({ selectedDisciplineIds: [] })}
                        className="text-[9px] font-black uppercase text-indigo-600 hover:underline"
                      >
                        Limpar seleção
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {plan.disciplines.map(d => {
                      const activeIds = cfg.selectedDisciplineIds || [];
                      const isSelected = activeIds.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => {
                            const next = isSelected
                              ? activeIds.filter(id => id !== d.id)
                              : [...activeIds, d.id];
                            onUpdateAtaConfig({ selectedDisciplineIds: next });
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase border transition-all ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          {d.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">Título da Ata</label>
            <input
              type="text"
              value={cfg.title}
              onChange={e => onUpdateAtaConfig({ title: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
              Portaria / Instrução Normativa (SEDUC-MT)
            </label>
            <input
              type="text"
              value={cfg.normativeRef}
              onChange={e => onUpdateAtaConfig({ normativeRef: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none focus:bg-white"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
              Especificação do Público (opcional — ex: Readequação 2026)
            </label>
            <input
              type="text"
              placeholder="Ex: que estão atribuídos em cargos de Readequação no ano de 2026,"
              value={cfg.audienceClause}
              onChange={e => onUpdateAtaConfig({ audienceClause: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:bg-white"
            />
          </div>

          <div>
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">Lavrada por (Secretário)</label>
            <input
              type="text"
              value={cfg.secretaryName}
              onChange={e => onUpdateAtaConfig({ secretaryName: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white"
            />
          </div>

          <div>
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">Cargo do Lavrador</label>
            <input
              type="text"
              value={cfg.secretaryRole}
              onChange={e => onUpdateAtaConfig({ secretaryRole: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:bg-white"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
              Observações / Ressalvas Adicionais (opcional — aparece antes do encerramento)
            </label>
            <textarea
              rows={2}
              placeholder="Ex: Registrou-se que a servidora Fulana justificou ausência por atestado médico, ficando sua escolha representada por procuração..."
              value={cfg.extraNotes}
              onChange={e => onUpdateAtaConfig({ extraNotes: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:bg-white"
            />
          </div>
        </div>

        {/* OPÇÕES DE FORMATAÇÃO E ASSINATURAS */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700">
              <input
                type="checkbox"
                checked={cfg.sortByPoints}
                onChange={e => onUpdateAtaConfig({ sortByPoints: e.target.checked })}
                className="rounded border-slate-300 text-indigo-600"
              />
              Ordenar por maior pontuação (PAS)
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700">
              <input
                type="checkbox"
                checked={cfg.showPointsPlaceholder}
                onChange={e => onUpdateAtaConfig({ showPointsPlaceholder: e.target.checked })}
                className="rounded border-slate-300 text-indigo-600"
              />
              Exibir espaço "com ____ pontos" quando em branco
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer font-bold text-slate-700">
              <input
                type="checkbox"
                checked={cfg.includeNamedSignatures}
                onChange={e => onUpdateAtaConfig({ includeNamedSignatures: e.target.checked })}
                className="rounded border-slate-300 text-indigo-600"
              />
              Assinaturas nominadas (ao invés de linhas em branco)
            </label>
          </div>

          {!cfg.includeNamedSignatures && (
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase text-slate-400">Linhas de assinatura:</span>
              <input
                type="number"
                min={2}
                max={20}
                value={cfg.signatureLinesCount}
                onChange={e =>
                  onUpdateAtaConfig({
                    signatureLinesCount: Math.max(2, Math.min(20, Number(e.target.value) || 6))
                  })
                }
                className="w-14 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-center text-xs font-black"
              />
            </div>
          )}
        </div>

        {/* EDITOR RÁPIDO DE CARGOS/FUNÇÕES E PONTUAÇÃO (RECOLHÍVEL) */}
        {showQuickPointsEditor && (
          <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-black uppercase text-amber-900 flex items-center gap-1.5">
                <Award size={14} /> Editar Dois Cargos / Funções e Pontuação dos Profissionais desta Ata
              </h4>
              <span className="text-[10px] font-bold text-amber-700">
                Ex.: TAE na função de SECRETÁRIO, PROFESSOR na função de DIRETOR / COORD. PED. / BIBLIOTECA
              </span>
            </div>
            {quickPointsItems.length === 0 ? (
              <p className="text-xs text-amber-800 italic">
                Nenhum servidor atribuído neste recorte ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                {quickPointsItems.map(it => (
                  <div
                    key={`${it.kind}_${it.id}`}
                    className="bg-white border border-amber-200/80 rounded-xl px-3 py-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-900 truncate uppercase">{it.name}</p>
                        <p className="text-[10px] font-semibold text-slate-500 truncate">{it.context}</p>
                        <p className={`text-[9px] font-bold truncate ${it.docsSummary ? 'text-emerald-700' : 'text-amber-600'}`}>
                          {it.docsSummary || 'Sem CPF/Matrícula no cadastro de Servidores'}
                        </p>
                      </div>
                      <input
                        type="text"
                        placeholder="Pts"
                        value={it.points}
                        onChange={e => {
                          if (it.kind === 'ROLE') {
                            onUpdateRoleSlot(it.parentId, it.id, { points: e.target.value });
                          } else {
                            onUpdatePackage(it.id, { points: e.target.value });
                          }
                        }}
                        className="w-16 px-2 py-1 bg-amber-50 border border-amber-300 rounded-lg text-center text-xs font-black text-slate-900 outline-none focus:bg-white shrink-0"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                      <select
                        value={it.originRole}
                        onChange={e => {
                          if (it.kind === 'ROLE') {
                            onUpdateRoleSlot(it.parentId, it.id, { originRole: e.target.value });
                          } else {
                            onUpdatePackage(it.id, { originRole: e.target.value });
                          }
                        }}
                        className="px-2 py-1 bg-indigo-50/50 border border-indigo-200/80 rounded-lg text-[10px] font-bold text-slate-800 outline-none"
                        title="1º Cargo (Cargo efetivo / de origem)"
                      >
                        <option value="">
                          {it.kind === 'PACKAGE'
                            ? '1º Cargo: PROFESSOR'
                            : `1º Cargo: ${it.slotRoleName || 'Da vaga'}`}
                        </option>
                        {originCargoOptions.map(opt => (
                          <option key={opt} value={opt}>
                            Cargo: {opt}
                          </option>
                        ))}
                      </select>
                      <select
                        value={it.exercisedFunction}
                        onChange={e => {
                          if (it.kind === 'ROLE') {
                            onUpdateRoleSlot(it.parentId, it.id, { exercisedFunction: e.target.value });
                          } else {
                            onUpdatePackage(it.id, { exercisedFunction: e.target.value });
                          }
                        }}
                        className="px-2 py-1 bg-indigo-50/50 border border-indigo-200/80 rounded-lg text-[10px] font-bold text-slate-800 outline-none"
                        title="2º Cargo / Função exercida"
                      >
                        <option value="">
                          {it.kind === 'PACKAGE'
                            ? '2º Cargo / Função: Nenhuma'
                            : `2º Cargo: ${it.slotRoleName || 'Da vaga'}`}
                        </option>
                        {exercisedFunctionOptions.map(opt => (
                          <option key={opt} value={opt}>
                            Função: {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* PAINEL DE ATAS DE ATRIBUIÇÃO (PAS) ARQUIVADAS */}
      <div className="bg-white rounded-3xl border border-emerald-200/80 shadow-sm overflow-hidden print:hidden">
        <div
          role="button"
          tabIndex={0}
          onClick={() => setShowArchivedPanel(v => !v)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setShowArchivedPanel(v => !v);
            }
          }}
          className="px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-emerald-50 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-emerald-600 text-white rounded-xl shadow-xs">
              <BookMarked size={15} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-black uppercase tracking-wider text-emerald-950">
                  Atas de Atribuição Arquivadas (PAS)
                </h4>
                <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-black uppercase">
                  {archivedAtas.length} {archivedAtas.length === 1 ? 'salva' : 'salvas'}
                </span>
              </div>
              <p className="text-[11px] font-medium text-emerald-800/80">
                Espelho em tempo real do Livro de Atas (Secretaria → Registro de Atas), ordenadas da mais recente para a mais antiga.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                loadArchivedAtas();
              }}
              disabled={loadingArchived}
              className="px-2.5 py-1.5 bg-white hover:bg-emerald-100/60 text-emerald-800 border border-emerald-200 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-all disabled:opacity-50"
              title="Atualizar lista de atas arquivadas"
            >
              <RefreshCw size={12} className={loadingArchived ? 'animate-spin' : ''} />
              Atualizar
            </button>
            <span className="p-1.5 text-emerald-700">
              {showArchivedPanel ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </span>
          </div>
        </div>

        {showArchivedPanel && (
          <div className="p-4">
            {loadingArchived && archivedAtas.length === 0 ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
                <Loader2 size={16} className="animate-spin text-emerald-600" />
                Carregando atas de atribuição arquivadas...
              </div>
            ) : archivedAtas.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-500">
                Nenhuma ata de atribuição arquivada ainda. Clique em{' '}
                <strong className="text-emerald-700">Finalizar e Salvar Ata</strong> (ou imprima a ata) para arquivar automaticamente na nuvem.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {archivedAtas.map(item => {
                  const dateFormatted = item.meeting_date
                    ? new Date(`${item.meeting_date}T12:00:00`).toLocaleDateString('pt-BR')
                    : '—';
                  const createdLabel = item.created_at
                    ? new Date(item.created_at).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : '';
                  const serverCount = Math.max(0, (item.participants?.length || 1) - 1);

                  return (
                    <div
                      key={item.id}
                      className="py-3 first:pt-1 last:pb-1 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono text-[11px] font-black">
                            ATA Nº {item.formatted_number}
                          </span>
                          <span className="text-[11px] font-bold text-slate-600 inline-flex items-center gap-1">
                            <Calendar size={11} className="text-slate-400" /> {dateFormatted}
                            {item.meeting_time_start ? ` às ${item.meeting_time_start}` : ''}
                          </span>
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                            <Users size={10} /> {serverCount} servidor(es)
                          </span>
                          {cloudSyncedIds.has(item.id) ? (
                            <span className="text-[9px] font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                              Nuvem
                            </span>
                          ) : (
                            <span
                              className="text-[9px] font-black uppercase text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md"
                              title="Esta ata ainda está apenas neste computador. Clique em Atualizar para enviar à nuvem."
                            >
                              Só neste PC (pendente)
                            </span>
                          )}
                          {createdLabel && (
                            <span className="text-[10px] font-medium text-slate-400 inline-flex items-center gap-1">
                              <Clock size={10} /> Salva em {createdLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-black text-slate-800 uppercase truncate">
                          {item.pauta_assunto}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500 truncate">
                          Lavrada por <strong className="text-slate-700">{item.signatory_name || 'Secretaria Escolar'}</strong>
                          {item.participants && item.participants.length > 1
                            ? ` • ${item.participants
                                .slice(1, 4)
                                .map(p => p.name)
                                .join(', ')}${item.participants.length > 4 ? ` (+${item.participants.length - 4})` : ''}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setViewingArchivedAta(item)}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-all"
                        >
                          <Eye size={12} /> Visualizar
                        </button>
                        {onPrintArchivedAta && (
                          <button
                            type="button"
                            onClick={() => onPrintArchivedAta(item)}
                            className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-all"
                          >
                            <Printer size={12} /> Reimprimir A4
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyArchivedAta(item)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 transition-all"
                          title="Copiar texto da ata arquivada"
                        >
                          {copiedArchivedId === item.id ? (
                            <Check size={12} className="text-emerald-600" />
                          ) : (
                            <Copy size={12} />
                          )}
                          {copiedArchivedId === item.id ? 'Copiado' : 'Copiar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteArchivedAta(item)}
                          disabled={deletingArchivedId === item.id}
                          className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl transition-all disabled:opacity-50"
                          title="Excluir ata arquivada"
                        >
                          {deletingArchivedId === item.id ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* PRÉ-VISUALIZAÇÃO AO VIVO DA FOLHA A4 DA ATA */}
      <div className="bg-slate-200/70 p-4 sm:p-8 rounded-3xl border border-slate-200 overflow-x-auto space-y-3">
        <div className="max-w-[210mm] mx-auto px-4 py-2 bg-white/85 border border-indigo-200/80 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 print:hidden">
          <span className="flex items-center gap-1.5">
            <Edit3 size={13} className="text-indigo-600 shrink-0" />
            <span>
              Edição direta na folha: clique em <strong className="text-indigo-700">ATA Nº</strong> para alterar a numeração, em <strong className="text-indigo-700">+ 2º cargo</strong> para vincular cargo e função (ex.: TAE/Secretário, Professor/Diretor) ou digite a <strong className="text-amber-700">pontuação</strong> na linha de cada servidor.
            </span>
          </span>
          <span className="text-[10px] font-bold text-slate-400 uppercase">
            Na impressão A4 os campos saem limpos
          </span>
        </div>

        <div className="bg-white shadow-xl border border-slate-300 p-8 sm:p-12 mx-auto w-full max-w-[210mm]">
          <AssignmentAtaDocument
            plan={plan}
            activeYear={activeYear}
            staffRoles={staffRoles}
            packageStats={packageStats}
            disciplineMap={disciplineMap}
            staffOptions={staffOptions}
            onUpdateAtaConfig={onUpdateAtaConfig}
            onUpdateRoleSlot={onUpdateRoleSlot}
            onUpdatePackage={onUpdatePackage}
          />
        </div>

        {/* RODAPÉ DE FINALIZAÇÃO RÁPIDA (1 CLIQUE APÓS CONFERIR A FOLHA A4) */}
        <div className="max-w-[210mm] mx-auto px-5 py-4 bg-white border border-emerald-200 rounded-2xl shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div className="space-y-0.5">
            <p className="text-xs font-black uppercase tracking-tight text-slate-900 flex items-center gap-1.5">
              <BookMarked size={14} className="text-emerald-600" />
              Pronto para finalizar a ATA Nº {cfg.ataNumber || createDefaultAtaConfig(activeYear).ataNumber}?
            </p>
            <p className="text-[11px] font-medium text-slate-500">
              Ao finalizar ou imprimir, a ata já é arquivada automaticamente na nuvem e fica visível para todos os perfis.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleFinalizeAndSaveAta({ alsoPrint: false })}
              disabled={isArchiving}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
            >
              {isArchiving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              {isArchiving ? 'Salvando...' : 'Finalizar e Salvar Ata'}
            </button>
            <button
              type="button"
              onClick={() => handleFinalizeAndSaveAta({ alsoPrint: true })}
              disabled={isArchiving}
              className="px-4 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all disabled:opacity-50"
            >
              <Printer size={14} /> Finalizar e Imprimir A4
            </button>
          </div>
        </div>
      </div>

      {/* MODAL DE VISUALIZAÇÃO DE ATA ARQUIVADA */}
      {viewingArchivedAta && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl overflow-hidden border border-slate-200 flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-emerald-300">
                  Ata Arquivada no Livro Oficial da Secretaria
                </p>
                <h3 className="text-sm font-black uppercase">
                  ATA Nº {viewingArchivedAta.formatted_number} — {viewingArchivedAta.pauta_assunto}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {onPrintArchivedAta && (
                  <button
                    type="button"
                    onClick={() => onPrintArchivedAta(viewingArchivedAta)}
                    className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5"
                  >
                    <Printer size={14} /> Reimprimir A4
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewingArchivedAta(null)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                  title="Fechar"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-6 sm:p-8 bg-slate-100 overflow-y-auto custom-scrollbar flex-1">
              <div className="bg-white shadow-lg border border-slate-200 p-8 sm:p-10 mx-auto max-w-[210mm]">
                <ArchivedAssignmentAtaDocument ata={viewingArchivedAta} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssignmentAtaPanel;
