import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../supabaseClient';
import { generateAtaWithAI } from '../geminiService';
import { SchoolAta, AtaParticipant } from '../types';
import { resolveOfficialStaffRole } from '../utils/signatureService';
import { 
  FileSpreadsheet, Plus, Search, Printer, Trash2, Calendar, User, Check, 
  Sparkles, Layers, Eye, X, Shield, BookOpen, Landmark, Filter, ArrowRight, Clock, Wand2,
  Users, MapPin, UserPlus, FileCheck, CheckCircle2, ChevronRight, AlertCircle, Edit3
} from 'lucide-react';

interface OfficialAtasManagerProps {
  moduleSource: 'SECRETARIA' | 'COORDENACAO' | 'CIVICO_MILITAR' | 'GESTAO';
  user?: any;
}

const LOCAL_STORAGE_KEY = 'portal_school_atas_v1';
const STARTING_SEQUENCE = 1;

const MODULE_LABELS: Record<'SECRETARIA' | 'COORDENACAO' | 'CIVICO_MILITAR' | 'GESTAO', { label: string, badgeColor: string, icon: any }> = {
  SECRETARIA: { label: 'Secretaria Escolar', badgeColor: 'bg-indigo-100 text-indigo-800 border-indigo-200', icon: Landmark },
  COORDENACAO: { label: 'Gestão', badgeColor: 'bg-purple-100 text-purple-800 border-purple-200', icon: BookOpen },
  CIVICO_MILITAR: { label: 'Cívico-Militar', badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200', icon: Shield },
  GESTAO: { label: 'Gestão Escolar', badgeColor: 'bg-blue-100 text-blue-800 border-blue-200', icon: Landmark }
};

const CATEGORY_LABELS: Record<string, { label: string, color: string }> = {
  DISCIPLINAR: { label: 'Alinhamento Disciplinar', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PEDAGOGICO: { label: 'Acompanhamento Pedagógico', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  PAIS_RESPONSAVEIS: { label: 'Atendimento a Pais / Família', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  CONSELHO_CLASSE: { label: 'Conselho de Classe', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  GESTAO_ALINHAMENTO: { label: 'Alinhamento de Gestão', color: 'bg-slate-100 text-slate-800 border-slate-300' },
  ALINHAMENTO_SERVIDOR: { label: 'Alinhamento com Servidor', color: 'bg-teal-50 text-teal-700 border-teal-200' },
  GERAL: { label: 'Reunião Geral / Administrativa', color: 'bg-gray-100 text-gray-700 border-gray-200' }
};

const ATA_TEMPLATES = [
  {
    id: 'disciplinar_militar',
    title: 'Alinhamento Disciplinar e Conduta Cívico-Militar',
    category: 'DISCIPLINAR' as const,
    pauta: 'Alinhamento Disciplinar e Apresentação Pessoal do Estudante',
    location: 'Gabinete da Gestão Cívico-Militar • EE Cívico-Militar André Maggi',
    objectives: 'Orientar o(a) estudante e seus responsáveis legais acerca do cumprimento das normas do Regulamento Disciplinar da Escola Cívico-Militar, conduta e apresentação pessoal.',
    content: 'Reuniram-se a equipe de gestão cívico-militar, o(a) estudante e seus responsáveis para análise dos relatórios de conduta e ocorrências registradas em livro de registros da escola.\n\nForam apresentadas detalhadamente as situações observadas, oportunizando a fala ao discente e aos familiares para esclarecimento dos fatos.\n\nA gestão reiterou a importância dos valores de hierarquia, disciplina, respeito aos professores e assiduidade que norteiam a proposta pedagógica da instituição.',
    forwarding: '1. Assinatura do Termo de Ciência e Compromisso Disciplinar pelos responsáveis.\n2. Acompanhamento semanal de assiduidade e apresentação pelo monitor cívico-militar.\n3. Encaminhamento para apoio psicossocial e pedagógico caso haja reincidência.'
  },
  {
    id: 'atendimento_pais',
    title: 'Atendimento a Pais e Responsáveis / Termo de Compromisso',
    category: 'PAIS_RESPONSAVEIS' as const,
    pauta: 'Atendimento Individualizado aos Responsáveis Legais',
    location: 'Sala de Atendimento aos Pais • EE Cívico-Militar André Maggi',
    objectives: 'Apresentar aos familiares o panorama do desenvolvimento pedagógico, atitudinal e de frequência do(a) estudante, alinhando estratégias conjuntas de apoio escolar.',
    content: 'Iniciada a reunião com os pais/responsáveis legais, foram compartilhados os relatórios bimestrais de notas, tarefas entregues e frequência escolar.\n\nOs responsáveis manifestaram suas ponderações e comprometeram-se a acompanhar diariamente as tarefas de casa e as rotinas de estudo do estudante no contraturno escolar.\n\nA equipe escolar colocou os canais de atendimento à inteira disposição para suporte contínuo.',
    forwarding: '1. Estabelecer rotina diária de verificação da agenda e cadernos escolares.\n2. Comparecer aos plantões pedagógicos bimestrais.\n3. Comunicação imediata em caso de faltas ou necessidades de saúde.'
  },
  {
    id: 'conselho_classe',
    title: 'Conselho de Classe e Avaliação Pedagógica',
    category: 'CONSELHO_CLASSE' as const,
    pauta: 'Conselho de Classe Bimestral e Diagnóstico de Rendimento',
    location: 'Sala dos Professores • EE Cívico-Militar André Maggi',
    objectives: 'Analisar coletivamente os resultados de aprendizagem, diagnosticar turmas e alunos com defasagem e deliberar sobre intervenções pedagógicas e nivelamento.',
    content: 'Reuniram-se a Coordenação Pedagógica, Direção Escolar e corpo docente para a realização do Conselho de Classe.\n\nForam analisadas as médias das turmas, o engajamento discente e as avaliações diagnósticas aplicadas no período. Identificaram-se os principais pontos de atenção e as habilidades prioritárias a serem consolidadas.\n\nOs professores compartilharam boas práticas e sugeriram projetos interdisciplinares de recuperação paralela.',
    forwarding: '1. Aplicação imediata do cronograma de intervenção e reforço pedagógico.\n2. Convocação dos pais dos estudantes com rendimento abaixo da média.\n3. Monitoramento quinzenal do índice de recuperação pela coordenação.'
  },
  {
    id: 'formacao_docente',
    title: 'Reunião de Formação e Planejamento Pedagógico',
    category: 'PEDAGOGICO' as const,
    pauta: 'Planejamento e Alinhamento Pedagógico Docente',
    location: 'Auditório / Sala Multiuso • EE Cívico-Militar André Maggi',
    objectives: 'Alinhar as diretrizes curriculares da SEDUC-MT, projetos pedagógicos bimestrais e estratégias de avaliação contínua com o corpo docente.',
    content: 'Sob a condução da Coordenação Pedagógica, realizou-se a sessão de planejamento e estudos curriculares.\n\nForam discutidas as metas educacionais da escola, o uso integrado de tecnologias educacionais e o acompanhamento dos planos de aula semanais.\n\nFicou estabelecido o cronograma das avaliações formativas e das atividades comemorativas cívicas e culturais.',
    forwarding: '1. Entrega dos planos de aula alinhados à BNCC/DRC-MT até a data estipulada.\n2. Lançamento tempestivo das frequências e avaliações no sistema oficial.\n3. Execução das semanas de nivelamento pedagógico.'
  },
  {
    id: 'mediacao_conflitos',
    title: 'Comissão de Mediação Escolar / Resolução de Conflitos',
    category: 'DISCIPLINAR' as const,
    pauta: 'Sessão de Mediação e Restauração de Vínculos de Convivência',
    location: 'Sala de Mediação Escolar • EE Cívico-Militar André Maggi',
    objectives: 'Promover a escuta ativa, reflexão restaurativa e o acordo pacífico entre os envolvidos em situação de conflito escolar.',
    content: 'Reuniram-se sob a facilitação da equipe mediadora os envolvidos para diálogo orientado e resolução pacífica de desentendimento ocorrido nas dependências da escola.\n\nAs partes puderam expor suas perspectivas de forma respeitosa, reconhecendo os impactos de suas atitudes e demonstrando disposição para restabelecer o respeito mútuo e a convivência harmônica.\n\nFoi formalizado o compromisso de não reincidência e cultivo de atitudes colaborativas.',
    forwarding: '1. Assinatura do Termo de Acordo Mútuo entre as partes envolvidas.\n2. Acompanhamento pela equipe de mediação durante o bimestre.\n3. Ciência arquivada em prontuário restrito de mediação.'
  },
  {
    id: 'gestao_colegiado',
    title: 'Reunião da Equipe Gestora e Colegiado Escolar',
    category: 'GESTAO_ALINHAMENTO' as const,
    pauta: 'Alinhamento Administrativo, Financeiro e Estrutural da Unidade',
    location: 'Gabinete da Direção • EE Cívico-Militar André Maggi',
    objectives: 'Deliberar sobre prioridades de infraestrutura, prestação de contas, organização de eventos institucionais e alinhamento com a DRE/SEDUC-MT.',
    content: 'Reunida a equipe gestora ampla para tratar dos encaminhamentos estruturais e administrativos da unidade escolar.\n\nForam avaliadas as necessidades de manutenção física, aquisição de suprimentos didáticos e cumprimento das metas pactuadas com a Diretoria Regional de Educação.\n\nDefiniram-se os planos de ação prioritários para o período subsequente.',
    forwarding: '1. Expedição de ofícios aos órgãos competentes com as demandas levantadas.\n2. Acompanhamento dos prazos de execução das manutenções prediais.\n3. Próxima reunião ordinária agendada para 30 dias.'
  },
  {
    id: 'reuniao_servidor',
    title: 'Reunião Individual de Alinhamento com Servidor',
    category: 'ALINHAMENTO_SERVIDOR' as const,
    pauta: 'Alinhamento Funcional e Orientação de Rotinas',
    location: 'Gabinete da Direção / Coordenação • EE Cívico-Militar André Maggi',
    objectives: 'Realizar alinhamento funcional, repassar orientações sobre rotinas de trabalho, assiduidade e conduta profissional, bem como ouvir eventuais demandas do(a) servidor(a).',
    content: 'Reuniram-se a equipe gestora/coordenação e o(a) servidor(a) para tratar de assuntos inerentes às suas funções na unidade escolar.\n\nForam pontuadas questões referentes ao cumprimento de horários, atribuições do cargo e a importância do trabalho em equipe para o bom andamento das atividades institucionais.\n\nO(a) servidor(a) teve a oportunidade de expor suas considerações e dificuldades, sendo orientado(a) de acordo com as diretrizes e normas internas da escola.',
    forwarding: '1. Ciência do(a) servidor(a) quanto às orientações recebidas e registro em ata.\n2. Acompanhamento contínuo pela chefia imediata quanto ao alinhamento pontuado.\n3. Arquivamento da ata para registro funcional.'
  }
];

const numberToWordsPtBr = (n: number): string => {
  const units = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const tens = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  if (n < 20) return units[n];
  if (n < 100) {
    const u = n % 10;
    const t = Math.floor(n / 10);
    return u === 0 ? tens[t] : `${tens[t]} e ${units[u]}`;
  }
  return n.toString();
};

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

const sanitizeSchoolAtaForDb = (item: Partial<SchoolAta>, fallbackModule: SchoolAta['module_source'] = 'SECRETARIA'): SchoolAta => {
  const todayIso = new Date().toLocaleDateString('sv-SE');
  const rawDate = String(item.meeting_date || '').split('T')[0].trim();
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayIso;
  const safeNum = Number.isFinite(Number(item.number)) && Number(item.number) > 0 ? Math.floor(Number(item.number)) : 1;
  const parsedYear = Number(item.year) || parseInt(safeDate.slice(0, 4), 10) || new Date().getFullYear();

  return {
    id: ensureValidAtaUuid(item.id),
    number: safeNum,
    year: parsedYear,
    formatted_number: String(item.formatted_number || `${String(safeNum).padStart(3, '0')}/${parsedYear}/EECAAMCOL/SEDUC/MT`).trim(),
    module_source: (item.module_source || fallbackModule) as SchoolAta['module_source'],
    category: (item.category || 'GERAL') as SchoolAta['category'],
    pauta_assunto: String(item.pauta_assunto || 'Ata Escolar').trim(),
    meeting_date: safeDate,
    meeting_time_start: String(item.meeting_time_start || '08:00').trim(),
    meeting_time_end: String(item.meeting_time_end || item.meeting_time_start || '09:30').trim(),
    location: String(item.location || 'Escola Estadual Cívico-Militar André Antônio Maggi').trim(),
    participants: Array.isArray(item.participants) ? item.participants : [],
    objectives: String(item.objectives || '').trim(),
    content_deliberations: String(item.content_deliberations || '').trim(),
    forwarding_actions: String(item.forwarding_actions || '').trim(),
    signatory_name: String(item.signatory_name || 'Gestão Escolar').trim(),
    signatory_role: String(item.signatory_role || 'Responsável').trim(),
    signatories: Array.isArray(item.signatories) ? item.signatories : [],
    created_at: item.created_at || new Date().toISOString()
  };
};

const OfficialAtasManager: React.FC<OfficialAtasManagerProps> = ({ moduleSource, user }) => {
  const [cloudSyncedIds, setCloudSyncedIds] = useState<Set<string>>(new Set());
  const [atas, setAtas] = useState<SchoolAta[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  
  // Modals & States
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingAta, setEditingAta] = useState<SchoolAta | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [viewingAta, setViewingAta] = useState<SchoolAta | null>(null);
  const [printingAta, setPrintingAta] = useState<SchoolAta | null>(null);
  const [customSequenceNumber, setCustomSequenceNumber] = useState<string>('');
  const [staffList, setStaffList] = useState<Array<{ id?: string; name: string; role: string }>>([]);
  const [selectedStaffToAdd, setSelectedStaffToAdd] = useState<string>('');
  const [staffSearchTerm, setStaffSearchTerm] = useState<string>('');

  // Secretariat Linked Students & Guardians state
  const [secretariatStudents, setSecretariatStudents] = useState<Array<{
    id: string;
    name: string;
    registrationNumber: string;
    className: string;
    guardianName: string;
    contactPhone: string;
  }>>([]);
  const [studentSearchTerm, setStudentSearchTerm] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [linkedGuardianInput, setLinkedGuardianInput] = useState<string>('');
  const [linkedGuardianRelation, setLinkedGuardianRelation] = useState<string>('Responsável Legal');
  const [participantSourceTab, setParticipantSourceTab] = useState<'SECRETARIA_ALUNO' | 'SECRETARIA_SERVIDOR' | 'MANUAL'>('SECRETARIA_ALUNO');

  const getDefaultFormData = () => ({
    category: (moduleSource === 'CIVICO_MILITAR' ? 'DISCIPLINAR' : moduleSource === 'COORDENACAO' ? 'PEDAGOGICO' : 'GERAL') as SchoolAta['category'],
    pauta_assunto: '',
    meeting_date: new Date().toISOString().split('T')[0],
    meeting_time_start: '08:00',
    meeting_time_end: '09:30',
    location: 'Escola Estadual Cívico-Militar André Antônio Maggi • Colíder/MT',
    participants: [
      { 
        name: user?.name || (moduleSource === 'CIVICO_MILITAR' ? 'Gestão Cívico-Militar' : moduleSource === 'COORDENACAO' ? 'Coordenação Pedagógica' : 'Secretaria Escolar'), 
        role: resolveOfficialStaffRole(user?.name, user?.jobFunction || user?.role || (moduleSource === 'CIVICO_MILITAR' ? 'GESTOR EDUCACIONAL MILITAR' : moduleSource === 'COORDENACAO' ? 'COORDENAÇÃO PEDAGÓGICA' : 'SECRETÁRIO ESCOLAR'))
      }
    ] as AtaParticipant[],
    objectives: '',
    content_deliberations: '',
    forwarding_actions: '',
    signatory_name: user?.name || (moduleSource === 'CIVICO_MILITAR' ? 'Gestão Cívico-Militar' : moduleSource === 'COORDENACAO' ? 'Coordenação Pedagógica' : 'Secretaria Escolar'),
    signatory_role: resolveOfficialStaffRole(user?.name, user?.jobFunction || user?.role || (moduleSource === 'CIVICO_MILITAR' ? 'GESTOR EDUCACIONAL MILITAR' : moduleSource === 'COORDENACAO' ? 'COORDENAÇÃO PEDAGÓGICA' : 'SECRETÁRIO ESCOLAR'))
  });

  // Form fields
  const [formData, setFormData] = useState<{
    category: SchoolAta['category'];
    pauta_assunto: string;
    meeting_date: string;
    meeting_time_start: string;
    meeting_time_end: string;
    location: string;
    participants: AtaParticipant[];
    objectives: string;
    content_deliberations: string;
    forwarding_actions: string;
    signatory_name: string;
    signatory_role: string;
  }>(getDefaultFormData);

  // Participant input state for custom manual additions
  const [newParticipantName, setNewParticipantName] = useState('');
  const [newParticipantRole, setNewParticipantRole] = useState('Professor(a)');

  // AI Redaction Assistant States
  const [isGeneratingAI, setIsGeneratingAI] = useState<boolean>(false);
  const [aiPromptInput, setAiPromptInput] = useState<string>('');
  const [aiTone, setAiTone] = useState<'PADRAO' | 'DISCIPLINAR' | 'PEDAGOGICO' | 'CONCILIADOR' | 'DELIBERATIVO'>('PADRAO');

  const currentYear = useMemo(() => new Date().getFullYear(), []);

  // Compute next sequential number for current year
  const nextSequenceInfo = useMemo(() => {
    const maxNum = atas.reduce((max, a) => {
      if (/PAS/i.test(a.formatted_number || '')) return max;
      let num = a.number || 0;
      if (!num && a.formatted_number) {
        const match = a.formatted_number.match(/^(\d+)/);
        if (match) num = parseInt(match[1], 10);
      }
      return Math.max(max, num);
    }, 0);
    const nextNum = maxNum >= STARTING_SEQUENCE ? maxNum + 1 : STARTING_SEQUENCE;
    const formatted = `${String(nextNum).padStart(3, '0')}/${currentYear}/EECAAMCOL/SEDUC/MT`;
    return { number: nextNum, formatted };
  }, [atas, currentYear]);

  // Sync sequence number when modal opens for a new ata
  useEffect(() => {
    if (isModalOpen && !editingAta && !customSequenceNumber) {
      setCustomSequenceNumber(String(nextSequenceInfo.number));
    }
  }, [isModalOpen, editingAta, nextSequenceInfo.number]);

  // Load Atas from Supabase with localStorage backup & dual-table cloud sync
  const loadAtas = async () => {
    setLoading(true);
    let localAtas: SchoolAta[] = [];
    let dbAtas: SchoolAta[] = [];

    // 1. Read from localStorage
    try {
      const local = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (local) {
        localAtas = JSON.parse(local);
      }
    } catch (e) {
      console.warn('Erro ao carregar atas locais:', e);
    }

    // 2. Fetch from Supabase (sempre consulta AMBAS as tabelas: school_atas + espelho civic_documents)
    const dbMap = new Map<string, SchoolAta>();
    try {
      const { data: primaryData, error: primaryErr } = await supabase
        .from('school_atas')
        .select('*')
        .order('year', { ascending: false })
        .order('number', { ascending: false });

      if (!primaryErr && Array.isArray(primaryData)) {
        primaryData.forEach((d: any) => {
          if (!d?.id) return;
          dbMap.set(d.id, {
            ...d,
            participants: Array.isArray(d.participants) ? d.participants : typeof d.participants === 'string' ? JSON.parse(d.participants || '[]') : [],
            signatories: Array.isArray(d.signatories) ? d.signatories : typeof d.signatories === 'string' ? JSON.parse(d.signatories || '[]') : []
          } as SchoolAta);
        });
      }

      // Sempre verifica também o espelho civic_documents para não ocultar atas que só gravaram no espelho
      const { data: fallbackData, error: fallbackErr } = await supabase
        .from('civic_documents')
        .select('*')
        .in('template', ['official_ata', 'official_school_ata']);

      if (!fallbackErr && Array.isArray(fallbackData)) {
        fallbackData.forEach((d: any) => {
          if (!d?.id || dbMap.has(d.id)) return;
          const normalized = sanitizeSchoolAtaForDb({
            id: d.id,
            number: d.content?.number || 1,
            year: d.content?.year || new Date().getFullYear(),
            formatted_number: d.content?.formatted_number || d.student_name,
            module_source: d.content?.module_source || d.student_class || 'CIVICO_MILITAR',
            category: d.content?.category || 'GERAL',
            pauta_assunto: d.content?.pauta_assunto || '',
            meeting_date: d.content?.meeting_date || d.date?.split('T')[0] || '',
            meeting_time_start: d.content?.meeting_time_start || '08:00',
            meeting_time_end: d.content?.meeting_time_end || '09:30',
            location: d.content?.location || 'Escola Estadual Cívico-Militar André Antônio Maggi',
            participants: d.content?.participants || [],
            objectives: d.content?.objectives || '',
            content_deliberations: d.content?.content_deliberations || '',
            forwarding_actions: d.content?.forwarding_actions || '',
            signatory_name: d.content?.signatory_name || '',
            signatory_role: d.content?.signatory_role || '',
            signatories: d.content?.signatories || [],
            created_at: d.content?.created_at || d.date || new Date().toISOString()
          });
          dbMap.set(normalized.id, normalized);
        });
      }
    } catch (e) {
      console.warn('Erro ao conectar com Supabase para atas:', e);
    }

    // 3. Auto-sync (resgate): se existirem atas locais que ainda não estão no Supabase, sobe para a nuvem
    if (localAtas.length > 0) {
      const toUpload = localAtas.filter(a => a?.id && !String(a.id).startsWith('seed-'));

      for (const rawItem of toUpload) {
        const cleanItem = sanitizeSchoolAtaForDb(rawItem, moduleSource);
        if (dbMap.has(cleanItem.id)) continue;
        try {
          const { error: upPrimaryErr } = await supabase
            .from('school_atas')
            .upsert([cleanItem], { onConflict: 'id' });

          const { error: upMirrorErr } = await supabase.from('civic_documents').upsert([{
            id: cleanItem.id,
            template: 'official_ata',
            date: cleanItem.created_at,
            timestamp: Date.now(),
            student_name: cleanItem.formatted_number,
            student_class: cleanItem.module_source,
            content: cleanItem
          }], { onConflict: 'id' });

          if (!upPrimaryErr || !upMirrorErr) {
            dbMap.set(cleanItem.id, cleanItem);
          } else {
            console.warn('Falha ao sincronizar ata local para o Supabase:', cleanItem.formatted_number, upPrimaryErr, upMirrorErr);
          }
        } catch (syncErr) {
          console.warn('Erro ao subir ata local para o Supabase:', syncErr);
        }
      }
    }

    dbAtas = Array.from(dbMap.values());
    setCloudSyncedIds(new Set(dbMap.keys()));

    // 4. Merge Local + DB by ID
    const map = new Map<string, SchoolAta>();
    localAtas.forEach(a => {
      if (!a?.id) return;
      const clean = sanitizeSchoolAtaForDb(a, moduleSource);
      map.set(clean.id, clean);
    });
    dbAtas.forEach(a => map.set(a.id, a));

    const mergedList = Array.from(map.values()).sort((a, b) => {
      const dateB = String(b.meeting_date || '').split('T')[0];
      const dateA = String(a.meeting_date || '').split('T')[0];
      if (dateB !== dateA) return dateB.localeCompare(dateA);
      const createdB = String(b.created_at || '');
      const createdA = String(a.created_at || '');
      if (createdB !== createdA) return createdB.localeCompare(createdA);
      if (b.year !== a.year) return b.year - a.year;
      return (b.number || 0) - (a.number || 0);
    });

    setAtas(mergedList);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(mergedList));

    // 4. Fetch Staff members from Secretariat (RH) to easily populate participants
    try {
      const { data: staffData } = await supabase
        .from('staff')
        .select('id, name, job_function, role, server_type, status')
        .order('name');
      if (staffData && staffData.length > 0) {
        setStaffList(
          staffData
            .filter((s: any) => s.name && s.status !== 'INATIVO')
            .map((s: any) => ({
              id: s.id,
              name: (s.name || '').trim().toUpperCase(),
              role: resolveOfficialStaffRole(s.name, s.job_function || s.role || s.server_type || 'Servidor(a)')
            }))
        );
      }
    } catch (e) {
      console.warn('Erro ao buscar lista de servidores:', e);
    }

    // 5. Fetch Students & Linked Guardians from Secretariat (classrooms + enrollments + students)
    try {
      const [classRes, enrollRes, studentsRes] = await Promise.all([
        supabase.from('classrooms').select('id, name').order('name'),
        supabase.from('enrollments').select('classroom_id, student_id, status, students (id, name, registration_number, guardian_name, contact_phone, status)').range(0, 2999),
        supabase.from('students').select('id, name, registration_number, guardian_name, contact_phone, status').order('name').range(0, 2999)
      ]);

      const classMap = new Map<string, string>();
      (classRes.data || []).forEach((c: any) => {
        if (c.id && c.name) classMap.set(c.id, c.name);
      });

      const studentMap = new Map<string, {
        id: string;
        name: string;
        registrationNumber: string;
        className: string;
        guardianName: string;
        contactPhone: string;
      }>();

      // Populate from direct students table first
      (studentsRes.data || []).forEach((s: any) => {
        if (!s?.id || !s?.name) return;
        if (s.status === 'TRANSFERIDO DE ESCOLA') return;
        studentMap.set(s.id, {
          id: s.id,
          name: (s.name || '').trim().toUpperCase(),
          registrationNumber: s.registration_number || '',
          className: 'Secretaria Escolar',
          guardianName: (s.guardian_name || '').trim().toUpperCase(),
          contactPhone: s.contact_phone || ''
        });
      });

      // Enrich with classroom info from enrollments
      (enrollRes.data || []).forEach((e: any) => {
        const s = e.students;
        const stId = e.student_id || s?.id;
        if (!stId) return;
        const enrollStatus = e.status || s?.status || 'ATIVO';
        if (enrollStatus === 'TRANSFERIDO DE ESCOLA' || enrollStatus === 'TRANSFERIDO DE TURMA') return;

        const cName = classMap.get(e.classroom_id) || 'Secretaria Escolar';
        const existing = studentMap.get(stId);
        if (existing) {
          if (existing.className === 'Secretaria Escolar' || enrollStatus === 'ATIVO') {
            existing.className = cName;
          }
          if (!existing.guardianName && s?.guardian_name) {
            existing.guardianName = (s.guardian_name || '').trim().toUpperCase();
          }
          if (!existing.contactPhone && s?.contact_phone) {
            existing.contactPhone = s.contact_phone;
          }
        } else if (s?.name) {
          studentMap.set(stId, {
            id: stId,
            name: (s.name || '').trim().toUpperCase(),
            registrationNumber: s.registration_number || '',
            className: cName,
            guardianName: (s.guardian_name || '').trim().toUpperCase(),
            contactPhone: s.contact_phone || ''
          });
        }
      });

      const sortedStudents = Array.from(studentMap.values()).sort((a, b) => a.name.localeCompare(b.name));
      setSecretariatStudents(sortedStudents);
    } catch (e) {
      console.warn('Erro ao buscar alunos e responsáveis da secretaria:', e);
    }

    setLoading(false);
  };

  useEffect(() => {
    loadAtas();

    const channel = supabase.channel('school_atas_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'school_atas' }, () => {
        loadAtas();
      })
      .subscribe();

    return () => {
      channel.unsubscribe();
    };
  }, []);

  // Handle AI generation for Minutes (Unified Single Text Field)
  const handleGenerateAI = async () => {
    if (!aiPromptInput.trim() && !formData.content_deliberations.trim() && !formData.pauta_assunto.trim()) {
      alert('Por favor, informe a Pauta ou digite os tópicos/fatos da reunião no campo da Ata para redigir com a IA!');
      return;
    }

    setIsGeneratingAI(true);
    try {
      const result = await generateAtaWithAI({
        promptText: formData.content_deliberations.trim() || aiPromptInput.trim() || formData.pauta_assunto.trim(),
        pauta: formData.pauta_assunto,
        category: formData.category,
        location: formData.location,
        date: formData.meeting_date,
        participants: formData.participants.map(p => `${p.name} (${p.role})`),
        tone: aiTone
      });

      if (result) {
        const unifiedText = [result.objectives, result.deliberations, result.forwarding]
          .map(s => (s || '').trim())
          .filter(Boolean)
          .join('\n\n');

        setFormData(prev => ({
          ...prev,
          objectives: '',
          content_deliberations: unifiedText || prev.content_deliberations,
          forwarding_actions: ''
        }));
      }
    } catch (e) {
      console.error('Erro ao gerar redação da ata por IA:', e);
      alert('Erro na comunicação com a IA. Tente novamente.');
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const handleApplyTemplate = (templateId: string) => {
    const tmpl = ATA_TEMPLATES.find(t => t.id === templateId);
    if (tmpl) {
      const unifiedTemplateText = [
        tmpl.objectives,
        tmpl.content,
        tmpl.forwarding ? `Encaminhamentos e compromissos firmados:\n${tmpl.forwarding}` : ''
      ]
        .map(s => (s || '').trim())
        .filter(Boolean)
        .join('\n\n');

      setFormData(prev => ({
        ...prev,
        category: tmpl.category,
        pauta_assunto: tmpl.pauta,
        location: tmpl.location,
        objectives: '',
        content_deliberations: unifiedTemplateText,
        forwarding_actions: ''
      }));
    }
  };

  const handleAddParticipant = () => {
    if (!newParticipantName.trim()) return;
    const nameUpper = newParticipantName.trim().toUpperCase();
    const resolvedRole = resolveOfficialStaffRole(nameUpper, newParticipantRole.trim());
    setFormData(prev => ({
      ...prev,
      participants: [
        ...prev.participants,
        { name: nameUpper, role: resolvedRole }
      ]
    }));
    setNewParticipantName('');
  };

  const handleAddStaffParticipant = (staffName: string) => {
    if (!staffName) return;
    const staff = staffList.find(s => s.name === staffName);
    if (staff) {
      const alreadyExists = formData.participants.some(p => p.name.toUpperCase() === staff.name.toUpperCase());
      if (!alreadyExists) {
        setFormData(prev => ({
          ...prev,
          participants: [
            ...prev.participants,
            { name: staff.name, role: staff.role }
          ]
        }));
      }
    }
    setSelectedStaffToAdd('');
  };

  const selectedSecretariatStudent = useMemo(
    () => secretariatStudents.find(s => s.id === selectedStudentId) || null,
    [secretariatStudents, selectedStudentId]
  );

  const filteredSecretariatStudents = useMemo(() => {
    const q = studentSearchTerm.trim().toUpperCase();
    if (!q) return secretariatStudents.slice(0, 60);
    return secretariatStudents
      .filter(
        s =>
          s.name.includes(q) ||
          (s.guardianName && s.guardianName.includes(q)) ||
          (s.className && s.className.toUpperCase().includes(q)) ||
          (s.registrationNumber && s.registrationNumber.includes(q))
      )
      .slice(0, 60);
  }, [secretariatStudents, studentSearchTerm]);

  const filteredStaffList = useMemo(() => {
    const q = staffSearchTerm.trim().toUpperCase();
    if (!q) return staffList;
    return staffList.filter(
      s => s.name.toUpperCase().includes(q) || s.role.toUpperCase().includes(q)
    );
  }, [staffList, staffSearchTerm]);

  const handleSelectSecretariatStudent = (studentId: string) => {
    setSelectedStudentId(studentId);
    const st = secretariatStudents.find(s => s.id === studentId);
    if (st) {
      setLinkedGuardianInput(st.guardianName || '');
    } else {
      setLinkedGuardianInput('');
    }
  };

  const handleAddLinkedStudentAndGuardian = async (mode: 'BOTH' | 'STUDENT_ONLY' | 'GUARDIAN_ONLY') => {
    if (!selectedSecretariatStudent) return;

    const guardianNameFinal = (linkedGuardianInput || selectedSecretariatStudent.guardianName || '').trim().toUpperCase();

    if ((mode === 'BOTH' || mode === 'GUARDIAN_ONLY') && !guardianNameFinal) {
      alert('Informe ou confirme o nome do Responsável vinculado a este aluno antes de adicionar.');
      return;
    }

    const studentRole = selectedSecretariatStudent.className
      ? `Estudante • ${selectedSecretariatStudent.className}${guardianNameFinal ? ` (Resp: ${guardianNameFinal})` : ''}`
      : `Estudante${guardianNameFinal ? ` (Resp: ${guardianNameFinal})` : ''}`;

    const guardianRole = `${linkedGuardianRelation || 'Responsável Legal'} (Aluno: ${selectedSecretariatStudent.name} • ${selectedSecretariatStudent.className})`;

    const toAdd: AtaParticipant[] = [];

    if (mode === 'BOTH' || mode === 'STUDENT_ONLY') {
      toAdd.push({
        name: selectedSecretariatStudent.name,
        role: studentRole
      });
    }

    if (mode === 'BOTH' || mode === 'GUARDIAN_ONLY') {
      toAdd.push({
        name: guardianNameFinal,
        role: guardianRole
      });
    }

    setFormData(prev => {
      // Verifica por Nome + Papel (role) para não bloquear caso o responsável também seja servidor/diretor já listado na ata
      const existingKeys = new Set(
        prev.participants.map(p => `${p.name.trim().toUpperCase()}|${p.role.trim().toUpperCase()}`)
      );
      const uniqueNew = toAdd.filter(
        item => !existingKeys.has(`${item.name.trim().toUpperCase()}|${item.role.trim().toUpperCase()}`)
      );
      return {
        ...prev,
        participants: [...prev.participants, ...uniqueNew]
      };
    });

    // Se o usuário preencheu/atualizou o nome do responsável na hora, já vincula no cadastro da Secretaria
    if (
      guardianNameFinal &&
      guardianNameFinal !== selectedSecretariatStudent.guardianName
    ) {
      try {
        await supabase
          .from('students')
          .update({ guardian_name: guardianNameFinal })
          .eq('id', selectedSecretariatStudent.id);
        setSecretariatStudents(prev =>
          prev.map(s =>
            s.id === selectedSecretariatStudent.id ? { ...s, guardianName: guardianNameFinal } : s
          )
        );
      } catch (err) {
        console.warn('Não foi possível atualizar o responsável na tabela students:', err);
      }
    }
  };

  const handleRemoveParticipant = (index: number) => {
    setFormData(prev => ({
      ...prev,
      participants: prev.participants.filter((_, i) => i !== index)
    }));
  };

  const resetTransientModalInputs = () => {
    setNewParticipantName('');
    setNewParticipantRole('Professor(a)');
    setStudentSearchTerm('');
    setSelectedStudentId('');
    setLinkedGuardianInput('');
    setStaffSearchTerm('');
    setSelectedStaffToAdd('');
    setAiPromptInput('');
  };

  const handleOpenNewAta = () => {
    setEditingAta(null);
    setFormData(getDefaultFormData());
    setCustomSequenceNumber(String(nextSequenceInfo.number));
    resetTransientModalInputs();
    setIsModalOpen(true);
  };

  const handleOpenEditAta = (ata: SchoolAta) => {
    const unifiedBodyText = [ata.objectives, ata.content_deliberations, ata.forwarding_actions]
      .map(s => (s || '').trim())
      .filter(Boolean)
      .join('\n\n');

    let seqNum = ata.number || 0;
    if (!seqNum && ata.formatted_number) {
      const match = ata.formatted_number.match(/^(\d+)/);
      if (match) seqNum = parseInt(match[1], 10);
    }

    setViewingAta(null);
    setEditingAta(ata);
    setCustomSequenceNumber(seqNum ? String(seqNum) : String(nextSequenceInfo.number));
    setFormData({
      category: ata.category || 'GERAL',
      pauta_assunto: ata.pauta_assunto || '',
      meeting_date: (ata.meeting_date || new Date().toISOString().split('T')[0]).split('T')[0],
      meeting_time_start: ata.meeting_time_start || '08:00',
      meeting_time_end: ata.meeting_time_end || '09:30',
      location: ata.location || 'Escola Estadual Cívico-Militar André Antônio Maggi • Colíder/MT',
      participants: Array.isArray(ata.participants) ? ata.participants.map(p => ({ ...p })) : [],
      objectives: '',
      content_deliberations: unifiedBodyText,
      forwarding_actions: '',
      signatory_name: ata.signatory_name || '',
      signatory_role: ata.signatory_role || ''
    });
    resetTransientModalInputs();
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingAta(null);
  };

  const handleSaveAta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!formData.pauta_assunto.trim() || !formData.content_deliberations.trim()) {
      alert('Por favor, preencha a pauta/assunto e as deliberações da ata!');
      return;
    }

    setIsSaving(true);
    try {
      if (editingAta) {
        const ataYear = editingAta.year || currentYear;
        const seqNum = customSequenceNumber
          ? parseInt(customSequenceNumber, 10) || editingAta.number || nextSequenceInfo.number
          : (editingAta.number || nextSequenceInfo.number);
        const formattedNum = `${String(seqNum).padStart(3, '0')}/${ataYear}/EECAAMCOL/SEDUC/MT`;

        const updatedAta: SchoolAta = {
          ...editingAta,
          id: editingAta.id,
          number: seqNum,
          year: ataYear,
          formatted_number: formattedNum,
          module_source: editingAta.module_source || moduleSource,
          category: formData.category,
          pauta_assunto: formData.pauta_assunto.trim(),
          meeting_date: formData.meeting_date,
          meeting_time_start: formData.meeting_time_start,
          meeting_time_end: formData.meeting_time_end,
          location: formData.location.trim(),
          participants: formData.participants,
          objectives: formData.objectives.trim(),
          content_deliberations: formData.content_deliberations.trim(),
          forwarding_actions: formData.forwarding_actions.trim(),
          signatory_name: formData.signatory_name.trim() || 'Gestão Escolar',
          signatory_role: formData.signatory_role.trim() || 'Responsável',
          signatories: formData.participants,
          created_at: editingAta.created_at || new Date().toISOString()
        };

        const updatedList = atas
          .map(a => (a.id === editingAta.id ? updatedAta : a))
          .sort((a, b) => {
            const dateB = String(b.meeting_date || '').split('T')[0];
            const dateA = String(a.meeting_date || '').split('T')[0];
            if (dateB !== dateA) return dateB.localeCompare(dateA);
            const createdB = String(b.created_at || '');
            const createdA = String(a.created_at || '');
            if (createdB !== createdA) return createdB.localeCompare(createdA);
            if (b.year !== a.year) return b.year - a.year;
            return (b.number || 0) - (a.number || 0);
          });
        setAtas(updatedList);
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updatedList));

        if (printingAta?.id === updatedAta.id) {
          setPrintingAta(updatedAta);
        }

        const sanitizedUpdated = sanitizeSchoolAtaForDb(updatedAta, moduleSource);
        let savedInCloud = false;
        let cloudErrMsg = '';

        try {
          const { data: updatedRows, error: primaryErr } = await supabase
            .from('school_atas')
            .update({
              number: sanitizedUpdated.number,
              year: sanitizedUpdated.year,
              formatted_number: sanitizedUpdated.formatted_number,
              module_source: sanitizedUpdated.module_source,
              category: sanitizedUpdated.category,
              pauta_assunto: sanitizedUpdated.pauta_assunto,
              meeting_date: sanitizedUpdated.meeting_date,
              meeting_time_start: sanitizedUpdated.meeting_time_start,
              meeting_time_end: sanitizedUpdated.meeting_time_end,
              location: sanitizedUpdated.location,
              participants: sanitizedUpdated.participants,
              objectives: sanitizedUpdated.objectives,
              content_deliberations: sanitizedUpdated.content_deliberations,
              forwarding_actions: sanitizedUpdated.forwarding_actions,
              signatory_name: sanitizedUpdated.signatory_name,
              signatory_role: sanitizedUpdated.signatory_role,
              signatories: sanitizedUpdated.signatories
            })
            .eq('id', sanitizedUpdated.id)
            .select('id');

          let finalPrimaryErr = primaryErr;
          if (primaryErr) {
            console.warn('Erro ao atualizar ata na tabela principal:', primaryErr);
          } else if (!updatedRows || updatedRows.length === 0) {
            const { error: upsertErr } = await supabase
              .from('school_atas')
              .upsert([sanitizedUpdated], { onConflict: 'id' });
            finalPrimaryErr = upsertErr;
            if (upsertErr) {
              console.warn('Erro ao fazer upsert da ata na tabela principal:', upsertErr);
            }
          }

          const { error: mirrorErr } = await supabase.from('civic_documents').upsert([{
            id: sanitizedUpdated.id,
            template: 'official_ata',
            date: sanitizedUpdated.created_at,
            timestamp: Date.now(),
            student_name: sanitizedUpdated.formatted_number,
            student_class: sanitizedUpdated.module_source,
            content: sanitizedUpdated
          }], { onConflict: 'id' });

          savedInCloud = !finalPrimaryErr || !mirrorErr;
          if (!savedInCloud) {
            cloudErrMsg = finalPrimaryErr?.message || mirrorErr?.message || 'Erro de conexão';
          } else {
            setCloudSyncedIds(prev => new Set(prev).add(sanitizedUpdated.id));
          }
        } catch (err: any) {
          console.warn('Persistindo edição da ata em localStorage e nuvem:', err);
          cloudErrMsg = err?.message || 'Erro de conexão';
        }

        handleCloseModal();
        if (savedInCloud) {
          alert(`ATA Nº ${sanitizedUpdated.formatted_number} atualizada na nuvem com sucesso!`);
        } else {
          alert(`Atenção: a ATA Nº ${sanitizedUpdated.formatted_number} foi salva apenas neste computador porque falhou o envio para a nuvem (${cloudErrMsg}). Recarregue a página quando a conexão estabilizar para sincronizar.`);
        }
        return;
      }

    const seqNum = customSequenceNumber ? parseInt(customSequenceNumber) || nextSequenceInfo.number : nextSequenceInfo.number;
    const formattedNum = `${String(seqNum).padStart(3, '0')}/${currentYear}/EECAAMCOL/SEDUC/MT`;

    const newAta: SchoolAta = sanitizeSchoolAtaForDb({
      id: crypto.randomUUID(),
      number: seqNum,
      year: currentYear,
      formatted_number: formattedNum,
      module_source: moduleSource,
      category: formData.category,
      pauta_assunto: formData.pauta_assunto.trim(),
      meeting_date: formData.meeting_date,
      meeting_time_start: formData.meeting_time_start,
      meeting_time_end: formData.meeting_time_end,
      location: formData.location.trim(),
      participants: formData.participants,
      objectives: formData.objectives.trim(),
      content_deliberations: formData.content_deliberations.trim(),
      forwarding_actions: formData.forwarding_actions.trim(),
      signatory_name: formData.signatory_name.trim() || 'Gestão Escolar',
      signatory_role: formData.signatory_role.trim() || 'Responsável',
      signatories: formData.participants,
      created_at: new Date().toISOString()
    }, moduleSource);

    // Update local state and localStorage
    const updatedList = [newAta, ...atas];
    setAtas(updatedList);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updatedList));

    // Save to Supabase (dual sync com validação real de erro)
    let savedInCloud = false;
    let cloudErrMsg = '';
    try {
      const { error: primaryErr } = await supabase
        .from('school_atas')
        .upsert([newAta], { onConflict: 'id' });
      if (primaryErr) {
        console.error('Erro ao gravar nova ata em school_atas:', primaryErr);
      }

      // Always also save to active civic_documents table as secondary cloud sync
      const { error: mirrorErr } = await supabase.from('civic_documents').upsert([{
        id: newAta.id,
        template: 'official_ata',
        date: newAta.created_at,
        timestamp: Date.now(),
        student_name: newAta.formatted_number,
        student_class: newAta.module_source,
        content: newAta
      }], { onConflict: 'id' });

      savedInCloud = !primaryErr || !mirrorErr;
      if (savedInCloud) {
        setCloudSyncedIds(prev => new Set(prev).add(newAta.id));
      } else {
        cloudErrMsg = primaryErr?.message || mirrorErr?.message || 'Erro de conexão';
      }
    } catch (e: any) {
      console.warn('Persistindo ata em localStorage e nuvem:', e);
      cloudErrMsg = e?.message || 'Erro de conexão';
    }

      handleCloseModal();
      setFormData(getDefaultFormData());
      setCustomSequenceNumber('');
      if (savedInCloud) {
        alert(`ATA Nº ${newAta.formatted_number} registrada na nuvem (visível para todos os perfis) com sucesso!`);
      } else {
        alert(`Atenção: a ATA Nº ${newAta.formatted_number} foi salva apenas neste computador porque houve erro ao enviar para a nuvem (${cloudErrMsg}). Recarregue a página quando a conexão estabilizar para sincronizar.`);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAta = async (ata: SchoolAta) => {
    const confirmDel = window.confirm(`Tem certeza que deseja excluir permanentemente a ATA Nº ${ata.formatted_number}?`);
    if (!confirmDel) return;

    const updatedList = atas.filter(a => a.id !== ata.id);
    setAtas(updatedList);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updatedList));

    try {
      await supabase.from('school_atas').delete().eq('id', ata.id);
      await supabase.from('civic_documents').delete().eq('id', ata.id);
    } catch (e) {
      console.error('Erro ao excluir ata no Supabase:', e);
    }
  };

  const handlePrintAta = (ata: SchoolAta) => {
    setPrintingAta(ata);
    setTimeout(() => {
      window.print();
    }, 400);
  };

  // Filtered List
  const filteredAtas = useMemo(() => {
    return atas.filter(a => {
      const matchModule = moduleFilter === 'ALL' || a.module_source === moduleFilter;
      const matchCategory = categoryFilter === 'ALL' || a.category === categoryFilter;
      const term = searchTerm.toLowerCase().trim();
      const matchSearch = !term ||
        a.formatted_number.toLowerCase().includes(term) ||
        a.pauta_assunto.toLowerCase().includes(term) ||
        (a.participants && a.participants.some(p => p.name.toLowerCase().includes(term))) ||
        a.signatory_name.toLowerCase().includes(term);
      return matchModule && matchCategory && matchSearch;
    });
  }, [atas, moduleFilter, categoryFilter, searchTerm]);

  const CurrentModuleInfo = MODULE_LABELS[moduleSource] || MODULE_LABELS.CIVICO_MILITAR;

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      
      {/* Header & Quick Action */}
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-slate-100 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-6 print:hidden">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 bg-gradient-to-br from-indigo-600 to-blue-700 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-blue-200 shrink-0">
            <FileSpreadsheet size={26} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-black text-slate-900 uppercase tracking-tighter">Registro e Lavratura de Atas</h2>
              <span className={`px-3 py-1 text-[9px] font-black rounded-full border uppercase ${CurrentModuleInfo.badgeColor}`}>
                {CurrentModuleInfo.label}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Escrituração oficial de deliberações, conselhos de classe, atendimentos a pais e alinhamentos cívico-militares.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <div className="bg-slate-100 px-4 py-2.5 rounded-2xl border border-slate-200 text-center flex-1 md:flex-initial">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Próxima Sequencial</span>
            <span className="text-xs font-black text-indigo-700 font-mono">ATA Nº {nextSequenceInfo.formatted}</span>
          </div>

          <button
            onClick={handleOpenNewAta}
            className="px-6 py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-black text-xs uppercase tracking-widest rounded-2xl shadow-xl shadow-blue-600/20 hover:from-blue-700 hover:to-indigo-700 active:scale-95 transition-all flex items-center justify-center gap-2 flex-1 md:flex-initial"
          >
            <Plus size={18} /> Lavrar Nova Ata
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white p-6 rounded-[2rem] border border-slate-100 shadow-sm flex flex-col md:flex-row gap-4 justify-between items-center print:hidden">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text"
            placeholder="Buscar por número, pauta ou participante..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-12 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100 transition-all"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-xs font-black uppercase text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
          >
            <option value="ALL">Todas as Categorias</option>
            <option value="DISCIPLINAR">Alinhamento Disciplinar</option>
            <option value="PEDAGOGICO">Pedagógico</option>
            <option value="PAIS_RESPONSAVEIS">Atendimento a Pais</option>
            <option value="CONSELHO_CLASSE">Conselho de Classe</option>
            <option value="GESTAO_ALINHAMENTO">Alinhamento de Gestão</option>
            <option value="ALINHAMENTO_SERVIDOR">Alinhamento com Servidor</option>
            <option value="GERAL">Geral / Administrativa</option>
          </select>

          <select
            value={moduleFilter}
            onChange={e => setModuleFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 text-xs font-black uppercase text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
          >
            <option value="ALL">Todos os Módulos ({atas.length})</option>
            <option value="CIVICO_MILITAR">Cívico-Militar</option>
            <option value="COORDENACAO">Coordenação Pedagógica</option>
            <option value="SECRETARIA">Secretaria Escolar</option>
          </select>
        </div>
      </div>

      {/* List / Table */}
      <div className="bg-white rounded-[2.5rem] border border-slate-100 shadow-sm overflow-hidden min-h-[400px] print:hidden">
        {loading ? (
          <div className="flex justify-center items-center h-64 text-blue-500">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
          </div>
        ) : filteredAtas.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-slate-400 text-center">
            <FileSpreadsheet size={48} className="mb-4 text-slate-200" />
            <h3 className="text-sm font-black uppercase text-slate-700 tracking-wider">Nenhuma Ata Registrada</h3>
            <p className="text-xs text-slate-400 max-w-sm mt-1">
              Utilize o botão "Lavrar Nova Ata" acima para redigir o primeiro documento oficial a partir de <strong className="text-blue-600 font-mono">ATA Nº 001/{currentYear}/EECAAMCOL/SEDUC/MT</strong>.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  <th className="p-4 pl-6">Nº da Ata</th>
                  <th className="p-4">Categoria & Origem</th>
                  <th className="p-4">Pauta / Assunto</th>
                  <th className="p-4">Participantes</th>
                  <th className="p-4">Data / Local</th>
                  <th className="p-4 pr-6 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAtas.map((ata) => {
                  const moduleMeta = MODULE_LABELS[ata.module_source] || MODULE_LABELS.CIVICO_MILITAR;
                  const catMeta = CATEGORY_LABELS[ata.category] || CATEGORY_LABELS.GERAL;
                  const ModuleIcon = moduleMeta.icon;

                  return (
                    <tr key={ata.id} className="hover:bg-slate-50/50 transition-colors group">
                      <td className="p-4 pl-6 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-black text-blue-700 bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-100 block max-w-max">
                          ATA Nº {ata.formatted_number}
                        </span>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {(/PAS/i.test(ata.formatted_number || '') || /ATRIBUI[ÇC][ÃA]O/i.test(ata.pauta_assunto || '')) && (
                            <span className="px-2 py-0.5 text-[8px] font-black rounded-md border uppercase bg-emerald-50 text-emerald-700 border-emerald-200 inline-block">
                              Atribuição PAS
                            </span>
                          )}
                          {cloudSyncedIds.has(ata.id) ? (
                            <span className="px-2 py-0.5 text-[8px] font-black rounded-md border uppercase bg-sky-50 text-sky-700 border-sky-200 inline-block">
                              Nuvem
                            </span>
                          ) : (
                            <span
                              className="px-2 py-0.5 text-[8px] font-black rounded-md border uppercase bg-amber-100 text-amber-800 border-amber-300 inline-block"
                              title="Esta ata ainda está apenas neste computador. Recarregue a página para sincronizar."
                            >
                              Só neste PC
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className={`px-2.5 py-0.5 text-[9px] font-black rounded-lg border uppercase inline-flex items-center gap-1 max-w-max ${catMeta.color}`}>
                            {catMeta.label}
                          </span>
                          <span className={`px-2 py-0.5 text-[8px] font-black rounded-md border uppercase inline-flex items-center gap-1 max-w-max ${moduleMeta.badgeColor}`}>
                            <ModuleIcon size={10} /> {moduleMeta.label}
                          </span>
                        </div>
                      </td>

                      <td className="p-4">
                        <p className="text-xs font-black text-slate-900 uppercase leading-snug line-clamp-1">{ata.pauta_assunto}</p>
                        <p className="text-[10px] font-medium text-slate-500 line-clamp-1 mt-0.5">{ata.objectives || ata.content_deliberations}</p>
                      </td>

                      <td className="p-4">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                          <Users size={14} className="text-blue-500" />
                          <span>{ata.participants?.length || 0} Presentes</span>
                        </div>
                        <p className="text-[9px] font-semibold text-slate-400 uppercase truncate max-w-xs mt-0.5">
                          {ata.participants?.map(p => p.name).slice(0, 2).join(', ')}
                          {(ata.participants?.length || 0) > 2 ? ` (+${(ata.participants?.length || 0) - 2})` : ''}
                        </p>
                      </td>

                      <td className="p-4 whitespace-nowrap text-xs font-bold text-slate-600">
                        <div className="flex items-center gap-1">
                          <Calendar size={12} className="text-slate-400" />
                          {new Date(ata.meeting_date + 'T00:00:00').toLocaleDateString('pt-BR')}
                        </div>
                        <p className="text-[9px] text-slate-400 font-medium truncate max-w-[120px] mt-0.5">
                          {ata.meeting_time_start} - {ata.meeting_time_end}
                        </p>
                      </td>

                      <td className="p-4 pr-6 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => setViewingAta(ata)}
                            className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors"
                            title="Visualizar Ata Completa"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            onClick={() => handleOpenEditAta(ata)}
                            className="px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-black uppercase tracking-wider transition-colors flex items-center gap-1.5"
                            title="Editar Ata"
                          >
                            <Edit3 size={14} /> Editar
                          </button>
                          <button
                            onClick={() => handlePrintAta(ata)}
                            className="px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-black uppercase tracking-wider transition-colors flex items-center gap-1.5"
                            title="Imprimir Ata Oficial A4"
                          >
                            <Printer size={14} /> Imprimir (PDF)
                          </button>
                          <button
                            onClick={() => handleDeleteAta(ata)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                            title="Excluir Registro"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE LAVRATURA DE NOVA ATA */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-[2.5rem] border border-slate-100 shadow-2xl w-full max-w-6xl overflow-hidden animate-in zoom-in-95 duration-200 my-8">
            {/* Modal Header */}
            <div className="p-6 md:p-8 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className={`w-12 h-12 ${editingAta ? 'bg-amber-500' : 'bg-blue-600'} rounded-2xl flex items-center justify-center text-white shadow-lg`}>
                  {editingAta ? <Edit3 size={24} /> : <FileSpreadsheet size={24} />}
                </div>
                <div>
                  <span className={`text-[9px] font-black uppercase tracking-widest ${editingAta ? 'text-amber-300' : 'text-blue-300'}`}>
                    {editingAta ? 'Edição de Ata Registrada • SEDUC-MT' : 'Escrituração Oficial SEDUC-MT'}
                  </span>
                  <h3 className="text-base font-black uppercase tracking-tight font-mono">
                    ATA Nº {customSequenceNumber ? String(customSequenceNumber).padStart(3, '0') : String(editingAta?.number || nextSequenceInfo.number).padStart(3, '0')}/{editingAta?.year || currentYear}/EECAAMCOL/SEDUC/MT
                  </h3>
                </div>
              </div>

              <button 
                type="button"
                onClick={handleCloseModal}
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveAta} className="p-6 md:p-8 space-y-6 max-h-[75vh] overflow-y-auto custom-scrollbar">
              
              {/* Manual Sequence Number Override Bar */}
              <div className="bg-blue-50/70 p-4 rounded-2xl border border-blue-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <div>
                  <span className="text-[9px] font-black text-blue-900 uppercase tracking-widest block">Número Sequencial da Ata</span>
                  <p className="text-xs font-semibold text-slate-600">Altere o número sequencial caso queira ajustar o controle numérico manual.</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-blue-900 font-mono">ATA Nº</span>
                  <input
                    type="number"
                    min="1"
                    value={customSequenceNumber}
                    onChange={e => setCustomSequenceNumber(e.target.value)}
                    className="w-24 p-2 bg-white border border-blue-200 rounded-xl text-center font-mono font-black text-sm text-blue-900 outline-none focus:ring-2 focus:ring-blue-300"
                  />
                  <span className="text-xs font-mono font-bold text-slate-500">/{editingAta?.year || currentYear}</span>
                </div>
              </div>

              {/* Informações Básicas da Sessão */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Pauta / Assunto Principal *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Reunião de Alinhamento Disciplinar com Responsáveis Legais"
                    value={formData.pauta_assunto}
                    onChange={e => setFormData({ ...formData, pauta_assunto: e.target.value })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Categoria da Sessão *
                  </label>
                  <select
                    value={formData.category}
                    onChange={e => setFormData({ ...formData, category: e.target.value as any })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100 uppercase"
                  >
                    <option value="DISCIPLINAR">Alinhamento Disciplinar</option>
                    <option value="PEDAGOGICO">Acompanhamento Pedagógico</option>
                    <option value="PAIS_RESPONSAVEIS">Atendimento a Pais / Família</option>
                    <option value="CONSELHO_CLASSE">Conselho de Classe</option>
                    <option value="GESTAO_ALINHAMENTO">Alinhamento de Gestão</option>
                    <option value="ALINHAMENTO_SERVIDOR">Alinhamento com Servidor</option>
                    <option value="GERAL">Geral / Administrativa</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Data da Reunião *
                  </label>
                  <input
                    type="date"
                    required
                    value={formData.meeting_date}
                    onChange={e => setFormData({ ...formData, meeting_date: e.target.value })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Horário de Início *
                  </label>
                  <input
                    type="time"
                    required
                    value={formData.meeting_time_start}
                    onChange={e => setFormData({ ...formData, meeting_time_start: e.target.value })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Horário de Término *
                  </label>
                  <input
                    type="time"
                    required
                    value={formData.meeting_time_end}
                    onChange={e => setFormData({ ...formData, meeting_time_end: e.target.value })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Local de Realização *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Sala de Coordenação / Gabinete Cívico-Militar • EE Cívico-Militar André Maggi"
                    value={formData.location}
                    onChange={e => setFormData({ ...formData, location: e.target.value })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              </div>

              {/* GESTÃO DE PARTICIPANTES / PRESENTES (INTEGRADO COM SECRETARIA E RH) */}
              <div className="bg-slate-50 p-5 rounded-3xl border border-slate-200/80 space-y-4">
                <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 border-b border-slate-200/80 pb-3">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                      <Users size={16} className="text-blue-600" /> Participantes Presentes ({formData.participants.length})
                    </h4>
                    <p className="text-[10px] text-slate-400 font-medium">
                      Puxe diretamente da Secretaria (Aluno + Responsável interligados ou Servidores) ou adicione manualmente.
                    </p>
                  </div>

                  {/* Abas de Origem do Participante */}
                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-200/70 p-1 rounded-2xl">
                    <button
                      type="button"
                      onClick={() => setParticipantSourceTab('SECRETARIA_ALUNO')}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                        participantSourceTab === 'SECRETARIA_ALUNO'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Users size={13} /> Aluno + Responsável ({secretariatStudents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setParticipantSourceTab('SECRETARIA_SERVIDOR')}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                        participantSourceTab === 'SECRETARIA_SERVIDOR'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Landmark size={13} /> Servidores / RH ({staffList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setParticipantSourceTab('MANUAL')}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                        participantSourceTab === 'MANUAL'
                          ? 'bg-slate-800 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <UserPlus size={13} /> Manual / Externo
                    </button>
                  </div>
                </div>

                {/* ABA 1: SECRETARIA - ALUNO E RESPONSÁVEL INTERLIGADOS */}
                {participantSourceTab === 'SECRETARIA_ALUNO' && (
                  <div className="bg-white p-4 rounded-2xl border border-blue-100 space-y-3 shadow-2xs">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                      <div className="md:col-span-5 relative">
                        <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Filtrar aluno, responsável ou turma..."
                          value={studentSearchTerm}
                          onChange={e => {
                            const val = e.target.value;
                            setStudentSearchTerm(val);
                            const q = val.trim().toUpperCase();
                            if (q.length >= 3) {
                              const matches = secretariatStudents.filter(
                                s =>
                                  s.name.includes(q) ||
                                  (s.guardianName && s.guardianName.includes(q)) ||
                                  (s.registrationNumber && s.registrationNumber.includes(q))
                              );
                              if (matches.length === 1) {
                                handleSelectSecretariatStudent(matches[0].id);
                              }
                            }
                          }}
                          className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold uppercase text-slate-800 outline-none focus:bg-white focus:border-blue-400"
                        />
                      </div>
                      <div className="md:col-span-7">
                        <select
                          value={selectedStudentId}
                          onChange={e => handleSelectSecretariatStudent(e.target.value)}
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold uppercase text-slate-800 outline-none focus:bg-white focus:border-blue-400"
                        >
                          <option value="">
                            Selecione o Aluno da Secretaria ({filteredSecretariatStudents.length} exibidos)...
                          </option>
                          {filteredSecretariatStudents.map(st => (
                            <option key={st.id} value={st.id}>
                              {st.name} • [{st.className}] {st.guardianName ? `— Resp: ${st.guardianName}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {selectedSecretariatStudent ? (
                      <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-3.5 space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                          {/* Dados do Aluno */}
                          <div className="md:col-span-5 bg-white p-3 rounded-xl border border-blue-100">
                            <span className="text-[9px] font-black uppercase tracking-widest text-blue-600 block">
                              Estudante Selecionado (Secretaria)
                            </span>
                            <p className="text-xs font-black uppercase text-slate-900 truncate mt-0.5">
                              {selectedSecretariatStudent.name}
                            </p>
                            <p className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">
                              Turma: <span className="text-slate-800">{selectedSecretariatStudent.className}</span>
                              {selectedSecretariatStudent.registrationNumber ? ` • Matr.: ${selectedSecretariatStudent.registrationNumber}` : ''}
                            </p>
                          </div>

                          {/* Dados do Responsável Interligado */}
                          <div className="md:col-span-4">
                            <label className="text-[9px] font-black uppercase tracking-widest text-emerald-700 block mb-1">
                              Responsável Interligado (Secretaria)
                            </label>
                            <input
                              type="text"
                              placeholder="Nome do Pai / Mãe / Responsável..."
                              value={linkedGuardianInput}
                              onChange={e => setLinkedGuardianInput(e.target.value)}
                              className="w-full p-2.5 bg-white border border-emerald-200 rounded-xl text-xs font-bold uppercase text-slate-900 outline-none focus:ring-2 focus:ring-emerald-200"
                            />
                          </div>

                          {/* Grau de Parentesco / Vínculo */}
                          <div className="md:col-span-3">
                            <label className="text-[9px] font-black uppercase tracking-widest text-slate-500 block mb-1">
                              Vínculo Familiar
                            </label>
                            <select
                              value={linkedGuardianRelation}
                              onChange={e => setLinkedGuardianRelation(e.target.value)}
                              className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none"
                            >
                              <option value="Responsável Legal">Responsável Legal</option>
                              <option value="Mãe / Responsável">Mãe / Responsável</option>
                              <option value="Pai / Responsável">Pai / Responsável</option>
                              <option value="Avô(ó) / Responsável">Avô(ó) / Responsável</option>
                              <option value="Tio(a) / Responsável">Tio(a) / Responsável</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[10px] text-slate-500 font-medium">
                            {selectedSecretariatStudent.contactPhone
                              ? `📞 Contato cadastrado na Secretaria: ${selectedSecretariatStudent.contactPhone}`
                              : '💡 Se preencher ou alterar o responsável acima, o vínculo também será salvo na Secretaria.'}
                          </span>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleAddLinkedStudentAndGuardian('BOTH')}
                              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-[10px] uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-all"
                            >
                              <UserPlus size={14} /> + Aluno e Responsável (Juntos)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddLinkedStudentAndGuardian('STUDENT_ONLY')}
                              className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-[10px] uppercase tracking-wider flex items-center gap-1 transition-all"
                            >
                              + Só Aluno
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddLinkedStudentAndGuardian('GUARDIAN_ONLY')}
                              className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-black text-[10px] uppercase tracking-wider flex items-center gap-1 transition-all"
                            >
                              + Só Responsável
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400 font-medium text-center py-1">
                        Pesquise ou selecione um aluno acima para puxar automaticamente a Turma e o Responsável vinculado na Secretaria.
                      </p>
                    )}
                  </div>
                )}

                {/* ABA 2: SECRETARIA / RH - SERVIDORES DA ESCOLA */}
                {participantSourceTab === 'SECRETARIA_SERVIDOR' && (
                  <div className="bg-white p-4 rounded-2xl border border-indigo-100 space-y-3 shadow-2xs">
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                      <div className="md:col-span-5 relative">
                        <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Buscar servidor por nome ou cargo..."
                          value={staffSearchTerm}
                          onChange={e => setStaffSearchTerm(e.target.value)}
                          className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold uppercase text-slate-800 outline-none focus:bg-white focus:border-indigo-400"
                        />
                      </div>
                      <div className="md:col-span-7">
                        <select
                          value={selectedStaffToAdd}
                          onChange={e => handleAddStaffParticipant(e.target.value)}
                          className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold uppercase text-slate-800 outline-none focus:bg-white focus:border-indigo-400"
                        >
                          <option value="">
                            Clique para adicionar Servidor da Secretaria/RH ({filteredStaffList.length})...
                          </option>
                          {filteredStaffList.map(s => (
                            <option key={s.id || s.name} value={s.name}>
                              {s.name} — ({s.role})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {filteredStaffList.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                          Clique rápido para incluir servidor na Ata:
                        </span>
                        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                          {filteredStaffList.slice(0, 24).map(s => {
                            const isAdded = formData.participants.some(
                              p => p.name.toUpperCase() === s.name.toUpperCase()
                            );
                            return (
                              <button
                                key={s.id || s.name}
                                type="button"
                                onClick={() => handleAddStaffParticipant(s.name)}
                                disabled={isAdded}
                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition-all flex items-center gap-1 border ${
                                  isAdded
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 cursor-default'
                                    : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border-slate-200 hover:border-indigo-200'
                                }`}
                              >
                                {isAdded ? <Check size={11} /> : <Plus size={11} />}
                                <span>{s.name}</span>
                                <span className="text-[9px] opacity-70">({s.role})</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ABA 3: INCLUSÃO MANUAL / PARTICIPANTE EXTERNO */}
                {participantSourceTab === 'MANUAL' && (
                  <div className="flex flex-col sm:flex-row gap-2 bg-white p-3.5 rounded-2xl border border-slate-200">
                    <input
                      type="text"
                      placeholder="Nome completo do participante (ex: Maria da Silva / Conselho Tutelar)"
                      value={newParticipantName}
                      onChange={e => setNewParticipantName(e.target.value)}
                      className="flex-1 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold uppercase text-slate-900 outline-none focus:bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Cargo / Relação (ex: Mãe / Pai / Prof. Matemática / Aluno)"
                      value={newParticipantRole}
                      onChange={e => setNewParticipantRole(e.target.value)}
                      className="w-full sm:w-56 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddParticipant}
                      className="px-4 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1 shrink-0"
                    >
                      <UserPlus size={16} /> Adicionar
                    </button>
                  </div>
                )}

                {/* Participants Chips */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pt-1">
                  {formData.participants.map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2.5 bg-white border border-slate-200 rounded-xl shadow-xs">
                      <div className="truncate pr-2">
                        <p className="text-xs font-black uppercase text-slate-800 truncate">{p.name}</p>
                        <p className="text-[9px] font-bold uppercase text-blue-600 truncate">{p.role}</p>
                      </div>
                      {formData.participants.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveParticipant(idx)}
                          className="text-slate-300 hover:text-red-500 p-1 transition-colors shrink-0"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Texto Corrido Unificado da Ata */}
              <div>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block">
                    Texto Corrido da Ata (Objetivos, Registro dos Fatos, Deliberações e Encaminhamentos) *
                  </label>
                  <div className="flex items-center gap-3">
                    <select
                      value={aiTone}
                      onChange={e => setAiTone(e.target.value as any)}
                      className="bg-slate-100 border border-slate-200 rounded-lg px-2 py-1 text-[9px] font-black uppercase text-slate-600 outline-none cursor-pointer"
                    >
                      <option value="PADRAO">Tom: Padrão Oficial</option>
                      <option value="DISCIPLINAR">Tom: Cívico-Disciplinar</option>
                      <option value="PEDAGOGICO">Tom: Pedagógico</option>
                      <option value="CONCILIADOR">Tom: Conciliador / Mediação</option>
                      <option value="DELIBERATIVO">Tom: Deliberativo</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleGenerateAI}
                      disabled={isGeneratingAI}
                      className="px-3 py-1 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-[9px] font-black text-blue-700 uppercase flex items-center gap-1 transition-colors disabled:opacity-50"
                    >
                      <Wand2 size={12} /> {isGeneratingAI ? 'Redigindo com IA...' : 'Redigir / Refinar com IA'}
                    </button>
                  </div>
                </div>
                <textarea
                  required
                  rows={18}
                  value={formData.content_deliberations}
                  onChange={e => setFormData({ ...formData, content_deliberations: e.target.value, objectives: '', forwarding_actions: '' })}
                  placeholder="Escreva em texto corrido (ou digite os tópicos/rascunho e clique em 'Redigir / Refinar com IA') incluindo os objetivos da reunião, os fatos tratados, manifestações dos presentes, deliberações e encaminhamentos..."
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100 leading-relaxed"
                ></textarea>
              </div>

              {/* Responsável pela Lavratura */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Quem Presidiu / Lavrou a Ata *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.signatory_name}
                    onChange={e => {
                      const newName = e.target.value;
                      const autoRole = resolveOfficialStaffRole(newName, '');
                      setFormData(prev => ({
                        ...prev,
                        signatory_name: newName,
                        signatory_role: autoRole && autoRole !== 'Servidor(a) Público(a)' ? autoRole : prev.signatory_role
                      }));
                    }}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest block mb-1">
                    Cargo / Função do Responsável *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.signatory_role}
                    onChange={e => setFormData({ ...formData, signatory_role: e.target.value })}
                    className="w-full p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              </div>

              {/* Actions */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-6 py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs uppercase tracking-widest rounded-2xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className={`px-8 py-3.5 text-white font-black text-xs uppercase tracking-widest rounded-2xl transition-all shadow-xl disabled:opacity-50 ${
                    editingAta
                      ? 'bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 shadow-amber-600/20'
                      : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-blue-600/20'
                  }`}
                >
                  {isSaving ? 'Salvando...' : editingAta ? 'Salvar Alterações da Ata' : 'Efetivar e Registrar Ata'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* MODAL DE VISUALIZAÇÃO DETALHADA DA ATA */}
      {viewingAta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-[2.5rem] border border-slate-100 shadow-2xl w-full max-w-3xl overflow-hidden animate-in zoom-in-95 duration-200 my-8">
            <div className="p-6 md:p-8 bg-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
                  <FileSpreadsheet size={24} />
                </div>
                <div>
                  <span className="text-[9px] font-black text-blue-300 uppercase tracking-widest">Documento Arquivado</span>
                  <h3 className="text-base font-black uppercase tracking-tight font-mono">
                    ATA Nº {viewingAta.formatted_number}
                  </h3>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleOpenEditAta(viewingAta)}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors shadow-md"
                >
                  <Edit3 size={14} /> Editar Ata
                </button>
                <button 
                  onClick={() => {
                    handlePrintAta(viewingAta);
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-colors shadow-md"
                >
                  <Printer size={14} /> Imprimir A4
                </button>
                <button 
                  onClick={() => setViewingAta(null)}
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="p-6 md:p-8 space-y-6 max-h-[75vh] overflow-y-auto custom-scrollbar text-slate-800">
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Data</span>
                  <span className="font-bold">{new Date(viewingAta.meeting_date + 'T00:00:00').toLocaleDateString('pt-BR')}</span>
                </div>
                <div>
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Horário</span>
                  <span className="font-bold">{viewingAta.meeting_time_start} às {viewingAta.meeting_time_end}</span>
                </div>
                <div>
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Categoria</span>
                  <span className="font-bold uppercase">{CATEGORY_LABELS[viewingAta.category]?.label || viewingAta.category}</span>
                </div>
                <div>
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Módulo</span>
                  <span className="font-bold uppercase">{MODULE_LABELS[viewingAta.module_source]?.label || viewingAta.module_source}</span>
                </div>
              </div>

              <div>
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Pauta / Assunto</h4>
                <p className="text-sm font-black uppercase text-slate-900 bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                  {viewingAta.pauta_assunto}
                </p>
              </div>

              <div>
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Participantes Presentes</h4>
                <div className="flex flex-wrap gap-2">
                  {viewingAta.participants?.map((p, i) => (
                    <span key={i} className="px-3 py-1.5 bg-blue-50 text-blue-800 border border-blue-100 rounded-xl text-xs font-bold uppercase">
                      {p.name} <span className="text-[9px] font-medium text-blue-600">({p.role})</span>
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Texto Integral da Ata</h4>
                <div className="text-xs font-medium text-slate-800 bg-slate-50 p-4 rounded-2xl border border-slate-100 leading-relaxed whitespace-pre-wrap">
                  {[viewingAta.objectives, viewingAta.content_deliberations, viewingAta.forwarding_actions]
                    .map(s => (s || '').trim())
                    .filter(Boolean)
                    .join('\n\n')}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-4 flex justify-between items-center text-xs">
                <div>
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block">Lavrado por</span>
                  <span className="font-bold uppercase text-slate-900">{viewingAta.signatory_name}</span>
                  <span className="text-slate-500 block text-[10px] uppercase">{viewingAta.signatory_role}</span>
                </div>
                <button
                  onClick={() => setViewingAta(null)}
                  className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black text-xs uppercase tracking-wider rounded-xl transition-colors"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ÁREA DE IMPRESSÃO OFICIAL DA ATA (PDF / A4 COM TIMBRES ESTADUAIS) */}
      {printingAta && (
        <div className="print-ata-area">
          <div className="pdf-page p-6 sm:p-8 flex flex-col justify-between" style={{ fontFamily: 'Times New Roman, Georgia, serif', color: '#000000' }}>
            
            <div className="flex-1 flex flex-col justify-start">
              {/* Cabeçalho Oficial com Brasão MT à Esquerda e Logo Cívico-Militar à Direita */}
              <div className="flex items-center justify-between border-b-2 border-black pb-3 mb-4">
                <img 
                  src="/brasao_mt.png" 
                  alt="Brasão do Estado de Mato Grosso" 
                  className="h-24 w-auto object-contain shrink-0 max-h-[90px]" 
                  onError={(e) => (e.currentTarget.src = '/SEDUC 2.jpg')} 
                />
                <div className="text-center flex-1 mx-2 space-y-0.5" style={{ fontFamily: 'Arial, sans-serif' }}>
                  <h1 className="text-[11px] font-bold uppercase text-black leading-tight">Governo do Estado de Mato Grosso</h1>
                  <h2 className="text-[10px] font-bold uppercase text-black leading-tight">Secretaria de Estado de Educação</h2>
                  <h3 className="text-[10px] font-bold uppercase text-black leading-tight">Secretaria Adjunta de Gestão Regional</h3>
                  <h4 className="text-[9px] font-bold uppercase text-black leading-tight">Superintendência de Gestão das Diretorias Regionais</h4>
                  <h5 className="text-[9px] font-bold uppercase text-black leading-tight">Diretoria Regional de Educação de Sinop</h5>
                  <h6 className="text-[11px] font-black uppercase text-black leading-tight pt-0.5">Escola Estadual Cívico-Militar André Antônio Maggi</h6>
                </div>
                <img 
                  src="/logo-escola-oficial.png" 
                  alt="Escola Cívico-Militar" 
                  className="h-28 w-auto object-contain shrink-0 max-h-[110px]" 
                  onError={(e) => (e.currentTarget.src = '/logo-escola.png')} 
                />
              </div>

              {/* Título Oficial Centralizado */}
              <div className="text-center mb-4">
                <p className="text-sm font-bold uppercase font-mono text-black tracking-wider">
                  ATA DE REUNIÃO Nº {printingAta.formatted_number}
                </p>
                <p className="text-xs font-bold uppercase text-black mt-0.5" style={{ fontFamily: 'Arial, sans-serif' }}>
                  {CATEGORY_LABELS[printingAta.category]?.label || 'REGISTRO DE DELIBERAÇÃO ESCOLAR'}
                </p>
              </div>

              {/* Preâmbulo Formal em Extenso + Participantes + Corpo Corrido da Ata */}
              {(() => {
                const dateObj = new Date(printingAta.meeting_date + 'T00:00:00');
                const day = dateObj.getDate();
                const dayStr = numberToWordsPtBr(day);
                const month = dateObj.toLocaleDateString('pt-BR', { month: 'long' });
                const year = dateObj.getFullYear();
                const participantsStr =
                  printingAta.participants?.map(p => `${p.name} (${p.role})`).join('; ') ||
                  'participantes registrados abaixo';
                const fullBodyText = [
                  printingAta.objectives,
                  printingAta.content_deliberations,
                  printingAta.forwarding_actions
                ]
                  .map(s => (s || '').trim())
                  .filter(Boolean)
                  .join('\n\n');

                return (
                  <div className="mb-3 text-[13px] leading-relaxed text-justify text-black font-normal space-y-2.5">
                    <p style={{ textIndent: '1.5rem' }}>
                      Aos {dayStr} ({day}) dias do mês de {month} do ano de dois mil e vinte e seis ({year}), às {printingAta.meeting_time_start} horas, reuniram-se nas dependências da {printingAta.location}, sob a condução de {printingAta.signatory_name} ({resolveOfficialStaffRole(printingAta.signatory_name, printingAta.signatory_role)}), estando presentes: {participantsStr}; a fim de tratar da seguinte pauta: <strong>{printingAta.pauta_assunto}</strong>.
                    </p>
                    {fullBodyText
                      .split(/\n{2,}/)
                      .map(p => p.trim())
                      .filter(Boolean)
                      .map((paragraph, idx) => (
                        <p key={idx} style={{ textIndent: '1.5rem' }} className="whitespace-pre-line">
                          {paragraph}
                        </p>
                      ))}
                  </div>
                );
              })()}

              {/* Fecho Formal da Ata */}
              <div className="mb-4 text-[13px] leading-relaxed text-justify text-black font-normal" style={{ textIndent: '1.5rem' }}>
                Nada mais havendo a tratar, a sessão foi dada por encerrada às {printingAta.meeting_time_end} horas. Eu, <strong>{printingAta.signatory_name}</strong> ({resolveOfficialStaffRole(printingAta.signatory_name, printingAta.signatory_role)}), lavrei a presente ata que, após lida e achada conforme por todos os presentes, vai por estes devidamente assinada.
              </div>

              {/* Bloco de Assinaturas Estruturado */}
              <div className="mt-4 pt-2 border-t border-black/30">
                <p className="text-[10px] font-bold uppercase text-center mb-4 tracking-wider" style={{ fontFamily: 'Arial, sans-serif' }}>
                  ASSINATURAS DOS PARTICIPANTES PRESENTES
                </p>

                <div className="grid grid-cols-2 gap-x-8 gap-y-6 text-center text-black" style={{ fontFamily: 'Arial, sans-serif' }}>
                  {/* Responsável Principal */}
                  <div className="border-t border-black pt-1">
                    <p className="font-bold uppercase text-[11px]">{printingAta.signatory_name}</p>
                    <p className="text-[9px] uppercase font-medium">{resolveOfficialStaffRole(printingAta.signatory_name, printingAta.signatory_role)}</p>
                    <p className="text-[8px] uppercase text-black/70">EE Cívico-Militar André Antônio Maggi</p>
                  </div>

                  {/* Demais Participantes */}
                  {printingAta.participants
                    ?.filter(p => p.name.toUpperCase() !== printingAta.signatory_name.toUpperCase())
                    .map((p, idx) => (
                      <div key={idx} className="border-t border-black pt-1">
                        <p className="font-bold uppercase text-[11px] truncate">{p.name}</p>
                        <p className="text-[9px] uppercase font-medium truncate">{resolveOfficialStaffRole(p.name, p.role)}</p>
                        <p className="text-[8px] uppercase text-black/70">Participante Presente</p>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            {/* Rodapé Oficial SEDUC-MT / EE Cívico-Militar */}
            <div className="print-footer-address mt-auto pt-3 border-t border-black/40 grid grid-cols-2 gap-4 text-[8.5px] leading-tight text-black" style={{ color: '#000000', fontFamily: 'Arial, sans-serif' }}>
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
        </div>
      )}

      {/* Estilos CSS de Impressão Oficial */}
      <style dangerouslySetInnerHTML={{
        __html: `
        @media screen {
          .print-ata-area { display: none !important; }
        }
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm 12mm 10mm 12mm !important;
          }
          html, body {
            height: 100% !important;
            width: 100% !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }
          body * { visibility: hidden !important; }
          .print-ata-area, .print-ata-area * { visibility: visible !important; }
          .print-ata-area { 
            position: absolute !important; 
            left: 0 !important; 
            top: 0 !important; 
            width: 100% !important; 
            display: block !important;
            background: white !important;
            color: black !important;
            box-sizing: border-box !important;
            padding: 0 0 22mm 0 !important;
            margin: 0 !important;
          }
          .pdf-page { 
            display: block !important;
            width: 100% !important;
            box-sizing: border-box !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .print-footer-address {
            position: fixed !important;
            bottom: 0 !important;
            left: 0 !important;
            right: 0 !important;
            width: 100% !important;
            background: white !important;
            padding-top: 6px !important;
            border-top: 1px solid rgba(0, 0, 0, 0.4) !important;
            z-index: 9999 !important;
          }
        }
      `}} />

    </div>
  );
};

export default OfficialAtasManager;
