import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Scale,
  Send,
  Search,
  PlusCircle,
  Users,
  User,
  School,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Edit2,
  Trash2,
  X,
  Eye,
  HeartHandshake,
  Loader2,
  CheckSquare,
  Square,
  Calendar,
  History,
  UserCheck,
  RefreshCw
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useStudents } from '../hooks/useStudents';
import { useToast } from './Toast';
import { CaseSeverity, MediationStatus, User as UserType } from '../types';

interface ManagementMediationReferralsProps {
  user?: UserType;
  globalFilterTurma?: string;
  globalFilterStudent?: string;
}

interface StudentOption {
  id: string;
  name: string;
  className: string;
  shift?: string;
  birthDate?: string;
  registrationNumber?: string;
  guardianName?: string;
  contactPhone?: string;
}

interface MediationStep {
  id: string;
  label: string;
  completed: boolean;
  date?: string;
}

interface MediationLog {
  id?: string;
  date: string;
  professional: string;
  content: string;
  category?: string;
}

interface UnifiedMediationItem {
  id: string; // mediation_cases.id (ou ref-${id} se órfão)
  caseId: string | null;
  originReferralId: string | null;
  studentId: string | null;
  studentName: string;
  className: string;
  type: string;
  severity: CaseSeverity;
  status: MediationStatus;
  openedAt: string;
  closedAt?: string | null;
  description: string;
  cleanReport: string;
  arrivalChannel: string;
  involvedParties: string[];
  adoptedProcedures: string[];
  steps: MediationStep[];
  logs: MediationLog[];
  feedback: string | null;
  senderName: string;
  sourceLabel: 'GESTÃO ESCOLAR' | 'DOCENTE' | 'BUSCA ATIVA' | 'CÍVICO-MILITAR' | 'MEDIAÇÃO / ESPONTÂNEA';
  isFromManagement: boolean;
  isTriagedToPsychosocial: boolean;
  targetScope: 'INDIVIDUAL' | 'GRUPO' | 'TURMA';
  createdAtSort: string;
}

const CASE_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'CONFLITO', label: 'Conflito entre Colegas / Pares' },
  { value: 'DISCIPLINAR', label: 'Indisciplina / Encaminhado de Sala à Gestão' },
  { value: 'BULLYING', label: 'Bullying / Cyberbullying / Intimidação' },
  { value: 'EMOCIONAL', label: 'Demanda Emocional / Acolhimento / Crise' },
  { value: 'FAMILIAR', label: 'Questão Familiar / Conflito com Responsáveis' },
  { value: 'CELULAR', label: 'Uso Indevido de Celular / Redes Sociais' },
  { value: 'DISCRIMINAÇÃO', label: 'Discriminação / Desrespeito / Preconceito' },
  { value: 'INFREQUÊNCIA', label: 'Infrequência / Desengajamento Escolar' },
  { value: 'CÍRCULO DE PAZ', label: 'Círculo de Paz / Ação Restaurativa Coletiva' },
  { value: 'OUTRO', label: 'Outro Motivo' }
];

const ARRIVAL_CHANNELS: string[] = [
  'Retirado de Sala / Encaminhado pelo Professor à Gestão',
  'Procura Espontânea do Estudante na Direção/Coordenação',
  'Demanda Trazida pela Família / Responsáveis',
  'Ocorrência no Pátio / Intervalo / Entrada ou Saída',
  'Encaminhamento da Monitoria Cívico-Militar à Gestão',
  'Conselho de Classe / Acompanhamento Pedagógico',
  'Outro Canal'
];

const MANAGEMENT_PROCEDURES: string[] = [
  'Escuta inicial realizada pela Direção / Coordenação',
  'Registro em Livro de Ocorrências ou Ata Escolar',
  'Contato telefônico / WhatsApp com os Responsáveis',
  'Reunião presencial com os Responsáveis',
  'Orientação / Advertência Verbal ou Formal',
  'Termo de Compromisso assinado na Gestão',
  'Acompanhamento Pedagógico Prévio com Docentes'
];

const SEVERITIES: CaseSeverity[] = ['BAIXA', 'MÉDIA', 'ALTA', 'CRÍTICA'];

const BASE_MEDIATION_STEPS = (today: string): MediationStep[] => [
  { id: 'A', label: 'Acolhimento Inicial', completed: true, date: today },
  { id: 'B', label: 'Escuta das Partes', completed: false },
  { id: 'C', label: 'Comunicação com Pais e/ou Responsáveis', completed: false },
  { id: 'D', label: 'Reunião com os Responsáveis', completed: false },
  { id: 'E', label: 'Círculo de Mediação / Paz', completed: false },
  { id: 'F', label: 'Palestra Educativa / Ação de Conscientização', completed: false },
  { id: 'G', label: 'Encaminhamento à Rede / Apoio', completed: false },
  { id: 'H', label: 'Acordo / Finalização', completed: false }
];

const formatDateBR = (dateStr?: string | null): string => {
  if (!dateStr) return '---';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) return dateStr;
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
  }
  try {
    return new Date(dateStr).toLocaleDateString('pt-BR');
  } catch {
    return dateStr;
  }
};

const calcAge = (birthDate?: string): string => {
  if (!birthDate) return '';
  const birth = new Date(birthDate);
  if (Number.isNaN(birth.getTime())) return '';
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age > 0 && age < 100 ? String(age) : '';
};

const normalizeText = (value?: string | null): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

const extractTagValue = (text: string, regex: RegExp): string => {
  const m = text.match(regex);
  return m && m[1] ? m[1].trim() : '';
};

const stripStructuredPrefix = (text: string): string => {
  if (!text) return '';
  return text
    .replace(/\[CÍRCULO DE PAZ COM TURMA TODA[^\]]*\]\s*/gi, '')
    .replace(/\[CÍRCULO EM GRUPO[^\]]*\]\s*/gi, '')
    .replace(/\[ORIGEM:\s*[^\]]+\]\s*/gi, '')
    .replace(/\[Enviado por:\s*[^\]]+\]\s*/gi, '')
    .replace(/\[Chegada:\s*[^\]]+\]\s*/gi, '')
    .replace(/\[Providências da Gestão:\s*[^\]]+\]\s*/gi, '')
    .replace(/\n?\[TRIAGEM P\/ PSICOSSOCIAL[^\]]*\][^\n]*/gi, '')
    .trim();
};

const ManagementMediationReferrals: React.FC<ManagementMediationReferralsProps> = ({
  user,
  globalFilterTurma,
  globalFilterStudent
}) => {
  const { addToast } = useToast();
  const { students: hookStudents } = useStudents();

  // Base de dados
  const [items, setItems] = useState<UnifiedMediationItem[]>([]);
  const [fallbackStudents, setFallbackStudents] = useState<StudentOption[]>([]);
  const [classroomsList, setClassroomsList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Navegação e filtros
  const [scopeTab, setScopeTab] = useState<'gestao' | 'todos'>('gestao');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | 'ABERTURA' | 'ANDAMENTO' | 'CONCLUIDO'>('TODOS');
  const [severityFilter, setSeverityFilter] = useState<'TODAS' | CaseSeverity>('TODAS');
  const [searchTerm, setSearchTerm] = useState('');

  // Modais
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<UnifiedMediationItem | null>(null);
  const [detailItem, setDetailItem] = useState<UnifiedMediationItem | null>(null);
  const [printingItem, setPrintingItem] = useState<UnifiedMediationItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Estado do formulário
  const [targetScope, setTargetScope] = useState<'INDIVIDUAL' | 'GRUPO' | 'TURMA'>('INDIVIDUAL');
  const [studentSearchInput, setStudentSearchInput] = useState('');
  const [showStudentDropdown, setShowStudentDropdown] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<StudentOption>({
    id: '',
    name: '',
    className: ''
  });
  const [groupStudents, setGroupStudents] = useState<StudentOption[]>([]);
  const [caseType, setCaseType] = useState<string>('CONFLITO');
  const [arrivalChannel, setArrivalChannel] = useState<string>(ARRIVAL_CHANNELS[0]);
  const [severity, setSeverity] = useState<CaseSeverity>('MÉDIA');
  const [referralDate, setReferralDate] = useState<string>(new Date().toLocaleDateString('sv-SE'));
  const [involvedPartiesText, setInvolvedPartiesText] = useState<string>('');
  const [adoptedProcedures, setAdoptedProcedures] = useState<string[]>([MANAGEMENT_PROCEDURES[0]]);
  const [reportText, setReportText] = useState<string>('');
  const [responsibleName, setResponsibleName] = useState<string>(
    user?.name ? `${user.name}` : 'GESTÃO ESCOLAR'
  );

  // Carregar lista completa de alunos e turmas (independente do filtro de ano do contexto)
  useEffect(() => {
    const loadStudentsAndClassrooms = async () => {
      try {
        const [{ data: clsData }, { data: stuData }] = await Promise.all([
          supabase.from('classrooms').select('id, name, shift').order('name'),
          supabase
            .from('students')
            .select(`
              id,
              name,
              birth_date,
              registration_number,
              guardian_name,
              contact_phone,
              status,
              enrollments (
                status,
                enrollment_date,
                classrooms (name, shift)
              )
            `)
            .order('name', { ascending: true })
            .limit(1000)
        ]);

        if (clsData) {
          const uniqueCls = Array.from(
            new Set(clsData.map((c: any) => String(c.name || '').trim().toUpperCase()).filter(Boolean))
          ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          setClassroomsList(uniqueCls);
        }

        if (stuData) {
          const parsed: StudentOption[] = [];
          stuData.forEach((s: any) => {
            const stStatus = normalizeText(s.status);
            if (
              stStatus.startsWith('TRANSFERIDO') ||
              stStatus === 'DESISTENTE' ||
              stStatus === 'EVADIDO' ||
              stStatus === 'INATIVO'
            ) {
              return;
            }
            const enrs = Array.isArray(s.enrollments) ? [...s.enrollments] : [];
            enrs.sort((a: any, b: any) => {
              const aAct = a.status === 'ATIVO' ? 1 : 0;
              const bAct = b.status === 'ATIVO' ? 1 : 0;
              if (aAct !== bAct) return bAct - aAct;
              return String(b.enrollment_date || '').localeCompare(String(a.enrollment_date || ''));
            });
            const topEnr = enrs[0];
            const clsName = topEnr?.classrooms?.name || '';
            parsed.push({
              id: String(s.id),
              name: String(s.name || '').trim(),
              className: String(clsName).trim().toUpperCase(),
              shift: topEnr?.classrooms?.shift || '',
              birthDate: s.birth_date || '',
              registrationNumber: s.registration_number || '',
              guardianName: s.guardian_name || '',
              contactPhone: s.contact_phone || ''
            });
          });
          setFallbackStudents(parsed);
        }
      } catch (err) {
        console.warn('Aviso ao carregar alunos/turmas para encaminhamento:', err);
      }
    };
    loadStudentsAndClassrooms();
  }, []);

  const allStudentOptions = useMemo<StudentOption[]>(() => {
    const byKey = new Map<string, StudentOption>();
    // Priorizar fallback completo (todos os ativos) e complementar com hookStudents
    fallbackStudents.forEach(s => {
      byKey.set(normalizeText(s.name), s);
    });
    hookStudents.forEach(s => {
      const key = normalizeText(s.name);
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: String(s.id),
          name: s.name,
          className: String(s.class || s.Turma || '').toUpperCase(),
          shift: s.shift,
          birthDate: s.birth_date,
          registrationNumber: s.registration_number,
          guardianName: s.guardian_name || s.guardianName,
          contactPhone: s.contact_phone || s.contactPhone
        });
      }
    });
    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [fallbackStudents, hookStudents]);

  const availableClasses = useMemo(() => {
    const set = new Set<string>(classroomsList);
    allStudentOptions.forEach(s => {
      if (s.className) set.add(s.className.toUpperCase());
    });
    const list = Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return list.length > 0
      ? list
      : [
          '6º ANO A', '6º ANO B', '6º ANO D', '6º ANO E',
          '7º ANO A', '7º ANO B', '7º ANO D', '7º ANO E',
          '8º ANO A', '8º ANO B', '8º ANO D', '8º ANO E',
          '9º ANO A', '9º ANO B', '9º ANO C', '9º ANO D', '9º ANO E'
        ];
  }, [classroomsList, allStudentOptions]);

  const autocompleteStudents = useMemo(() => {
    const q = normalizeText(studentSearchInput);
    if (q.length < 2) return [];
    return allStudentOptions
      .filter(s => normalizeText(s.name).includes(q) || normalizeText(s.className).includes(q))
      .slice(0, 7);
  }, [studentSearchInput, allStudentOptions]);

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setIsRefreshing(true);

    try {
      const [{ data: casesData, error: casesErr }, { data: refsData }] = await Promise.all([
        supabase.from('mediation_cases').select('*'),
        supabase.from('psychosocial_referrals').select('*').order('created_at', { ascending: false })
      ]);

      if (casesErr) throw casesErr;

      const refsById = new Map<string, any>();
      const refsByStudent = new Map<string, any>();
      (refsData || []).forEach((r: any) => {
        if (r.id) refsById.set(String(r.id), r);
        const stKey = normalizeText(r.student_name);
        if (stKey && !refsByStudent.has(stKey)) {
          refsByStudent.set(stKey, r);
        }
      });

      const usedRefIds = new Set<string>();
      const unified: UnifiedMediationItem[] = [];

      const classifySource = (desc: string, teacherName: string, logs: MediationLog[]) => {
        const descNorm = normalizeText(desc);
        const teacherNorm = normalizeText(teacherName);
        const logsNorm = normalizeText(logs.map(l => `${l.professional} ${l.content}`).join(' '));

        const isMgmt =
          descNorm.includes('[ORIGEM: GESTAO ESCOLAR') ||
          descNorm.includes('[ORIGEM: DIRECAO') ||
          descNorm.includes('[ORIGEM: COORDENACAO') ||
          teacherNorm.includes('GESTAO ESCOLAR') ||
          teacherNorm.includes('DIRECAO') ||
          teacherNorm.includes('DIRETOR') ||
          teacherNorm.includes('COORDENACAO') ||
          logsNorm.includes('GESTAO ESCOLAR');

        if (isMgmt) return { isFromManagement: true, sourceLabel: 'GESTÃO ESCOLAR' as const };
        if (
          descNorm.includes('CIVICO-MILITAR') ||
          descNorm.includes('CIVICO MILITAR') ||
          teacherNorm.includes('MONITORIA') ||
          teacherNorm.includes('CIVICO')
        ) {
          return { isFromManagement: false, sourceLabel: 'CÍVICO-MILITAR' as const };
        }
        if (descNorm.includes('BUSCA ATIVA') || teacherNorm.includes('BUSCA ATIVA')) {
          return { isFromManagement: false, sourceLabel: 'BUSCA ATIVA' as const };
        }
        if (descNorm.includes('ENCAMINHAMENTO DO PROFESSOR') || (teacherNorm && !teacherNorm.includes('MEDIAC'))) {
          return { isFromManagement: false, sourceLabel: 'DOCENTE' as const };
        }
        return { isFromManagement: false, sourceLabel: 'MEDIAÇÃO / ESPONTÂNEA' as const };
      };

      (casesData || []).forEach((c: any) => {
        const linkedRef =
          (c.origin_referral_id && refsById.get(String(c.origin_referral_id))) || null;
        if (linkedRef?.id) usedRefIds.add(String(linkedRef.id));

        const desc = String(c.description || '');
        const logs: MediationLog[] = Array.isArray(c.logs) ? c.logs : [];
        const steps: MediationStep[] = Array.isArray(c.steps) ? c.steps : [];

        let sender =
          extractTagValue(desc, /\[(?:Enviado por|Encaminhado por|Solicitante):\s*([^\]]+)\]/i) ||
          linkedRef?.teacher_name ||
          (Array.isArray(c.involved_parties) && c.involved_parties[0]) ||
          '';
        sender = String(sender || '').replace(/^GESTÃO ESCOLAR\s*\(([^)]+)\)$/i, '$1').trim();

        const arrival =
          extractTagValue(desc, /\[Chegada:\s*([^\]]+)\]/i) ||
          (linkedRef?.observations && typeof linkedRef.observations === 'object' ? linkedRef.observations.channel : '') ||
          'Atendimento na Gestão Escolar';

        const { isFromManagement, sourceLabel } = classifySource(
          desc,
          String(linkedRef?.teacher_name || sender),
          logs
        );

        const isTurma =
          String(c.student_name || '').startsWith('Turma:') ||
          desc.includes('[CÍRCULO DE PAZ COM TURMA TODA') ||
          c.type === 'CÍRCULO DE PAZ';
        const isGrupo =
          String(c.student_name || '').startsWith('Grupo') ||
          desc.includes('[CÍRCULO EM GRUPO');

        const procsFromRef = Array.isArray(linkedRef?.adopted_procedures)
          ? linkedRef.adopted_procedures
          : [];
        const procsTag = extractTagValue(desc, /\[Providências da Gestão:\s*([^\]]+)\]/i);
        const adoptedProcs =
          procsFromRef.length > 0
            ? procsFromRef
            : procsTag
            ? procsTag.split(';').map(s => s.trim()).filter(Boolean)
            : [];

        const rawStatus = String(c.status || 'ABERTURA').toUpperCase();
        const normalizedStatus: MediationStatus =
          rawStatus === 'CONCLUIDO' || rawStatus === 'CONCLUÍDO'
            ? 'CONCLUÍDO'
            : rawStatus === 'EXECUCAO' || rawStatus === 'EXECUÇÃO'
            ? 'EXECUÇÃO'
            : rawStatus === 'PLANEJAMENTO'
            ? 'PLANEJAMENTO'
            : 'ABERTURA';

        const rawSev = String(c.severity || 'MÉDIA').toUpperCase();
        const normalizedSev: CaseSeverity =
          rawSev === 'CRITICA' || rawSev === 'CRÍTICA'
            ? 'CRÍTICA'
            : rawSev === 'ALTA'
            ? 'ALTA'
            : rawSev === 'BAIXA'
            ? 'BAIXA'
            : 'MÉDIA';

        unified.push({
          id: String(c.id),
          caseId: String(c.id),
          originReferralId: c.origin_referral_id ? String(c.origin_referral_id) : null,
          studentId: c.student_id ? String(c.student_id) : null,
          studentName: String(c.student_name || 'Estudante não identificado'),
          className: String(c.class_name || 'N/A').toUpperCase(),
          type: String(c.type || 'CONFLITO').toUpperCase(),
          severity: normalizedSev,
          status: normalizedStatus,
          openedAt: c.opened_at || new Date().toLocaleDateString('sv-SE'),
          closedAt: c.closed_at || null,
          description: desc,
          cleanReport: stripStructuredPrefix(desc) || desc,
          arrivalChannel: arrival,
          involvedParties: Array.isArray(c.involved_parties) ? c.involved_parties : [],
          adoptedProcedures: adoptedProcs,
          steps,
          logs,
          feedback: c.feedback || linkedRef?.feedback || null,
          senderName: sender || (isFromManagement ? 'Gestão Escolar' : 'Não informado'),
          sourceLabel,
          isFromManagement,
          isTriagedToPsychosocial: desc.toUpperCase().includes('TRIAGEM P/ PSICOSSOCIAL'),
          targetScope: isTurma ? 'TURMA' : isGrupo ? 'GRUPO' : 'INDIVIDUAL',
          createdAtSort: c.opened_at || linkedRef?.created_at || ''
        });
      });

      // Incluir eventuais encaminhamentos da Gestão em psychosocial_referrals que ainda não tenham mediation_cases vinculado
      (refsData || []).forEach((r: any) => {
        if (!r.id || usedRefIds.has(String(r.id))) return;
        const rDest = normalizeText(r.referral_destination);
        const rTeacher = normalizeText(r.teacher_name);
        const rReport = normalizeText(r.report || r.reason);
        const isMgmtRef =
          rDest === 'MEDIACAO' &&
          (rTeacher.includes('GESTAO ESCOLAR') || rReport.includes('[ORIGEM: GESTAO ESCOLAR'));
        if (!isMgmtRef) return;

        // Evita duplicar se já existe caso com mesmo aluno na mesma data
        const alreadyHasCase = unified.some(
          u =>
            normalizeText(u.studentName) === normalizeText(r.student_name) &&
            u.openedAt === r.date &&
            u.isFromManagement
        );
        if (alreadyHasCase) return;

        const rawSev = normalizeText(r.priority);
        const normalizedSev: CaseSeverity =
          rawSev === 'CRITICA'
            ? 'CRÍTICA'
            : rawSev === 'ALTA'
            ? 'ALTA'
            : rawSev === 'BAIXA'
            ? 'BAIXA'
            : 'MÉDIA';

        unified.push({
          id: `ref-${r.id}`,
          caseId: null,
          originReferralId: String(r.id),
          studentId: null,
          studentName: String(r.student_name || 'Estudante'),
          className: String(r.class_name || 'N/A').toUpperCase(),
          type: 'CONFLITO',
          severity: normalizedSev,
          status: 'ABERTURA',
          openedAt: r.date || new Date().toLocaleDateString('sv-SE'),
          closedAt: null,
          description: String(r.report || r.reason || ''),
          cleanReport: stripStructuredPrefix(String(r.report || r.reason || '')),
          arrivalChannel:
            (r.observations && typeof r.observations === 'object' ? r.observations.channel : '') ||
            'Atendimento na Gestão Escolar',
          involvedParties: [],
          adoptedProcedures: Array.isArray(r.adopted_procedures) ? r.adopted_procedures : [],
          steps: BASE_MEDIATION_STEPS(r.date || new Date().toLocaleDateString('sv-SE')),
          logs: [],
          feedback: r.feedback || null,
          senderName: String(r.teacher_name || 'Gestão Escolar').replace(/^GESTÃO ESCOLAR\s*\(([^)]+)\)$/i, '$1'),
          sourceLabel: 'GESTÃO ESCOLAR',
          isFromManagement: true,
          isTriagedToPsychosocial: false,
          targetScope: 'INDIVIDUAL',
          createdAtSort: r.created_at || r.date || ''
        });
      });

      unified.sort((a, b) => {
        const cmpDate = String(b.openedAt || '').localeCompare(String(a.openedAt || ''));
        if (cmpDate !== 0) return cmpDate;
        return String(b.createdAtSort || '').localeCompare(String(a.createdAtSort || ''));
      });

      setItems(unified);
      setDetailItem(prev => (prev ? unified.find(u => u.id === prev.id) || prev : null));
    } catch (err: any) {
      console.error('Erro ao carregar encaminhamentos à mediação:', err);
      addToast({
        title: 'Erro ao carregar dados',
        message: err?.message || 'Não foi possível consultar a base de Mediação Escolar.',
        type: 'error'
      });
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [addToast]);

  useEffect(() => {
    fetchData(false);
    const ch1 = supabase
      .channel('mgmt_mediation_cases_rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mediation_cases' }, () => fetchData(true))
      .subscribe();
    const ch2 = supabase
      .channel('mgmt_psychosocial_refs_rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'psychosocial_referrals' }, () => fetchData(true))
      .subscribe();

    return () => {
      ch1.unsubscribe();
      ch2.unsubscribe();
    };
  }, [fetchData]);

  // Métricas dos encaminhamentos da Gestão
  const managementItems = useMemo(() => items.filter(i => i.isFromManagement), [items]);

  const stats = useMemo(() => {
    const base = scopeTab === 'gestao' ? managementItems : items;
    return {
      total: base.length,
      abertura: base.filter(i => i.status === 'ABERTURA').length,
      andamento: base.filter(i => i.status === 'PLANEJAMENTO' || i.status === 'EXECUÇÃO').length,
      concluidos: base.filter(i => i.status === 'CONCLUÍDO').length,
      comDevolutiva: base.filter(i => Boolean(i.feedback && i.feedback.trim())).length
    };
  }, [scopeTab, managementItems, items]);

  const filteredItems = useMemo(() => {
    const base = scopeTab === 'gestao' ? managementItems : items;
    const localQ = normalizeText(searchTerm);
    const globalStuQ = normalizeText(globalFilterStudent);
    const globalTurmaQ = normalizeText(globalFilterTurma);

    return base.filter(item => {
      if (statusFilter === 'ABERTURA' && item.status !== 'ABERTURA') return false;
      if (statusFilter === 'ANDAMENTO' && item.status !== 'PLANEJAMENTO' && item.status !== 'EXECUÇÃO') return false;
      if (statusFilter === 'CONCLUIDO' && item.status !== 'CONCLUÍDO') return false;
      if (severityFilter !== 'TODAS' && item.severity !== severityFilter) return false;

      if (globalTurmaQ && !normalizeText(item.className).includes(globalTurmaQ)) return false;
      if (globalStuQ && !normalizeText(item.studentName).includes(globalStuQ)) return false;

      if (localQ) {
        const hay = normalizeText(
          `${item.studentName} ${item.className} ${item.type} ${item.cleanReport} ${item.senderName} ${item.arrivalChannel}`
        );
        if (!hay.includes(localQ)) return false;
      }
      return true;
    });
  }, [scopeTab, managementItems, items, statusFilter, severityFilter, searchTerm, globalFilterTurma, globalFilterStudent]);

  // Histórico existente do aluno selecionado (para alertar o gestor antes de criar duplicata)
  const selectedStudentHistory = useMemo(() => {
    if (targetScope !== 'INDIVIDUAL' || !selectedStudent.name.trim()) return [];
    const targetNorm = normalizeText(selectedStudent.name);
    return items.filter(
      i => normalizeText(i.studentName) === targetNorm && (!editingItem || i.id !== editingItem.id)
    );
  }, [targetScope, selectedStudent.name, items, editingItem]);

  const resetForm = () => {
    setEditingItem(null);
    setTargetScope('INDIVIDUAL');
    setStudentSearchInput('');
    setShowStudentDropdown(false);
    setSelectedStudent({ id: '', name: '', className: '' });
    setGroupStudents([]);
    setCaseType('CONFLITO');
    setArrivalChannel(ARRIVAL_CHANNELS[0]);
    setSeverity('MÉDIA');
    setReferralDate(new Date().toLocaleDateString('sv-SE'));
    setInvolvedPartiesText('');
    setAdoptedProcedures([MANAGEMENT_PROCEDURES[0]]);
    setReportText('');
    setResponsibleName(user?.name || 'GESTÃO ESCOLAR');
  };

  const openNewForm = () => {
    resetForm();
    setIsFormOpen(true);
  };

  const openEditForm = (item: UnifiedMediationItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingItem(item);
    setTargetScope(item.targetScope);
    setSelectedStudent({
      id: item.studentId || '',
      name: item.targetScope === 'TURMA' ? '' : item.studentName,
      className: item.className
    });
    setStudentSearchInput(item.targetScope === 'TURMA' ? '' : item.studentName);
    setGroupStudents([]);
    setCaseType(item.type || 'CONFLITO');
    setArrivalChannel(
      ARRIVAL_CHANNELS.includes(item.arrivalChannel) ? item.arrivalChannel : ARRIVAL_CHANNELS[0]
    );
    setSeverity(item.severity);
    setReferralDate(item.openedAt || new Date().toLocaleDateString('sv-SE'));
    setInvolvedPartiesText(
      item.involvedParties.filter(p => normalizeText(p) !== normalizeText(item.senderName)).join(', ')
    );
    setAdoptedProcedures(item.adoptedProcedures.length > 0 ? item.adoptedProcedures : [MANAGEMENT_PROCEDURES[0]]);
    setReportText(item.cleanReport);
    setResponsibleName(item.senderName || user?.name || 'GESTÃO ESCOLAR');
    setIsFormOpen(true);
  };

  const toggleProcedure = (proc: string) => {
    setAdoptedProcedures(prev =>
      prev.includes(proc) ? prev.filter(p => p !== proc) : [...prev, proc]
    );
  };

  const handleAddStudentToGroup = (stu: StudentOption) => {
    if (!groupStudents.some(s => normalizeText(s.name) === normalizeText(stu.name))) {
      setGroupStudents(prev => [...prev, stu]);
    }
    setStudentSearchInput('');
    setShowStudentDropdown(false);
  };

  const handleSaveReferral = async (e: React.FormEvent) => {
    e.preventDefault();

    let finalStudentName = '';
    let finalClassName = '';
    let finalStudentId: string | null = null;
    let finalInvolvedParties: string[] = [];

    const extraParties = involvedPartiesText
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    if (targetScope === 'TURMA') {
      if (!selectedStudent.className.trim()) {
        addToast({ title: 'Turma obrigatória', message: 'Selecione a turma para encaminhar à Mediação.', type: 'warning' });
        return;
      }
      finalStudentName = `Turma: ${selectedStudent.className.trim().toUpperCase()}`;
      finalClassName = selectedStudent.className.trim().toUpperCase();
      finalInvolvedParties = [`Turma Completa (${finalClassName})`, ...extraParties];
    } else if (targetScope === 'GRUPO') {
      if (groupStudents.length === 0 && !selectedStudent.name.trim()) {
        addToast({ title: 'Estudantes obrigatórios', message: 'Adicione ao menos um estudante ao grupo.', type: 'warning' });
        return;
      }
      if (groupStudents.length > 0) {
        const firstNames = groupStudents.map(s => s.name.split(' ')[0]).join(', ');
        finalStudentName = selectedStudent.name.trim() || `Grupo (${firstNames})`;
        const uniqueClasses = Array.from(new Set(groupStudents.map(s => s.className).filter(Boolean)));
        finalClassName =
          selectedStudent.className.trim().toUpperCase() ||
          (uniqueClasses.length === 1 ? uniqueClasses[0] : uniqueClasses.join(' / ') || 'MÚLTIPLAS TURMAS');
        finalInvolvedParties = [
          ...groupStudents.map(s => `${s.name} (${s.className || 'S/T'})`),
          ...extraParties
        ];
      } else {
        finalStudentName = selectedStudent.name.trim().toUpperCase();
        finalClassName = selectedStudent.className.trim().toUpperCase() || 'N/A';
        finalInvolvedParties = extraParties;
      }
    } else {
      if (!selectedStudent.name.trim()) {
        addToast({ title: 'Aluno obrigatório', message: 'Selecione ou digite o nome do estudante.', type: 'warning' });
        return;
      }
      finalStudentName = selectedStudent.name.trim().toUpperCase();
      finalClassName = selectedStudent.className.trim().toUpperCase() || 'N/A';
      finalStudentId = selectedStudent.id || null;
      finalInvolvedParties = extraParties;
    }

    if (!reportText.trim()) {
      addToast({ title: 'Relato obrigatório', message: 'Descreva o motivo e o relato do encaminhamento à Mediação.', type: 'warning' });
      return;
    }

    setIsSubmitting(true);
    try {
      const cleanResp = responsibleName.trim().toUpperCase() || 'GESTÃO ESCOLAR';
      const dateIso = referralDate || new Date().toLocaleDateString('sv-SE');
      const typeLabel = CASE_TYPE_OPTIONS.find(t => t.value === caseType)?.label || caseType;
      const scopePrefix =
        targetScope === 'TURMA'
          ? `[CÍRCULO DE PAZ COM TURMA TODA - ${finalClassName}] `
          : targetScope === 'GRUPO'
          ? `[CÍRCULO EM GRUPO - ${Math.max(groupStudents.length, 2)} Estudantes] `
          : '';
      const procsTag =
        adoptedProcedures.length > 0
          ? ` [Providências da Gestão: ${adoptedProcedures.join('; ')}]`
          : '';

      // IMPORTANTE: não incluir a palavra "PSICOSSOCIAL" aqui para que o encaminhamento vá
      // exclusivamente para a Mediação Escolar (e não dispare o filtro da Central Psicossocial).
      const structuredDescription =
        `${scopePrefix}[ORIGEM: GESTÃO ESCOLAR] [Enviado por: ${cleanResp}] [Chegada: ${arrivalChannel}]${procsTag}\n` +
        `${reportText.trim()}`;

      const involvedFinal =
        finalInvolvedParties.length > 0
          ? Array.from(new Set(finalInvolvedParties))
          : [`GESTÃO ESCOLAR (${cleanResp})`];

      const refPriority = severity === 'MÉDIA' ? 'MEDIA' : severity;

      if (editingItem) {
        // ATUALIZAÇÃO
        if (editingItem.caseId) {
          const { error: updCaseErr } = await supabase
            .from('mediation_cases')
            .update({
              student_id: finalStudentId,
              student_name: finalStudentName,
              class_name: finalClassName,
              type: targetScope === 'TURMA' ? 'CÍRCULO DE PAZ' : caseType,
              severity,
              opened_at: dateIso,
              description: structuredDescription,
              involved_parties: involvedFinal
            })
            .eq('id', editingItem.caseId);
          if (updCaseErr) throw updCaseErr;
        }

        if (editingItem.originReferralId) {
          await supabase
            .from('psychosocial_referrals')
            .update({
              student_name: finalStudentName,
              class_name: finalClassName,
              teacher_name: `GESTÃO ESCOLAR (${cleanResp})`,
              reason: `[ORIGEM: GESTÃO ESCOLAR] [${typeLabel}] ${reportText.trim().slice(0, 220)}`,
              report: structuredDescription,
              priority: refPriority,
              date: dateIso,
              previous_strategies: adoptedProcedures.join('; '),
              adopted_procedures: adoptedProcedures,
              observations: {
                learning: [],
                behavioral: [typeLabel],
                emotional: [],
                channel: arrivalChannel,
                origin: 'GESTAO_ESCOLAR'
              }
            })
            .eq('id', editingItem.originReferralId);
        }

        addToast({
          title: 'Encaminhamento atualizado',
          message: `Os dados de ${finalStudentName} foram atualizados e sincronizados com a Mediação Escolar.`,
          type: 'success'
        });
      } else {
        // CRIAÇÃO NOVA
        // 1) Registrar em psychosocial_referrals com destino exclusivo MEDIACAO (gera UUID real)
        let createdReferralId: string | null = null;
        try {
          const { data: refInserted, error: refErr } = await supabase
            .from('psychosocial_referrals')
            .insert([
              {
                school_unit: 'E.E. CÍVICO-MILITAR ANDRÉ ANTÔNIO MAGGI',
                student_name: finalStudentName,
                student_age: calcAge(selectedStudent.birthDate) || 'Não informado',
                class_name: finalClassName,
                teacher_name: `GESTÃO ESCOLAR (${cleanResp})`,
                reason: `[ORIGEM: GESTÃO ESCOLAR] [${typeLabel}] ${reportText.trim().slice(0, 220)}`,
                report: structuredDescription,
                priority: refPriority,
                status: 'AGUARDANDO',
                date: dateIso,
                previous_strategies: adoptedProcedures.join('; ') || 'Atendimento na Gestão Escolar',
                attendance_frequency: 'N/A',
                adopted_procedures: adoptedProcedures,
                observations: {
                  learning: [],
                  behavioral: [typeLabel],
                  emotional: [],
                  channel: arrivalChannel,
                  origin: 'GESTAO_ESCOLAR'
                },
                referral_destination: 'MEDIACAO',
                mediation_procedures: []
              }
            ])
            .select('id')
            .single();

          if (refErr) {
            console.warn('Aviso ao registrar espelho em psychosocial_referrals:', refErr.message);
          } else if (refInserted?.id) {
            createdReferralId = String(refInserted.id);
          }
        } catch (refCatch) {
          console.warn('Aviso ao salvar referral:', refCatch);
        }

        // 2) Criar caso direto na Caixa de Entrada do Módulo de Mediação Escolar (mediation_cases)
        const initialLog: MediationLog = {
          id: `log-mgmt-${Date.now()}`,
          date: dateIso,
          professional: `GESTÃO ESCOLAR (${cleanResp})`,
          category: 'ENCAMINHAMENTO',
          content: `Estudante encaminhado pela Gestão Escolar à Mediação. Canal: ${arrivalChannel}. Motivo: ${typeLabel}.`
        };

        const { error: caseErr } = await supabase.from('mediation_cases').insert([
          {
            origin_referral_id: createdReferralId,
            student_id: finalStudentId,
            student_name: finalStudentName,
            class_name: finalClassName,
            type: targetScope === 'TURMA' ? 'CÍRCULO DE PAZ' : caseType,
            severity,
            status: 'ABERTURA',
            opened_at: dateIso,
            description: structuredDescription,
            involved_parties: involvedFinal,
            steps: BASE_MEDIATION_STEPS(dateIso),
            logs: [initialLog]
          }
        ]);

        if (caseErr) throw caseErr;

        // 3) Notificar a equipe da Mediação Escolar
        try {
          await supabase.from('psychosocial_notifications').insert([
            {
              title: 'Novo Encaminhamento da Gestão para a Mediação',
              message: `A Gestão Escolar (${cleanResp}) encaminhou ${finalStudentName} (${finalClassName}) para a Mediação Escolar. Motivo: ${typeLabel} • Prioridade: ${severity}.`,
              is_read: false
            }
          ]);
        } catch (notifErr) {
          console.warn('Aviso ao criar notificação:', notifErr);
        }

        addToast({
          title: 'Encaminhado à Mediação Escolar!',
          message: `${finalStudentName} já está na Caixa de Entrada do Módulo de Mediação.`,
          type: 'success'
        });
      }

      setIsFormOpen(false);
      resetForm();
      await fetchData(true);
    } catch (err: any) {
      console.error('Erro ao salvar encaminhamento à mediação:', err);
      addToast({
        title: 'Erro ao salvar',
        message: err?.message || 'Verifique sua conexão e tente novamente.',
        type: 'error'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSyncOrphanToMediation = async (item: UnifiedMediationItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const { error } = await supabase.from('mediation_cases').insert([
        {
          origin_referral_id: item.originReferralId,
          student_id: item.studentId,
          student_name: item.studentName,
          class_name: item.className,
          type: item.type || 'CONFLITO',
          severity: item.severity,
          status: 'ABERTURA',
          opened_at: item.openedAt,
          description: item.description,
          involved_parties: item.involvedParties.length > 0 ? item.involvedParties : [`GESTÃO ESCOLAR (${item.senderName})`],
          steps: BASE_MEDIATION_STEPS(item.openedAt),
          logs: [
            {
              id: `log-sync-${Date.now()}`,
              date: item.openedAt,
              professional: `GESTÃO ESCOLAR (${item.senderName})`,
              category: 'ENCAMINHAMENTO',
              content: 'Encaminhamento sincronizado com a Caixa de Entrada da Mediação Escolar.'
            }
          ]
        }
      ]);
      if (error) throw error;
      addToast({
        title: 'Sincronizado com a Mediação',
        message: `${item.studentName} foi enviado para a Caixa de Entrada da Mediação Escolar.`,
        type: 'success'
      });
      await fetchData(true);
    } catch (err: any) {
      addToast({ title: 'Erro ao sincronizar', message: err?.message || 'Tente novamente.', type: 'error' });
    }
  };

  const handleDeleteItem = async (item: UnifiedMediationItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (
      !window.confirm(
        `Deseja excluir o encaminhamento de "${item.studentName}" para a Mediação Escolar?\n\nEsta ação removerá o registro da Caixa de Entrada / Mediação.`
      )
    ) {
      return;
    }

    try {
      if (item.caseId) {
        const { error } = await supabase.from('mediation_cases').delete().eq('id', item.caseId);
        if (error) throw error;
      }
      if (item.originReferralId) {
        await supabase.from('psychosocial_referrals').delete().eq('id', item.originReferralId);
      }
      if (detailItem?.id === item.id) setDetailItem(null);
      addToast({
        title: 'Encaminhamento excluído',
        message: `Registro de ${item.studentName} removido com sucesso.`,
        type: 'info'
      });
      await fetchData(true);
    } catch (err: any) {
      console.error('Erro ao excluir:', err);
      addToast({ title: 'Erro ao excluir', message: err?.message || 'Erro desconhecido.', type: 'error' });
    }
  };

  const handlePrintItem = (item: UnifiedMediationItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setPrintingItem(item);
    setTimeout(() => {
      window.print();
    }, 220);
  };

  const getSeverityBadge = (sev: CaseSeverity) => {
    switch (sev) {
      case 'CRÍTICA':
        return 'bg-rose-100 text-rose-800 border-rose-300';
      case 'ALTA':
        return 'bg-red-50 text-red-700 border-red-200';
      case 'MÉDIA':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      default:
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
  };

  const getStatusBadge = (st: MediationStatus) => {
    switch (st) {
      case 'ABERTURA':
        return { label: 'Na Caixa de Entrada', cls: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500' };
      case 'PLANEJAMENTO':
        return { label: 'Em Planejamento', cls: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500' };
      case 'EXECUÇÃO':
        return { label: 'Em Mediação', cls: 'bg-purple-50 text-purple-800 border-purple-200', dot: 'bg-purple-500' };
      case 'CONCLUÍDO':
        return { label: 'Concluído', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500' };
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      {/* ESTILO DEDICADO PARA IMPRESSÃO A4 DA FICHA DE ENCAMINHAMENTO */}
      <style>{`
        @media print {
          .mgmt-mediation-print-root {
            display: block !important;
            color: #0f172a !important;
            font-size: 11px !important;
            line-height: 1.5 !important;
          }
          .mgmt-mediation-print-root h1,
          .mgmt-mediation-print-root h2,
          .mgmt-mediation-print-root h3 {
            color: #0f172a !important;
          }
          .mgmt-mediation-print-root table th,
          .mgmt-mediation-print-root table td {
            font-size: 10px !important;
            padding: 6px 8px !important;
          }
        }
      `}</style>

      {/* CONTEÚDO INTERATIVO (OCULTO NA IMPRESSÃO) */}
      <div className="space-y-6 no-print">
        {/* BANNER PRINCIPAL DA GESTÃO → MEDIAÇÃO */}
        <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-purple-950 p-6 md:p-8 rounded-[2.5rem] text-white shadow-xl border border-indigo-800/40 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4">
            <div className="p-3.5 bg-gradient-to-br from-purple-500 to-amber-500 text-white rounded-2xl shadow-lg shadow-purple-500/30 shrink-0">
              <Scale size={28} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-3 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-400/30 rounded-full text-[9px] font-black uppercase tracking-widest">
                  Fluxo Direto: Gestão Escolar → Mediação
                </span>
                <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 rounded-full text-[9px] font-black uppercase tracking-widest">
                  Sincronizado em Tempo Real
                </span>
              </div>
              <h2 className="text-lg md:text-xl font-black uppercase tracking-tight text-white mt-1.5">
                Encaminhamentos à Mediação Escolar
              </h2>
              <p className="text-xs text-indigo-200/90 font-medium mt-0.5 max-w-2xl">
                Encaminhe diretamente para a Caixa de Entrada da Mediação os estudantes atendidos pela Direção e Coordenação, e acompanhe as etapas e devolutivas do Núcleo de Justiça Restaurativa.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => fetchData(true)}
              disabled={isRefreshing}
              className="p-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl transition-all border border-white/10 shrink-0"
              title="Atualizar status e devolutivas"
            >
              <RefreshCw size={18} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={openNewForm}
              className="flex-1 lg:flex-none px-6 py-3.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 rounded-2xl font-black uppercase text-xs tracking-wider shadow-lg shadow-amber-500/25 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <Send size={16} /> Novo Encaminhamento à Mediação
            </button>
          </div>
        </div>

        {/* KPIs CLICÁVEIS */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => setStatusFilter('TODOS')}
            className={`text-left p-5 rounded-[2rem] border transition-all bg-white shadow-sm ${
              statusFilter === 'TODOS' ? 'border-indigo-500 ring-2 ring-indigo-500/15' : 'border-slate-200/80 hover:border-indigo-300'
            }`}
          >
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              {scopeTab === 'gestao' ? 'Enviados pela Gestão' : 'Total na Mediação'}
            </p>
            <div className="flex items-end justify-between mt-2">
              <span className="text-3xl font-black text-slate-900">{stats.total}</span>
              <span className="text-[10px] font-black text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-xl uppercase">
                {stats.comDevolutiva} c/ Devolutiva
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'ABERTURA' ? 'TODOS' : 'ABERTURA')}
            className={`text-left p-5 rounded-[2rem] border transition-all bg-white shadow-sm ${
              statusFilter === 'ABERTURA' ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-slate-200/80 hover:border-blue-300'
            }`}
          >
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Na Caixa de Entrada</p>
            <div className="flex items-end justify-between mt-2">
              <span className="text-3xl font-black text-blue-600">{stats.abertura}</span>
              <span className="text-[10px] font-black text-blue-700 bg-blue-50 px-2.5 py-1 rounded-xl uppercase">
                Aguardando
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'ANDAMENTO' ? 'TODOS' : 'ANDAMENTO')}
            className={`text-left p-5 rounded-[2rem] border transition-all bg-white shadow-sm ${
              statusFilter === 'ANDAMENTO' ? 'border-purple-500 ring-2 ring-purple-500/15' : 'border-slate-200/80 hover:border-purple-300'
            }`}
          >
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Em Acompanhamento</p>
            <div className="flex items-end justify-between mt-2">
              <span className="text-3xl font-black text-purple-600">{stats.andamento}</span>
              <span className="text-[10px] font-black text-purple-700 bg-purple-50 px-2.5 py-1 rounded-xl uppercase">
                Ativos
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'CONCLUIDO' ? 'TODOS' : 'CONCLUIDO')}
            className={`text-left p-5 rounded-[2rem] border transition-all bg-white shadow-sm ${
              statusFilter === 'CONCLUIDO' ? 'border-emerald-500 ring-2 ring-emerald-500/15' : 'border-slate-200/80 hover:border-emerald-300'
            }`}
          >
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Concluídos / Acordo</p>
            <div className="flex items-end justify-between mt-2">
              <span className="text-3xl font-black text-emerald-600">{stats.concluidos}</span>
              <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl uppercase">
                Resolvidos
              </span>
            </div>
          </button>
        </div>

        {/* BARRA DE ABAS & FILTROS */}
        <div className="bg-white p-4 md:p-5 rounded-[2rem] border border-slate-200/80 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-2xl">
            <button
              type="button"
              onClick={() => setScopeTab('gestao')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${
                scopeTab === 'gestao'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Send size={13} /> Enviados pela Gestão ({managementItems.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeTab('todos')}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${
                scopeTab === 'todos'
                  ? 'bg-slate-900 text-white shadow-md'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Scale size={13} /> Todos na Mediação ({items.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 sm:flex-none">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar aluno, turma, motivo..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500/20 w-full sm:w-60"
              />
            </div>

            <select
              value={severityFilter}
              onChange={e => setSeverityFilter(e.target.value as any)}
              className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black uppercase text-slate-700 outline-none cursor-pointer"
            >
              <option value="TODAS">Prioridade: Todas</option>
              {SEVERITIES.map(sev => (
                <option key={sev} value={sev}>
                  Prioridade {sev}
                </option>
              ))}
            </select>

            {(statusFilter !== 'TODOS' || severityFilter !== 'TODAS' || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('TODOS');
                  setSeverityFilter('TODAS');
                  setSearchTerm('');
                }}
                className="px-3 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-[10px] font-black uppercase tracking-wider"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {/* LISTAGEM DE CARDS */}
        {loading ? (
          <div className="py-24 bg-white rounded-[3rem] border border-slate-200/80 flex flex-col items-center justify-center gap-3">
            <Loader2 size={32} className="animate-spin text-indigo-600" />
            <p className="text-xs font-black uppercase text-slate-400 tracking-widest">
              Carregando encaminhamentos à Mediação Escolar...
            </p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-20 px-6 bg-white rounded-[3rem] border-2 border-dashed border-slate-200 text-center flex flex-col items-center justify-center space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Scale size={32} />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-base font-black text-slate-900 uppercase">
                {scopeTab === 'gestao'
                  ? 'Nenhum encaminhamento da Gestão registrado neste filtro'
                  : 'Nenhum caso encontrado na Mediação neste filtro'}
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Quando um estudante chegar à Direção ou Coordenação e precisar de acolhimento, escuta ativa ou círculo restaurativo, clique abaixo para encaminhá-lo direto à Mediação Escolar.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewForm}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl font-black uppercase text-xs tracking-wider shadow-lg shadow-indigo-600/20 flex items-center gap-2"
            >
              <PlusCircle size={16} /> Encaminhar Aluno à Mediação
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {filteredItems.map(item => {
              const stMeta = getStatusBadge(item.status);
              const completedSteps = item.steps.filter(s => s.completed).length;
              const totalSteps = item.steps.length || 8;
              const progressPct = Math.round((completedSteps / totalSteps) * 100);

              return (
                <div
                  key={item.id}
                  onClick={() => setDetailItem(item)}
                  className="bg-white p-6 rounded-[2.5rem] border border-slate-200/80 shadow-sm hover:border-indigo-300 hover:shadow-xl transition-all cursor-pointer flex flex-col justify-between gap-5 group"
                >
                  <div className="space-y-4">
                    {/* Badges de Topo */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={`px-3 py-1 rounded-xl text-[9px] font-black uppercase border ${getSeverityBadge(
                          item.severity
                        )}`}
                      >
                        Prioridade {item.severity}
                      </span>
                      <span
                        className={`px-3 py-1 rounded-xl text-[9px] font-black uppercase border flex items-center gap-1.5 ${stMeta.cls}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${stMeta.dot}`} />
                        {stMeta.label}
                      </span>
                    </div>

                    {/* Identificação do Aluno */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-black text-slate-900 uppercase tracking-tight leading-snug group-hover:text-indigo-700 transition-colors">
                            {item.studentName}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap mt-1">
                          <span className="px-2.5 py-0.5 bg-slate-900 text-white rounded-lg text-[9px] font-black uppercase">
                            {item.className}
                          </span>
                          <span className="px-2.5 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-lg text-[9px] font-black uppercase">
                            {item.type}
                          </span>
                          {item.targetScope === 'GRUPO' && (
                            <span className="px-2 py-0.5 bg-violet-50 text-violet-700 rounded-lg text-[9px] font-black uppercase">
                              Grupo
                            </span>
                          )}
                          {item.targetScope === 'TURMA' && (
                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-lg text-[9px] font-black uppercase">
                              Turma Toda
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-slate-400 shrink-0 flex items-center gap-1">
                        <Calendar size={11} /> {formatDateBR(item.openedAt)}
                      </span>
                    </div>

                    {/* Origem & Responsável */}
                    <div className="flex items-center gap-2 flex-wrap text-[10px]">
                      <span
                        className={`px-2.5 py-1 rounded-xl font-black uppercase border flex items-center gap-1 ${
                          item.isFromManagement
                            ? 'bg-purple-50 text-purple-800 border-purple-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        <UserCheck size={11} />
                        {item.sourceLabel}: {item.senderName}
                      </span>
                      {item.isTriagedToPsychosocial && (
                        <span className="px-2.5 py-1 rounded-xl font-black uppercase bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1">
                          <HeartHandshake size={11} /> Triado p/ Psicossocial
                        </span>
                      )}
                    </div>

                    {/* Relato */}
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-1.5">
                      {item.isFromManagement && (
                        <p className="text-[9px] font-black text-indigo-600 uppercase tracking-widest">
                          {item.arrivalChannel}
                        </p>
                      )}
                      <p className="text-xs text-slate-700 font-medium line-clamp-3 leading-relaxed italic">
                        "{item.cleanReport}"
                      </p>
                    </div>

                    {/* Progresso na Mediação */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-[10px] font-black uppercase">
                        <span className="text-slate-400">Andamento na Mediação</span>
                        <span className="text-indigo-700">
                          {completedSteps}/{totalSteps} etapas ({progressPct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            item.status === 'CONCLUÍDO' ? 'bg-emerald-500' : 'bg-gradient-to-r from-indigo-500 to-purple-500'
                          }`}
                          style={{ width: `${Math.max(progressPct, 12)}%` }}
                        />
                      </div>
                    </div>

                    {/* Devolutiva da Mediação */}
                    {item.feedback ? (
                      <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200/80 space-y-1">
                        <p className="text-[10px] font-black text-emerald-700 uppercase tracking-widest flex items-center gap-1.5">
                          <CheckCircle2 size={12} strokeWidth={3} /> Devolutiva da Mediação
                        </p>
                        <p className="text-[11px] text-emerald-900 font-semibold leading-relaxed line-clamp-3">
                          {item.feedback}
                        </p>
                      </div>
                    ) : (
                      <div className="bg-amber-50/60 px-3.5 py-2.5 rounded-xl border border-amber-200/60 text-[10px] font-bold text-amber-800 flex items-center gap-2">
                        <Clock size={12} className="shrink-0" /> Aguardando registro de devolutiva da Mediação Escolar
                      </div>
                    )}

                    {/* Caso órfão sem registro em mediation_cases */}
                    {!item.caseId && (
                      <button
                        type="button"
                        onClick={e => handleSyncOrphanToMediation(item, e)}
                        className="w-full py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                      >
                        <Send size={12} /> Reenviar p/ Caixa de Entrada da Mediação
                      </button>
                    )}
                  </div>

                  {/* Ações do Card */}
                  <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setDetailItem(item);
                      }}
                      className="flex-1 py-2.5 bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5"
                    >
                      <Eye size={13} /> Acompanhar
                    </button>
                    <button
                      type="button"
                      onClick={e => handlePrintItem(item, e)}
                      className="py-2.5 px-3 bg-slate-900 hover:bg-black text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5"
                      title="Imprimir Ficha de Encaminhamento (A4)"
                    >
                      <Printer size={13} /> Ficha
                    </button>
                    {item.isFromManagement && (
                      <>
                        <button
                          type="button"
                          onClick={e => openEditForm(item, e)}
                          className="p-2.5 bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 rounded-xl transition-all"
                          title="Editar encaminhamento"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={e => handleDeleteItem(item, e)}
                          className="p-2.5 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white rounded-xl transition-all"
                          title="Excluir encaminhamento"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL: NOVO / EDITAR ENCAMINHAMENTO À MEDIAÇÃO */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 no-print">
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Cabeçalho Modal */}
            <div className="px-6 sm:px-8 py-5 bg-gradient-to-r from-slate-950 via-indigo-950 to-purple-950 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3.5">
                <div className="p-2.5 bg-amber-500 text-slate-950 rounded-2xl shadow-lg">
                  <Scale size={22} />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black uppercase tracking-tight">
                    {editingItem ? 'Editar Encaminhamento à Mediação' : 'Novo Encaminhamento à Mediação Escolar'}
                  </h3>
                  <p className="text-[10px] text-indigo-200 font-bold uppercase tracking-widest mt-0.5">
                    Gestão Escolar (Direção / Coordenação) → Caixa de Entrada da Mediação
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsFormOpen(false);
                  resetForm();
                }}
                className="p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Corpo do Formulário */}
            <form onSubmit={handleSaveReferral} className="flex flex-col flex-1 overflow-hidden">
              <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 custom-scrollbar">
                {/* Escopo do Encaminhamento */}
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">
                    Tipo de Atendimento Solicitado à Mediação
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { id: 'INDIVIDUAL', label: 'Estudante Individual', desc: '1 aluno encaminhado', icon: User },
                      { id: 'GRUPO', label: 'Grupo de Estudantes', desc: '2 ou mais envolvidos', icon: Users },
                      { id: 'TURMA', label: 'Turma Toda', desc: 'Círculo de Paz coletivo', icon: School }
                    ].map(opt => {
                      const Icon = opt.icon;
                      const active = targetScope === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setTargetScope(opt.id as any);
                            if (opt.id === 'TURMA') setCaseType('CÍRCULO DE PAZ');
                          }}
                          className={`p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 ${
                            active
                              ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500/15'
                              : 'bg-slate-50 border-slate-200 hover:border-indigo-300'
                          }`}
                        >
                          <div
                            className={`p-2 rounded-xl ${
                              active ? 'bg-indigo-600 text-white' : 'bg-white text-slate-500 border border-slate-200'
                            }`}
                          >
                            <Icon size={16} />
                          </div>
                          <div>
                            <p className={`text-xs font-black uppercase ${active ? 'text-indigo-900' : 'text-slate-700'}`}>
                              {opt.label}
                            </p>
                            <p className="text-[10px] text-slate-500 font-medium">{opt.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Identificação do(s) Estudante(s) */}
                <div className="bg-slate-50 border border-slate-200/80 p-5 rounded-2xl space-y-4">
                  <h4 className="text-xs font-black text-indigo-950 uppercase tracking-wider flex items-center gap-2">
                    <User size={15} className="text-indigo-600" />
                    {targetScope === 'TURMA'
                      ? 'Seleção da Turma'
                      : targetScope === 'GRUPO'
                      ? 'Estudantes Envolvidos no Grupo'
                      : 'Identificação do Estudante'}
                  </h4>

                  {targetScope === 'TURMA' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                          Turma para Círculo de Paz *
                        </label>
                        <select
                          value={selectedStudent.className}
                          onChange={e => setSelectedStudent(prev => ({ ...prev, className: e.target.value }))}
                          className="w-full bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                          required
                        >
                          <option value="">-- Selecione a Turma --</option>
                          {availableClasses.map(cls => (
                            <option key={cls} value={cls}>
                              {cls}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                          Data do Encaminhamento *
                        </label>
                        <input
                          type="date"
                          value={referralDate}
                          onChange={e => setReferralDate(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                          required
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                        <div className="sm:col-span-6 relative">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                            {targetScope === 'GRUPO' ? 'Buscar e Adicionar Estudante ao Grupo' : 'Nome do Estudante *'}
                          </label>
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="Digite nome ou turma (mín. 2 letras)..."
                              value={studentSearchInput}
                              onChange={e => {
                                setStudentSearchInput(e.target.value);
                                if (targetScope === 'INDIVIDUAL') {
                                  setSelectedStudent(prev => ({ ...prev, name: e.target.value }));
                                }
                                setShowStudentDropdown(true);
                              }}
                              onFocus={() => setShowStudentDropdown(true)}
                              className="w-full bg-white border border-slate-300 rounded-xl pl-4 pr-9 py-2.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                              required={targetScope === 'INDIVIDUAL'}
                            />
                            <Search size={14} className="absolute right-3 top-3 text-slate-400" />
                          </div>

                          {showStudentDropdown && autocompleteStudents.length > 0 && (
                            <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-2xl shadow-2xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                              {autocompleteStudents.map(st => (
                                <button
                                  key={`${st.id}-${st.name}`}
                                  type="button"
                                  onClick={() => {
                                    if (targetScope === 'GRUPO') {
                                      handleAddStudentToGroup(st);
                                    } else {
                                      setSelectedStudent(st);
                                      setStudentSearchInput(st.name);
                                      setShowStudentDropdown(false);
                                    }
                                  }}
                                  className="w-full text-left px-4 py-2.5 hover:bg-indigo-50 transition-colors flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-black text-slate-900 uppercase truncate">{st.name}</p>
                                    {st.guardianName && (
                                      <p className="text-[10px] text-slate-400 truncate">Resp.: {st.guardianName}</p>
                                    )}
                                  </div>
                                  <span className="text-[10px] font-black text-indigo-700 bg-indigo-100/70 px-2.5 py-0.5 rounded-lg uppercase shrink-0">
                                    {st.className || 'S/T'}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="sm:col-span-3">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                            Turma *
                          </label>
                          <select
                            value={selectedStudent.className}
                            onChange={e => setSelectedStudent(prev => ({ ...prev, className: e.target.value }))}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                            required={targetScope === 'INDIVIDUAL'}
                          >
                            <option value="">Selecione...</option>
                            {availableClasses.map(cls => (
                              <option key={cls} value={cls}>
                                {cls}
                              </option>
                            ))}
                            {selectedStudent.className && !availableClasses.includes(selectedStudent.className) && (
                              <option value={selectedStudent.className}>{selectedStudent.className}</option>
                            )}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                            Data *
                          </label>
                          <input
                            type="date"
                            value={referralDate}
                            onChange={e => setReferralDate(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                            required
                          />
                        </div>
                      </div>

                      {/* Chips de alunos do grupo */}
                      {targetScope === 'GRUPO' && (
                        <div className="space-y-2">
                          {groupStudents.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {groupStudents.map(st => (
                                <span
                                  key={st.name}
                                  className="inline-flex items-center gap-2 px-3 py-1.5 bg-indigo-100 text-indigo-900 rounded-xl text-[11px] font-black uppercase"
                                >
                                  {st.name} ({st.className || 'S/T'})
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setGroupStudents(prev => prev.filter(x => x.name !== st.name))
                                    }
                                    className="text-indigo-500 hover:text-rose-600"
                                  >
                                    <X size={13} />
                                  </button>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-500 font-medium">
                              Pesquise e clique nos estudantes acima para adicionar todos os envolvidos ao grupo.
                            </p>
                          )}
                        </div>
                      )}

                      {/* Alerta automático se aluno já possui histórico ou caso aberto na Mediação */}
                      {selectedStudentHistory.length > 0 && (
                        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-3">
                          <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                          <div className="text-xs text-amber-950">
                            <p className="font-black uppercase text-[11px]">
                              Histórico identificado na Mediação Escolar ({selectedStudentHistory.length} registro(s))
                            </p>
                            <p className="text-[11px] font-medium mt-0.5">
                              {selectedStudentHistory.some(h => h.status !== 'CONCLUÍDO')
                                ? `Atenção: este estudante já possui caso EM ABERTO (${selectedStudentHistory.find(h => h.status !== 'CONCLUÍDO')?.status}) desde ${formatDateBR(selectedStudentHistory.find(h => h.status !== 'CONCLUÍDO')?.openedAt)}. Você ainda pode registrar um novo encaminhamento se for uma nova demanda.`
                                : `Último atendimento concluído em ${formatDateBR(selectedStudentHistory[0].openedAt)}.`}
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Canal de Chegada, Motivo e Prioridade */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                      Como chegou até a Gestão da Escola *
                    </label>
                    <select
                      value={arrivalChannel}
                      onChange={e => setArrivalChannel(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    >
                      {ARRIVAL_CHANNELS.map(ch => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                      Motivo Principal / Tipologia *
                    </label>
                    <select
                      value={caseType}
                      onChange={e => setCaseType(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    >
                      {CASE_TYPE_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Nível de Urgência + Outras Partes */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1.5">
                      Nível de Urgência / Prioridade *
                    </label>
                    <div className="grid grid-cols-4 gap-2">
                      {SEVERITIES.map(sev => (
                        <button
                          key={sev}
                          type="button"
                          onClick={() => setSeverity(sev)}
                          className={`py-2.5 rounded-xl text-[10px] font-black uppercase border transition-all ${
                            severity === sev
                              ? sev === 'CRÍTICA'
                                ? 'bg-rose-600 text-white border-rose-600 shadow-md'
                                : sev === 'ALTA'
                                ? 'bg-red-600 text-white border-red-600 shadow-md'
                                : sev === 'MÉDIA'
                                ? 'bg-amber-500 text-white border-amber-500 shadow-md'
                                : 'bg-emerald-600 text-white border-emerald-600 shadow-md'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {sev}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                      Outras Partes Envolvidas (opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Prof. Fulano, colega João (7º A), mãe..."
                      value={involvedPartiesText}
                      onChange={e => setInvolvedPartiesText(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Providências já adotadas pela Gestão */}
                <div className="space-y-2.5">
                  <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block">
                    Providências Já Adotadas pela Gestão Escolar
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {MANAGEMENT_PROCEDURES.map(proc => {
                      const checked = adoptedProcedures.includes(proc);
                      return (
                        <button
                          key={proc}
                          type="button"
                          onClick={() => toggleProcedure(proc)}
                          className={`px-3.5 py-2.5 rounded-xl border text-left text-[11px] font-bold flex items-center gap-2.5 transition-all ${
                            checked
                              ? 'bg-indigo-50 border-indigo-400 text-indigo-950'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare size={15} className="text-indigo-600 shrink-0" />
                          ) : (
                            <Square size={15} className="text-slate-300 shrink-0" />
                          )}
                          <span>{proc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Relato Circunstanciado */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block">
                    Relato da Gestão & Solicitação à Mediação Escolar *
                  </label>
                  <textarea
                    rows={5}
                    value={reportText}
                    onChange={e => setReportText(e.target.value)}
                    placeholder="Descreva objetivamente o ocorrido que trouxe o estudante até a Direção/Coordenação, o contexto observado e o apoio esperado da Mediação Escolar (escuta ativa, círculo de paz, contato com família, acordo de convivência, etc.)..."
                    className="w-full p-4 bg-slate-50 border border-slate-300 rounded-2xl text-xs font-medium text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500 leading-relaxed"
                    required
                  />
                </div>

                {/* Gestor Responsável */}
                <div className="bg-indigo-50/70 border border-indigo-100 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex-1">
                    <label className="text-[9px] font-black text-indigo-700 uppercase tracking-widest block mb-1">
                      Gestor(a) Responsável pelo Encaminhamento *
                    </label>
                    <input
                      type="text"
                      value={responsibleName}
                      onChange={e => setResponsibleName(e.target.value)}
                      className="w-full bg-white border border-indigo-200 rounded-xl px-3.5 py-2 text-xs font-black uppercase text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                      required
                    />
                  </div>
                  <div className="text-[10px] text-indigo-800 font-bold max-w-xs">
                    Ao enviar, o caso entra automaticamente na <strong>Caixa de Entrada</strong> do Módulo de Mediação Escolar e gera notificação para o Mediador.
                  </div>
                </div>
              </div>

              {/* Rodapé do Modal */}
              <div className="px-6 sm:px-8 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                    resetForm();
                  }}
                  className="px-5 py-3 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-2xl font-black uppercase text-xs tracking-wider transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-7 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg shadow-indigo-600/25 flex items-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                  {editingItem ? 'Salvar Alterações' : 'Enviar para Mediação Escolar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DETALHES E ACOMPANHAMENTO DO CASO */}
      {detailItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 no-print">
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="px-6 sm:px-8 py-5 border-b border-slate-100 bg-slate-50/70 flex items-start justify-between gap-4 shrink-0">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 bg-slate-900 text-white rounded-lg text-[9px] font-black uppercase">
                    {detailItem.className}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[9px] font-black uppercase border ${getSeverityBadge(
                      detailItem.severity
                    )}`}
                  >
                    Prioridade {detailItem.severity}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[9px] font-black uppercase border ${
                      getStatusBadge(detailItem.status).cls
                    }`}
                  >
                    {getStatusBadge(detailItem.status).label}
                  </span>
                </div>
                <h3 className="text-lg font-black text-slate-900 uppercase tracking-tight mt-2">
                  {detailItem.studentName}
                </h3>
                <p className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">
                  Encaminhado em {formatDateBR(detailItem.openedAt)} • {detailItem.sourceLabel} ({detailItem.senderName})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="p-2 bg-white hover:bg-slate-200 text-slate-500 rounded-xl border border-slate-200"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 custom-scrollbar">
              {/* Devolutiva da Mediação (destaque topo se houver) */}
              {detailItem.feedback && (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-3xl space-y-2">
                  <h4 className="text-xs font-black text-emerald-800 uppercase tracking-wider flex items-center gap-2">
                    <CheckCircle2 size={16} className="text-emerald-600" /> Devolutiva Oficial da Mediação Escolar
                  </h4>
                  <p className="text-xs text-emerald-950 font-semibold leading-relaxed whitespace-pre-line">
                    {detailItem.feedback}
                  </p>
                </div>
              )}

              {/* Dados do Encaminhamento */}
              <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200/70 space-y-3">
                <div className="flex flex-wrap gap-4 text-xs">
                  <div>
                    <span className="text-[9px] font-black text-slate-400 uppercase block">Tipologia</span>
                    <span className="font-black text-slate-900 uppercase">{detailItem.type}</span>
                  </div>
                  {detailItem.isFromManagement && (
                    <div>
                      <span className="text-[9px] font-black text-slate-400 uppercase block">Canal de Chegada</span>
                      <span className="font-bold text-indigo-800">{detailItem.arrivalChannel}</span>
                    </div>
                  )}
                  {detailItem.involvedParties.length > 0 && (
                    <div>
                      <span className="text-[9px] font-black text-slate-400 uppercase block">Partes Envolvidas</span>
                      <span className="font-bold text-slate-700">{detailItem.involvedParties.join(', ')}</span>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200/70">
                  <span className="text-[9px] font-black text-slate-400 uppercase block mb-1">
                    Relato do Encaminhamento
                  </span>
                  <p className="text-xs text-slate-800 font-medium leading-relaxed whitespace-pre-line">
                    {detailItem.cleanReport}
                  </p>
                </div>

                {detailItem.adoptedProcedures.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/70">
                    <span className="text-[9px] font-black text-slate-400 uppercase block mb-1.5">
                      Providências Adotadas pela Gestão
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {detailItem.adoptedProcedures.map(p => (
                        <span
                          key={p}
                          className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-[10px] font-bold text-slate-700"
                        >
                          ✓ {p}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Etapas na Mediação */}
              {detailItem.steps.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <Scale size={15} className="text-indigo-600" /> Etapas do Processo na Mediação
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {detailItem.steps.map(step => (
                      <div
                        key={step.id || step.label}
                        className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
                          step.completed
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                            : 'bg-white border-slate-200 text-slate-400'
                        }`}
                      >
                        <span className="font-bold flex items-center gap-2">
                          {step.completed ? (
                            <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                          ) : (
                            <Clock size={14} className="text-slate-300 shrink-0" />
                          )}
                          {step.label}
                        </span>
                        {step.date && (
                          <span className="text-[9px] font-black uppercase text-emerald-700 shrink-0">
                            {formatDateBR(step.date)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Diário / Histórico da Mediação */}
              {detailItem.logs.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-2">
                    <History size={15} className="text-purple-600" /> Histórico de Atendimentos ({detailItem.logs.length})
                  </h4>
                  <div className="space-y-2.5">
                    {detailItem.logs.map((log, idx) => (
                      <div
                        key={log.id || idx}
                        className="p-4 bg-white border border-slate-200 rounded-2xl space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-black text-indigo-700 uppercase">
                            {log.professional}
                          </span>
                          <span className="text-[10px] font-bold text-slate-400">
                            {formatDateBR(log.date)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 font-medium leading-relaxed whitespace-pre-line">
                          {log.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 sm:px-8 py-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                {detailItem.isFromManagement && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailItem;
                        setDetailItem(null);
                        openEditForm(target);
                      }}
                      className="px-4 py-2.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black uppercase flex items-center gap-1.5"
                    >
                      <Edit2 size={14} /> Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(detailItem)}
                      className="px-4 py-2.5 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white rounded-xl text-xs font-black uppercase flex items-center gap-1.5"
                    >
                      <Trash2 size={14} /> Excluir
                    </button>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrintItem(detailItem)}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black uppercase flex items-center gap-2"
                >
                  <Printer size={14} /> Imprimir Ficha A4
                </button>
                <button
                  type="button"
                  onClick={() => setDetailItem(null)}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FICHA OFICIAL DE IMPRESSÃO A4 */}
      {printingItem && (
        <div className="hidden print:block mgmt-mediation-print-root p-4">
          <div className="border-2 border-slate-900 p-6 space-y-5">
            {/* Cabeçalho SEDUC-MT */}
            <div className="text-center border-b-2 border-slate-900 pb-3 space-y-0.5">
              <p className="text-[10px] font-bold uppercase tracking-widest">
                ESTADO DE MATO GROSSO • SECRETARIA DE ESTADO DE EDUCAÇÃO (SEDUC-MT)
              </p>
              <h1 className="text-base font-black uppercase">
                ESCOLA ESTADUAL CÍVICO-MILITAR ANDRÉ ANTÔNIO MAGGI — COLÍDER/MT
              </h1>
              <h2 className="text-xs font-black uppercase tracking-wider pt-1">
                FICHA DE ENCAMINHAMENTO DA GESTÃO ESCOLAR À MEDIAÇÃO ESCOLAR
              </h2>
            </div>

            {/* Dados Principais */}
            <table className="w-full border-collapse">
              <tbody>
                <tr>
                  <td className="border border-slate-400 font-black uppercase w-1/4 bg-slate-100">Estudante / Alvo</td>
                  <td className="border border-slate-400 font-bold uppercase w-2/4">{printingItem.studentName}</td>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Turma</td>
                  <td className="border border-slate-400 font-bold uppercase">{printingItem.className}</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Data</td>
                  <td className="border border-slate-400">{formatDateBR(printingItem.openedAt)}</td>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Prioridade</td>
                  <td className="border border-slate-400 font-bold uppercase">{printingItem.severity}</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Tipologia</td>
                  <td className="border border-slate-400 uppercase">{printingItem.type}</td>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Status Atual</td>
                  <td className="border border-slate-400 uppercase">{getStatusBadge(printingItem.status).label}</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Canal de Chegada</td>
                  <td className="border border-slate-400" colSpan={3}>{printingItem.arrivalChannel}</td>
                </tr>
                <tr>
                  <td className="border border-slate-400 font-black uppercase bg-slate-100">Encaminhado por</td>
                  <td className="border border-slate-400 uppercase" colSpan={3}>
                    {printingItem.sourceLabel} — {printingItem.senderName}
                  </td>
                </tr>
                {printingItem.involvedParties.length > 0 && (
                  <tr>
                    <td className="border border-slate-400 font-black uppercase bg-slate-100">Partes Envolvidas</td>
                    <td className="border border-slate-400" colSpan={3}>{printingItem.involvedParties.join(', ')}</td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Providências */}
            {printingItem.adoptedProcedures.length > 0 && (
              <div className="border border-slate-400 p-3 space-y-1">
                <p className="font-black uppercase text-[10px]">Providências já adotadas pela Gestão Escolar:</p>
                <p className="text-[11px]">{printingItem.adoptedProcedures.join(' • ')}</p>
              </div>
            )}

            {/* Relato */}
            <div className="border border-slate-400 p-3 space-y-1.5 min-h-[140px]">
              <p className="font-black uppercase text-[10px]">Relato Circunstanciado & Objetivo do Encaminhamento:</p>
              <p className="text-[11px] whitespace-pre-line">{printingItem.cleanReport}</p>
            </div>

            {/* Devolutiva */}
            <div className="border border-slate-400 p-3 space-y-1.5 min-h-[110px]">
              <p className="font-black uppercase text-[10px]">Devolutiva / Parecer do Núcleo de Mediação Escolar:</p>
              <p className="text-[11px] whitespace-pre-line">
                {printingItem.feedback || 'Aguardando atendimento e retorno formal do Núcleo de Mediação Escolar.'}
              </p>
            </div>

            {/* Assinaturas */}
            <div className="grid grid-cols-2 gap-10 pt-12 text-center">
              <div>
                <div className="border-t border-slate-900 pt-1.5">
                  <p className="font-black uppercase text-[10px]">{printingItem.senderName}</p>
                  <p className="text-[9px] uppercase">Gestão Escolar (Direção / Coordenação)</p>
                </div>
              </div>
              <div>
                <div className="border-t border-slate-900 pt-1.5">
                  <p className="font-black uppercase text-[10px]">Núcleo de Mediação Escolar</p>
                  <p className="text-[9px] uppercase">Recebimento / Professor(a) Mediador(a)</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ManagementMediationReferrals;
