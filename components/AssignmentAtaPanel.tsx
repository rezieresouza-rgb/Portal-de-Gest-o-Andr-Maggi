import React, { useMemo, useState } from 'react';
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
  Edit3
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
  StaffRoleCategory,
  StaffRoleQuota,
  StaffRoleSlot,
  createDefaultAtaConfig,
  getStaffRoleCategoryMeta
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
  name: string;
  docsPhrase: string;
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
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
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
  const seenParticipants = new Set<string>();

  const registerParticipant = (name: string, role: string, staff: AtaStaffDirectoryEntry | null) => {
    const displayName = staff?.name ? staff.name.trim() : name.trim();
    const k = displayName.toUpperCase();
    if (!k || seenParticipants.has(k)) return;
    seenParticipants.add(k);
    participantNames.push({
      name: displayName,
      role,
      cpf: formatCpfDisplay(staff?.cpf),
      registration: String(staff?.registration || '').trim()
    });
  };

  // 1) CARGOS & FUNÇÕES
  if (cfg.scopeMode === 'CARGOS' || cfg.scopeMode === 'COMPLETA') {
    const targetRoles = staffRoles.filter(r => {
      if (cfg.selectedRoleFilter === 'ALL') return true;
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
        const ptsPhrase = formatPointsPhrase(slot.points, cfg.showPointsPlaceholder);
        const shiftText = formatShiftWords(slot.shift);
        const notesText = slot.notes?.trim() ? ` (${slot.notes.trim()})` : '';
        const afterPointsText = `, atribuiu para ${shiftText}${notesText};`;
        registerParticipant(fullName, `${role.roleName} (Cód. ${role.code})`, matchedStaff);
        return {
          key: `${role.id}_${slot.id}`,
          kind: 'ROLE' as const,
          parentId: role.id,
          itemId: slot.id,
          name: fullName,
          docsPhrase,
          points: slot.points || '',
          afterPointsText,
          text: `${fullName}${docsPhrase}${ptsPhrase}${afterPointsText}`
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
    const targetDisciplines = plan.disciplines.filter(
      d => cfg.selectedDisciplineFilter === 'ALL' || d.id === cfg.selectedDisciplineFilter
    );

    targetDisciplines.forEach(disc => {
      const discPackages = plan.packages.filter(
        p => p.disciplineId === disc.id && p.teacherName.trim().length > 0
      );
      if (discPackages.length === 0) return;

      const orderedPkgs = cfg.sortByPoints
        ? [...discPackages].sort((a, b) => parsePointsNumeric(b.points) - parsePointsNumeric(a.points))
        : discPackages;

      const lines = orderedPkgs.map(pkg => {
        const matchedStaff = resolveStaffFromDirectory(pkg.teacherName, pkg.staffId, staffOptions);
        const fullName = matchedStaff?.name ? matchedStaff.name.trim() : pkg.teacherName.trim();
        const docsPhrase = formatIdentityDocsPhrase(matchedStaff);
        const st = packageStats.get(pkg.id);
        const ptsPhrase = formatPointsPhrase(pkg.points, cfg.showPointsPlaceholder);
        const matClasses = (st?.classrooms || []).filter(c => c.shift === 'MATUTINO').map(c => c.label);
        const vespClasses = (st?.classrooms || []).filter(c => c.shift === 'VESPERTINO').map(c => c.label);
        const totalAlloc = st?.allocatedHours || 0;

        let assignmentPhrase = '';
        if (totalAlloc > 0) {
          if (matClasses.length > 0 && vespClasses.length > 0) {
            assignmentPhrase = `atribuiu ${totalAlloc} aulas de ${disc.name}, sendo ${st?.matutinoHours || 0}h no turno matutino (${matClasses.join(', ')}) e ${st?.vespertinoHours || 0}h no turno vespertino (${vespClasses.join(', ')})`;
          } else if (matClasses.length > 0) {
            assignmentPhrase = `atribuiu ${totalAlloc} aulas de ${disc.name} para o turno matutino (${matClasses.join(', ')})`;
          } else {
            assignmentPhrase = `atribuiu ${totalAlloc} aulas de ${disc.name} para o turno vespertino (${vespClasses.join(', ')})`;
          }
        } else {
          assignmentPhrase = `atribuiu o ${pkg.name} (${pkg.targetHours}h) de ${disc.name}`;
        }

        const notesText = pkg.notes?.trim() ? ` — ${pkg.notes.trim()}` : '';
        const afterPointsText = `, ${assignmentPhrase}${notesText};`;
        registerParticipant(fullName, `Professor(a) — ${disc.name}`, matchedStaff);

        return {
          key: pkg.id,
          kind: 'PACKAGE' as const,
          parentId: disc.id,
          itemId: pkg.id,
          name: fullName,
          docsPhrase,
          points: pkg.points || '',
          afterPointsText,
          text: `${fullName}${docsPhrase}${ptsPhrase}${afterPointsText}`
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
    if (cfg.selectedRoleFilter.startsWith('CAT:')) {
      const cat = cfg.selectedRoleFilter.replace('CAT:', '') as StaffRoleCategory;
      const catMeta = getStaffRoleCategoryMeta(cat);
      autoIntroStart = `A atribuição iniciou pelos(as) servidores(as) do setor de ${catMeta.label}, ficando da seguinte maneira:`;
    } else if (cfg.selectedRoleFilter !== 'ALL') {
      const roleObj = staffRoles.find(r => r.id === cfg.selectedRoleFilter);
      autoIntroStart = `A atribuição iniciou pelos(as) servidores(as) do cargo de ${roleObj ? roleObj.roleName : 'lotação escolar'}, ficando da seguinte maneira:`;
    } else {
      autoIntroStart = 'A atribuição dos cargos e funções da unidade escolar ocorreu conforme a classificação e escolha dos profissionais, ficando da seguinte maneira:';
    }
  } else if (cfg.scopeMode === 'AULAS') {
    if (cfg.selectedDisciplineFilter !== 'ALL') {
      const dObj = disciplineMap.get(cfg.selectedDisciplineFilter);
      autoIntroStart = `A atribuição iniciou pelos(as) professores(as) da disciplina de ${dObj?.name || 'regência'}, ficando da seguinte maneira:`;
    } else {
      autoIntroStart = 'A atribuição de aulas por disciplina e turno ocorreu conforme a classificação dos docentes, ficando da seguinte maneira:';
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
      className="atribuicao-ata-print-root bg-white text-black flex flex-col justify-between min-h-[268mm]"
      style={{ fontFamily: 'Times New Roman, Georgia, serif', color: '#000000' }}
    >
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

                    return (
                      <p key={line.key} className="leading-[1.75]">
                        <span className="print:hidden">
                          <span>
                            {line.name}
                            {line.docsPhrase}, com{' '}
                          </span>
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
  onPrintAta: () => void;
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
  onPrintAta
}) => {
  const [copied, setCopied] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [archiveSuccess, setArchiveSuccess] = useState<string | null>(null);
  const [showQuickPointsEditor, setShowQuickPointsEditor] = useState(false);

  const ata = useMemo(
    () => buildAssignmentAtaContent({ plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions }),
    [plan, activeYear, staffRoles, packageStats, disciplineMap, staffOptions]
  );

  const cfg = ata.cfg;

  // Aplica presets rápidos de 1 clique
  const applyPreset = (preset: 'READEQUADOS' | 'CARGOS' | 'AULAS' | 'COMPLETA') => {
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
        audienceClause: '',
        introStartClause: ''
      });
    } else {
      onUpdateAtaConfig({
        scopeMode: 'COMPLETA',
        selectedRoleFilter: 'ALL',
        selectedDisciplineFilter: 'ALL',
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

  // Arquiva oficialmente a Ata no Livro de Atas da Secretaria (tabela school_atas)
  const handleArchiveToBook = async () => {
    if (ata.totalEntriesCount === 0) {
      if (!window.confirm('A ata ainda não possui profissionais atribuídos listados. Deseja arquivá-la mesmo assim no Livro de Atas da Secretaria?')) {
        return;
      }
    }

    setIsArchiving(true);
    setArchiveSuccess(null);
    try {
      const ataId = crypto.randomUUID();
      const safeAtaNumber = cfg.ataNumber.trim() || createDefaultAtaConfig(activeYear).ataNumber;
      const numMatch = safeAtaNumber.match(/(\d+)/);
      const seqNum = numMatch ? parseInt(numMatch[1], 10) : 1;
      const yearNum = new Date(`${cfg.meetingDate}T12:00:00`).getFullYear() || activeYear - 1;

      const participants = [
        { name: cfg.secretaryName || user?.name || 'Secretaria Escolar', role: cfg.secretaryRole || 'Secretário Escolar' },
        ...ata.participantNames
      ];

      const fullDeliberations = [
        ata.openingParagraph,
        ata.bodyLinesText,
        cfg.extraNotes.trim()
      ]
        .filter(Boolean)
        .join('\n\n');

      const record = {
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
        forwarding_actions: ata.closingParagraph,
        signatory_name: cfg.secretaryName || user?.name || 'Secretaria Escolar',
        signatory_role: cfg.secretaryRole || 'Secretário Escolar',
        signatories: participants,
        created_at: new Date().toISOString()
      };

      const { error: primaryErr } = await supabase.from('school_atas').insert([record]);
      if (primaryErr) {
        console.warn('Aviso ao gravar em school_atas:', primaryErr.message);
      }

      // Espelho em civic_documents + localStorage (mesmo padrão do OfficialAtasManager)
      try {
        await supabase.from('civic_documents').upsert([
          {
            id: ataId,
            template: 'official_school_ata',
            date: record.meeting_date,
            timestamp: Date.now(),
            student_name: `ATA ${record.formatted_number}`,
            student_class: 'SECRETARIA',
            content: record
          }
        ]);
      } catch {}

      try {
        const existingLocal = JSON.parse(localStorage.getItem('portal_school_atas_v1') || '[]');
        localStorage.setItem('portal_school_atas_v1', JSON.stringify([record, ...existingLocal]));
      } catch {}

      setArchiveSuccess(`ATA Nº ${safeAtaNumber} registrada no Livro de Atas da Secretaria!`);
      setTimeout(() => setArchiveSuccess(null), 5000);
    } catch (err: any) {
      console.error('Erro ao arquivar ata:', err);
      alert('Erro ao arquivar a Ata no Livro de Atas: ' + (err?.message || 'Erro desconhecido'));
    } finally {
      setIsArchiving(false);
    }
  };

  // Lista rápida de atribuídos no recorte atual para edição direta de Pontuação
  const quickPointsItems = useMemo(() => {
    const list: Array<{
      kind: 'ROLE' | 'PACKAGE';
      id: string;
      parentId: string;
      name: string;
      context: string;
      docsSummary: string;
      points: string;
    }> = [];

    if (cfg.scopeMode === 'CARGOS' || cfg.scopeMode === 'COMPLETA') {
      staffRoles
        .filter(r => {
          if (cfg.selectedRoleFilter === 'ALL') return true;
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
              name: st?.name || sl.staffName,
              context: `${r.roleName} (${sl.shift})`,
              docsSummary: docs,
              points: sl.points || ''
            });
          });
        });
    }

    if (cfg.scopeMode === 'AULAS' || cfg.scopeMode === 'COMPLETA') {
      plan.packages
        .filter(
          p =>
            p.teacherName.trim() &&
            (cfg.selectedDisciplineFilter === 'ALL' || p.disciplineId === cfg.selectedDisciplineFilter)
        )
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
            context: `${disciplineMap.get(p.disciplineId)?.name || ''} • ${p.name}`,
            docsSummary: docs,
            points: p.points || ''
          });
        });
    }

    return list;
  }, [cfg.scopeMode, cfg.selectedRoleFilter, cfg.selectedDisciplineFilter, staffRoles, plan.packages, disciplineMap, staffOptions]);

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
              <Award size={13} /> Pontuações ({quickPointsItems.length})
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
              onClick={handleArchiveToBook}
              disabled={isArchiving}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
              title="Salvar uma cópia oficial desta ata em Secretaria → Registro de Atas"
            >
              {isArchiving ? <Loader2 size={13} className="animate-spin" /> : <BookMarked size={13} />}
              Arquivar no Livro de Atas
            </button>

            <button
              type="button"
              onClick={onPrintAta}
              className="px-4 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md transition-all"
            >
              <Printer size={13} /> Imprimir Ata A4
            </button>
          </div>
        </div>

        {archiveSuccess && (
          <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-600" /> {archiveSuccess}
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
              cfg.scopeMode === 'AULAS'
                ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Users size={11} /> Aulas / Professores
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
            <div className="sm:col-span-2">
              <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
                Filtrar Cargo / Setor na Ata
              </label>
              <select
                value={cfg.selectedRoleFilter}
                onChange={e => onUpdateAtaConfig({ selectedRoleFilter: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
              >
                <option value="ALL">Todos os Cargos preenchidos</option>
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
          )}

          {/* Filtro específico de Disciplina (quando AULAS ou COMPLETA) */}
          {(cfg.scopeMode === 'AULAS' || cfg.scopeMode === 'COMPLETA') && (
            <div className="sm:col-span-2">
              <label className="text-[9px] font-black uppercase text-slate-400 block mb-1">
                Filtrar Disciplina na Ata
              </label>
              <select
                value={cfg.selectedDisciplineFilter}
                onChange={e => onUpdateAtaConfig({ selectedDisciplineFilter: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
              >
                <option value="ALL">Todas as Disciplinas ({plan.disciplines.length})</option>
                {plan.disciplines.map(d => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.weeklyHours}h/turma)
                  </option>
                ))}
              </select>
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

        {/* EDITOR RÁPIDO DE PONTUAÇÃO (RECOLHÍVEL) */}
        {showQuickPointsEditor && (
          <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase text-amber-900 flex items-center gap-1.5">
                <Award size={14} /> Editar Pontuação dos Profissionais desta Ata
              </h4>
              <span className="text-[10px] font-bold text-amber-700">
                As alterações refletem na hora no texto da Ata abaixo
              </span>
            </div>
            {quickPointsItems.length === 0 ? (
              <p className="text-xs text-amber-800 italic">
                Nenhum servidor atribuído neste recorte ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {quickPointsItems.map(it => (
                  <div
                    key={`${it.kind}_${it.id}`}
                    className="bg-white border border-amber-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                  >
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
                ))}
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
              Edição direta na folha: clique em <strong className="text-indigo-700">ATA Nº</strong> para alterar a numeração ou digite a <strong className="text-amber-700">pontuação</strong> diretamente na linha de cada servidor.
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
      </div>
    </div>
  );
};

export default AssignmentAtaPanel;
