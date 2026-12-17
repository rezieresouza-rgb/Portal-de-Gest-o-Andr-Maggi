
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Wallet,
  ArrowLeft,
  FileText,
  Calculator,
  PieChart,
  Plus,
  ArrowRightLeft,
  Building,
  GraduationCap,
  Apple,
  Coins,
  ChevronRight,
  AlertCircle,
  X,
  Target,
  Flag,
  Sprout,
  Scale,
  Zap,
  Package,
  ScanLine,
  Loader2,
  FileUp,
  Sparkles,
  Hash,
  Calendar,
  Banknote,
  FileCheck,
  Tag,
  Search,
  Download,
  Filter,
  ShieldCheck,
  Percent,
  ReceiptText,
  UserCheck,
  Maximize2,
  Database,
  Trash2,
  FileSearch,
  Printer,
  List,
  Table,
  Pencil,
  ShieldAlert,
  CheckCircle2,
  HelpCircle,
  Activity,
  TrendingUp,
  TrendingDown,
  Layers,
  Folder,
  FolderCheck
} from 'lucide-react';
import { extractInvoiceInfo } from '../geminiService';
import { supabase } from '../supabaseClient';
import { useToast } from '../components/Toast';
import { User } from '../types';
import BudgetModule from './BudgetModule';
import PAFPlanManager, { PAF_OFFICIAL_CLASSES_2026, PAFMaterialClass } from '../components/PAFPlanManager';
import AccountsPayableManager, { PayableItem, PayableBatch, computeCommittedSummary } from '../components/AccountsPayableManager';

// TETO HOMOLOGADO OFICIAL PAF / RECURSO ÚNICO 2026 (SEDUC/MT)
export const RU_OFFICIAL_BUDGET_2026 = {
  total: 510236.42,
  custeio: 466909.01,
  capital: 43327.41,
};

export interface ClassificationResult {
  group: 'CUSTEIO' | 'CAPITAL';
  confidence: number;
  title: string;
  categorySuggestion: string;
  legalBasis: string;
  accountingRules: string[];
  alerts: string[];
}

export function classifyPurchaseItem(description: string, value?: number): ClassificationResult {
  const desc = (description || '').toLowerCase().trim();
  
  const capitalKeywords = [
    'ar condicionado', 'ar-condicionado', 'split', 'inverter', 'condicionador de ar',
    'computador', 'computadores', 'notebook', 'desktop', 'pc ', 'laptop', 'tablet',
    'impressora', 'multifuncional', 'projetor', 'data show', 'datashow',
    'televisao', 'televisão', 'smart tv', 'tv ', 'monitor',
    'mesa', 'mesas', 'cadeira', 'cadeiras', 'carteira', 'carteiras', 'longarina',
    'armario', 'armário', 'armarios', 'gaveteiro', 'estante', 'arquivo de aco',
    'bebedouro', 'geladeira', 'refrigerador', 'freezer', 'fogao', 'fogão industrial',
    'microondas', 'micro-ondas', 'forno', 'liquidificador industrial', 'batedeira industrial',
    'ventilador', 'ventiladores', 'climatizador',
    'caixa de som', 'amplificador', 'microfone sem fio', 'mesa de som',
    'quadro branco', 'lousa digital', 'tela de projecao',
    'nobreak', 'servidor', 'switch gerenciado', 'rack',
    'camera de seguranca', 'câmera', 'dvr', 'sistema de cftv',
    'bomba dagua', 'bomba d\'agua', 'bomba dágua', 'bomba hidraulica',
    'cortador de grama', 'rocadeira', 'lavadora de alta pressao', 'aspirador industrial',
    'escada de aluminio'
  ];

  const custeioKeywords = [
    'manutencao', 'manutenção', 'conserto', 'reparo', 'revisão', 'revisao',
    'recarga', 'instalacao', 'instalação', 'higienizacao', 'higienização',
    'troca de peca', 'peca de reposicao', 'peça', 'gas r410', 'gas r22', 'gas de cozinha',
    'papel a4', 'resma', 'toner', 'cartucho', 'tinta',
    'limpeza', 'detergente', 'desinfetante', 'sabao', 'vassoura', 'saco de lixo',
    'lampada', 'fio', 'disjuntor', 'tomada', 'torneira', 'cano', 'conexao',
    'pedreiro', 'eletricista', 'pintor', 'chaveiro', 'diaria', 'frete',
    'reforma', 'pintura', 'verniz', 'cimento', 'tijolo', 'areia',
    'alimentacao', 'lanche', 'dedetizacao', 'extintor',
    'passagem', 'passagens', 'passagem intermunicipal', 'passagens intermunicipais', 'transporte intermunicipal', 'viagem'
  ];

  const hasCusteioModifier = custeioKeywords.some(w => desc.includes(w));
  const hasCapitalMatch = capitalKeywords.some(w => desc.includes(w));

  if (hasCusteioModifier) {
    let pafCat = 'Material de Expediente e Secretaria';
    if (desc.includes('ar') || desc.includes('climatiz') || desc.includes('pint') || desc.includes('jardin') || desc.includes('pedreir') || desc.includes('eletric') || desc.includes('dedetiz')) {
      pafCat = 'Serviços de Manutenção, Climatização, Pintura e Jardinagem';
    } else if (desc.includes('limp') || desc.includes('deterg') || desc.includes('sabao') || desc.includes('higien')) {
      pafCat = 'Itens de Limpeza e Higiene';
    } else if (desc.includes('ciment') || desc.includes('areia') || desc.includes('tijol') || desc.includes('cano') || desc.includes('torneir') || desc.includes('lampad') || desc.includes('fio') || desc.includes('disjuntor')) {
      pafCat = 'Material para Manutenção de Bens Imóveis (Predial)';
    } else if (desc.includes('compressor') || desc.includes('peca') || desc.includes('peça') || desc.includes('gas r410')) {
      pafCat = 'Peças de Reposição e Manutenção de Equipamentos';
    } else if (desc.includes('gas de cozinha') || desc.includes('gás de cozinha') || desc.includes('panela') || desc.includes('copo') || desc.includes('prato')) {
      pafCat = 'Itens e Utensílios de Cozinha (Consumo)';
    } else if (desc.includes('cortina') || desc.includes('mural') || desc.includes('sob medida')) {
      pafCat = 'Serviços de Confecção e Instalações sob Medida';
    } else if (desc.includes('internet') || desc.includes('tarifa') || desc.includes('telefone') || desc.includes('cartorio')) {
      pafCat = 'Pagamento de Tarifas, Telefone, Internet e Tributos';
    } else if (desc.includes('uniforme') || desc.includes('avental')) {
      pafCat = 'Confecção de Uniformes';
    } else if (desc.includes('epi') || desc.includes('bota') || desc.includes('touca') || desc.includes('luva') || desc.includes('mascara')) {
      pafCat = 'EPIs (Equipamento de Proteção Individual)';
    } else if (desc.includes('passag') || desc.includes('transporte intermunicipal') || desc.includes('viagem')) {
      pafCat = 'Compra de passagens intermunicipais (autorizada pela DRE, em casos excepcionais)';
    } else if (desc.includes('bola') || desc.includes('esporte') || desc.includes('colete') || desc.includes('cone')) {
      pafCat = 'Itens e Materiais Esportivos';
    } else if (desc.includes('eva') || desc.includes('tinta guache') || desc.includes('cartolina') || desc.includes('lapis')) {
      pafCat = 'Material Pedagógico e Didático';
    } else if (desc.includes('toner') || desc.includes('papel') || desc.includes('pasta') || desc.includes('resma')) {
      pafCat = 'Material de Expediente e Secretaria';
    }

    return {
      group: 'CUSTEIO',
      confidence: 0.95,
      title: 'Material de Consumo / Serviço de Manutenção',
      categorySuggestion: pafCat,
      legalBasis: 'Portaria STN nº 448/2002 e Lei Federal nº 4.320/1964, Art. 12 (Despesas Correntes).',
      accountingRules: [
        'Despesa prevista no Plano de Aplicação Financeira (PAF - SYDLE 089416/2026).',
        'NÃO gera incorporação patrimonial (não recebe plaqueta de tombamento).',
        'Exige Termo de Atesto de Recebimento do Serviço/Material assinado pelo fiscal/diretor.',
        'Nota Fiscal deve detalhar os serviços executados ou insumos entregues.'
      ],
      alerts: []
    };
  }

  if (hasCapitalMatch) {
    let pafCat = 'Mobiliários em Geral e Ativo Permanente (CAPITAL)';
    if (desc.includes('computador') || desc.includes('notebook') || desc.includes('nobreak') || desc.includes('roteador') || desc.includes('scanner') || desc.includes('projetor')) {
      pafCat = 'Equipamentos de TI e Processamento de Dados (CAPITAL)';
    } else if (desc.includes('fogao') || desc.includes('fogão') || desc.includes('freezer') || desc.includes('geladeira') || desc.includes('liquidificador') || desc.includes('micro-ondas') || desc.includes('exaustor') || desc.includes('aspirador')) {
      pafCat = 'Equipamentos de Cozinha e Eletrodomésticos (CAPITAL)';
    } else if (desc.includes('armario') || desc.includes('armário') || desc.includes('cadeira') || desc.includes('carteira') || desc.includes('mesa') || desc.includes('estante') || desc.includes('quadro branco')) {
      pafCat = 'Mobiliários em Geral e Ativo Permanente (CAPITAL)';
    }

    return {
      group: 'CAPITAL',
      confidence: 0.95,
      title: 'Material Permanente / Equipamento (Ativo Imobilizado)',
      categorySuggestion: pafCat,
      legalBasis: 'Portaria STN nº 448/2002 c/c Lei nº 4.320/1964, Art. 12, § 4º (Investimentos/Material Permanente).',
      accountingRules: [
        'Bem com vida útil estimada superior a 2 (dois) anos que não perde a identidade física com o uso.',
        'OBRIGATÓRIO: Realizar o tombamento patrimonial (colocar plaqueta/código de patrimônio no bem).',
        'Cadastrar no Livro/Relatório de Bens Permanentes da Escola e no SIGED/SEDUC.',
        'A Nota Fiscal deve conter marca, modelo, número de série e especificação técnica.'
      ],
      alerts: [
        'Atenção ao limite máximo anual de Capital do Recurso Único (R$ 43.327,41). Não use Custeio para pagar este item!'
      ]
    };
  }

  return {
    group: 'CUSTEIO',
    confidence: 0.70,
    title: 'Provável Custeio (Material de Consumo / Operacional)',
    categorySuggestion: 'Material de Expediente e Secretaria',
    legalBasis: 'Regra Geral de Execução Orçamentária Escolar (SEDUC/MT).',
    accountingRules: [
      'Se o item tiver durabilidade inferior a 2 anos ou for consumido com o uso, deve ser registrado como CUSTEIO.',
      'Se for um equipamento durável que permanecerá na escola por anos, altere para CAPITAL e providencie o tombamento.'
    ],
    alerts: []
  };
}

const DEFAULT_FUNDS = [
  { name: 'ru', full_name: 'Recurso Único (ESTADUAL)', budget_year: new Date().getFullYear().toString() },
  { name: 'merenda', full_name: 'Alimentação Escolar (FEDERAL/ESTADUAL)', budget_year: new Date().getFullYear().toString() },
  { name: 'pdde_basico', full_name: 'PDDE Básico (FEDERAL)', budget_year: new Date().getFullYear().toString() },
  { name: 'pdde_qualidade', full_name: 'PDDE Qualidade (FEDERAL)', budget_year: new Date().getFullYear().toString() },
];

type SubModuleType = 'dashboard' | 'ru' | 'paf_plan' | 'merenda' | 'pdde_basico' | 'pdde_qualidade' | 'reports' | 'budget' | 'payables' | 'transaction_reports' | 'ecf';

interface ECFReportData {
  referenceYear: string;
  previousYear: string;
  dueDate: string;
  issueDate: string;
  schoolName: string;
  cityState: string;
  contribAssociados: number;
  receitaVendaBens: number;
  rendimentosAplicacoes: number;
  doacoesSubvencoes: number;
  outrosRecursos: number;
  ordenadosEncargos: number;
  irRetidoAplicacoes: number;
  impostosTaxas: number;
  despesasManutencao: number;
  outrasDespesas: number;
  saldoAnterior: number;
  saldoAtual: number;
}

interface Transaction {
  id: string;
  date: string;
  invoiceDate?: string;
  description: string;
  invoiceNumber?: string;
  receiptNumber?: string;
  type: 'ENTRY' | 'EXPENSE';
  group: 'CUSTEIO' | 'CAPITAL' | 'OUTROS';
  value: number;
  netValue?: number;
  taxValue?: number;
  category: string;
  integratedAction?: string;
  fundingSource?: 'ESTADUAL' | 'FEDERAL';
  isFamilyAgriculture?: boolean;
  isIndividualProducer?: boolean;
  receiptUrl?: string;
  time?: string;
}

interface FundData {
  id: SubModuleType;
  dbId?: string;
  name: string;
  fullName: string;
  allocated: number;
  transactions: Transaction[];
  color: string;
  icon: any;
}

const FinanceModule: React.FC<{ onExit: () => void; user: User }> = ({ onExit, user }) => {
  const { addToast } = useToast();
  /*
   * MÓDULO FINANCEIRO - MIGRAÇÃO SUPABASE
   */
  const [activeTab, setActiveTab] = useState<SubModuleType>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [funds, setFunds] = useState<Record<string, FundData>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [tempFile, setTempFile] = useState<File | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [activeContracts, setActiveContracts] = useState<any[]>([]);

  // [NOVO] Estados para Contas a Pagar & Compras Fiado
  const [payableItems, setPayableItems] = useState<PayableItem[]>([]);
  const [payableBatches, setPayableBatches] = useState<PayableBatch[]>([]);
  const [payablesTablesMissing, setPayablesTablesMissing] = useState(false);

  // [NOVO] Estados para Simulador & Classificador Custeio vs Capital
  const [isSimulatorOpen, setIsSimulatorOpen] = useState(false);
  const [simItemName, setSimItemName] = useState('');
  const [simValue, setSimValue] = useState('');

  // [NOVO] Estados para Filtros
  const [filters, setFilters] = useState({
    search: '',
    invoice: '',
    value: '',
    date: '',
    type: 'ALL',
    fundingSource: 'ALL',
    group: 'ALL',
    category: 'ALL'
  });
  const [showCategorySummaryPanel, setShowCategorySummaryPanel] = useState(false);

  const [reportFilters, setReportFilters] = useState({
    fund: 'all',
    fundingSource: 'ALL',
    type: 'ALL',
    group: 'ALL',
    month: 'ALL',
    startDate: '',
    endDate: ''
  });

  const [reportViewMode, setReportViewMode] = useState<'list' | 'table'>('list');

  // [NOVO] Estado para Relatório ECF (Recursos e Despesas)
  const DEFAULT_ECF_DATA: ECFReportData = {
    referenceYear: '2025',
    previousYear: '2024',
    dueDate: '31/07/2026',
    issueDate: '06/05/2026',
    schoolName: 'Escola Estadual André Maggi',
    cityState: 'Colíder/MT',
    contribAssociados: 0,
    receitaVendaBens: 0,
    rendimentosAplicacoes: 0,
    doacoesSubvencoes: 0,
    outrosRecursos: 0,
    ordenadosEncargos: 0,
    irRetidoAplicacoes: 0,
    impostosTaxas: 0,
    despesasManutencao: 0,
    outrasDespesas: 0,
    saldoAnterior: 0,
    saldoAtual: 0,
  };

  const [ecfData, setEcfData] = useState<ECFReportData>(() => {
    const saved = localStorage.getItem('ecf_report_data');
    if (saved) {
      try {
        return { ...DEFAULT_ECF_DATA, ...JSON.parse(saved) };
      } catch (e) {
        console.error("Erro ao carregar dados ECF do localStorage:", e);
      }
    }
    return DEFAULT_ECF_DATA;
  });

  const [ecfTab, setEcfTab] = useState<'form' | 'preview'>('form');

  useEffect(() => {
    localStorage.setItem('ecf_report_data', JSON.stringify(ecfData));
  }, [ecfData]);

  const handleEcfChange = (field: keyof ECFReportData, value: any) => {
    setEcfData(prev => ({ ...prev, [field]: value }));
  };

  const totalEcfOrigem = useMemo(() => {
    return (
      Number(ecfData.contribAssociados || 0) +
      Number(ecfData.receitaVendaBens || 0) +
      Number(ecfData.rendimentosAplicacoes || 0) +
      Number(ecfData.doacoesSubvencoes || 0) +
      Number(ecfData.outrosRecursos || 0)
    );
  }, [ecfData]);

  const totalEcfAplicacao = useMemo(() => {
    return (
      Number(ecfData.ordenadosEncargos || 0) +
      Number(ecfData.irRetidoAplicacoes || 0) +
      Number(ecfData.impostosTaxas || 0) +
      Number(ecfData.despesasManutencao || 0) +
      Number(ecfData.outrasDespesas || 0)
    );
  }, [ecfData]);

  const handleAutoFillECF = () => {
    let allTx: Transaction[] = [];
    (Object.values(funds) as FundData[]).forEach(f => {
      if (f.transactions) {
        allTx = allTx.concat(f.transactions);
      }
    });

    let rendimentos = 0;
    let doacoes = 0;
    let contrib = 0;
    let vendas = 0;
    let outrosEntrada = 0;

    let ordenados = 0;
    let irRetido = 0;
    let impostos = 0;
    let manutencao = 0;
    let outrasSaidas = 0;

    allTx.forEach(tx => {
      const val = Number(tx.value) || 0;
      const desc = (tx.description || '').toLowerCase();
      const cat = (tx.category || '').toLowerCase();

      if (tx.type === 'ENTRY') {
        if (cat.includes('rendimento') || cat.includes('aplicação') || desc.includes('rendimento')) {
          rendimentos += val;
        } else if (cat.includes('contribui') || desc.includes('associado')) {
          contrib += val;
        } else if (cat.includes('venda') || desc.includes('prestação')) {
          vendas += val;
        } else if (cat.includes('doaç') || cat.includes('subven') || cat.includes('pnae') || cat.includes('pdde') || cat.includes('ru') || cat.includes('recurso')) {
          doacoes += val;
        } else {
          outrosEntrada += val;
        }
      } else {
        if (cat.includes('salário') || cat.includes('ordenado') || cat.includes('encargo') || cat.includes('pessoal') || desc.includes('folha')) {
          ordenados += val;
        } else if (cat.includes('ir') || cat.includes('retido') || desc.includes('irrf')) {
          irRetido += val;
        } else if (cat.includes('imposto') || cat.includes('taxa') || cat.includes('tributo')) {
          impostos += val;
        } else if (cat.includes('manuten') || cat.includes('predial') || cat.includes('reforma') || cat.includes('infra') || desc.includes('obra')) {
          manutencao += val;
        } else {
          outrasSaidas += val;
        }
      }
    });

    let totalAllocated = 0;
    (Object.values(funds) as FundData[]).forEach(f => { totalAllocated += Number(f.allocated) || 0; });
    const saldoCalculado = totalAllocated + (rendimentos + doacoes + contrib + vendas + outrosEntrada) - (ordenados + irRetido + impostos + manutencao + outrasSaidas);

    setEcfData(prev => ({
      ...prev,
      rendimentosAplicacoes: rendimentos,
      doacoesSubvencoes: doacoes,
      contribAssociados: contrib,
      receitaVendaBens: vendas,
      outrosRecursos: outrosEntrada,
      ordenadosEncargos: ordenados,
      irRetidoAplicacoes: irRetido,
      impostosTaxas: impostos,
      despesasManutencao: manutencao,
      outrasDespesas: outrasSaidas,
      saldoAnterior: totalAllocated > 0 ? totalAllocated : prev.saldoAnterior,
      saldoAtual: saldoCalculado > 0 ? saldoCalculado : prev.saldoAtual,
    }));

    addToast('Dados do ECF auto-preenchidos a partir das transações!', 'success');
  };

  // UI Helper for Date Pickers (YYYY-MM-DD)
  const getLocalDateString = () => {
    const d = new Date();
    const tzOffset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
  };

  // DB Helper to avoid Timezone Shifts (noon-offset)
  const toISODateString = (dateInput?: string | Date) => {
    let dateStr = '';
    if (!dateInput) {
      dateStr = getLocalDateString();
    } else if (typeof dateInput === 'string') {
      dateStr = dateInput.split('T')[0];
    } else {
      const d = dateInput as Date;
      const tzOffset = d.getTimezoneOffset() * 60000;
      dateStr = new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
    }
    return `${dateStr}T12:00:00.000Z`;
  };

  const getLocalTimeString = () => {
    const d = new Date();
    return d.toTimeString().split(' ')[0]; // HH:mm:ss
  };

  const [newTx, setNewTx] = useState({
    description: '',
    invoiceNumber: '',
    receiptNumber: '',
    invoiceDate: '',
    value: '',
    type: 'EXPENSE' as 'ENTRY' | 'EXPENSE',
    group: 'CUSTEIO' as 'CUSTEIO' | 'CAPITAL',
    category: '',
    integratedAction: '',
    fundingSource: '',
    isFamilyAgriculture: false,
    isIndividualProducer: false,
    date: getLocalDateString(),
    time: getLocalTimeString()
  });

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  };

  // Mapeamento de cores e ícones estáticos (o banco só guarda Nome e Ano)
  const fundConfig: Record<string, { color: string, icon: any }> = {
    'ru': { color: 'blue', icon: Coins },
    'merenda': { color: 'emerald', icon: Apple },
    'pdde_basico': { color: 'amber', icon: Building },
    'pdde_qualidade': { color: 'purple', icon: GraduationCap }
  };

  const fetchFinancialData = async () => {
    setIsLoading(true);
    try {
      // 1. Buscar Fundos
      const { data: fundsData, error: fundsError } = await supabase.from('funds').select('*');
      if (fundsError) throw fundsError;

      // 2. Buscar Transações
      const { data: transactionsData, error: txError } = await supabase
        .from('transactions')
        .select('*')
        .order('date', { ascending: true })
        .order('time', { ascending: true });

      if (txError) throw txError;

      const newFundsState: Record<string, FundData> = {};

      fundsData?.forEach(fund => {
        const key = (fund.name || '').toLowerCase().trim();
        const config = fundConfig[key] || { color: 'blue', icon: Coins };

        const fundTransactions = transactionsData?.filter(t => t.fund_id === fund.id).map(t => ({
          id: t.id,
          date: t.date ? String(t.date).split('T')[0] : '',
          description: t.description || 'Sem descrição',
          invoiceNumber: t.invoice_number || '',
          receiptNumber: t.receipt_number || t.receipt_code || '',
          invoiceDate: t.invoice_date ? String(t.invoice_date).split('T')[0] : '',
          group: t.tx_group || 'CUSTEIO',
          type: t.type || 'EXPENSE',
          value: Number(t.gross_value) || 0,
          category: t.category || '',
          receiptUrl: t.receipt_url || '',
          integratedAction: t.integrated_action || '',
          fundingSource: t.funding_source || '',
          isFamilyAgriculture: t.is_family_agriculture || false,
          isIndividualProducer: t.is_individual_producer || false,
          taxValue: Number(t.tax_value) || 0,
          netValue: Number(t.net_value) || 0,
          time: t.time || ''
        })) || [];

        if (newFundsState[key]) {
          newFundsState[key].transactions = [...newFundsState[key].transactions, ...fundTransactions];
          if (fundTransactions.length > 0) {
            newFundsState[key].dbId = fund.id;
          }
        } else {
          let allocated = 0;
          if (key === 'ru') allocated = 50000;
          if (key === 'merenda') allocated = 30000;
          if (key === 'pdde_basico') allocated = 15000;
          if (key === 'pdde_qualidade') allocated = 20000;

          newFundsState[key] = {
            id: key as SubModuleType,
            dbId: fund.id,
            name: fund.full_name?.split('(')[0].trim() || fund.name,
            fullName: fund.full_name || fund.name,
            allocated,
            color: config.color,
            icon: config.icon,
            transactions: fundTransactions
          } as FundData & { dbId: string };
        }
      });

      setFunds(newFundsState);

    } catch (error) {
      console.error("Erro ao carregar dados financeiros:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleInitializeDatabase = async () => {
    setIsLoading(true);
    try {
      const { data: existing } = await supabase.from('funds').select('name');
      const existingNames = new Set(existing?.map(f => f.name) || []);
      const fundsToInsert = DEFAULT_FUNDS.filter(f => !existingNames.has(f.name));
      if (fundsToInsert.length > 0) {
        const { error } = await supabase.from('funds').insert(fundsToInsert);
        if (error) throw error;
      }
      addToast("Banco de dados do Financeiro sincronizado com sucesso!", "success");
      await fetchFinancialData();
    } catch (error: any) {
      console.error("Erro ao inicializar banco:", error);
      addToast("Erro ao inicializar: " + (error.message || "Verifique as permissões de RLS"), "error");
    } finally {
      setIsLoading(false);
    }
  };

  const fetchContracts = async () => {
    try {
      // Fetch active contracts strictly to help standardizing descriptions
      const { data, error } = await supabase
        .from('contracts')
        .select(`
          id,
          number,
          suppliers (
            name
          )
        `);
      if (error) throw error;
      if (data) setActiveContracts(data);
    } catch (err) {
      console.error("Error fetching contracts for autofill:", err);
    }
  };

  const fetchPayablesData = async () => {
    try {
      const [itemsRes, batchesRes] = await Promise.all([
        supabase.from('payable_items').select('*').order('purchase_date', { ascending: true }),
        supabase.from('payable_batches').select('*').order('due_date', { ascending: true })
      ]);
      const err = itemsRes.error || batchesRes.error;
      if (err) {
        const msg = String(err.message || '');
        if (err.code === '42P01' || err.code === 'PGRST205' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
          setPayablesTablesMissing(true);
          setPayableItems([]);
          setPayableBatches([]);
          return;
        }
        throw err;
      }
      setPayablesTablesMissing(false);
      setPayableItems((itemsRes.data || []) as PayableItem[]);
      setPayableBatches((batchesRes.data || []) as PayableBatch[]);
    } catch (err) {
      console.error('Erro ao carregar Contas a Pagar / Fiado:', err);
    }
  };

  useEffect(() => {
    fetchFinancialData();
    fetchContracts();
    fetchPayablesData();
  }, []);



  // [NOVO] Lógica de Filtragem Universal
  const passesFilter = (tx: Transaction) => {
    const searchMatch = !filters.search || tx.description.toUpperCase().includes(filters.search.toUpperCase());
    const invoiceMatch = !filters.invoice || (tx.invoiceNumber && tx.invoiceNumber.toUpperCase().includes(filters.invoice.toUpperCase()));
    const valueMatch = !filters.value || tx.value.toString().includes(filters.value);
    const dateMatch = !filters.date || tx.date === filters.date;

    // Filtro Entrada vs Saída
    const typeMatch = !filters.type || filters.type === 'ALL' || tx.type === filters.type;

    // Filtro Origem Federal vs Estadual
    const sourceMatch = !filters.fundingSource || filters.fundingSource === 'ALL' || (
      tx.fundingSource ? tx.fundingSource === filters.fundingSource : (
        filters.fundingSource === 'ESTADUAL' ? (activeTab === 'ru' || tx.category?.toLowerCase().includes('estadual') || tx.category?.toLowerCase().includes('ru')) :
        filters.fundingSource === 'FEDERAL' ? (activeTab.includes('pdde') || tx.category?.toLowerCase().includes('federal') || tx.category?.toLowerCase().includes('pdde')) :
        true
      )
    );

    // Filtro Custeio vs Capital
    const groupMatch = !filters.group || filters.group === 'ALL' || tx.group === filters.group;

    // Filtro Categoria Contábil
    const txCategoryNorm = ((tx.category && tx.category.trim()) || 'Sem Categoria Contábil').toUpperCase();
    const categoryMatch = !filters.category || filters.category === 'ALL' || (
      txCategoryNorm === filters.category.trim().toUpperCase()
    );

    return searchMatch && invoiceMatch && valueMatch && dateMatch && typeMatch && sourceMatch && groupMatch && categoryMatch;
  };

  // Lista consolidada de todas as notas fiscais (com filtro)
  const allInvoices = useMemo(() => {
    const invoices: (Transaction & { fundName: string, fundColor: string })[] = [];
    (Object.values(funds) as FundData[]).forEach(fund => {
      fund.transactions.forEach(tx => {
        if (tx.invoiceNumber && passesFilter(tx)) {
          invoices.push({ ...tx, fundName: fund.name, fundColor: fund.color });
        }
      });
    });
    return invoices.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [funds, filters]);

  // Transações filtradas para a aba ativa
  const activeFundTransactions = useMemo(() => {
    if (!funds[activeTab]) return [];
    return funds[activeTab].transactions
      .filter(passesFilter)
      .sort((a, b) => {
        const dateTimeA = new Date(`${a.date}T${a.time || '00:00:00'}`).getTime();
        const dateTimeB = new Date(`${b.date}T${b.time || '00:00:00'}`).getTime();
        return dateTimeA - dateTimeB;
      });
  }, [funds, activeTab, filters]);

  // [NOVO] Resumo consolidado de Entradas e Saídas por Categoria Contábil para o fundo ativo (ou global no Relatório de Notas)
  const categoryExpensesSummary = useMemo(() => {
    const sourceTxs: Transaction[] = funds[activeTab]
      ? funds[activeTab].transactions
      : (Object.values(funds) as FundData[]).flatMap(f => f.transactions || []);

    const map = new Map<string, {
      category: string;
      totalExpense: number;
      totalEntry: number;
      expenseCount: number;
      entryCount: number;
      federalEntry: number;
      estadualEntry: number;
      federalExpense: number;
      estadualExpense: number;
      count: number;
      group: 'CUSTEIO' | 'CAPITAL';
    }>();

    sourceTxs.forEach(t => {
      const displayCat = (t.category && t.category.trim()) || 'Sem Categoria Contábil';
      const normKey = displayCat.toUpperCase();
      const current = map.get(normKey) || {
        category: displayCat,
        totalExpense: 0,
        totalEntry: 0,
        expenseCount: 0,
        entryCount: 0,
        federalEntry: 0,
        estadualEntry: 0,
        federalExpense: 0,
        estadualExpense: 0,
        count: 0,
        group: (t.group || 'CUSTEIO') as 'CUSTEIO' | 'CAPITAL'
      };
      const val = Number(t.value || 0);
      const src = t.fundingSource;
      if (t.type === 'EXPENSE') {
        current.totalExpense += val;
        current.expenseCount += 1;
        if (src === 'FEDERAL') current.federalExpense += val;
        else if (src === 'ESTADUAL') current.estadualExpense += val;
      } else if (t.type === 'ENTRY') {
        current.totalEntry += val;
        current.entryCount += 1;
        if (src === 'FEDERAL') current.federalEntry += val;
        else if (src === 'ESTADUAL') current.estadualEntry += val;
      }
      current.count += 1;
      map.set(normKey, current);
    });

    return Array.from(map.values()).sort(
      (a, b) => (b.totalEntry + b.totalExpense) - (a.totalEntry + a.totalExpense)
    );
  }, [funds, activeTab]);

  // Totais dinâmicos do recorte filtrado no Livro Caixa (Entradas, Saídas, Saldo e quebra Federal/Estadual)
  const filteredLivroCaixaTotals = useMemo(() => {
    let totalEntry = 0;
    let totalExpense = 0;
    let entryCount = 0;
    let expenseCount = 0;
    let federalEntry = 0;
    let estadualEntry = 0;
    let federalExpense = 0;
    let estadualExpense = 0;
    let custeioTotal = 0;
    let capitalTotal = 0;

    activeFundTransactions.forEach(t => {
      const val = Number(t.value || 0);
      if (t.type === 'ENTRY') {
        totalEntry += val;
        entryCount += 1;
        if (t.fundingSource === 'FEDERAL') federalEntry += val;
        else if (t.fundingSource === 'ESTADUAL') estadualEntry += val;
      } else if (t.type === 'EXPENSE') {
        totalExpense += val;
        expenseCount += 1;
        if (t.fundingSource === 'FEDERAL') federalExpense += val;
        else if (t.fundingSource === 'ESTADUAL') estadualExpense += val;
      }
      if (t.group === 'CAPITAL') capitalTotal += val;
      else custeioTotal += val;
    });

    const hasActiveFilters = Boolean(
      filters.search ||
      filters.invoice ||
      filters.value ||
      filters.date ||
      filters.type !== 'ALL' ||
      filters.fundingSource !== 'ALL' ||
      filters.group !== 'ALL' ||
      filters.category !== 'ALL'
    );

    return {
      totalEntry,
      totalExpense,
      netBalance: totalEntry - totalExpense,
      entryCount,
      expenseCount,
      federalEntry,
      estadualEntry,
      federalExpense,
      estadualExpense,
      custeioTotal,
      capitalTotal,
      totalCount: activeFundTransactions.length,
      hasActiveFilters
    };
  }, [activeFundTransactions, filters]);

  const formatCategoryOptionLabel = (c: { category: string; totalEntry: number; totalExpense: number; count: number }) => {
    const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    if (c.totalEntry > 0 && c.totalExpense === 0) {
      return `${c.category} (+R$ ${fmt(c.totalEntry)} • ${c.count}x)`;
    }
    if (c.totalExpense > 0 && c.totalEntry === 0) {
      return `${c.category} (-R$ ${fmt(c.totalExpense)} • ${c.count}x)`;
    }
    if (c.totalEntry > 0 && c.totalExpense > 0) {
      return `${c.category} (+R$ ${fmt(c.totalEntry)} / -R$ ${fmt(c.totalExpense)})`;
    }
    return `${c.category} (R$ 0,00)`;
  };

  // Filtro específico para relatório de impostos AF
  const afTaxReport = useMemo(() => {
    const report: (Transaction & { fundName: string })[] = [];
    (Object.values(funds) as FundData[]).forEach(fund => {
      fund.transactions.forEach(tx => {
        if (tx.isFamilyAgriculture && tx.isIndividualProducer && tx.type === 'EXPENSE') {
          report.push({ ...tx, fundName: fund.name });
        }
      });
    });
    return report;
  }, [funds]);

  const totalTaxAmount = useMemo(() => {
    return afTaxReport.reduce((acc, curr) => acc + (curr.taxValue || 0), 0);
  }, [afTaxReport]);

  const handleOpenEditFromReport = (t: any) => {
    const targetFund = t.fundId || (t.fundName ? Object.keys(funds).find(k => funds[k as SubModuleType].name === t.fundName) : null);
    if (targetFund && funds[targetFund as SubModuleType]) {
      setActiveTab(targetFund as SubModuleType);
    }
    setEditingTx(t);
    setNewTx({
      description: t.description,
      invoiceNumber: t.invoiceNumber || '',
      receiptNumber: t.receiptNumber || '',
      invoiceDate: t.invoiceDate || '',
      value: t.value.toString(),
      type: t.type,
      group: t.group,
      category: t.category,
      integratedAction: t.integratedAction || '',
      fundingSource: t.fundingSource || '',
      isFamilyAgriculture: t.isFamilyAgriculture || false,
      isIndividualProducer: t.isIndividualProducer || false,
      date: t.date,
      time: t.time || ''
    });
    setIsModalOpen(true);
  };

  const getAvailableCategories = (group: string, fundId: string, type: 'ENTRY' | 'EXPENSE') => {
    if (type === 'ENTRY') {
      return ['Repasse Federal', 'Repasse Estadual', 'Emenda Parlamentar', 'Rendimento de Aplicação', 'Saldo Exercício Ano Anterior'];
    }
    if (fundId === 'ru' || fundId === 'paf_plan') {
      if (group === 'CAPITAL') {
        return PAF_OFFICIAL_CLASSES_2026.filter(c => c.group === 'CAPITAL').map(c => c.name);
      }
      return PAF_OFFICIAL_CLASSES_2026.filter(c => c.group === 'CUSTEIO').map(c => c.name);
    }
    if (group === 'CAPITAL') {
      return ['Equipamentos e Material Permanente', 'Mobiliário Escolar', 'Equipamentos de Informática', 'Utensílios de Cozinha (Bens Permanentes)', 'Eletrodomésticos', 'Máquinas e Equipamentos'];
    }
    const commonCusteio = [
      'Gás',
      'Telefone',
      'EPI e Uniformes',
      'Internet',
      'Material de Consumo',
      'Serviços de Terceiros - Pessoa Jurídica',
      'Serviços de Terceiros - Pessoa Física',
      'Pequenos Reparos e Manutenção Predial',
      'Material Pedagógico e Esportivo',
      'Material de Expediente',
      'Material de Limpeza e Higiene',
      'Compra de passagens intermunicipais (autorizada pela DRE, em casos excepcionais)'
    ];
    if (fundId === 'merenda') return ['Aquisição de Gêneros Alimentícios', 'Gás de Cozinha', 'Material de Higiene (Cozinha)', ...commonCusteio];
    if (fundId === 'pdde_qualidade') return ['Material de Apoio Pedagógico', 'Conectividade e Internet', 'Capacitação e Formação', ...commonCusteio];
    return commonCusteio;
  };

  useEffect(() => {
    const cats = getAvailableCategories(newTx.group, activeTab, newTx.type);
    if (!cats.includes(newTx.category)) {
      setNewTx(prev => ({ ...prev, category: cats[0] }));
    }
  }, [newTx.group, newTx.type, activeTab]);

  useEffect(() => {
    if (activeTab === 'merenda' && newTx.type === 'ENTRY') {
      if (newTx.description.toUpperCase().startsWith('RENDIMENTO')) {
        setNewTx(prev => ({ ...prev, category: 'Rendimento de Aplicação' }));
      } else if (newTx.fundingSource === 'FEDERAL') {
        setNewTx(prev => ({ ...prev, category: 'Repasse Federal' }));
      } else if (newTx.fundingSource === 'ESTADUAL') {
        setNewTx(prev => ({ ...prev, category: 'Repasse Estadual' }));
      }
    } else if (activeTab === 'ru' && newTx.type === 'ENTRY') {
      const descUpper = newTx.description.toUpperCase().trim();
      if (descUpper.includes('SALDO EXERCÍCIO ANO ANTERIOR') || descUpper.includes('SALDO EXERCICIO ANO ANTERIOR')) {
        setNewTx(prev => ({ ...prev, category: 'Saldo Exercício Ano Anterior' }));
      } else if (descUpper === 'RENDIMENTO') {
        setNewTx(prev => ({ ...prev, category: 'Rendimento de Aplicação' }));
      } else if (descUpper.includes('EMENDA')) {
        setNewTx(prev => ({ ...prev, category: 'Emenda Parlamentar' }));
      } else if (
        descUpper === '1ª PARCELA' ||
        descUpper === '2ª PARCELA' ||
        descUpper === '3ª PARCELA' ||
        descUpper === '4ª PARCELA'
      ) {
        setNewTx(prev => ({ ...prev, category: 'Repasse Estadual' }));
      }
    }
  }, [activeTab, newTx.type, newTx.fundingSource, newTx.description]);

  const getFundStats = (fund: FundData) => {
    if (!fund) return null;
    const entries = fund.transactions.filter(t => t.type === 'ENTRY').reduce((acc, t) => acc + t.value, 0);

    // Federal vs Estadual (specific for Merenda)
    const federalEntries = fund.transactions.filter(t => t.type === 'ENTRY' && t.fundingSource === 'FEDERAL').reduce((acc, t) => acc + t.value, 0);
    const stateEntries = fund.transactions.filter(t => t.type === 'ENTRY' && t.fundingSource === 'ESTADUAL').reduce((acc, t) => acc + t.value, 0);

    const expenses = fund.transactions.filter(t => t.type === 'EXPENSE');
    const totalExpenses = expenses.reduce((acc, t) => acc + t.value, 0);

    // Expenses split by source (only applicable if fundingSource was tracked on expense, assuming default fallback based on some logic, but typically we track fundingSource on Expense too in this app)
    const federalExpenses = expenses.filter(t => t.fundingSource === 'FEDERAL').reduce((acc, t) => acc + t.value, 0);
    const stateExpenses = expenses.filter(t => t.fundingSource === 'ESTADUAL').reduce((acc, t) => acc + t.value, 0);

    const entriesCusteio = fund.transactions.filter(t => t.type === 'ENTRY' && t.group === 'CUSTEIO').reduce((acc, t) => acc + t.value, 0);
    const entriesCapital = fund.transactions.filter(t => t.type === 'ENTRY' && t.group === 'CAPITAL').reduce((acc, t) => acc + t.value, 0);
    const expensesCusteio = expenses.filter(t => t.group === 'CUSTEIO').reduce((acc, t) => acc + t.value, 0);
    const expensesCapital = expenses.filter(t => t.group === 'CAPITAL').reduce((acc, t) => acc + t.value, 0);

    const afTotalFederal = expenses.filter(t => t.isFamilyAgriculture && t.fundingSource === 'FEDERAL').reduce((acc, t) => acc + t.value, 0);
    const afGoalPercent = federalEntries > 0 ? (afTotalFederal / federalEntries) * 100 : 0;

    return {
      balance: entries - totalExpenses,
      totalEntries: entries,
      federalEntries,
      stateEntries,
      totalExpenses,
      federalExpenses,
      stateExpenses,
      federalBalance: federalEntries - federalExpenses,
      stateBalance: stateEntries - stateExpenses,
      afTotalFederal,
      afGoalPercent,
      entriesCusteio,
      entriesCapital,
      expensesCusteio,
      expensesCapital,
      execPercent: entries > 0 ? (totalExpenses / entries) * 100 : 0
    };
  };

  const globalStats = useMemo(() => {
    const allFunds = Object.values(funds) as FundData[];
    return allFunds.reduce((acc, f) => {
      const s = getFundStats(f);
      if (!s) return acc;
      return { balance: acc.balance + s.balance, entries: acc.entries + s.totalEntries, expenses: acc.expenses + s.totalExpenses };
    }, { balance: 0, entries: 0, expenses: 0 });
  }, [funds]);

  const stats = useMemo(() => {
    const validFunds = ['ru', 'merenda', 'pdde_basico', 'pdde_qualidade'];
    if (validFunds.includes(activeTab)) return getFundStats(funds[activeTab]);
    return null;
  }, [funds, activeTab]);

  const committedSummary = useMemo(
    () => computeCommittedSummary(payableItems, payableBatches),
    [payableItems, payableBatches]
  );

  const payableFundBalances = useMemo(() => {
    const ruStats = getFundStats(funds['ru']);
    const merendaStats = getFundStats(funds['merenda']);
    const pddeBasicoStats = getFundStats(funds['pdde_basico']);
    const pddeQualidadeStats = getFundStats(funds['pdde_qualidade']);

    const spentByCategory: Record<string, number> = {};
    const ruExpenses = (funds['ru']?.transactions || []).filter(t => t.type === 'EXPENSE');
    PAF_OFFICIAL_CLASSES_2026.forEach(pafClass => {
      spentByCategory[pafClass.name] = ruExpenses
        .filter(t => t.category === pafClass.name || pafClass.keywords.some(kw => (t.description || '').toLowerCase().includes(kw)))
        .reduce((sum, t) => sum + (Number(t.value) || 0), 0);
    });

    return {
      ru: { balance: ruStats?.balance || 0, dbId: funds['ru']?.dbId, spentByCategory },
      merenda: {
        federalBalance: merendaStats?.federalBalance || 0,
        estadualBalance: merendaStats?.stateBalance || 0,
        dbId: funds['merenda']?.dbId
      },
      pdde_basico: { balance: pddeBasicoStats?.balance || 0, dbId: funds['pdde_basico']?.dbId },
      pdde_qualidade: { balance: pddeQualidadeStats?.balance || 0, dbId: funds['pdde_qualidade']?.dbId }
    };
  }, [funds]);

  const payableSupplierSuggestions = useMemo(() => {
    const list: string[] = [];
    activeContracts.forEach(c => {
      if (c.suppliers?.name) {
        list.push(`${c.suppliers.name} - Contrato ${c.number}`);
        list.push(c.suppliers.name);
      }
    });
    (Object.values(funds) as FundData[]).forEach(f => {
      (f.transactions || []).forEach(t => {
        if (t.type === 'EXPENSE' && t.description) list.push(t.description);
      });
    });
    return list;
  }, [activeContracts, funds]);

  const handleAddTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTx.description || !newTx.value) {
      addToast("Preencha os campos obrigatórios.", "warning");
      return;
    }
    if (activeTab === 'merenda' && !newTx.fundingSource) {
      addToast("Selecione a origem do recurso (Federal ou Estadual).", "warning");
      return;
    }
    const rawValue = parseFloat(newTx.value);
    const taxValue = (newTx.type === 'EXPENSE' && newTx.isFamilyAgriculture && newTx.isIndividualProducer) ? rawValue * 0.015 : 0;
    const netValue = rawValue - taxValue;

    let receiptUrl = null;

    try {
      const currentFund = funds[activeTab];
      if (!currentFund || !currentFund.dbId) throw new Error("Fundo não identificado.");

      // 1. Upload do Arquivo (PDF/Imagem) para o Supabase Storage se houver
      if (tempFile) {
        const fileExt = tempFile.name.split('.').pop();
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
        const filePath = `receipts/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('finance-documents')
          .upload(filePath, tempFile);

        if (uploadError) throw uploadError;

        const { data: { publicUrl } } = supabase.storage
          .from('finance-documents')
          .getPublicUrl(filePath);

        receiptUrl = publicUrl;
      }

      // === DUPLICATE CHECK LOGIC ===
      // Only warn on creations, bypass if it's an edit
      if (!editingTx) {
        // Compare with local transactions of the current fund
        const duplicateWarning = currentFund.transactions.some(tx =>
          tx.date === newTx.date &&
          tx.description.trim().toUpperCase() === newTx.description.trim().toUpperCase() &&
          tx.value === netValue &&
          tx.type === newTx.type
        );

        if (duplicateWarning) {
          const userConfirmed = window.confirm(
            "ALERTA: Parece que você já tem um lançamento anotado nesse mesmo dia, com o mesmo fornecedor e mesmo valor.\n\nTem certeza que não é duplicado e deseja prosseguir para salvar mesmo assim?"
          );
          if (!userConfirmed) {
            setIsScanning(false);
            return;
          }
        }
      }

      const txPayload: any = {
        fund_id: currentFund.dbId,
        date: toISODateString(newTx.date),
        description: newTx.description.toUpperCase(),
        invoice_number: newTx.invoiceNumber.toUpperCase(),
        invoice_date: newTx.invoiceDate || null,
        type: newTx.type,
        tx_group: (activeTab === 'merenda' && newTx.type === 'ENTRY') ? 'CUSTEIO' : newTx.group,
        gross_value: rawValue,
        tax_value: taxValue,
        net_value: netValue,
        category: newTx.category,
        integrated_action: activeTab === 'pdde_qualidade' ? newTx.integratedAction : null,
        funding_source: activeTab === 'merenda' ? newTx.fundingSource : null,
        is_family_agriculture: activeTab === 'merenda' ? newTx.isFamilyAgriculture : false,
        is_individual_producer: activeTab === 'merenda' ? newTx.isIndividualProducer : false,
        time: newTx.time || null,
        ...(receiptUrl ? { receipt_url: receiptUrl } : {})
      };

      if (newTx.receiptNumber) {
        txPayload.receipt_number = newTx.receiptNumber.toUpperCase();
      }

      if (editingTx) {
        let { error } = await supabase.from('transactions')
          .update(txPayload)
          .eq('id', editingTx.id);

        if (error && error.message?.includes('receipt_number')) {
          delete txPayload.receipt_number;
          const retry = await supabase.from('transactions').update(txPayload).eq('id', editingTx.id);
          error = retry.error;
        }

        if (error) throw error;
        addToast("Lançamento atualizado com sucesso!", "success");
      } else {
        let { error } = await supabase.from('transactions').insert([txPayload]);

        if (error && error.message?.includes('receipt_number')) {
          delete txPayload.receipt_number;
          const retry = await supabase.from('transactions').insert([txPayload]);
          error = retry.error;
        }

        if (error) throw error;
        addToast("Lançamento realizado com sucesso!", "success");
      }

      setIsModalOpen(false);
      setTempFile(null);
      setEditingTx(null);
      setNewTx({ description: '', invoiceNumber: '', receiptNumber: '', invoiceDate: '', value: '', type: 'EXPENSE', group: 'CUSTEIO', category: '', integratedAction: '', fundingSource: '', isFamilyAgriculture: false, isIndividualProducer: false, date: getLocalDateString(), time: getLocalTimeString() });
      fetchFinancialData();
    } catch (error: any) {
      console.error("Erro ao salvar lançamento:", error);
      addToast("Erro ao salvar: " + (error.message || "Erro desconhecido"), "error");
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!window.confirm("ATENÇÃO: Você tem certeza que deseja EXCLUIR PERMANENTEMENTE este lançamento? Esta ação não pode ser desfeita.")) {
      return;
    }

    try {
      const { error } = await supabase.from('transactions').delete().eq('id', id);
      if (error) throw error;
      addToast("Lançamento excluído com sucesso!", "success");
      fetchFinancialData();
    } catch (error: any) {
      console.error("Erro ao deletar lançamento:", error);
      addToast("Erro ao excluir. Tente novamente.", "error");
    }
  };

  const handleInvoiceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsScanning(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      const base64 = (event.target?.result as string).split(',')[1];
      try {
        const data = await extractInvoiceInfo(base64, file.type);
        if (data) {
          setTempFile(file);
          setNewTx(prev => ({ 
            ...prev, 
            description: data.description || prev.description, 
            invoiceNumber: data.invoiceNumber || prev.invoiceNumber, 
            invoiceDate: data.invoiceDate || prev.invoiceDate,
            value: data.totalValue?.toString() || prev.value, 
            date: getLocalDateString() // Data da operação fica como data de hoje, a NF vai pro invoiceDate
          }));
        }
      } catch (err) { addToast("Erro ao ler nota fiscal com IA.", "error"); } finally { setIsScanning(false); }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen bg-gray-900 font-sans relative overflow-hidden text-white print:overflow-visible print:h-auto print:bg-white print:text-black">
      {/* Animated Background */}
      <div className="absolute inset-0 z-0 print:hidden">
        <div className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1541339907198-e08756dedf3f?q=80&w=2670&auto=format&fit=crop')] bg-cover bg-center opacity-20 fixed"></div>
        <div className="absolute inset-0 bg-gradient-to-br from-gray-900 via-indigo-950 to-black fixed opacity-90"></div>
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-purple-600/20 rounded-full blur-[120px] animate-[pulse_10s_ease-in-out_infinite] fixed"></div>
      </div>

      <div className="relative z-10 flex h-screen w-full min-w-0 print:h-auto print:overflow-visible print:block">
        {/* Backdrop Mobile */}
        {isSidebarOpen && (
          <div
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-40 lg:hidden"
          />
        )}

        <aside className={`fixed lg:static inset-y-0 left-0 z-50 w-72 lg:w-64 shrink-0 bg-slate-950 lg:bg-white/5 backdrop-blur-2xl border-r border-white/10 flex flex-col print:hidden transition-transform duration-300 transform ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'} shadow-2xl lg:shadow-none`}>
          <div className="p-6 flex items-center justify-between">
            <h1 className="text-xl font-bold flex items-center gap-2">
              <span className="bg-gradient-to-br from-blue-500 to-indigo-600 p-2 rounded-xl shadow-lg shadow-blue-500/20">💰</span>
              Financeiro
            </h1>
            <button
              onClick={() => setIsSidebarOpen(false)}
              className="lg:hidden p-2 text-white/50 hover:text-white rounded-xl hover:bg-white/10"
            >
              <ArrowLeft size={20} />
            </button>
          </div>

          <nav className="flex-1 mt-2 px-4 space-y-2 overflow-y-auto custom-scrollbar">
            <button
              onClick={() => { setActiveTab('dashboard'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all ${activeTab === 'dashboard'
                ? 'bg-blue-600 text-white shadow-[0_0_20px_rgba(37,99,235,0.3)] border border-blue-400/30'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <PieChart size={18} /> Balanço Global
            </button>

            <button
              onClick={() => { setActiveTab('paf_plan'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all ${activeTab === 'paf_plan'
                ? 'bg-emerald-600 text-white shadow-[0_0_20px_rgba(16,185,129,0.3)] border border-emerald-400/30'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <Target size={18} /> Plano PAF 2026 (SYDLE)
            </button>

            <button
              onClick={() => { setActiveTab('budget'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all ${activeTab === 'budget'
                ? 'bg-blue-600 text-white shadow-[0_0_20px_rgba(37,99,235,0.3)] border border-blue-400/30'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <Calculator size={18} /> Orçamento / Planejamento
            </button>

            <button
              onClick={() => { setActiveTab('payables'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl text-sm font-bold transition-all ${activeTab === 'payables'
                ? 'bg-amber-500 text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.3)] border border-amber-300/40'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <span className="flex items-center gap-3 min-w-0 truncate">
                <ReceiptText size={18} className="shrink-0" />
                <span className="truncate">Contas a Pagar / Fiado</span>
              </span>
              {(committedSummary.fiadoCount + committedSummary.awaitingCount) > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                  committedSummary.overdueCount > 0
                    ? 'bg-rose-500 text-white animate-pulse'
                    : activeTab === 'payables'
                    ? 'bg-slate-950/20 text-slate-950'
                    : 'bg-amber-500/20 text-amber-300'
                }`}>
                  {committedSummary.fiadoCount + committedSummary.awaitingCount}
                </span>
              )}
            </button>

            <div className="py-4">
              <p className="text-[10px] font-black text-white/40 uppercase tracking-widest px-4 mb-3">Fontes de Recurso</p>
              <div className="space-y-1">
                {[
                  { id: 'ru', label: 'R.U (Recurso Único)', icon: Coins },
                  { id: 'merenda', label: 'Alimentação Escolar', icon: Apple },
                  { id: 'pdde_basico', label: 'PDDE Básico', icon: Building },
                  { id: 'pdde_qualidade', label: 'PDDE Qualidade', icon: GraduationCap },
                ].map(item => (
                  <button
                    key={item.id}
                    onClick={() => { setActiveTab(item.id as SubModuleType); setIsSidebarOpen(false); }}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-bold transition-all ${activeTab === item.id
                      ? 'bg-blue-600/20 text-blue-200 border border-blue-500/30 shadow-lg'
                      : 'text-white/50 hover:bg-white/5 hover:text-white'}`}
                  >
                    <item.icon size={16} /> {item.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={() => { setActiveTab('reports'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all mb-2 ${activeTab === 'reports'
                ? 'bg-blue-600 text-white shadow-[0_0_20px_rgba(37,99,235,0.3)] border border-blue-400/30'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <FileText size={18} /> Prestação de Contas
            </button>
            <button
              onClick={() => { setActiveTab('transaction_reports'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all mb-2 ${activeTab === 'transaction_reports'
                ? 'bg-blue-600 text-white shadow-[0_0_20px_rgba(37,99,235,0.3)] border border-blue-400/30'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <FileSearch size={18} /> Relatório de Lançamentos
            </button>
            <button
              onClick={() => { setActiveTab('ecf'); setIsSidebarOpen(false); }}
              className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all mb-2 ${activeTab === 'ecf'
                ? 'bg-blue-600 text-white shadow-[0_0_20px_rgba(37,99,235,0.3)] border border-blue-400/30'
                : 'text-white/60 hover:bg-white/10 hover:text-white'}`}
            >
              <FileCheck size={18} /> Relatório ECF (Recursos e Despesas)
            </button>
          </nav>

          <div className="p-6 border-t border-white/10 space-y-3">
            <button onClick={onExit} className="w-full flex items-center gap-2 px-4 py-3 bg-white/5 hover:bg-white/10 hover:text-white border border-white/5 rounded-xl text-xs font-black uppercase tracking-widest transition-all text-white/60">
              <ArrowLeft size={16} /> Voltar ao Hub
            </button>
          </div>
        </aside>

        <main className="flex-1 flex flex-col overflow-hidden min-w-0 w-full print:h-auto print:overflow-visible print:block">
          <header className="h-20 bg-transparent border-b border-white/10 flex items-center justify-between px-4 md:px-8 shrink-0 backdrop-blur-sm min-w-0 w-full gap-2 print:hidden">
            <div className="flex items-center gap-2 md:gap-4 min-w-0">
              <button
                onClick={() => setIsSidebarOpen(true)}
                className="lg:hidden p-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl transition-all shrink-0"
                title="Menu Financeiro"
              >
                <PieChart size={20} />
              </button>
              <div className="p-2 bg-white/5 text-blue-400 rounded-lg border border-white/10 shrink-0 hidden sm:block"><Wallet size={20} /></div>
              <h2 className="text-xs md:text-sm font-black text-white/80 uppercase tracking-widest truncate">{user.name}</h2>
            </div>
            <div className="flex items-center gap-2 md:gap-4 shrink-0 min-w-0">
              <button
                onClick={toggleFullScreen}
                className="p-2.5 text-white/40 hover:bg-white/10 hover:text-white rounded-xl transition-all group flex items-center gap-2 shrink-0"
                title="Alternar Tela Cheia"
              >
                <Maximize2 size={18} className="group-hover:text-blue-400" />
                <span className="text-[10px] font-black uppercase tracking-widest hidden xl:block">Expandir</span>
              </button>
              {activeTab === 'merenda' && stats && (
                <div className="flex items-center gap-2 md:gap-4 bg-emerald-900/20 px-2 md:px-4 py-2 rounded-2xl border border-emerald-500/20 animate-in slide-in-from-right-4 backdrop-blur-md shrink-0">
                  <div className="text-right">
                    <p className="text-[8px] font-black text-emerald-400 uppercase tracking-widest leading-none hidden sm:block">Meta 45% (PNAE)</p>
                    <p className={`text-xs md:text-sm font-black ${stats.afGoalPercent >= 45 ? 'text-emerald-400' : 'text-red-400'}`}>{stats.afGoalPercent.toFixed(1)}%</p>
                  </div>
                  <div className="w-12 md:w-24 bg-white/10 h-2 rounded-full overflow-hidden shrink-0">
                    <div className={`h-full transition-all duration-1000 ${stats.afGoalPercent >= 45 ? 'bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]' : 'bg-red-500'}`} style={{ width: `${Math.min(stats.afGoalPercent * 2.22, 100)}%` }} />
                  </div>
                </div>
              )}
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar min-w-0 w-full print:overflow-visible print:p-0 print:m-0 print:h-auto">
            <div className="max-w-7xl mx-auto space-y-6 print:m-0 print:w-full print:max-w-none">

              {isLoading ? (
                <div className="flex flex-col items-center justify-center py-40 gap-4 opacity-50">
                  <Loader2 className="animate-spin text-blue-500" size={48} />
                  <p className="text-xs font-black uppercase tracking-[0.3em]">Carregando Informações...</p>
                </div>
              ) : Object.keys(funds).length === 0 && activeTab !== 'budget' && activeTab !== 'payables' ? (
                <div className="flex flex-col items-center justify-center py-20 text-center animate-in zoom-in-95 duration-500">
                  <div className="w-32 h-32 bg-amber-500/10 text-amber-500 rounded-[2.5rem] flex items-center justify-center mb-8 border border-amber-500/20 shadow-2xl">
                    <Database size={64} strokeWidth={1.5} />
                  </div>
                  <h3 className="text-3xl font-black text-white uppercase tracking-tighter max-w-md">Estrutura Financeira Não Encontrada</h3>
                  <p className="text-white/40 font-medium max-w-sm mt-4 leading-relaxed">
                    Parece que as tabelas de recursos (RU, Merenda, PDDE) ainda não foram configuradas no seu banco de dados Supabase.
                  </p>
                  <div className="mt-10 flex flex-col gap-4">
                    <button
                      onClick={handleInitializeDatabase}
                      className="px-10 py-5 bg-blue-600 text-white rounded-[2rem] text-sm font-black uppercase tracking-widest shadow-2xl shadow-blue-500/20 hover:scale-105 transition-all"
                    >
                      Inicializar Módulos Padrão
                    </button>
                    <p className="text-[10px] font-bold text-white/20 uppercase tracking-[0.2em]">Isso criará as categorias RU, Merenda e PDDE automáticamente.</p>
                  </div>
                </div>
              ) : (
                <>

                  {activeTab === 'budget' && <BudgetModule user={user} />}

                  {activeTab === 'payables' && (
                    <AccountsPayableManager
                      user={user}
                      items={payableItems}
                      batches={payableBatches}
                      tablesMissing={payablesTablesMissing}
                      fundBalances={payableFundBalances}
                      supplierSuggestions={payableSupplierSuggestions}
                      onRefreshAll={async () => {
                        await Promise.all([fetchFinancialData(), fetchPayablesData()]);
                      }}
                      onNavigateToFund={(fundKey) => setActiveTab(fundKey)}
                    />
                  )}

                  {activeTab !== 'dashboard' && activeTab !== 'reports' && activeTab !== 'budget' && activeTab !== 'payables' && funds[activeTab] && (
                    <div className="space-y-6 animate-in fade-in duration-500">

                      {isModalOpen && (
                        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-all duration-300">
                          <div className="bg-gray-900/90 rounded-[3.5rem] w-full max-w-3xl shadow-[0_32px_64px_-12px_rgba(0,0,0,0.5)] animate-in zoom-in-95 duration-200 max-h-[95vh] overflow-hidden flex flex-col border border-white/10">

                            {/* MODAL HEADER */}
                            <div className="px-10 pt-10 pb-6 flex justify-between items-start shrink-0">
                              <div className="flex items-center gap-5">
                                <div className={`p-4 rounded-[1.5rem] shadow-xl ${funds[activeTab].color === 'purple' ? 'bg-purple-600' : funds[activeTab].color === 'emerald' ? 'bg-emerald-600' : 'bg-blue-600'} text-white`}>
                                  <Plus size={28} strokeWidth={3} />
                                </div>
                                <div>
                                  <h3 className="text-2xl font-black text-white uppercase tracking-tighter">{editingTx ? 'Editar Lançamento' : 'Novo Lançamento'}</h3>
                                  <p className="text-[11px] text-white/40 font-bold uppercase tracking-widest mt-1 flex items-center gap-1.5">
                                    <span className={`w-2 h-2 rounded-full ${funds[activeTab].color === 'purple' ? 'bg-purple-500' : funds[activeTab].color === 'emerald' ? 'bg-emerald-500' : 'bg-blue-500'}`}></span>
                                    Recurso: {funds[activeTab].fullName}
                                  </p>
                                </div>
                              </div>
                              <button onClick={() => { setIsModalOpen(false); setEditingTx(null); setNewTx({ description: '', invoiceNumber: '', receiptNumber: '', invoiceDate: '', value: '', type: 'EXPENSE', group: 'CUSTEIO', category: '', integratedAction: '', fundingSource: '', isFamilyAgriculture: false, isIndividualProducer: false, date: getLocalDateString(), time: getLocalTimeString() }); }} className="p-3 bg-white/5 text-white/40 hover:text-red-400 hover:bg-red-500/10 rounded-2xl transition-all duration-200">
                                <X size={24} />
                              </button>
                            </div>

                            {tempFile && (
                              <div className="px-10 mb-4">
                                <div className="flex items-center justify-between p-4 bg-blue-500/10 border border-blue-500/20 rounded-2xl animate-in fade-in slide-in-from-top-2">
                                  <div className="flex items-center gap-3">
                                    <FileCheck size={20} className="text-blue-400" />
                                    <div>
                                      <p className="text-[10px] font-black text-blue-400 uppercase tracking-widest leading-none">Arquivo em Anexo</p>
                                      <p className="text-xs font-bold text-white mt-1 truncate max-w-[200px]">{tempFile.name}</p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setTempFile(null)}
                                    className="p-2 hover:bg-white/10 rounded-lg text-white/40 hover:text-red-400 transition-colors"
                                  >
                                    <X size={16} />
                                  </button>
                                </div>
                              </div>
                            )}

                            <div className="flex-1 overflow-y-auto px-10 pb-10 custom-scrollbar">
                              <form onSubmit={handleAddTransaction} className="space-y-8">

                                {/* IA MAGIC SCANNER */}
                                <div className="relative group overflow-hidden p-6 rounded-[2.5rem] border-2 border-dashed border-gray-100 bg-gray-50/50 hover:border-blue-200 hover:bg-blue-50/30 transition-all duration-300">
                                  <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 transition-opacity">
                                    <Sparkles size={120} className="text-blue-900" />
                                  </div>

                                  {isScanning ? (
                                    <div className="flex flex-col items-center gap-4 py-4 animate-pulse">
                                      <div className="relative">
                                        <Loader2 className="animate-spin text-blue-600" size={40} strokeWidth={2.5} />
                                        <Sparkles className="absolute inset-0 m-auto text-blue-400" size={16} />
                                      </div>
                                      <div className="text-center">
                                        <p className="text-sm font-black text-blue-900 uppercase tracking-widest">Inteligência Artificial Ativa</p>
                                        <p className="text-[10px] text-blue-400 font-bold uppercase tracking-widest">Analisando dados da nota fiscal...</p>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-6">
                                      <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-blue-600 shadow-lg group-hover:scale-110 transition-transform duration-300">
                                        <ScanLine size={32} />
                                      </div>
                                      <div className="flex-1">
                                        <p className="text-sm font-black text-gray-900 uppercase tracking-tight">Importar via Nota Fiscal</p>
                                        <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">Extração instantânea de valores, datas e descrições</p>
                                        <button
                                          type="button"
                                          onClick={() => fileInputRef.current?.click()}
                                          className="mt-3 px-6 py-2 bg-gray-900 text-white rounded-xl text-[10px] font-black uppercase tracking-[0.2em] shadow-lg shadow-gray-900/20 hover:bg-blue-600 transition-all"
                                        >
                                          Selecionar PDF ou Foto
                                        </button>
                                        <input type="file" ref={fileInputRef} onChange={handleInvoiceUpload} className="hidden" accept="image/*,application/pdf" />
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* FORM CONTROLS */}
                                <div className="grid grid-cols-2 gap-8">
                                  <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Tipo de Movimento</label>
                                    <div className="flex bg-gray-100 p-1.5 rounded-[1.5rem] shadow-inner">
                                      <button type="button" onClick={() => setNewTx({ ...newTx, type: 'ENTRY' })} className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all duration-300 ${newTx.type === 'ENTRY' ? 'bg-white text-emerald-600 shadow-md ring-1 ring-black/5' : 'text-gray-400 hover:text-gray-600'}`}>Entrada</button>
                                      <button type="button" onClick={() => setNewTx({ ...newTx, type: 'EXPENSE' })} className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all duration-300 ${newTx.type === 'EXPENSE' ? 'bg-white text-red-600 shadow-md ring-1 ring-black/5' : 'text-gray-400 hover:text-gray-600'}`}>Despesa</button>
                                    </div>
                                  </div>

                                  <div className="space-y-2">
                                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">{activeTab === 'merenda' ? 'Origem do Recurso *' : 'Natureza'}</label>
                                    <div className={`flex bg-gray-100 p-1.5 rounded-[1.5rem] shadow-inner ${activeTab === 'merenda' && !newTx.fundingSource ? 'ring-2 ring-amber-400 bg-amber-50/70' : ''}`}>
                                      {activeTab === 'merenda' ? (
                                        <>
                                          <button type="button" onClick={() => setNewTx({ ...newTx, fundingSource: 'FEDERAL' })} className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all duration-300 ${newTx.fundingSource === 'FEDERAL' ? 'bg-emerald-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-600'}`}>Federal</button>
                                          <button type="button" onClick={() => setNewTx({ ...newTx, fundingSource: 'ESTADUAL' })} className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all duration-300 ${newTx.fundingSource === 'ESTADUAL' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-600'}`}>Estadual</button>
                                        </>
                                      ) : (
                                        <>
                                          <button type="button" onClick={() => setNewTx({ ...newTx, group: 'CUSTEIO' })} className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all duration-300 ${newTx.group === 'CUSTEIO' ? 'bg-white text-blue-600 shadow-md ring-1 ring-black/5' : 'text-gray-400 hover:text-gray-600'}`}>Custeio</button>
                                          <button type="button" onClick={() => setNewTx({ ...newTx, group: 'CAPITAL' })} className={`flex-1 py-3 rounded-2xl text-[10px] font-black uppercase transition-all duration-300 ${newTx.group === 'CAPITAL' ? 'bg-white text-amber-600 shadow-md ring-1 ring-black/5' : 'text-gray-400 hover:text-gray-600'}`}>Capital</button>
                                        </>
                                      )}
                                    </div>
                                    {activeTab === 'merenda' && !newTx.fundingSource && (
                                      <p className="text-[9px] font-bold text-amber-600 uppercase ml-4">Selecione obrigatoriamente Federal ou Estadual</p>
                                    )}
                                  </div>
                                </div>

                                <div className="space-y-6">
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">
                                        {newTx.type === 'ENTRY' ? 'Descrição do Repasse / Recebimento' : 'Fornecedor / Descrição'}
                                      </label>
                                      <div className="relative">
                                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400"><Tag size={18} /></div>
                                        {activeTab === 'ru' && newTx.type === 'ENTRY' ? (
                                          <>
                                            <select
                                              required
                                              value={newTx.description}
                                              onChange={(e) => setNewTx({ ...newTx, description: e.target.value })}
                                              className="w-full pl-12 pr-12 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 appearance-none outline-none focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 transition-all uppercase"
                                            >
                                              <option value="">Selecione uma opção</option>
                                              {(() => {
                                                const options = [
                                                  'Saldo Exercício Ano Anterior',
                                                  'Rendimento',
                                                  '1ª Parcela',
                                                  '2ª Parcela',
                                                  '3ª Parcela',
                                                  '4ª Parcela',
                                                  'Emenda',
                                                  'Emenda Parlamentar'
                                                ];
                                                if (newTx.description && !options.some(o => o.toUpperCase() === newTx.description.toUpperCase())) {
                                                  options.push(newTx.description);
                                                }
                                                return options.map(o => (
                                                  <option key={o} value={o}>{o}</option>
                                                ));
                                              })()}
                                            </select>
                                            <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-300">
                                              <ChevronRight size={18} className="rotate-90" />
                                            </div>
                                          </>
                                        ) : (
                                          <>
                                            <input
                                              type="text"
                                              required
                                              list={(activeTab === 'merenda' && newTx.type === 'EXPENSE') ? "contracts-list" : undefined}
                                              value={newTx.description}
                                              onChange={(e) => setNewTx({ ...newTx, description: e.target.value })}
                                              placeholder={newTx.type === 'ENTRY' ? "Ex: Repasse FNDE Mês 05..." : "Ex: SILVA COMERCIO - Contrato 028/2026"}
                                              className="w-full pl-12 pr-12 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all"
                                            />
                                            {newTx.description && (
                                              <button
                                                type="button"
                                                onClick={() => setNewTx({ ...newTx, description: '' })}
                                                className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500 hover:bg-red-50 p-1.5 rounded-full transition-all"
                                                title="Limpar fornecedor para escolher outro"
                                              >
                                                <X size={16} />
                                              </button>
                                            )}
                                            {activeTab === 'merenda' && newTx.type === 'EXPENSE' && activeContracts.length > 0 && (
                                              <datalist id="contracts-list">
                                                {activeContracts.map(c => (
                                                  <option key={c.id} value={`${c.suppliers?.name} - Contrato ${c.number}`} />
                                                ))}
                                              </datalist>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                     <div className="space-y-2">
                                       <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Número da Nota Fiscal</label>
                                       <div className="relative">
                                         <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400"><Hash size={18} /></div>
                                         <input type="text" value={newTx.invoiceNumber} onChange={(e) => setNewTx({ ...newTx, invoiceNumber: e.target.value })} placeholder="Ex: NF-12345" className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all uppercase" />
                                       </div>
                                     </div>
                                     <div className="space-y-2">
                                       <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Nº Comprovante de Pagamento</label>
                                       <div className="relative">
                                         <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400"><ReceiptText size={18} /></div>
                                         <input type="text" value={newTx.receiptNumber || ''} onChange={(e) => setNewTx({ ...newTx, receiptNumber: e.target.value })} placeholder="Ex: COMP-987654 / TED" className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all uppercase" />
                                       </div>
                                     </div>
                                   </div>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Valor Bruto (R$)</label>
                                      <div className="relative">
                                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400 font-black text-xs uppercase tracking-widest">R$</div>
                                        <input type="number" step="0.01" required value={newTx.value} onChange={(e) => setNewTx({ ...newTx, value: e.target.value })} placeholder="0,00" className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-lg font-black focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all text-gray-900" />
                                      </div>
                                    </div>
                                    <div className="space-y-2">
                                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Data Emissão NF</label>
                                      <div className="relative">
                                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400"><Calendar size={18} /></div>
                                        <input type="date" value={newTx.invoiceDate} onChange={(e) => setNewTx({ ...newTx, invoiceDate: e.target.value })} className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all" />
                                      </div>
                                    </div>
                                    <div className="space-y-2">
                                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Data Operação</label>
                                      <div className="relative">
                                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400"><Calendar size={18} /></div>
                                        <input type="date" required value={newTx.date} onChange={(e) => setNewTx({ ...newTx, date: e.target.value })} className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all" />
                                      </div>
                                    </div>
                                    <div className="space-y-2 group/time">
                                      <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4 group-focus-within/time:text-blue-500 transition-colors">Hora do Lançamento</label>
                                      <div className="relative">
                                        <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within/time:text-blue-500 transition-colors">
                                          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                        </div>
                                        <input type="time" step="1" value={newTx.time} onChange={(e) => setNewTx({ ...newTx, time: e.target.value })} className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 outline-none transition-all" />
                                      </div>
                                    </div>
                                  </div>

                                  {activeTab !== 'merenda' && (
                                     <div className="space-y-2">
                                       <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-4">Categoria Contábil / Classe PAF</label>
                                       <div className="relative">
                                         <div className="absolute left-5 top-1/2 -translate-y-1/2 text-gray-400"><FileCheck size={18} /></div>
                                         <select value={newTx.category} onChange={(e) => setNewTx({ ...newTx, category: e.target.value })} className="w-full pl-12 pr-6 py-4 bg-gray-50 border border-gray-100 rounded-[1.5rem] text-sm font-bold text-gray-900 appearance-none outline-none focus:bg-white focus:ring-4 focus:ring-blue-500/10 focus:border-blue-400 transition-all uppercase">
                                           {getAvailableCategories(newTx.group, activeTab, newTx.type).map(c => <option key={c} value={c}>{c}</option>)}
                                         </select>
                                         <div className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-300"><ChevronRight size={18} className="rotate-90" /></div>
                                       </div>

                                       {/* MONITOR EM TEMPO REAL DA CLASSE DO PAF (SYDLE) */}
                                       {(() => {
                                         if (newTx.type !== 'EXPENSE' || (activeTab !== 'ru' && activeTab !== 'paf_plan')) return null;
                                         const pafClass = PAF_OFFICIAL_CLASSES_2026.find(c => c.name === newTx.category || c.id === newTx.category);
                                         if (!pafClass) return null;

                                         const spentInClass = (funds['ru']?.transactions || [])
                                           .filter(t => t.type === 'EXPENSE' && (t.category === pafClass.name || pafClass.keywords.some(kw => (t.description || '').toLowerCase().includes(kw))))
                                           .reduce((sum, t) => sum + (Number(t.value) || 0), 0);

                                         const saldoClass = pafClass.budgetedValue - spentInClass;
                                         const thisVal = parseFloat(newTx.value) || 0;
                                         const saldoApos = saldoClass - thisVal;

                                         return (
                                           <div className={`p-3.5 rounded-2xl border text-xs space-y-1.5 animate-in fade-in ${
                                             saldoApos < 0 ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-blue-50 border-blue-200 text-blue-900'
                                           }`}>
                                             <div className="flex items-center justify-between font-black uppercase text-[9px] tracking-wider">
                                               <span className="flex items-center gap-1.5"><Target size={12} /> Teto PAF (SYDLE): {pafClass.name}</span>
                                               <span>Previsto: R$ {pafClass.budgetedValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                             </div>
                                             <div className="flex items-center justify-between text-[11px] font-bold">
                                               <span>Já Gasto: R$ {spentInClass.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                               <span className={saldoApos < 0 ? 'text-rose-600 font-black' : 'text-emerald-700 font-black'}>
                                                 Saldo Restante: R$ {saldoApos.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                               </span>
                                             </div>
                                           </div>
                                         );
                                       })()}
                                     </div>
                                   )}
                                </div>

                                {/* CONDITIONAL SECTIONS */}
                                {activeTab === 'pdde_qualidade' && (
                                  <div className="bg-purple-50/50 p-8 rounded-[2.5rem] border border-purple-100 space-y-6 animate-in slide-in-from-top-4">
                                    <div className="flex items-center gap-3">
                                      <div className="p-2 bg-purple-600 text-white rounded-lg"><Target size={16} /></div>
                                      <h4 className="text-[11px] font-black text-purple-900 uppercase tracking-widest">Ações Integradas PDDE</h4>
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                      {['Escola das Adolescências', 'Educação Conectada', 'Escola e Comunidade'].map(action => (
                                        <button
                                          key={action}
                                          type="button"
                                          onClick={() => setNewTx({ ...newTx, integratedAction: action })}
                                          className={`py-3 px-4 rounded-xl text-[9px] font-black uppercase transition-all duration-300 border-2 ${newTx.integratedAction === action ? 'bg-purple-600 text-white border-purple-700 shadow-lg' : 'bg-white text-purple-400 border-purple-50 hover:border-purple-200'}`}
                                        >
                                          {action}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {activeTab === 'merenda' && newTx.type === 'EXPENSE' && (
                                  <div className="bg-emerald-50/50 p-8 rounded-[2.5rem] border border-emerald-100 space-y-6 animate-in slide-in-from-top-4">
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-3">
                                        <div className="p-2 bg-emerald-600 text-white rounded-lg"><Sprout size={16} /></div>
                                        <span className="text-[11px] font-black text-emerald-900 uppercase tracking-widest">Agricultura Familiar</span>
                                      </div>
                                      <button type="button" onClick={() => setNewTx({ ...newTx, isFamilyAgriculture: !newTx.isFamilyAgriculture })} className={`w-14 h-7 rounded-full transition-all duration-300 relative ${newTx.isFamilyAgriculture ? 'bg-emerald-600' : 'bg-gray-200 shadow-inner'}`}>
                                        <div className={`absolute top-1 w-5 h-5 bg-white rounded-full shadow-md transition-all duration-300 ${newTx.isFamilyAgriculture ? 'left-8' : 'left-1'}`}></div>
                                      </button>
                                    </div>
                                    {newTx.isFamilyAgriculture && (
                                      <div className="space-y-5 animate-in fade-in zoom-in-95 duration-300">
                                        {/* PNAE TARGET SIMULATION */}
                                        <div className="bg-emerald-100/50 p-4 rounded-2xl border border-emerald-200">
                                          <h5 className="text-[10px] font-black text-emerald-800 uppercase tracking-widest mb-3 flex items-center gap-2">
                                            <Target size={12} /> Simulação de Meta PNAE (45%)
                                          </h5>

                                          {(() => {
                                            const currentStats = getFundStats(funds['merenda']);
                                            if (!currentStats) return null;

                                            const currentFederalEntries = currentStats.federalEntries || 0;
                                            const currentAF = currentStats.afTotalFederal || 0;
                                            const newAFValue = parseFloat(newTx.value || "0");

                                            // Projection Logic: Only counts towards goal if Funding Source IS FEDERAL (matches logic in getFundStats)
                                            // However, the form sets Funding Source to FEDERAL if user selected "Federal".
                                            // If user selected "Estadual", it doesn't count towards federal goal.
                                            // Let's assume user wants to know if this helps.

                                            const isFederalSource = newTx.fundingSource === 'FEDERAL';

                                            const projectedAF = currentAF + (isFederalSource ? newAFValue : 0);
                                            const projectedTotalEntries = currentFederalEntries; // Entries don't change with expenses

                                            const currentPercent = currentFederalEntries > 0 ? (currentAF / currentFederalEntries) * 100 : 0;
                                            const projectedPercent = currentFederalEntries > 0 ? (projectedAF / currentFederalEntries) * 100 : 0;

                                            return (
                                              <div className="space-y-3">
                                                <div className="flex justify-between items-end">
                                                  <div>
                                                    <span className="text-[9px] font-bold text-emerald-600 uppercase">Atual</span>
                                                    <p className="text-lg font-black text-emerald-700">{currentPercent.toFixed(1)}%</p>
                                                  </div>
                                                  <div className="text-right">
                                                    <span className="text-[9px] font-bold text-emerald-600 uppercase">Com este lançamento</span>
                                                    <p className={`text-lg font-black ${projectedPercent >= 45 ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                      {projectedPercent.toFixed(1)}%
                                                    </p>
                                                  </div>
                                                </div>

                                                {/* Progress Bar with "Ghost" Projection */}
                                                <div className="h-3 bg-emerald-200/50 rounded-full overflow-hidden relative">
                                                  {/* Current Progress */}
                                                  <div
                                                    className="absolute top-0 left-0 h-full bg-emerald-500 z-10"
                                                    style={{ width: `${Math.min(currentPercent * 2.22, 100)}%` }}
                                                  />

                                                  {/* Projected Add-on */}
                                                  {isFederalSource && newAFValue > 0 && (
                                                    <div
                                                      className="absolute top-0 h-full bg-emerald-400/50 z-0 animate-pulse"
                                                      style={{
                                                        left: `${Math.min(currentPercent * 2.22, 100)}%`,
                                                        width: `${Math.min((projectedPercent - currentPercent) * 2.22, 100 - (currentPercent * 2.22))}%`
                                                      }}
                                                    />
                                                  )}
                                                </div>

                                                {!isFederalSource && newAFValue > 0 && (
                                                  <p className="text-[9px] text-amber-600 font-bold text-center bg-amber-50 py-1 rounded">
                                                    Atenção: Recurso "Estadual" não contabiliza para meta Federal (PNAE/FNDE).
                                                  </p>
                                                )}

                                                {projectedPercent >= 45 && currentPercent < 45 && (
                                                  <p className="text-[9px] text-emerald-700 font-black text-center bg-emerald-200/50 py-1 rounded">
                                                    🎉 Parabéns! Este lançamento atinge a meta de 45%!
                                                  </p>
                                                )}
                                              </div>
                                            );
                                          })()}
                                        </div>

                                        <div className="flex bg-white p-1.5 rounded-[1.2rem] border border-emerald-100 shadow-sm">
                                          <button type="button" onClick={() => setNewTx({ ...newTx, isIndividualProducer: false })} className={`flex-1 py-2.5 rounded-xl text-[9px] font-black uppercase transition-all duration-300 ${!newTx.isIndividualProducer ? 'bg-emerald-100 text-emerald-800' : 'text-gray-400'}`}>Cooperativa / Associação</button>
                                          <button type="button" onClick={() => setNewTx({ ...newTx, isIndividualProducer: true })} className={`flex-1 py-2.5 rounded-xl text-[9px] font-black uppercase transition-all duration-300 ${newTx.isIndividualProducer ? 'bg-amber-600 text-white shadow-md' : 'text-gray-400'}`}>Produtor Individual</button>
                                        </div>
                                        {newTx.isIndividualProducer && (
                                          <div className="flex items-center justify-between bg-amber-50 p-4 rounded-2xl border border-amber-200 border-dashed animate-in slide-in-from-left-4">
                                            <div className="flex items-center gap-3 text-amber-800">
                                              <div className="p-2 bg-white rounded-lg"><Scale size={16} /></div>
                                              <div>
                                                <p className="text-[10px] font-black uppercase tracking-tight leading-none">Imposto Lei 15.226/25 (1,5%)</p>
                                                <p className="text-[8px] font-bold text-amber-600 uppercase mt-1">Dedução Automática de Auditoria</p>
                                              </div>
                                            </div>
                                            <span className="text-sm font-black text-amber-800">- R$ {(parseFloat(newTx.value || "0") * 0.015).toFixed(2)}</span>
                                          </div>
                                        )}

                                      </div>
                                    )}
                                  </div>
                                )}

                                <button type="submit" className={`w-full py-5 rounded-[2rem] text-sm font-black uppercase tracking-[0.2em] shadow-2xl transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] ${funds[activeTab].color === 'purple' ? 'bg-purple-700 shadow-purple-900/20' :
                                  funds[activeTab].color === 'emerald' ? 'bg-emerald-700 shadow-emerald-900/20' :
                                    'bg-gray-900 shadow-gray-900/20'
                                  } text-white`}>{editingTx ? 'Salvar Alterações' : 'Confirmar Lançamento Financeiro'}</button>
                              </form>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col lg:flex-row justify-between gap-6">
                        {(() => {
                          const FundIcon = funds[activeTab].icon;
                          return (
                            <div className="bg-white/5 p-8 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex items-center gap-6">
                              <div className={`p-5 rounded-3xl ${funds[activeTab].color === 'blue' ? 'bg-blue-600' : funds[activeTab].color === 'purple' ? 'bg-purple-600' : 'bg-emerald-600'} text-white shadow-xl`}>
                                <FundIcon size={40} />
                              </div>
                              <div>
                                <h2 className="text-3xl font-black text-white uppercase tracking-tight">{funds[activeTab].name}</h2>
                                <p className="text-white/50 font-bold text-xs uppercase tracking-widest mt-2">{funds[activeTab].fullName}</p>
                              </div>
                            </div>
                          );
                        })()}

                        {activeTab === 'pdde_qualidade' ? (
                          <div className="flex flex-col gap-6 flex-1">
                            {/* Saldo Geral PDDE Qualidade */}
                            <div className="flex gap-6 w-full flex-col lg:flex-row">
                              <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex flex-col justify-center min-w-[200px] text-center lg:text-left">
                                <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">Saldo Geral Disponível</p>
                                <p className={`text-4xl font-black ${stats?.balance! < 0 ? 'text-red-500' : 'text-white'} tracking-tighter`}>
                                  R$ {stats?.balance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) || '0,00'}
                                </p>
                                {committedSummary.byFund.pdde_qualidade > 0 && (
                                  <button type="button" onClick={() => setActiveTab('payables')} className="mt-2 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[9px] font-black uppercase text-amber-300 hover:bg-amber-500/25 transition-all text-left">
                                    Fiado/A Pagar: R$ {committedSummary.byFund.pdde_qualidade.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} • Livre: R$ {((stats?.balance || 0) - committedSummary.byFund.pdde_qualidade).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                  </button>
                                )}
                              </div>

                              {/* CUSTEIO CARD (PDDE Qualidade) */}
                              {(() => {
                                const orcado = stats?.entriesCusteio || 0;
                                const gasto = stats?.expensesCusteio || 0;
                                const pct = orcado > 0 ? (gasto / orcado) * 100 : 0;
                                const saldoCusteio = orcado - gasto;
                                const color = pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'emerald';

                                return (
                                  <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex flex-col justify-center min-w-[250px]">
                                    <div className="flex justify-between items-center mb-3">
                                      <div className="flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full bg-${color}-500 ${pct >= 95 ? 'animate-pulse' : ''}`}></div>
                                        <p className="text-[10px] font-black text-white/60 uppercase tracking-widest">Saldo de Custeio</p>
                                      </div>
                                    </div>
                                    <div className="flex justify-between items-end mb-2">
                                      <p className={`text-xl font-black ${saldoCusteio < 0 ? 'text-red-400' : 'text-white'}`}>R$ {(saldoCusteio || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      <div className="text-right">
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Gasto: R$ {(gasto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Orçado: R$ {(orcado || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      </div>
                                    </div>
                                    <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden mt-3">
                                      <div className={`h-full bg-${color}-500 rounded-full transition-all duration-1000`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* CAPITAL CARD (PDDE Qualidade) */}
                              {(() => {
                                const orcado = stats?.entriesCapital || 0;
                                const gasto = stats?.expensesCapital || 0;
                                const pct = orcado > 0 ? (gasto / orcado) * 100 : 0;
                                const saldoCapital = orcado - gasto;
                                const color = pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'emerald';

                                return (
                                  <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex flex-col justify-center min-w-[250px]">
                                    <div className="flex justify-between items-center mb-3">
                                      <div className="flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full bg-${color}-500 ${pct >= 95 ? 'animate-pulse' : ''}`}></div>
                                        <p className="text-[10px] font-black text-white/60 uppercase tracking-widest">Saldo de Capital</p>
                                      </div>
                                    </div>
                                    <div className="flex justify-between items-end mb-2">
                                      <p className={`text-xl font-black ${saldoCapital < 0 ? 'text-red-400' : 'text-white'}`}>R$ {(saldoCapital || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      <div className="text-right">
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Gasto: R$ {(gasto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Orçado: R$ {(orcado || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      </div>
                                    </div>
                                    <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden mt-3">
                                      <div className={`h-full bg-${color}-500 rounded-full transition-all duration-1000`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>

                            {/* Ações Integradas com Detalhamento Custeio/Capital */}
                            <div className="flex gap-4 overflow-x-auto pb-2 custom-scrollbar">
                              {['Escola das Adolescências', 'Educação Conectada', 'Escola e Comunidade'].map(action => {
                                const actionTx = funds['pdde_qualidade'].transactions.filter(t => t.integratedAction === action);
                                const entries = actionTx.filter(t => t.type === 'ENTRY');
                                const expenses = actionTx.filter(t => t.type === 'EXPENSE');

                                const balance = actionTx.reduce((acc, t) => acc + (t.type === 'ENTRY' ? t.value : -t.value), 0);
                                
                                const entriesCusteio = entries.filter(t => t.group === 'CUSTEIO').reduce((acc, t) => acc + t.value, 0);
                                const expensesCusteio = expenses.filter(t => t.group === 'CUSTEIO').reduce((acc, t) => acc + t.value, 0);
                                const balanceCusteio = entriesCusteio - expensesCusteio;

                                const entriesCapital = entries.filter(t => t.group === 'CAPITAL').reduce((acc, t) => acc + t.value, 0);
                                const expensesCapital = expenses.filter(t => t.group === 'CAPITAL').reduce((acc, t) => acc + t.value, 0);
                                const balanceCapital = entriesCapital - expensesCapital;

                                return (
                                  <div key={action} className="bg-purple-500/10 p-5 rounded-[2rem] border border-purple-500/20 backdrop-blur-md min-w-[240px] flex flex-col">
                                    <p className="text-[9px] font-black text-purple-300 uppercase tracking-widest mb-3 line-clamp-1 border-b border-purple-500/10 pb-2" title={action}>{action}</p>
                                    
                                    <div className="space-y-3">
                                      <div className="flex justify-between items-end">
                                        <p className="text-[8px] font-bold text-white/40 uppercase">Saldo Total</p>
                                        <p className={`text-lg font-black ${balance < 0 ? 'text-red-400' : 'text-white'}`}>R$ {(balance || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      </div>

                                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-purple-500/10">
                                        <div>
                                          <p className="text-[7px] font-black text-blue-300 uppercase tracking-tighter">Custeio</p>
                                          <p className={`text-[11px] font-black ${balanceCusteio < 0 ? 'text-red-400' : 'text-blue-200'}`}>R$ {(balanceCusteio || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        </div>
                                        <div className="text-right">
                                          <p className="text-[7px] font-black text-amber-300 uppercase tracking-tighter">Capital</p>
                                          <p className={`text-[11px] font-black ${balanceCapital < 0 ? 'text-red-400' : 'text-amber-200'}`}>R$ {(balanceCapital || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ) : activeTab === 'merenda' ? (
                          <div className="flex gap-6 overflow-x-auto pb-2 custom-scrollbar flex-1">
                            <div className="bg-emerald-900/20 p-6 rounded-[2rem] border border-emerald-500/20 backdrop-blur-md flex-1 text-center flex flex-col justify-center min-w-[150px]">
                              <p className="text-[10px] font-black text-emerald-300 uppercase tracking-widest mb-1 flex items-center justify-center gap-2"><Building size={12} /> Saldo Federal</p>
                              <p className={`text-2xl font-black ${stats?.federalBalance! < 0 ? 'text-red-400' : 'text-emerald-400'}`}>R$ {stats?.federalBalance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) || '0,00'}</p>
                              {committedSummary.byFund.merenda_federal > 0 && (
                                <button type="button" onClick={() => setActiveTab('payables')} className="mt-2 px-2 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[9px] font-black uppercase text-amber-300 hover:bg-amber-500/25 transition-all">
                                  Fiado: R$ {committedSummary.byFund.merenda_federal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} • Livre: R$ {((stats?.federalBalance || 0) - committedSummary.byFund.merenda_federal).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </button>
                              )}
                            </div>
                            <div className="bg-blue-900/20 p-6 rounded-[2rem] border border-blue-500/20 backdrop-blur-md flex-1 text-center flex flex-col justify-center min-w-[150px]">
                              <p className="text-[10px] font-black text-blue-300 uppercase tracking-widest mb-1 flex items-center justify-center gap-2"><Flag size={12} /> Saldo Estadual</p>
                              <p className={`text-2xl font-black ${stats?.stateBalance! < 0 ? 'text-red-400' : 'text-blue-400'}`}>R$ {stats?.stateBalance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) || '0,00'}</p>
                              {committedSummary.byFund.merenda_estadual > 0 && (
                                <button type="button" onClick={() => setActiveTab('payables')} className="mt-2 px-2 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[9px] font-black uppercase text-amber-300 hover:bg-amber-500/25 transition-all">
                                  Fiado: R$ {committedSummary.byFund.merenda_estadual.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} • Livre: R$ {((stats?.stateBalance || 0) - committedSummary.byFund.merenda_estadual).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </button>
                              )}
                            </div>
                            <div className="bg-white/5 p-6 rounded-[2rem] border border-white/10 backdrop-blur-md flex-1 text-center flex flex-col justify-center min-w-[150px]">
                              <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">Saldo Total</p>
                              <p className={`text-2xl font-black ${stats?.balance! < 0 ? 'text-red-600' : 'text-white'}`}>R$ {stats?.balance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) || '0,00'}</p>
                            </div>
                          </div>
                        ) : activeTab === 'ru' ? (
                          /* PAINEL RECURSO ÚNICO COM SENTINELA DE BLINDAGEM PAF 2026 (R$ 510.236,42) */
                          <div className="space-y-6 flex-1 w-full">
                            {/* LINHA 1: CARDS DE SALDO E TETOS OFICIAIS */}
                            <div className="flex gap-6 w-full flex-col lg:flex-row">
                              {/* SALDO EM CONTA REAL */}
                              <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex flex-col justify-center min-w-[220px] text-center lg:text-left">
                                <div className="flex items-center justify-between mb-1">
                                  <p className="text-[10px] font-black text-white/40 uppercase tracking-widest">Saldo em Conta Real</p>
                                  <span className="text-[8px] font-black uppercase text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">Banco</span>
                                </div>
                                <p className={`text-3xl font-black ${stats?.balance! < 0 ? 'text-rose-400' : 'text-white'} tracking-tighter`}>
                                  R$ {stats?.balance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) || '0,00'}
                                </p>
                                <p className="text-[9px] text-white/40 font-bold uppercase mt-1">
                                  Entradas: R$ {(stats?.totalEntries || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </p>
                                {committedSummary.byFund.ru > 0 && (
                                  <button type="button" onClick={() => setActiveTab('payables')} className="mt-2 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[9px] font-black uppercase text-amber-300 hover:bg-amber-500/25 transition-all text-left">
                                    Fiado/A Pagar: R$ {committedSummary.byFund.ru.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} • Livre: R$ {((stats?.balance || 0) - committedSummary.byFund.ru).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                  </button>
                                )}
                              </div>

                              {/* CUSTEIO CARD (PAF 2026 - R$ 466.909,01) */}
                              {(() => {
                                const tetoCusteio = RU_OFFICIAL_BUDGET_2026.custeio;
                                const gasto = stats?.expensesCusteio || 0;
                                const pct = tetoCusteio > 0 ? (gasto / tetoCusteio) * 100 : 0;
                                const saldoTeto = tetoCusteio - gasto;
                                const color = pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'blue';

                                return (
                                  <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex flex-col justify-center min-w-[250px]">
                                    <div className="flex justify-between items-center mb-3">
                                      <div className="flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full bg-${color === 'blue' ? 'blue' : color === 'red' ? 'rose' : 'amber'}-500 ${pct >= 95 ? 'animate-pulse' : ''}`}></div>
                                        <p className="text-[10px] font-black text-white/60 uppercase tracking-widest">Saldo Custeio (PAF)</p>
                                      </div>
                                    </div>
                                    <div className="flex justify-between items-end mb-2">
                                      <div>
                                        <p className={`text-xl font-black ${saldoTeto < 0 ? 'text-rose-400' : 'text-white'}`}>R$ {(saldoTeto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        <p className="text-[9px] font-bold text-emerald-400 uppercase mt-0.5">
                                          Saldo Real (Entradas - Saídas): R$ {(((stats?.entriesCusteio || 0) - (stats?.expensesCusteio || 0))).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                        </p>
                                      </div>
                                      <div className="text-right">
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Gasto: R$ {(gasto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Teto: R$ {tetoCusteio.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      </div>
                                    </div>
                                    <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden">
                                      <div className={`h-full bg-${color === 'blue' ? 'blue' : color === 'red' ? 'rose' : 'amber'}-500 rounded-full transition-all duration-1000`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                                    </div>
                                    <div className="flex justify-between items-center mt-2">
                                      <p className={`text-[10px] font-black ${pct >= 95 ? 'text-rose-400' : pct >= 80 ? 'text-amber-400' : 'text-blue-400'}`}>{pct.toFixed(1)}% Usado</p>
                                      {pct >= 95 && <div className="flex items-center gap-1 text-rose-400"><AlertCircle size={10} /><span className="text-[8px] font-black uppercase">Estourando</span></div>}
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* CAPITAL CARD (PAF 2026 - R$ 43.327,41) */}
                              {(() => {
                                const tetoCapital = RU_OFFICIAL_BUDGET_2026.capital;
                                const gasto = stats?.expensesCapital || 0;
                                const pct = tetoCapital > 0 ? (gasto / tetoCapital) * 100 : 0;
                                const saldoTeto = tetoCapital - gasto;
                                const color = pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'purple';

                                return (
                                  <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex flex-col justify-center min-w-[250px]">
                                    <div className="flex justify-between items-center mb-3">
                                      <div className="flex items-center gap-2">
                                        <div className={`w-2 h-2 rounded-full bg-${color === 'purple' ? 'purple' : color === 'red' ? 'rose' : 'amber'}-500 ${pct >= 95 ? 'animate-pulse' : ''}`}></div>
                                        <p className="text-[10px] font-black text-white/60 uppercase tracking-widest">Saldo Capital (Permanente)</p>
                                      </div>
                                    </div>
                                    <div className="flex justify-between items-end mb-2">
                                      <div>
                                        <p className={`text-xl font-black ${saldoTeto < 0 ? 'text-rose-400' : 'text-white'}`}>R$ {(saldoTeto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        <p className="text-[9px] font-bold text-amber-300 uppercase mt-0.5">
                                          Saldo Real (Entradas - Saídas): R$ {(((stats?.entriesCapital || 0) - (stats?.expensesCapital || 0))).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                        </p>
                                      </div>
                                      <div className="text-right">
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Gasto: R$ {(gasto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                        <p className="text-[9px] font-bold text-white/40 uppercase">Teto: R$ {tetoCapital.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                      </div>
                                    </div>
                                    <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden">
                                      <div className={`h-full bg-${color === 'purple' ? 'purple' : color === 'red' ? 'rose' : 'amber'}-500 rounded-full transition-all duration-1000`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                                    </div>
                                    <div className="flex justify-between items-center mt-2">
                                      <p className={`text-[10px] font-black ${pct >= 95 ? 'text-rose-400' : pct >= 80 ? 'text-amber-400' : 'text-purple-400'}`}>{pct.toFixed(1)}% Usado</p>
                                      {pct >= 95 && <div className="flex items-center gap-1 text-rose-400"><AlertCircle size={10} /><span className="text-[8px] font-black uppercase">Estourando</span></div>}
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>

                            {/* LINHA 2: BANNER SENTINELA DE BLINDAGEM ORÇAMENTÁRIA & SIMULADOR */}
                            {(() => {
                              const totalGasto = stats?.totalExpenses || 0;
                              const tetoTotal = RU_OFFICIAL_BUDGET_2026.total;
                              const pctTotal = tetoTotal > 0 ? (totalGasto / tetoTotal) * 100 : 0;
                              const saldoGeralTeto = tetoTotal - totalGasto;
                              const saldoBanco = stats?.balance || 0;

                              const isDanger = saldoBanco < 0 || pctTotal >= 95;
                              const isCritical = pctTotal >= 85 && !isDanger;
                              const isWarning = pctTotal >= 70 && !isCritical && !isDanger;

                              // Detecção das parcelas creditadas
                              const ruTxs = funds['ru']?.transactions || [];
                              const p1 = ruTxs.some(t => t.type === 'ENTRY' && t.description?.toUpperCase().includes('1ª PARCELA'));
                              const p2 = ruTxs.some(t => t.type === 'ENTRY' && t.description?.toUpperCase().includes('2ª PARCELA'));
                              const p3 = ruTxs.some(t => t.type === 'ENTRY' && t.description?.toUpperCase().includes('3ª PARCELA'));
                              const p4 = ruTxs.some(t => t.type === 'ENTRY' && t.description?.toUpperCase().includes('4ª PARCELA'));

                              return (
                                <div className={`p-6 rounded-[2.5rem] border shadow-2xl backdrop-blur-md flex flex-col xl:flex-row gap-6 items-center justify-between transition-all ${
                                  isDanger
                                    ? 'bg-rose-950/40 border-rose-500/40'
                                    : isCritical
                                    ? 'bg-orange-950/40 border-orange-500/40'
                                    : isWarning
                                    ? 'bg-amber-950/40 border-amber-500/40'
                                    : 'bg-gradient-to-r from-blue-950/60 to-indigo-950/60 border-blue-500/30'
                                }`}>
                                  {/* Info Sentinela & Semáforo */}
                                  <div className="space-y-2 flex-1">
                                    <div className="flex flex-wrap items-center gap-2.5">
                                      <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 ${
                                        isDanger
                                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                          : isCritical
                                          ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                                          : isWarning
                                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                      }`}>
                                        <ShieldCheck size={12} />
                                        {isDanger
                                          ? 'ZONA DE PERIGO • RISCO DE INSOLVÊNCIA'
                                          : isCritical
                                          ? 'ZONA CRÍTICA • MAIS DE 85% CONSUMIDO'
                                          : isWarning
                                          ? 'ZONA DE ATENÇÃO • MODERE NOVOS GASTOS'
                                          : 'ZONA SEGURA • GESTÃO EQUILIBRADA'}
                                      </span>

                                      <span className="text-[10px] font-bold text-white/50">
                                        Teto Homologado: <strong>R$ {tetoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                                      </span>
                                    </div>

                                    <p className="text-xs text-slate-200 leading-relaxed font-medium">
                                      {isDanger
                                        ? '⚠️ Atenção Máxima: Saldo bancário negativo ou consumo acima de 95% do teto. Não autorize novos empenhos sem reprogramação.'
                                        : isCritical
                                        ? '⚡ Alerta Preventivo: Você já utilizou mais de 85% do teto anual do PAF. Guarde reserva para contas essenciais da escola.'
                                        : isWarning
                                        ? '💡 Aviso de Consumo: Acompanhe o calendário de repasses para não antecipar despesas antes da entrada das próximas cotas.'
                                        : '✅ Gestão Saudável: O ritmo de execução financeira está dentro dos parâmetros normativos da SEDUC-MT.'}
                                    </p>

                                    {/* MONITOR DAS 4 PARCELAS */}
                                    <div className="pt-2 flex flex-wrap items-center gap-2">
                                      <span className="text-[9px] font-black uppercase text-white/40 mr-1">Repasses Trimestrais:</span>
                                      <span className={`px-2.5 py-1 rounded-xl text-[9px] font-black uppercase inline-flex items-center gap-1 border ${
                                        p1 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-white/5 text-white/40 border-white/10'
                                      }`}>
                                        {p1 ? '✓ 1ª Parcela (Creditada)' : '⏳ 1ª Parcela'}
                                      </span>
                                      <span className={`px-2.5 py-1 rounded-xl text-[9px] font-black uppercase inline-flex items-center gap-1 border ${
                                        p2 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-white/5 text-white/40 border-white/10'
                                      }`}>
                                        {p2 ? '✓ 2ª Parcela (Creditada)' : '⏳ 2ª Parcela'}
                                      </span>
                                      <span className={`px-2.5 py-1 rounded-xl text-[9px] font-black uppercase inline-flex items-center gap-1 border ${
p3 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-white/5 text-white/40 border-white/10'
                                      }`}>
                                        {p3 ? '✓ 3ª Parcela (Creditada)' : '⏳ 3ª Parcela'}
                                      </span>
                                      <span className={`px-2.5 py-1 rounded-xl text-[9px] font-black uppercase inline-flex items-center gap-1 border ${
                                        p4 ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-white/5 text-white/40 border-white/10'
                                      }`}>
                                        {p4 ? '✓ 4ª Parcela (Creditada)' : '⏳ 4ª Parcela'}
                                      </span>
                                    </div>
                                  </div>

                                  {/* BOTÃO DO SIMULADOR CUSTEIO VS CAPITAL */}
                                  <div className="shrink-0 w-full xl:w-auto">
                                    <button
                                      type="button"
                                      onClick={() => setIsSimulatorOpen(true)}
                                      className="w-full xl:w-auto px-6 py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all shadow-xl shadow-blue-600/30 flex items-center justify-center gap-2.5 active:scale-95 border border-blue-400/30"
                                    >
                                      <Scale size={18} className="text-blue-200" />
                                      <span>Simular Compra (Custeio vs Capital)</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        ) : (
                          <div className="flex gap-6 w-full flex-col lg:flex-row">
                            <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex flex-col justify-center min-w-[220px] text-center lg:text-left">
                              <p className="text-[10px] font-black text-white/40 uppercase tracking-widest mb-1">Saldo Geral Disponível</p>
                              <p className={`text-4xl font-black ${stats?.balance! < 0 ? 'text-red-500' : 'text-white'} tracking-tighter`}>
                                R$ {stats?.balance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) || '0,00'}
                              </p>
                              <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between text-[9px] font-bold uppercase gap-2">
                                <span className="text-emerald-400">Entradas: R$ {(stats?.totalEntries || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                <span className="text-red-400">Saídas: R$ {(stats?.totalExpenses || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                              </div>
                              {committedSummary.byFund.pdde_basico > 0 && (
                                <button type="button" onClick={() => setActiveTab('payables')} className="mt-2 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[9px] font-black uppercase text-amber-300 hover:bg-amber-500/25 transition-all text-left">
                                  Fiado/A Pagar: R$ {committedSummary.byFund.pdde_basico.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} • Livre: R$ {((stats?.balance || 0) - committedSummary.byFund.pdde_basico).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </button>
                              )}
                            </div>
                            
                            {/* CUSTEIO CARD (SALDO REAL: ENTRADAS LANÇADAS - SAÍDAS) */}
                            {(() => {
                              const entradas = stats?.entriesCusteio || 0;
                              const saidas = stats?.expensesCusteio || 0;
                              const pct = entradas > 0 ? (saidas / entradas) * 100 : 0;
                              const saldoRealCusteio = entradas - saidas;
                              const color = pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'emerald';
                              
                              return (
                                <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex flex-col justify-center min-w-[250px]">
                                  <div className="flex justify-between items-center mb-3">
                                    <div className="flex items-center gap-2">
                                      <div className={`w-2 h-2 rounded-full bg-${color}-500 ${pct >= 95 ? 'animate-pulse' : ''}`}></div>
                                      <p className="text-[10px] font-black text-white/70 uppercase tracking-widest">Saldo Real de Custeio</p>
                                    </div>
                                    <span className="text-[8px] font-black uppercase text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                                      Entradas - Saídas
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-end mb-2">
                                    <p className={`text-2xl font-black ${saldoRealCusteio < 0 ? 'text-red-400' : 'text-white'} tracking-tight`}>
                                      R$ {(saldoRealCusteio || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </p>
                                    <div className="text-right space-y-0.5">
                                      <p className="text-[9px] font-bold text-emerald-400 uppercase">
                                        Entradas: R$ {(entradas || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                      </p>
                                      <p className="text-[9px] font-bold text-red-400 uppercase">
                                        Saídas: R$ {(saidas || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden">
                                    <div className={`h-full bg-${color}-500 rounded-full transition-all duration-1000`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                                  </div>
                                  <div className="flex justify-between items-center mt-2">
                                    <p className={`text-[10px] font-black ${pct >= 95 ? 'text-red-400' : pct >= 80 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                      {pct.toFixed(1)}% Consumido das Entradas
                                    </p>
                                    {pct >= 95 && <div className="flex items-center gap-1 text-red-500"><AlertCircle size={10} /><span className="text-[8px] font-black uppercase">Estourando</span></div>}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* CAPITAL CARD (SALDO REAL: ENTRADAS LANÇADAS - SAÍDAS) */}
                            {(() => {
                              const entradas = stats?.entriesCapital || 0;
                              const saidas = stats?.expensesCapital || 0;
                              const pct = entradas > 0 ? (saidas / entradas) * 100 : 0;
                              const saldoRealCapital = entradas - saidas;
                              const color = pct >= 95 ? 'red' : pct >= 80 ? 'amber' : 'emerald';
                              
                              return (
                                <div className="bg-white/5 p-6 rounded-[2.5rem] border border-white/10 shadow-xl backdrop-blur-md flex-1 flex flex-col justify-center min-w-[250px]">
                                  <div className="flex justify-between items-center mb-3">
                                    <div className="flex items-center gap-2">
                                      <div className={`w-2 h-2 rounded-full bg-${color}-500 ${pct >= 95 ? 'animate-pulse' : ''}`}></div>
                                      <p className="text-[10px] font-black text-white/70 uppercase tracking-widest">Saldo Real de Capital</p>
                                    </div>
                                    <span className="text-[8px] font-black uppercase text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                                      Entradas - Saídas
                                    </span>
                                  </div>
                                  <div className="flex justify-between items-end mb-2">
                                    <p className={`text-2xl font-black ${saldoRealCapital < 0 ? 'text-red-400' : 'text-white'} tracking-tight`}>
                                      R$ {(saldoRealCapital || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </p>
                                    <div className="text-right space-y-0.5">
                                      <p className="text-[9px] font-bold text-emerald-400 uppercase">
                                        Entradas: R$ {(entradas || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                      </p>
                                      <p className="text-[9px] font-bold text-red-400 uppercase">
                                        Saídas: R$ {(saidas || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden">
                                    <div className={`h-full bg-${color}-500 rounded-full transition-all duration-1000`} style={{ width: `${Math.min(pct, 100)}%` }}></div>
                                  </div>
                                  <div className="flex justify-between items-center mt-2">
                                    <p className={`text-[10px] font-black ${pct >= 95 ? 'text-red-400' : pct >= 80 ? 'text-amber-400' : 'text-emerald-400'}`}>
                                      {pct.toFixed(1)}% Consumido das Entradas
                                    </p>
                                    {pct >= 95 && <div className="flex items-center gap-1 text-red-500"><AlertCircle size={10} /><span className="text-[8px] font-black uppercase">Estourando</span></div>}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>

                      <div className="bg-white/5 p-8 rounded-[2.5rem] border border-white/10 shadow-xl space-y-6 backdrop-blur-md">
                        <div className="flex flex-wrap justify-between items-center gap-4 border-b border-white/5 pb-6">
                          <div className="flex items-center gap-3">
                            <h3 className="text-lg font-black text-white uppercase tracking-tight flex items-center gap-2"><ArrowRightLeft className="text-blue-400" size={20} /> Livro Caixa</h3>
                            <button
                              type="button"
                              onClick={() => setShowCategorySummaryPanel(prev => !prev)}
                              className={`px-3 py-1.5 rounded-xl text-[9px] font-black uppercase tracking-wider border transition-all flex items-center gap-1.5 no-print cursor-pointer ${
                                showCategorySummaryPanel
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40 shadow-sm'
                                  : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/10 hover:text-white'
                              }`}
                              title="Ver soma consolidada de todas as categorias contábeis (entradas e saídas)"
                            >
                              <PieChart size={13} /> Resumo por Categoria ({categoryExpensesSummary.length})
                            </button>
                          </div>
                          <div className="flex items-center gap-3">
                             {/* [NOVO] Barra de Filtros Completa para Submódulos */}
                             <div className="flex flex-wrap items-center gap-2 bg-white/5 p-1.5 rounded-2xl border border-white/10 no-print">
                                <div className="relative">
                                   <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20" size={14} />
                                   <input 
                                      type="text" 
                                      placeholder="Fornecedor / Descrição..." 
                                      value={filters.search}
                                      onChange={e => setFilters({...filters, search: e.target.value})}
                                      className="bg-transparent pl-9 pr-3 py-2 text-[10px] font-bold text-white outline-none w-32 focus:w-44 transition-all placeholder-white/20"
                                   />
                                </div>

                                <div className="relative border-l border-white/10">
                                   <Hash className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20" size={14} />
                                   <input 
                                      type="text" 
                                      placeholder="Nota..." 
                                      value={filters.invoice}
                                      onChange={e => setFilters({...filters, invoice: e.target.value})}
                                      className="bg-transparent pl-9 pr-3 py-2 text-[10px] font-bold text-white outline-none w-20 focus:w-28 transition-all placeholder-white/20"
                                   />
                                </div>

                                {/* Filtro: Entrada vs Saída */}
                                <div className="relative border-l border-white/10">
                                   <select
                                      value={filters.type}
                                      onChange={e => setFilters({...filters, type: e.target.value})}
                                      className="bg-transparent px-3 py-2 text-[10px] font-black uppercase text-blue-300 outline-none cursor-pointer"
                                   >
                                      <option value="ALL" className="bg-gray-900 text-white">Todas Operações (Entrada / Saída)</option>
                                      <option value="ENTRY" className="bg-gray-900 text-emerald-400">📥 Entradas (Receitas / Repasses)</option>
                                      <option value="EXPENSE" className="bg-gray-900 text-red-400">📤 Saídas (Despesas / Pagamentos)</option>
                                   </select>
                                </div>

                                {/* Filtro: Origem Federal vs Estadual */}
                                <div className="relative border-l border-white/10">
                                   <select
                                      value={filters.fundingSource}
                                      onChange={e => setFilters({...filters, fundingSource: e.target.value})}
                                      className="bg-transparent px-3 py-2 text-[10px] font-black uppercase text-purple-300 outline-none cursor-pointer"
                                   >
                                      <option value="ALL" className="bg-gray-900 text-white">Todas Origens (Federal / Estadual)</option>
                                      <option value="FEDERAL" className="bg-gray-900 text-emerald-300">🏛️ Federal (PDDE / PNAE)</option>
                                      <option value="ESTADUAL" className="bg-gray-900 text-indigo-300">🏢 Estadual (RU / FANTE)</option>
                                   </select>
                                </div>

                                {/* Filtro: Custeio vs Capital */}
                                <div className="relative border-l border-white/10">
                                   <select
                                      value={filters.group}
                                      onChange={e => setFilters({...filters, group: e.target.value})}
                                      className="bg-transparent px-3 py-2 text-[10px] font-black uppercase text-amber-300 outline-none cursor-pointer"
                                   >
                                      <option value="ALL" className="bg-gray-900 text-white">Custeio & Capital</option>
                                      <option value="CUSTEIO" className="bg-gray-900 text-blue-300">⚙️ Custeio</option>
                                      <option value="CAPITAL" className="bg-gray-900 text-amber-300">🏛️ Capital</option>
                                   </select>
                                </div>

                                {/* Filtro: Categoria Contábil */}
                                <div className="relative border-l border-white/10">
                                   <select
                                      value={filters.category}
                                      onChange={e => setFilters({...filters, category: e.target.value})}
                                      className="bg-transparent px-3 py-2 text-[10px] font-black uppercase text-emerald-300 outline-none cursor-pointer max-w-[260px] truncate"
                                      title="Filtrar por Categoria Contábil"
                                   >
                                      <option value="ALL" className="bg-gray-900 text-white">📁 Todas Categorias Contábeis</option>
                                      {categoryExpensesSummary.map(c => (
                                         <option
                                            key={c.category}
                                            value={c.category}
                                            className={`bg-gray-900 ${c.totalEntry > 0 && c.totalExpense === 0 ? 'text-emerald-300' : c.totalExpense > 0 && c.totalEntry === 0 ? 'text-rose-300' : 'text-blue-300'}`}
                                         >
                                            {formatCategoryOptionLabel(c)}
                                         </option>
                                      ))}
                                   </select>
                                </div>

                                <div className="relative border-l border-white/10">
                                   <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-white/20" size={14} />
                                   <input 
                                      type="date" 
                                      value={filters.date}
                                      onChange={e => setFilters({...filters, date: e.target.value})}
                                      className="bg-transparent pl-9 pr-3 py-2 text-[10px] font-bold text-white outline-none w-28 invert opacity-50 focus:opacity-100 transition-all"
                                   />
                                </div>

                                {(filters.search || filters.invoice || filters.value || filters.date || filters.type !== 'ALL' || filters.fundingSource !== 'ALL' || filters.group !== 'ALL' || filters.category !== 'ALL') && (
                                   <button 
                                      onClick={() => setFilters({ search: '', invoice: '', value: '', date: '', type: 'ALL', fundingSource: 'ALL', group: 'ALL', category: 'ALL' })}
                                      className="p-2 text-red-400 hover:bg-red-500/10 rounded-xl transition-all flex items-center gap-1 text-[9px] font-black uppercase"
                                      title="Limpar Filtros"
                                   >
                                      <X size={14} /> Limpar
                                   </button>
                                )}
                             </div>

                             <button onClick={() => {
                               setEditingTx(null);
                               setNewTx({ description: '', invoiceNumber: '', receiptNumber: '', invoiceDate: '', value: '', type: 'EXPENSE', group: 'CUSTEIO', category: '', integratedAction: '', fundingSource: '', isFamilyAgriculture: false, isIndividualProducer: false, date: getLocalDateString(), time: getLocalTimeString() });
                               setIsModalOpen(true);
                             }} className={`px-6 py-2.5 ${funds[activeTab].color === 'purple' ? 'bg-purple-600' : funds[activeTab].color === 'emerald' ? 'bg-emerald-600' : 'bg-blue-600'} text-white rounded-xl text-[10px] font-black uppercase flex items-center gap-2 hover:opacity-90 transition-all shadow-lg`}><Plus size={16} /> Novo Lançamento</button>
                          </div>
                        </div>

                        {/* PAINEL EXPANSÍVEL: RESUMO CONSOLIDADO POR CATEGORIA CONTÁBIL */}
                        {showCategorySummaryPanel && (
                          <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-5 space-y-4 animate-in fade-in no-print">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                              <div>
                                <h4 className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
                                  <PieChart size={15} className="text-emerald-400" /> Soma por Categoria Contábil — {funds[activeTab]?.name}
                                </h4>
                                <p className="text-[10px] text-white/50 font-semibold mt-0.5">
                                  Clique em qualquer categoria abaixo para filtrar automaticamente o Livro Caixa
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setShowCategorySummaryPanel(false)}
                                className="px-2.5 py-1 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white rounded-lg text-[9px] font-black uppercase flex items-center gap-1"
                              >
                                <X size={12} /> Fechar
                              </button>
                            </div>

                            {categoryExpensesSummary.length > 0 ? (
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[340px] overflow-y-auto pr-1">
                                {categoryExpensesSummary.map(catItem => {
                                  const isSelected = filters.category !== 'ALL' && filters.category.trim().toUpperCase() === catItem.category.trim().toUpperCase();
                                  const isEntryOnly = catItem.totalEntry > 0 && catItem.totalExpense === 0;
                                  const isExpenseOnly = catItem.totalExpense > 0 && catItem.totalEntry === 0;
                                  return (
                                    <button
                                      key={catItem.category}
                                      type="button"
                                      onClick={() =>
                                        setFilters(prev => ({
                                          ...prev,
                                          category: isSelected ? 'ALL' : catItem.category
                                        }))
                                      }
                                      className={`text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                                        isSelected
                                          ? 'bg-emerald-500/20 border-emerald-400/60 ring-1 ring-emerald-400/40'
                                          : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                                      }`}
                                    >
                                      <div className="flex items-start justify-between gap-2">
                                        <span className="text-[10px] font-black text-white uppercase leading-tight line-clamp-2">
                                          {catItem.category}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-black text-white/70 shrink-0">
                                          {catItem.count}x
                                        </span>
                                      </div>

                                      <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
                                        {isEntryOnly ? (
                                          <div>
                                            <span className="text-[8px] font-black uppercase tracking-wider text-emerald-400/80 block">Total Entrou</span>
                                            <span className="text-sm font-black text-emerald-400">
                                              + R$ {catItem.totalEntry.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                          </div>
                                        ) : isExpenseOnly ? (
                                          <div>
                                            <span className="text-[8px] font-black uppercase tracking-wider text-red-400/80 block">Total Saiu</span>
                                            <span className="text-sm font-black text-red-400">
                                              - R$ {catItem.totalExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="flex items-center gap-3 text-xs font-black">
                                            <span className="text-emerald-400">
                                              +R$ {catItem.totalEntry.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                            <span className="text-red-400">
                                              -R$ {catItem.totalExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                          </div>
                                        )}
                                      </div>

                                      {(catItem.federalEntry > 0 || catItem.estadualEntry > 0 || catItem.federalExpense > 0 || catItem.estadualExpense > 0) && (
                                        <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap gap-2 text-[9px] font-bold">
                                          {(catItem.federalEntry > 0 || catItem.federalExpense > 0) && (
                                            <span className="text-emerald-300/90">
                                              Federal: R$ {(isEntryOnly ? catItem.federalEntry : isExpenseOnly ? catItem.federalExpense : catItem.federalEntry - catItem.federalExpense).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                          )}
                                          {(catItem.estadualEntry > 0 || catItem.estadualExpense > 0) && (
                                            <span className="text-indigo-300/90">
                                              Estadual: R$ {(isEntryOnly ? catItem.estadualEntry : isExpenseOnly ? catItem.estadualExpense : catItem.estadualEntry - catItem.estadualExpense).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                            </span>
                                          )}
                                        </div>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-xs text-white/40 font-bold text-center py-4 uppercase">
                                Nenhum lançamento registrado neste recurso ainda.
                              </p>
                            )}
                          </div>
                        )}

                        {/* BANNER DE SOMA AUTOMÁTICA QUANDO QUALQUER FILTRO (EX: CATEGORIA CONTÁBIL / RENDIMENTO) ESTIVER ATIVO */}
                        {filteredLivroCaixaTotals.hasActiveFilters && (
                          <div className="bg-gradient-to-r from-emerald-500/10 via-blue-500/10 to-indigo-500/10 border border-emerald-500/30 rounded-2xl p-5 space-y-4 animate-in fade-in">
                            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <div className="p-2.5 bg-emerald-500/20 rounded-xl text-emerald-400 shrink-0">
                                  <FolderCheck size={20} />
                                </div>
                                <div>
                                  <span className="text-[9px] font-black uppercase tracking-widest text-emerald-400 block">
                                    Soma Automática do Recorte Filtrado • {filteredLivroCaixaTotals.totalCount} lançamento{filteredLivroCaixaTotals.totalCount !== 1 ? 's' : ''}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    {filters.category !== 'ALL' && (
                                      <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-black text-white uppercase">
                                        📁 {filters.category}
                                      </span>
                                    )}
                                    {filters.fundingSource !== 'ALL' && (
                                      <span className="px-2 py-0.5 rounded-lg bg-purple-500/20 border border-purple-400/40 text-[10px] font-black text-purple-200 uppercase">
                                        {filters.fundingSource}
                                      </span>
                                    )}
                                    {filters.type !== 'ALL' && (
                                      <span className="px-2 py-0.5 rounded-lg bg-blue-500/20 border border-blue-400/40 text-[10px] font-black text-blue-200 uppercase">
                                        {filters.type === 'ENTRY' ? 'Entradas' : 'Saídas'}
                                      </span>
                                    )}
                                    {filters.group !== 'ALL' && (
                                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-[10px] font-black text-amber-200 uppercase">
                                        {filters.group}
                                      </span>
                                    )}
                                    {filters.search && (
                                      <span className="px-2 py-0.5 rounded-lg bg-white/10 text-[10px] font-bold text-white/80">
                                        Busca: "{filters.search}"
                                      </span>
                                    )}
                                    {filters.date && (
                                      <span className="px-2 py-0.5 rounded-lg bg-white/10 text-[10px] font-bold text-white/80">
                                        Data: {filters.date.split('-').reverse().join('/')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => setFilters({ search: '', invoice: '', value: '', date: '', type: 'ALL', fundingSource: 'ALL', group: 'ALL', category: 'ALL' })}
                                className="px-3.5 py-1.5 bg-white/10 hover:bg-white/15 text-white border border-white/20 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shrink-0 cursor-pointer flex items-center gap-1 no-print"
                              >
                                <X size={12} /> Limpar Filtros
                              </button>
                            </div>

                            {/* Cards de Soma: Total Entrou | Total Saiu | Saldo do Recorte */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3.5">
                                <span className="text-[9px] font-black uppercase tracking-widest text-emerald-300/80 flex items-center gap-1">
                                  <TrendingUp size={12} /> Total Entradas (Quanto Entrou)
                                </span>
                                <p className="text-xl font-black text-emerald-400 mt-1">
                                  R$ {filteredLivroCaixaTotals.totalEntry.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </p>
                                <div className="text-[10px] text-emerald-200/70 font-bold mt-1 flex flex-wrap gap-2">
                                  <span>{filteredLivroCaixaTotals.entryCount} entrada{filteredLivroCaixaTotals.entryCount !== 1 ? 's' : ''}</span>
                                  {filteredLivroCaixaTotals.federalEntry > 0 && (
                                    <span className="text-emerald-300">• Federal: R$ {filteredLivroCaixaTotals.federalEntry.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                  )}
                                  {filteredLivroCaixaTotals.estadualEntry > 0 && (
                                    <span className="text-indigo-300">• Estadual: R$ {filteredLivroCaixaTotals.estadualEntry.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                  )}
                                </div>
                              </div>

                              <div className="bg-red-500/10 border border-red-500/25 rounded-xl p-3.5">
                                <span className="text-[9px] font-black uppercase tracking-widest text-red-300/80 flex items-center gap-1">
                                  <TrendingDown size={12} /> Total Saídas (Quanto Saiu)
                                </span>
                                <p className="text-xl font-black text-red-400 mt-1">
                                  R$ {filteredLivroCaixaTotals.totalExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </p>
                                <div className="text-[10px] text-red-200/70 font-bold mt-1 flex flex-wrap gap-2">
                                  <span>{filteredLivroCaixaTotals.expenseCount} saída{filteredLivroCaixaTotals.expenseCount !== 1 ? 's' : ''}</span>
                                  {filteredLivroCaixaTotals.federalExpense > 0 && (
                                    <span className="text-emerald-300">• Federal: R$ {filteredLivroCaixaTotals.federalExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                  )}
                                  {filteredLivroCaixaTotals.estadualExpense > 0 && (
                                    <span className="text-indigo-300">• Estadual: R$ {filteredLivroCaixaTotals.estadualExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                  )}
                                </div>
                              </div>

                              <div className="bg-white/5 border border-white/15 rounded-xl p-3.5">
                                <span className="text-[9px] font-black uppercase tracking-widest text-blue-300/80 flex items-center gap-1">
                                  <Calculator size={12} /> Saldo Líquido do Filtro
                                </span>
                                <p className={`text-xl font-black mt-1 ${filteredLivroCaixaTotals.netBalance >= 0 ? 'text-blue-300' : 'text-red-400'}`}>
                                  R$ {filteredLivroCaixaTotals.netBalance.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </p>
                                <div className="text-[10px] text-white/50 font-bold mt-1">
                                  Entradas − Saídas dos itens listados
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] border-collapse">
                            <thead><tr className="text-white/40 border-b border-white/5"><th className="px-6 py-4 font-black uppercase tracking-widest">Data Op.</th><th className="px-6 py-4 font-black uppercase tracking-widest">Descrição / NF</th><th className="px-6 py-4 font-black uppercase tracking-widest text-center">Grupo / AF</th><th className="px-6 py-4 font-black uppercase tracking-widest text-right">Valor</th><th className="px-6 py-4 font-black uppercase tracking-widest text-center">Docs</th></tr></thead>
                            <tbody className="divide-y divide-white/5">
                              {activeFundTransactions.map((t) => (
                                <tr key={t.id} className="hover:bg-white/5 transition-colors">
                                  <td className="px-6 py-4 font-bold text-white/50">
                                    {t.date ? t.date.split('-').reverse().join('/') : ''}
                                    <span className="block text-[9px] opacity-50 mt-0.5">{t.time || ''}</span>
                                  </td>
                                  <td className="px-6 py-4">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <p className="font-black text-white uppercase leading-tight">{t.description}</p>
                                      {t.invoiceNumber && <span className="bg-white/10 text-white/60 px-1.5 py-0.5 rounded text-[8px] font-black border border-white/10">NF: {t.invoiceNumber} {t.invoiceDate ? `(${t.invoiceDate.split('-').reverse().join('/')})` : ''}</span>}
                                      {t.receiptNumber && <span className="bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded text-[8px] font-black border border-emerald-500/20">Comp: {t.receiptNumber}</span>}
                                    </div>
                                    <div className="flex items-center gap-2 mt-1"><span className="text-[8px] text-white/30 font-bold uppercase">{t.category}</span>{t.integratedAction && <span className="text-[8px] bg-purple-500/10 text-purple-300 px-1.5 py-0.5 rounded font-black uppercase border border-purple-500/20">{t.integratedAction}</span>}</div>
                                  </td>
                                  <td className="px-6 py-4 text-center space-y-1">
                                    <span className={`px-2 py-0.5 rounded font-black text-[7px] uppercase border ${t.group === 'CAPITAL' ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' : 'bg-blue-500/10 text-blue-300 border-blue-500/20'}`}>{t.group}</span>
                                    {t.fundingSource && <span className={`px-2 py-0.5 rounded font-black text-[7px] uppercase border ml-1 ${t.fundingSource === 'FEDERAL' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' : 'bg-indigo-500/10 text-indigo-300 border-indigo-500/20'}`}>{t.fundingSource}</span>}
                                    {t.isFamilyAgriculture && <span className={`px-2 py-0.5 rounded font-black text-[7px] uppercase border ml-1 ${t.isIndividualProducer ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'}`}>{t.isIndividualProducer ? '[AF-IND]' : '[AF-COOP]'}</span>}
                                  </td>
                                  <td className="px-6 py-4 text-right font-black"><span className={t.type === 'ENTRY' ? 'text-emerald-400' : 'text-red-400'}>R$ {(t.value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span></td>
                                  <td className="px-6 py-4 text-center">
                                    <div className="flex items-center justify-center gap-2">
                                      <button
                                        onClick={() => {
                                          setEditingTx(t);
                                          setNewTx({
                                            description: t.description,
                                            invoiceNumber: t.invoiceNumber || '',
                                            receiptNumber: t.receiptNumber || '',
                                            invoiceDate: t.invoiceDate || '',
                                            value: t.value.toString(),
                                            type: t.type,
                                            group: t.group,
                                            category: t.category,
                                            integratedAction: t.integratedAction || '',
                                            fundingSource: t.fundingSource || '',
                                            isFamilyAgriculture: t.isFamilyAgriculture || false,
                                            isIndividualProducer: t.isIndividualProducer || false,
                                            date: t.date,
                                            time: t.time || ''
                                          });
                                          setIsModalOpen(true);
                                        }}
                                        className="p-2 bg-white/5 text-white/40 rounded-lg hover:bg-white/10 hover:text-white transition-all shadow-sm"
                                        title="Editar Lançamento"
                                      >
                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><path d="m15 5 4 4" /></svg>
                                      </button>
                                      <button
                                        onClick={() => handleDeleteTransaction(t.id)}
                                        className="p-2 bg-red-500/10 text-red-400 rounded-lg hover:bg-red-600 hover:text-white transition-all shadow-sm"
                                        title="Excluir Lançamento"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                      {t.receiptUrl ? (
                                        <a href={t.receiptUrl} target="_blank" rel="noopener noreferrer" className="p-2 bg-blue-500/10 text-blue-400 rounded-lg hover:bg-blue-600 hover:text-white transition-all shadow-sm" title="Visualizar Nota Fiscal">
                                          <FileText size={14} />
                                        </a>
                                      ) : (
                                        <span className="p-2 text-white/10" title="Sem Nota Anexada"><FileText size={14} /></span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                              {activeFundTransactions.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="px-6 py-10 text-center text-white/40 font-bold uppercase text-xs">
                                    Nenhum lançamento encontrado para os filtros selecionados.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                            {activeFundTransactions.length > 0 && (
                              <tfoot className="border-t-2 border-white/15 bg-white/[0.04]">
                                <tr>
                                  <td colSpan={3} className="px-6 py-4">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-white/70">
                                      Total dos {filteredLivroCaixaTotals.totalCount} lançamento{filteredLivroCaixaTotals.totalCount !== 1 ? 's' : ''} exibido{filteredLivroCaixaTotals.totalCount !== 1 ? 's' : ''}
                                    </span>
                                    <div className="flex flex-wrap gap-3 mt-1 text-[10px] font-bold">
                                      <span className="text-emerald-400">
                                        Entradas: + R$ {filteredLivroCaixaTotals.totalEntry.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} ({filteredLivroCaixaTotals.entryCount})
                                      </span>
                                      <span className="text-red-400">
                                        Saídas: - R$ {filteredLivroCaixaTotals.totalExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} ({filteredLivroCaixaTotals.expenseCount})
                                      </span>
                                    </div>
                                  </td>
                                  <td className="px-6 py-4 text-right font-black">
                                    <span className="block text-[8px] uppercase tracking-widest text-white/40">Saldo Exibido</span>
                                    <span className={`text-sm ${filteredLivroCaixaTotals.netBalance >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                      R$ {filteredLivroCaixaTotals.netBalance.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </span>
                                  </td>
                                  <td></td>
                                </tr>
                              </tfoot>
                            )}
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === 'dashboard' && (
                    <div className="space-y-8 animate-in fade-in duration-500">
                      <div className="bg-gradient-to-r from-blue-900/50 to-blue-800/50 backdrop-blur-xl p-10 rounded-[2.5rem] text-white flex flex-col md:flex-row items-center justify-between gap-8 relative overflow-hidden shadow-2xl border border-white/10">
                        <div className="absolute top-0 right-0 p-10 opacity-10"><Zap size={180} /></div>
                        <div className="relative z-10 space-y-4">
                          <h2 className="text-4xl font-black uppercase tracking-tighter leading-none">Visão Global<br />Financeira</h2>
                          <p className="text-blue-100/70 font-medium max-w-md">Controle centralizado com auditoria de conformidade SEDUC/FNDE.</p>
                        </div>
                        <div className="bg-white/10 p-8 rounded-3xl border border-white/10 backdrop-blur-sm text-center">
                          <p className="text-[10px] font-black text-blue-300 uppercase tracking-widest mb-1">Saldo Disponível Total</p>
                          <h3 className="text-4xl font-black">R$ {(globalStats.balance || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h3>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                        {(Object.values(funds) as FundData[]).map((fund) => {
                          const s = getFundStats(fund);
                          const DashboardIcon = fund.icon;
                          if (!s) return null;
                          return (
                            <button key={fund.id} onClick={() => setActiveTab(fund.id as SubModuleType)} className="bg-white/5 backdrop-blur-md p-6 rounded-[2rem] border border-white/10 shadow-lg hover:bg-white/10 transition-all text-left group">
                              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-4 transition-colors ${fund.color === 'blue' ? 'bg-blue-500/20 text-blue-400' : fund.color === 'purple' ? 'bg-purple-500/20 text-purple-400' : 'bg-emerald-500/20 text-emerald-400'
                                } text-white`}>
                                <DashboardIcon size={24} />
                              </div>
                              <h4 className="text-[10px] font-black text-white/40 uppercase tracking-[0.2em] mb-1">{fund.name}</h4>
                              <p className="text-xl font-black text-white leading-none">R$ {(s.balance || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeTab === 'paf_plan' && (
                    <PAFPlanManager
                      ruTransactions={funds['ru']?.transactions || []}
                      onOpenNewExpenseWithClass={(materialClass) => {
                        setNewTx({
                          description: '',
                          invoiceNumber: '',
                          receiptNumber: '',
                          invoiceDate: '',
                          value: '',
                          type: 'EXPENSE',
                          group: materialClass.group,
                          category: materialClass.name,
                          integratedAction: '',
                          fundingSource: 'ESTADUAL',
                          isFamilyAgriculture: false,
                          isIndividualProducer: false,
                          date: new Date().toISOString().split('T')[0],
                          time: ''
                        });
                        setIsModalOpen(true);
                      }}
                    />
                  )}

                  {activeTab === 'reports' && (
                    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
                      {/* Cabeçalho da Aba de Relatórios */}
                      <div className="bg-white/5 backdrop-blur-md p-10 rounded-[3rem] border border-white/10 shadow-xl flex flex-col md:flex-row items-center justify-between gap-8">
                        <div className="flex items-center gap-6">
                          <div className="w-20 h-20 bg-blue-500/10 text-blue-400 rounded-3xl flex items-center justify-center shadow-inner border border-blue-500/20">
                            <Calculator size={40} strokeWidth={2.5} />
                          </div>
                          <div>
                            <h3 className="text-2xl font-black text-white uppercase tracking-tighter">Prestação de Contas</h3>
                            <p className="text-white/50 font-bold text-xs uppercase tracking-widest mt-1">Consolidação para SIGPC & Auditoria Estadual</p>
                          </div>
                        </div>
                        <div className="flex gap-4">
                          <button className="px-8 py-3 bg-white/10 text-white rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] shadow-xl hover:bg-white/20 hover:scale-105 transition-all flex items-center gap-2 border border-white/5">
                            <Download size={14} /> Exportar SIGPC
                          </button>
                          <button className="px-8 py-3 bg-emerald-600/20 text-emerald-400 border border-emerald-500/20 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] shadow-xl hover:bg-emerald-600/30 hover:scale-105 transition-all flex items-center gap-2">
                            <Sprout size={14} /> Mapa de AF (PNAE)
                          </button>
                        </div>
                      </div>

                      {/* Relatório de Impostos Retidos - Lei 15.226/25 */}
                      <div className="bg-emerald-900 p-10 rounded-[3rem] text-white space-y-8 shadow-2xl relative overflow-hidden">
                        <div className="absolute top-0 right-0 p-12 opacity-10"><Percent size={180} /></div>
                        <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                          <div className="flex items-center gap-5">
                            <div className="p-4 bg-white/10 rounded-2xl backdrop-blur-md">
                              <Scale size={32} className="text-emerald-400" />
                            </div>
                            <div>
                              <h3 className="text-xl font-black uppercase tracking-widest">Retenções Tributárias AF</h3>
                              <p className="text-emerald-200/60 font-bold text-[10px] uppercase tracking-[0.2em]">Lei Estadual 15.226/25 (Produtor Individual)</p>
                            </div>
                          </div>
                          <div className="bg-white/10 p-6 rounded-3xl border border-white/10 backdrop-blur-md text-center">
                            <p className="text-[10px] font-black text-emerald-300 uppercase tracking-widest mb-1">Total Retido no Exercício</p>
                             <h4 className="text-3xl font-black">R$ {(totalTaxAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h4>
                          </div>
                        </div>

                        <div className="relative z-10 bg-black/20 rounded-[2rem] border border-white/5 overflow-hidden">
                          <table className="w-full text-left text-[11px] border-collapse">
                            <thead>
                              <tr className="bg-black/20 text-emerald-400">
                                <th className="px-8 py-4 font-black uppercase tracking-widest">Data</th>
                                <th className="px-8 py-4 font-black uppercase tracking-widest">Produtor / NF</th>
                                <th className="px-8 py-4 font-black uppercase tracking-widest text-center">Recurso</th>
                                <th className="px-8 py-4 font-black uppercase tracking-widest text-right">Bruto</th>
                                <th className="px-8 py-4 font-black uppercase tracking-widest text-right">Taxa (1,5%)</th>
                                <th className="px-8 py-4 font-black uppercase tracking-widest text-right">Valor Líquido</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                              {afTaxReport.length > 0 ? afTaxReport.map((tx) => (
                                <tr key={tx.id} className="hover:bg-white/5 transition-colors">
                                  <td className="px-8 py-5 font-bold text-emerald-100 opacity-70">{new Date(tx.date).toLocaleDateString('pt-BR')}</td>
                                  <td className="px-8 py-5">
                                    <p className="font-black text-white uppercase leading-none">{tx.description}</p>
                                    <p className="text-[9px] text-emerald-400 font-bold mt-1">NF: {tx.invoiceNumber}</p>
                                  </td>
                                  <td className="px-8 py-5 text-center">
                                    <span className="bg-white/10 text-white px-2 py-1 rounded text-[9px] font-black uppercase">{tx.fundName}</span>
                                  </td>
                                  <td className="px-8 py-5 text-right font-bold text-white/60 italic">R$ {(tx.value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                                  <td className="px-8 py-5 text-right font-black text-emerald-400">- R$ {(tx.taxValue || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                                  <td className="px-8 py-5 text-right font-black text-white text-sm">R$ {(tx.netValue || tx.value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                                </tr>
                              )) : (
                                <tr><td colSpan={6} className="py-12 text-center text-emerald-200/40 uppercase font-black text-[10px] tracking-[0.3em]">Nenhuma retenção registrada</td></tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Histórico Consolidado de Notas Fiscais */}
                      <div className="bg-white/5 backdrop-blur-md p-10 rounded-[3rem] border border-white/10 shadow-xl space-y-8">
                        <div className="flex justify-between items-center border-b border-white/5 pb-6">
                          <div className="flex items-center gap-3">
                            <div className="p-3 bg-blue-500/10 text-blue-400 rounded-2xl border border-blue-500/20"><ReceiptText size={20} /></div>
                            <h3 className="text-xl font-black text-white uppercase tracking-tighter leading-none">Arquivo Digital de Notas Fiscais</h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="relative flex items-center bg-white/5 rounded-2xl border border-white/10 px-3">
                              <Search className="text-white/30" size={14} />
                              <input 
                                 type="text" 
                                 placeholder="Filtrar NF ou fornecedor..." 
                                 value={filters.search}
                                 onChange={e => setFilters({...filters, search: e.target.value})}
                                 className="pl-3 pr-2 py-2 bg-transparent text-[10px] font-black uppercase outline-none w-44 text-white placeholder-white/20" 
                              />
                            </div>

                            {/* Filtro Tipo */}
                            <div className="relative flex items-center bg-white/5 rounded-2xl border border-white/10 px-2">
                               <select
                                  value={filters.type}
                                  onChange={e => setFilters({...filters, type: e.target.value})}
                                  className="bg-transparent px-2 py-2 text-[10px] font-black uppercase text-blue-300 outline-none cursor-pointer"
                               >
                                  <option value="ALL" className="bg-gray-900 text-white">Operação (Todas)</option>
                                  <option value="ENTRY" className="bg-gray-900 text-emerald-400">📥 Entradas</option>
                                  <option value="EXPENSE" className="bg-gray-900 text-red-400">📤 Saídas</option>
                               </select>
                            </div>

                            {/* Filtro Origem */}
                            <div className="relative flex items-center bg-white/5 rounded-2xl border border-white/10 px-2">
                               <select
                                  value={filters.fundingSource}
                                  onChange={e => setFilters({...filters, fundingSource: e.target.value})}
                                  className="bg-transparent px-2 py-2 text-[10px] font-black uppercase text-purple-300 outline-none cursor-pointer"
                               >
                                  <option value="ALL" className="bg-gray-900 text-white">Origem (Todas)</option>
                                  <option value="FEDERAL" className="bg-gray-900 text-emerald-300">🏛️ Federal</option>
                                  <option value="ESTADUAL" className="bg-gray-900 text-indigo-300">🏢 Estadual</option>
                               </select>
                            </div>

                            {/* Filtro Grupo */}
                            <div className="relative flex items-center bg-white/5 rounded-2xl border border-white/10 px-2">
                               <select
                                  value={filters.group}
                                  onChange={e => setFilters({...filters, group: e.target.value})}
                                  className="bg-transparent px-2 py-2 text-[10px] font-black uppercase text-amber-300 outline-none cursor-pointer"
                               >
                                  <option value="ALL" className="bg-gray-900 text-white">Grupo (Todos)</option>
                                  <option value="CUSTEIO" className="bg-gray-900 text-blue-300">⚙️ Custeio</option>
                                  <option value="CAPITAL" className="bg-gray-900 text-amber-300">🏛️ Capital</option>
                               </select>
                            </div>

                            {/* Filtro Categoria Contábil */}
                            <div className="relative flex items-center bg-white/5 rounded-2xl border border-white/10 px-2">
                               <select
                                  value={filters.category}
                                  onChange={e => setFilters({...filters, category: e.target.value})}
                                  className="bg-transparent px-2 py-2 text-[10px] font-black uppercase text-emerald-300 outline-none cursor-pointer max-w-[180px] truncate"
                                  title="Filtrar por Categoria Contábil"
                               >
                                  <option value="ALL" className="bg-gray-900 text-white">📁 Categorias (Todas)</option>
                                  {categoryExpensesSummary.map(c => (
                                     <option key={c.category} value={c.category} className="bg-gray-900 text-emerald-300">
                                        {formatCategoryOptionLabel(c)}
                                     </option>
                                  ))}
                               </select>
                            </div>

                            <div className="flex items-center bg-white/5 rounded-2xl border border-white/10 px-3">
                               <Calendar className="text-white/30" size={14} />
                               <input 
                                  type="date" 
                                  value={filters.date}
                                  onChange={e => setFilters({...filters, date: e.target.value})}
                                  className="bg-transparent pl-3 pr-2 py-2 text-[10px] font-black uppercase outline-none text-white invert opacity-50 w-28"
                               />
                            </div>

                            {(filters.search || filters.invoice || filters.value || filters.date || filters.type !== 'ALL' || filters.fundingSource !== 'ALL' || filters.group !== 'ALL' || filters.category !== 'ALL') && (
                               <button 
                                  onClick={() => setFilters({search: '', invoice: '', value: '', date: '', type: 'ALL', fundingSource: 'ALL', group: 'ALL', category: 'ALL'})}
                                  className="p-2 text-red-400 hover:bg-red-500/10 rounded-xl transition-all flex items-center gap-1 text-[9px] font-black uppercase"
                                  title="Limpar Filtros"
                               >
                                  <X size={14} /> Limpar
                               </button>
                            )}
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] border-collapse">
                            <thead>
                              <tr className="text-white/40 border-b border-white/5">
                                <th className="px-8 py-5 font-black uppercase tracking-widest">Emissão</th>
                                <th className="px-8 py-5 font-black uppercase tracking-widest">Número da Nota</th>
                                <th className="px-8 py-5 font-black uppercase tracking-widest">Descrição do Material</th>
                                <th className="px-8 py-5 font-black uppercase tracking-widest">Fonte / Recurso</th>
                                <th className="px-8 py-5 font-black uppercase tracking-widest text-right">Valor Bruto</th>
                                <th className="px-8 py-5 font-black uppercase tracking-widest text-center">Ações</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                              {allInvoices.length > 0 ? allInvoices.map((inv) => (
                                <tr key={inv.id} className="hover:bg-white/5 transition-all group">
                                  <td className="px-8 py-6">
                                    <div className="flex items-center gap-3">
                                      <Calendar size={14} className="text-white/30" />
                                      <span className="font-bold text-white/50">{new Date(inv.date).toLocaleDateString('pt-BR')}</span>
                                    </div>
                                  </td>
                                  <td className="px-8 py-6">
                                    <span className="bg-white/5 text-white/80 px-3 py-1 rounded-xl font-black border border-white/10 shadow-sm uppercase">
                                      {inv.invoiceNumber}
                                    </span>
                                  </td>
                                  <td className="px-8 py-6">
                                    <div className="flex flex-col">
                                      <p className="font-black text-white uppercase leading-tight group-hover:text-blue-400 transition-colors">{inv.description}</p>
                                      <div className="flex items-center gap-2 mt-1">
                                        <p className="text-[9px] text-white/40 font-bold uppercase tracking-tighter">{inv.category}</p>
                                        {inv.isFamilyAgriculture && (
                                          <span className="bg-emerald-500/10 text-emerald-400 text-[7px] font-black px-1 py-0.5 rounded border border-emerald-500/20 uppercase">AF</span>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="px-8 py-6">
                                    <div className="flex items-center gap-2">
                                      <div className={`w-2 h-2 rounded-full ${inv.fundColor === 'blue' ? 'bg-blue-500' :
                                        inv.fundColor === 'purple' ? 'bg-purple-500' :
                                          inv.fundColor === 'emerald' ? 'bg-emerald-500' : 'bg-amber-500'
                                        } shadow-sm shadow-white/10`}></div>
                                      <span className="text-[10px] font-black text-white/50 uppercase">{inv.fundName}</span>
                                      {inv.fundingSource && <span className="text-[8px] bg-white/10 text-white/70 px-1.5 py-0.5 rounded font-black border border-white/5">{inv.fundingSource}</span>}
                                    </div>
                                  </td>
                                  <td className="px-8 py-6 text-right">
                                     <span className="font-black text-white text-sm">R$ {(inv.value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                                  </td>
                                  <td className="px-8 py-6 text-center">
                                    {inv.receiptUrl ? (
                                      <a
                                        href={inv.receiptUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl text-[9px] font-black uppercase tracking-widest hover:scale-105 transition-all shadow-lg shadow-blue-500/20"
                                      >
                                        <Download size={12} /> Ver PDF
                                      </a>
                                    ) : (
                                      <span className="text-white/10 text-[9px] font-black uppercase">Sem Anexo</span>
                                    )}
                                  </td>
                                </tr>
                              )) : (
                                <tr>
                                  <td colSpan={5} className="py-20 text-center">
                                    <div className="flex flex-col items-center gap-4 opacity-20">
                                      <FileCheck size={64} className="text-white" />
                                      <p className="text-[10px] font-black uppercase tracking-[0.3em] text-white">Nenhuma nota fiscal registrada no sistema</p>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab === 'transaction_reports' && (
                    <div className="space-y-8 animate-in fade-in duration-500 pb-20 print:space-y-4 print:pb-0 print:bg-white print:text-black">
                       <div className="bg-white/5 backdrop-blur-md p-8 md:p-10 rounded-[3rem] border border-white/10 shadow-xl space-y-8 print:bg-white print:p-0 print:border-none print:shadow-none print:space-y-4">
                         
                         {/* CABEÇALHO DO RELATÓRIO E AÇÕES */}
                         <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-white/5 pb-6 print:border-b-2 print:border-black print:pb-4">
                           <div className="flex items-center gap-3 print:w-full print:justify-between">
                             <div className="p-3 bg-indigo-500/10 text-indigo-400 rounded-2xl border border-indigo-500/20 print:hidden">
                               <FileSearch size={22} />
                             </div>
                             <div>
                               <div className="hidden print:block mb-2 text-center">
                                 <h2 className="text-xl font-black uppercase tracking-wider text-black">Escola Estadual André Maggi</h2>
                                 <p className="text-[10px] uppercase font-bold text-gray-600">Sistema de Gestão Financeira Escolar</p>
                               </div>
                               <h3 className="text-xl font-black text-white uppercase tracking-tighter leading-none print:text-black print:text-2xl print:text-center print:font-black">
                                 Relatório de Lançamentos
                               </h3>
                               <p className="text-xs text-white/50 font-medium mt-1 print:hidden">
                                 Visualização detalhada e emissão de relatório oficial em formato de lista ou tabela
                               </p>
                             </div>
                           </div>

                           {/* CONTROLES DE VISUALIZAÇÃO E IMPRESSÃO (OCULTOS NA IMPRESSÃO) */}
                           <div className="flex items-center gap-3 self-stretch md:self-auto print:hidden">
                             <div className="flex items-center bg-white/5 p-1 rounded-2xl border border-white/10">
                               <button
                                 onClick={() => setReportViewMode('list')}
                                 className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                                   reportViewMode === 'list'
                                     ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                                     : 'text-white/60 hover:text-white hover:bg-white/5'
                                 }`}
                               >
                                 <List size={15} /> Lista
                               </button>
                               <button
                                 onClick={() => setReportViewMode('table')}
                                 className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                                   reportViewMode === 'table'
                                     ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                                     : 'text-white/60 hover:text-white hover:bg-white/5'
                                 }`}
                               >
                                 <Table size={15} /> Tabela
                               </button>
                             </div>

                             <button 
                               onClick={() => window.print()} 
                               className="px-6 py-3 bg-emerald-600 text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-xl hover:bg-emerald-700 transition-all flex items-center gap-2 shrink-0"
                             >
                               <Printer size={16} /> Imprimir Relatório
                             </button>
                           </div>
                         </div>
                         
                         {/* FILTROS (TELA APENAS) */}
                          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-7 gap-4 print:hidden">
                             <select 
                                value={reportFilters.fund} 
                                onChange={e => setReportFilters({...reportFilters, fund: e.target.value})}
                                className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none"
                             >
                                <option className="bg-gray-900" value="all">Todas as Fontes</option>
                                {Object.values(funds).map(f => (
                                  <option className="bg-gray-900" key={(f as any).id} value={(f as any).id}>{(f as any).name}</option>
                                ))}
                             </select>

                             {reportFilters.fund === 'merenda' && (
                               <select 
                                  value={reportFilters.fundingSource} 
                                  onChange={e => setReportFilters({...reportFilters, fundingSource: e.target.value})}
                                  className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none"
                               >
                                  <option className="bg-gray-900" value="ALL">Fed. & Est.</option>
                                  <option className="bg-gray-900" value="FEDERAL">Apenas Federal</option>
                                  <option className="bg-gray-900" value="ESTADUAL">Apenas Estadual</option>
                               </select>
                             )}
                             
                             <select 
                                value={reportFilters.type} 
                                onChange={e => setReportFilters({...reportFilters, type: e.target.value})}
                                className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none"
                             >
                                <option className="bg-gray-900" value="ALL">Todas as Moviment.</option>
                                <option className="bg-gray-900" value="ENTRY">Apenas Entradas</option>
                                <option className="bg-gray-900" value="EXPENSE">Apenas Saídas</option>
                             </select>

                             <select 
                                value={reportFilters.group} 
                                onChange={e => setReportFilters({...reportFilters, group: e.target.value})}
                                className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none"
                             >
                                <option className="bg-gray-900" value="ALL">Custeio & Capital</option>
                                <option className="bg-gray-900" value="CUSTEIO">Apenas Custeio</option>
                                <option className="bg-gray-900" value="CAPITAL">Apenas Capital</option>
                             </select>

                             <select 
                                value={reportFilters.month} 
                                onChange={e => setReportFilters({...reportFilters, month: e.target.value})}
                                className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none"
                                title="Filtrar por Mês"
                             >
                                <option className="bg-gray-900" value="ALL">Todos os Meses</option>
                                <option className="bg-gray-900" value="01">01 - Janeiro</option>
                                <option className="bg-gray-900" value="02">02 - Fevereiro</option>
                                <option className="bg-gray-900" value="03">03 - Março</option>
                                <option className="bg-gray-900" value="04">04 - Abril</option>
                                <option className="bg-gray-900" value="05">05 - Maio</option>
                                <option className="bg-gray-900" value="06">06 - Junho</option>
                                <option className="bg-gray-900" value="07">07 - Julho</option>
                                <option className="bg-gray-900" value="08">08 - Agosto</option>
                                <option className="bg-gray-900" value="09">09 - Setembro</option>
                                <option className="bg-gray-900" value="10">10 - Outubro</option>
                                <option className="bg-gray-900" value="11">11 - Novembro</option>
                                <option className="bg-gray-900" value="12">12 - Dezembro</option>
                             </select>

                             <input 
                                type="date" 
                                value={reportFilters.startDate}
                                onChange={e => setReportFilters({...reportFilters, startDate: e.target.value})}
                                className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none invert opacity-80"
                                title="Data Inicial"
                             />
                             <input 
                                type="date" 
                                value={reportFilters.endDate}
                                onChange={e => setReportFilters({...reportFilters, endDate: e.target.value})}
                                className="bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-xs font-bold outline-none invert opacity-80"
                                title="Data Final"
                             />
                          </div>

                         {/* DADOS PROCESSADOS E EXIBIÇÃO */}
                         {(() => {
                           let filtered = Object.values(funds).flatMap(f => (f as any).transactions.map((t: any) => ({...t, fundName: (f as any).name})));
                           
                           if (reportFilters.fund !== 'all') {
                              filtered = filtered.filter(t => t.fundName === funds[reportFilters.fund as SubModuleType].name);
                              if (reportFilters.fund === 'merenda' && reportFilters.fundingSource && reportFilters.fundingSource !== 'ALL') {
                                 filtered = filtered.filter(t => t.fundingSource === reportFilters.fundingSource);
                              }
                           }
                           if (reportFilters.type !== 'ALL') {
                              filtered = filtered.filter(t => t.type === reportFilters.type);
                           }
                           if (reportFilters.group !== 'ALL') {
                              filtered = filtered.filter(t => t.group === reportFilters.group);
                           }
                           if (reportFilters.month && reportFilters.month !== 'ALL') {
                              filtered = filtered.filter(t => {
                                if (!t.date) return false;
                                const cleanDate = t.date.split('T')[0];
                                const parts = cleanDate.split('-');
                                return parts.length >= 2 && parts[1] === reportFilters.month;
                              });
                           }
                           if (reportFilters.startDate) {
                              filtered = filtered.filter(t => t.date >= reportFilters.startDate);
                           }
                           if (reportFilters.endDate) {
                              filtered = filtered.filter(t => t.date <= reportFilters.endDate);
                           }
                           
                           filtered.sort((a, b) => {
                              const dateTimeA = new Date(`${a.date}T${a.time || '00:00:00'}`).getTime();
                              const dateTimeB = new Date(`${b.date}T${b.time || '00:00:00'}`).getTime();
                              return dateTimeA - dateTimeB;
                           });

                           const totalEntries = filtered.filter(t => t.type === 'ENTRY').reduce((acc, t) => acc + t.value, 0);
                           const totalExpenses = filtered.filter(t => t.type === 'EXPENSE').reduce((acc, t) => acc + t.value, 0);
                           const periodBalance = totalEntries - totalExpenses;

                           const fundLabel = reportFilters.fund === 'all' ? 'Todas as Fontes' : (funds[reportFilters.fund as SubModuleType]?.name || reportFilters.fund);
                           const groupLabel = reportFilters.group === 'ALL' ? 'Custeio & Capital' : reportFilters.group;

                           const monthNamesMap: Record<string, string> = {
                             '01': 'Janeiro', '02': 'Fevereiro', '03': 'Março', '04': 'Abril',
                             '05': 'Maio', '06': 'Junho', '07': 'Julho', '08': 'Agosto',
                             '09': 'Setembro', '10': 'Outubro', '11': 'Novembro', '12': 'Dezembro'
                           };
                           const selectedMonthText = reportFilters.month !== 'ALL' ? `Mês: ${monthNamesMap[reportFilters.month] || reportFilters.month}` : '';
                           const selectedDatesText = (reportFilters.startDate || reportFilters.endDate)
                             ? `${reportFilters.startDate ? new Date(reportFilters.startDate + 'T00:00:00').toLocaleDateString('pt-BR') : 'Início'} até ${reportFilters.endDate ? new Date(reportFilters.endDate + 'T00:00:00').toLocaleDateString('pt-BR') : 'Hoje'}`
                             : '';
                           const periodLabel = [selectedMonthText, selectedDatesText].filter(Boolean).join(' | ') || 'Período Completo';

                           if (filtered.length === 0) {
                              return (
                                <div className="py-16 text-center bg-white/5 rounded-3xl border border-white/10 print:bg-white print:border-none">
                                  <p className="text-xs font-bold uppercase tracking-widest text-white/40 print:text-gray-600">
                                    Nenhum lançamento encontrado para os filtros selecionados.
                                  </p>
                                </div>
                              );
                           }

                           return (
                             <div className="space-y-6">
                               {/* CARDS DE RESUMO (TELA E IMPRESSÃO) */}
                               <div className="grid grid-cols-1 md:grid-cols-4 gap-4 print:grid-cols-4 print:gap-2 print:border-b print:border-gray-300 print:pb-3">
                                 <div className="bg-white/5 p-4 rounded-2xl border border-white/10 print:bg-gray-50 print:border print:border-gray-300 print:p-2">
                                   <p className="text-[10px] uppercase font-black text-white/40 print:text-gray-600 print:text-[8px]">Filtros Aplicados</p>
                                   <p className="text-xs font-bold text-white uppercase mt-0.5 truncate print:text-black print:text-[9px]" title={`${fundLabel} (${groupLabel})`}>
                                     {fundLabel}
                                   </p>
                                   <p className="text-[9px] text-white/50 print:text-gray-500 font-semibold">{periodLabel}</p>
                                 </div>

                                 <div className="bg-emerald-500/10 p-4 rounded-2xl border border-emerald-500/20 print:bg-gray-50 print:border print:border-gray-300 print:p-2">
                                   <p className="text-[10px] uppercase font-black text-emerald-400 print:text-gray-700 print:text-[8px]">Total Entradas</p>
                                   <p className="text-base font-black text-emerald-400 mt-0.5 print:text-black print:text-[11px]">
                                     + R$ {totalEntries.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                   </p>
                                 </div>

                                 <div className="bg-rose-500/10 p-4 rounded-2xl border border-rose-500/20 print:bg-gray-50 print:border print:border-gray-300 print:p-2">
                                   <p className="text-[10px] uppercase font-black text-rose-400 print:text-gray-700 print:text-[8px]">Total Saídas</p>
                                   <p className="text-base font-black text-rose-400 mt-0.5 print:text-black print:text-[11px]">
                                     - R$ {totalExpenses.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                   </p>
                                 </div>

                                 <div className="bg-blue-600/20 p-4 rounded-2xl border border-blue-500/30 print:bg-gray-100 print:border print:border-black print:p-2">
                                   <p className="text-[10px] uppercase font-black text-blue-400 print:text-black print:text-[8px]">Saldo no Período</p>
                                   <p className="text-base font-black text-blue-300 mt-0.5 print:text-black print:text-[11px]">
                                     R$ {periodBalance.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                   </p>
                                 </div>
                               </div>

                               {/* METADADOS EXCLUSIVOS DA IMPRESSÃO */}
                               <div className="hidden print:flex justify-between items-center text-[9px] text-gray-600 border-b border-gray-200 pb-1">
                                 <span>Total de itens listados: <strong>{filtered.length}</strong></span>
                                 <span>Emissão: {new Date().toLocaleString('pt-BR')}</span>
                               </div>

                               {/* EXIBIÇÃO EM FORMATO DE LISTA (LIST VIEW) */}
                               <div className={`${reportViewMode === 'table' ? 'print:block hidden' : 'block'} space-y-2 print:space-y-1`}>
                                 <div className="divide-y divide-white/5 print:divide-gray-200 border border-white/10 rounded-3xl overflow-hidden bg-white/5 p-2 print:bg-white print:border-none print:p-0">
                                   {filtered.map((t, idx) => (
                                     <div 
                                       key={t.id} 
                                       className="p-4 hover:bg-white/5 transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 print:bg-white print:py-1.5 print:px-2 print:border-b print:border-gray-200"
                                       style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                                     >
                                       <div className="flex items-start md:items-center gap-3">
                                         <span className="w-7 h-7 rounded-xl bg-white/10 flex items-center justify-center text-[10px] font-black text-white/60 shrink-0 print:bg-gray-200 print:text-black print:w-5 print:h-5 print:text-[8px] print:rounded">
                                           #{idx + 1}
                                         </span>
                                         
                                         <div className="space-y-0.5">
                                           <div className="flex items-center gap-2 flex-wrap">
                                             <span className="text-xs font-bold text-blue-400 print:text-black print:text-[10px] print:font-bold">
                                               {new Date(t.date).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}
                                             </span>
                                             <h4 className="text-xs font-black text-white uppercase tracking-tight print:text-black print:text-[10px] print:font-bold">
                                               {t.description}
                                             </h4>
                                           </div>

                                           <div className="flex items-center gap-2 flex-wrap text-[10px] text-white/60 print:text-gray-700 print:text-[8.5px]">
                                             <span className="font-bold text-white/80 uppercase print:text-black">
                                               {t.fundName}
                                             </span>

                                             {t.fundingSource && (
                                               <span className="font-semibold text-white/60 print:text-gray-700">
                                                 • {t.fundingSource}
                                               </span>
                                             )}

                                             <span className={`font-black uppercase px-1.5 py-0.5 rounded text-[8px] print:p-0 print:text-[8.5px] print:font-bold ${
                                               t.type === 'ENTRY' 
                                                 ? 'bg-emerald-500/20 text-emerald-300 print:text-black' 
                                                 : 'bg-rose-500/20 text-rose-300 print:text-black'
                                             }`}>
                                               • {t.type === 'ENTRY' ? 'Entrada' : 'Saída'} ({t.group})
                                             </span>

                                             {t.invoiceNumber && (
                                               <span className="font-semibold text-white/40 print:text-gray-600">
                                                 • NF: {t.invoiceNumber}
                                               </span>
                                             )}
                                           </div>
                                         </div>
                                       </div>

                                       <div className="flex items-center gap-3 shrink-0">
                                         <div className="text-right">
                                           <span className={`text-sm font-black print:text-[11px] print:font-black ${
                                             t.type === 'ENTRY' ? 'text-emerald-400 print:text-black' : 'text-rose-400 print:text-black'
                                           }`}>
                                             {t.type === 'ENTRY' ? '+' : '-'} R$ {t.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                           </span>
                                         </div>

                                         <div className="flex items-center gap-1.5 print:hidden">
                                           <button
                                             onClick={() => handleOpenEditFromReport(t)}
                                             className="p-2 bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded-xl hover:bg-blue-600 hover:text-white transition-all flex items-center gap-1.5 text-xs font-bold shadow-sm"
                                             title="Editar Lançamento / Nota"
                                           >
                                             <Pencil size={14} /> <span className="hidden sm:inline">Editar</span>
                                           </button>
                                           <button
                                             onClick={() => handleDeleteTransaction(t.id)}
                                             className="p-2 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-xl hover:bg-rose-600 hover:text-white transition-all flex items-center gap-1 text-xs font-bold shadow-sm"
                                             title="Excluir Lançamento"
                                           >
                                             <Trash2 size={14} />
                                           </button>
                                         </div>
                                       </div>
                                     </div>
                                   ))}
                                 </div>
                               </div>

                               {/* EXIBIÇÃO EM FORMATO DE TABELA (TABLE VIEW - TELA APENAS) */}
                               {reportViewMode === 'table' && (
                                 <div className="overflow-x-auto bg-white/5 p-4 rounded-3xl border border-white/10 print:hidden">
                                   <table className="w-full text-left text-[11px] border-collapse">
                                     <thead>
                                       <tr className="text-white/40 border-b border-white/5">
                                         <th className="px-4 py-3 font-black uppercase tracking-widest">#</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest">Data</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest">Fonte</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest">Descrição</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest">NF</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest">Tipo</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest text-right">Valor</th>
                                         <th className="px-4 py-3 font-black uppercase tracking-widest text-center print:hidden">Ações</th>
                                       </tr>
                                     </thead>
                                     <tbody className="divide-y divide-white/5">
                                       {filtered.map((t, idx) => (
                                         <tr key={t.id} className="hover:bg-white/5 transition-all">
                                           <td className="px-4 py-3 font-bold text-white/30 text-[10px]">#{idx + 1}</td>
                                           <td className="px-4 py-3 font-bold text-white/70">{new Date(t.date).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</td>
                                           <td className="px-4 py-3 font-bold text-white/70 uppercase text-[9px]">{t.fundName}</td>
                                           <td className="px-4 py-3 font-black text-white uppercase max-w-[200px] truncate" title={t.description}>{t.description}</td>
                                           <td className="px-4 py-3 font-bold text-white/50">{t.invoiceNumber || '-'}</td>
                                           <td className="px-4 py-3 space-y-1">
                                             <span className={`px-2 py-1 rounded text-[8px] font-black uppercase inline-block ${t.type === 'ENTRY' ? 'bg-blue-500/20 text-blue-400' : 'bg-red-500/20 text-red-400'}`}>
                                               {t.type === 'ENTRY' ? 'Entrada' : 'Saída'} - {t.group}
                                             </span>
                                             {t.fundingSource && (
                                               <span className="px-2 py-1 rounded text-[8px] font-black uppercase inline-block ml-1 bg-gray-500/20 text-gray-300">
                                                 {t.fundingSource}
                                               </span>
                                             )}
                                           </td>
                                           <td className={`px-4 py-3 font-black text-right ${t.type === 'ENTRY' ? 'text-blue-400' : 'text-red-400'}`}>
                                             {t.type === 'ENTRY' ? '+' : '-'} R$ {t.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                           </td>
                                           <td className="px-4 py-3 text-center print:hidden">
                                             <div className="flex items-center justify-center gap-1.5">
                                               <button
                                                 onClick={() => handleOpenEditFromReport(t)}
                                                 className="p-1.5 bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded-lg hover:bg-blue-600 hover:text-white transition-all"
                                                 title="Editar Lançamento / Nota"
                                               >
                                                 <Pencil size={13} />
                                               </button>
                                               <button
                                                 onClick={() => handleDeleteTransaction(t.id)}
                                                 className="p-1.5 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-lg hover:bg-rose-600 hover:text-white transition-all"
                                                 title="Excluir Lançamento"
                                               >
                                                 <Trash2 size={13} />
                                               </button>
                                             </div>
                                           </td>
                                         </tr>
                                       ))}
                                     </tbody>
                                   </table>
                                 </div>
                               )}
                             </div>
                           );
                         })()}
                       </div>
                     </div>
                  )}

                  {activeTab === 'ecf' && (
                    <div className="space-y-8 animate-in fade-in duration-500 pb-20 print:space-y-0 print:pb-0 print:bg-white print:text-black">
                      
                      {/* BARRA SUPERIOR E CONTROLES (OCULTOS NA IMPRESSÃO) */}
                      <div className="bg-white/5 backdrop-blur-md p-6 rounded-[2.5rem] border border-white/10 shadow-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4 print:hidden">
                        <div className="flex items-center gap-3">
                          <div className="p-3 bg-blue-500/10 text-blue-400 rounded-2xl border border-blue-500/20">
                            <FileCheck size={24} />
                          </div>
                          <div>
                            <h3 className="text-xl font-black text-white uppercase tracking-tight">
                              Relatório ECF (Recursos e Despesas)
                            </h3>
                            <p className="text-xs text-white/50 font-medium">
                              Preenchimento e emissão do Relatório de Origem e Aplicação dos Recursos para a ECF {ecfData.referenceYear}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                          {/* Mudar aba entre Edição e Pré-visualização */}
                          <div className="flex items-center bg-white/5 p-1 rounded-2xl border border-white/10">
                            <button
                              onClick={() => setEcfTab('form')}
                              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                                ecfTab === 'form'
                                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                                  : 'text-white/60 hover:text-white hover:bg-white/5'
                              }`}
                            >
                              <FileText size={15} /> Formulário
                            </button>
                            <button
                              onClick={() => setEcfTab('preview')}
                              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                                ecfTab === 'preview'
                                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20'
                                  : 'text-white/60 hover:text-white hover:bg-white/5'
                              }`}
                            >
                              <Table size={15} /> Visualizar Folha
                            </button>
                          </div>

                          <button
                            onClick={handleAutoFillECF}
                            className="px-4 py-2.5 bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 hover:text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all border border-indigo-500/30 shadow-lg"
                            title="Auto-preencher valores com base nos lançamentos financeiros já cadastrados"
                          >
                            <Sparkles size={16} /> Auto-preencher
                          </button>

                          <button
                            onClick={() => window.print()}
                            className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg shadow-emerald-600/20"
                          >
                            <Printer size={16} /> Imprimir / PDF
                          </button>
                        </div>
                      </div>

                      {/* MODO FORMULÁRIO DE EDIÇÃO */}
                      {ecfTab === 'form' && (
                        <div className="space-y-8 print:hidden">
                          {/* SEÇÃO METADADOS E DATAS */}
                          <div className="bg-white/5 backdrop-blur-md p-6 md:p-8 rounded-[2.5rem] border border-white/10 shadow-xl space-y-6">
                            <h4 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-4">
                              <Calendar size={18} className="text-blue-400" /> Parâmetros do Relatório
                            </h4>
                            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
                              <div>
                                <label className="block text-[10px] font-black text-white/50 uppercase tracking-widest mb-1.5">Ano Referência</label>
                                <input
                                  type="text"
                                  value={ecfData.referenceYear}
                                  onChange={e => handleEcfChange('referenceYear', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-bold focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-white/50 uppercase tracking-widest mb-1.5">Ano Anterior</label>
                                <input
                                  type="text"
                                  value={ecfData.previousYear}
                                  onChange={e => handleEcfChange('previousYear', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-bold focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-white/50 uppercase tracking-widest mb-1.5">Data Vencimento</label>
                                <input
                                  type="text"
                                  value={ecfData.dueDate}
                                  onChange={e => handleEcfChange('dueDate', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-bold focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-black text-white/50 uppercase tracking-widest mb-1.5">Data Emissão</label>
                                <input
                                  type="text"
                                  value={ecfData.issueDate}
                                  onChange={e => handleEcfChange('issueDate', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-bold focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-[10px] font-black text-white/50 uppercase tracking-widest mb-1.5">Instituição / Escola</label>
                                <input
                                  type="text"
                                  value={ecfData.schoolName}
                                  onChange={e => handleEcfChange('schoolName', e.target.value)}
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white font-bold focus:outline-none focus:border-blue-500"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                            {/* SEÇÃO ORIGEM DOS RECURSOS */}
                            <div className="bg-white/5 backdrop-blur-md p-6 md:p-8 rounded-[2.5rem] border border-white/10 shadow-xl space-y-6">
                              <div className="flex justify-between items-center border-b border-white/10 pb-4">
                                <h4 className="text-base font-black text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                                  <Coins size={18} /> Origem dos Recursos (Receitas)
                                </h4>
                                <span className="text-xs font-black bg-emerald-500/20 text-emerald-300 px-3 py-1 rounded-full border border-emerald-500/30">
                                  Total: R$ {totalEcfOrigem.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </span>
                              </div>

                              <div className="space-y-4">
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Contribuições de Associados ou Sindicalizados</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.contribAssociados || ''}
                                    onChange={e => handleEcfChange('contribAssociados', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-emerald-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Receita da Venda de Bens ou da Prestação de Serviços</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.receitaVendaBens || ''}
                                    onChange={e => handleEcfChange('receitaVendaBens', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-emerald-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Rendimentos de Aplicações Financeiras</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.rendimentosAplicacoes || ''}
                                    onChange={e => handleEcfChange('rendimentosAplicacoes', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-emerald-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Doações e Subvenções (Recurso Federal e Municipal)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.doacoesSubvencoes || ''}
                                    onChange={e => handleEcfChange('doacoesSubvencoes', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-emerald-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Outros Recursos</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.outrosRecursos || ''}
                                    onChange={e => handleEcfChange('outrosRecursos', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-emerald-500"
                                  />
                                </div>
                              </div>
                            </div>

                            {/* SEÇÃO APLICAÇÃO DOS RECURSOS */}
                            <div className="bg-white/5 backdrop-blur-md p-6 md:p-8 rounded-[2.5rem] border border-white/10 shadow-xl space-y-6">
                              <div className="flex justify-between items-center border-b border-white/10 pb-4">
                                <h4 className="text-base font-black text-rose-400 uppercase tracking-wider flex items-center gap-2">
                                  <ReceiptText size={18} /> Aplicação dos Recursos (Despesas)
                                </h4>
                                <span className="text-xs font-black bg-rose-500/20 text-rose-300 px-3 py-1 rounded-full border border-rose-500/30">
                                  Total: R$ {totalEcfAplicacao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                </span>
                              </div>

                              <div className="space-y-4">
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Ordenados, Gratificações e Outros Pagamentos, Inclusive Encargos Sociais</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.ordenadosEncargos || ''}
                                    onChange={e => handleEcfChange('ordenadosEncargos', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-rose-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">IR Retido sobre Rendimentos de Aplicações Financeiras</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.irRetidoAplicacoes || ''}
                                    onChange={e => handleEcfChange('irRetidoAplicacoes', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-rose-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Impostos, Taxas e Contribuições</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.impostosTaxas || ''}
                                    onChange={e => handleEcfChange('impostosTaxas', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-rose-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Despesas de Manutenção (Predial)</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.despesasManutencao || ''}
                                    onChange={e => handleEcfChange('despesasManutencao', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-rose-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-bold text-white/70 mb-1">Outras Despesas</label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={ecfData.outrasDespesas || ''}
                                    onChange={e => handleEcfChange('outrasDespesas', parseFloat(e.target.value) || 0)}
                                    placeholder="0,00"
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-rose-500"
                                  />
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* SEÇÃO SALDOS BANCÁRIOS */}
                          <div className="bg-white/5 backdrop-blur-md p-6 md:p-8 rounded-[2.5rem] border border-white/10 shadow-xl space-y-6">
                            <h4 className="text-base font-black text-blue-400 uppercase tracking-wider flex items-center gap-2 border-b border-white/10 pb-4">
                              <Wallet size={18} /> Saldos de Caixa e Bancos
                            </h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                              <div>
                                <label className="block text-xs font-bold text-white/70 mb-1">Saldo de Caixa / Bancos no Final {ecfData.previousYear}</label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={ecfData.saldoAnterior || ''}
                                  onChange={e => handleEcfChange('saldoAnterior', parseFloat(e.target.value) || 0)}
                                  placeholder="0,00"
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-white/70 mb-1">Saldo de Caixa / Bancos no Final {ecfData.referenceYear}</label>
                                <input
                                  type="number"
                                  step="0.01"
                                  value={ecfData.saldoAtual || ''}
                                  onChange={e => handleEcfChange('saldoAtual', parseFloat(e.target.value) || 0)}
                                  placeholder="0,00"
                                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white font-black focus:outline-none focus:border-blue-500"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* MODO VISUALIZAÇÃO OFICIAL / IMPRESSÃO */}
                      {(ecfTab === 'preview' || true) && (
                        <div className={`bg-white text-black p-8 md:p-12 rounded-[2rem] shadow-2xl space-y-6 max-w-4xl mx-auto border border-gray-300 font-sans print:shadow-none print:border-none print:p-0 print:max-w-none print:w-full ${ecfTab === 'form' ? 'hidden print:block' : 'block'}`}>
                          
                          {/* CABEÇALHO DA ESCOLA (REQUISITO: ESCOLA ESTADUAL ANDRÉ MAGGI) */}
                          <div className="border-b-2 border-black pb-4 text-center space-y-1">
                            <h1 className="text-xl md:text-2xl font-black uppercase tracking-wide text-black">
                              {ecfData.schoolName || 'Escola Estadual André Maggi'}
                            </h1>
                            <p className="text-xs font-bold uppercase tracking-wider text-gray-700">
                              Governo do Estado de Mato Grosso — Secretaria de Estado de Educação (SEDUC/MT)
                            </p>
                            <p className="text-[11px] font-medium text-gray-600">
                              {ecfData.cityState || 'Colíder/MT'} — Sistema de Gestão Financeira Escolar
                            </p>
                          </div>

                          {/* TEXTO DE APRESENTAÇÃO */}
                          <div className="space-y-3 pt-2 text-xs md:text-sm text-gray-800 leading-relaxed text-justify">
                            <p className="font-semibold">Prezado(a),</p>
                            <p className="indent-6">
                              Vem através do presente apresentar as informações necessárias para Envio da <strong>ECF (Escrituração Contábil Fiscal)</strong> referente ao Ano de <strong>{ecfData.referenceYear}</strong> com vencimento para <strong>{ecfData.dueDate}</strong>, conforme descrito no quadro abaixo:
                            </p>
                          </div>

                          {/* TÍTULO DA TABELA */}
                          <div className="text-center pt-2">
                            <h2 className="text-base md:text-lg font-black uppercase tracking-tight text-black border-b-2 border-black inline-block px-4 pb-1">
                              Relatório de Origem e Aplicação dos Recursos
                            </h2>
                          </div>

                          {/* TABELA OFICIAL ECF */}
                          <div className="border-2 border-black overflow-hidden">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead>
                                <tr className="bg-gray-100 border-b-2 border-black text-black">
                                  <th className="py-2 px-4 font-black uppercase">ORIGEM DOS RECURSOS</th>
                                  <th className="py-2 px-4 font-black uppercase text-right w-44">Valor</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-300">
                                <tr>
                                  <td className="py-2 px-4">Contribuições de Associados ou Sindicalizados</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.contribAssociados > 0 ? `R$ ${ecfData.contribAssociados.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Receita da Venda de Bens ou da Prestação de Serviços</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.receitaVendaBens > 0 ? `R$ ${ecfData.receitaVendaBens.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Rendimentos de Aplicações Financeiras</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.rendimentosAplicacoes > 0 ? `R$ ${ecfData.rendimentosAplicacoes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Doações e Subvenções (Recurso Federal e Municipal)</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.doacoesSubvencoes > 0 ? `R$ ${ecfData.doacoesSubvencoes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Outros Recursos</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.outrosRecursos > 0 ? `R$ ${ecfData.outrosRecursos.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr className="bg-gray-100 font-black border-t-2 border-black">
                                  <td className="py-2 px-4 uppercase">Total:</td>
                                  <td className="py-2 px-4 text-right">R$ {totalEcfOrigem.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                                </tr>

                                <tr className="bg-gray-100 border-t-2 border-b-2 border-black text-black">
                                  <th className="py-2 px-4 font-black uppercase">APLICAÇÃO DOS RECURSOS</th>
                                  <th className="py-2 px-4 font-black uppercase text-right">Valor</th>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Ordenados, Gratificações e Outros Pagamentos, Inclusive Encargos Sociais</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.ordenadosEncargos > 0 ? `R$ ${ecfData.ordenadosEncargos.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">IR Retido sobre Rendimentos de Aplicações Financeiras</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.irRetidoAplicacoes > 0 ? `R$ ${ecfData.irRetidoAplicacoes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Impostos, Taxas e Contribuições</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.impostosTaxas > 0 ? `R$ ${ecfData.impostosTaxas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Despesas de Manutenção (Predial)</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.despesasManutencao > 0 ? `R$ ${ecfData.despesasManutencao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4">Outras Despesas</td>
                                  <td className="py-2 px-4 text-right font-medium">{ecfData.outrasDespesas > 0 ? `R$ ${ecfData.outrasDespesas.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr className="bg-gray-100 font-black border-t-2 border-black">
                                  <td className="py-2 px-4 uppercase">Total:</td>
                                  <td className="py-2 px-4 text-right">R$ {totalEcfAplicacao.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>

                          {/* QUADRO DE SALDOS */}
                          <div className="border-2 border-black overflow-hidden">
                            <table className="w-full text-left text-xs border-collapse">
                              <tbody className="divide-y divide-gray-300">
                                <tr>
                                  <td className="py-2 px-4 font-bold">Saldo de Caixa / Bancos no Final {ecfData.previousYear}</td>
                                  <td className="py-2 px-4 text-right font-bold w-44">{ecfData.saldoAnterior > 0 ? `R$ ${ecfData.saldoAnterior.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                                <tr>
                                  <td className="py-2 px-4 font-bold">Saldo de Caixa / Bancos no Final {ecfData.referenceYear}</td>
                                  <td className="py-2 px-4 text-right font-bold w-44">{ecfData.saldoAtual > 0 ? `R$ ${ecfData.saldoAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '***'}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>

                          {/* RODAPÉ E ASSINATURA */}
                          <div className="pt-8 space-y-12">
                            <div className="text-right text-xs font-semibold text-gray-800">
                              {ecfData.cityState || 'Colíder/MT'}, {ecfData.issueDate || new Date().toLocaleDateString('pt-BR')}.
                            </div>

                            <div className="grid grid-cols-2 gap-8 pt-8">
                              <div className="text-center space-y-1">
                                <div className="border-t border-black w-4/5 mx-auto"></div>
                                <p className="text-xs font-black uppercase text-black">Direção Escolar</p>
                                <p className="text-[10px] text-gray-600">{ecfData.schoolName}</p>
                              </div>
                              <div className="text-center space-y-1">
                                <div className="border-t border-black w-4/5 mx-auto"></div>
                                <p className="text-xs font-black uppercase text-black">Conselho Deliberativo (CDCE)</p>
                                <p className="text-[10px] text-gray-600">Comunidade Escolar</p>
                              </div>
                            </div>
                          </div>

                        </div>
                      )}

                    </div>
                  )}

                </>
              )}

            </div>
          </div>
        </main>

        {/* MODAL SIMULADOR & CLASSIFICADOR INTELIGENTE CUSTEIO VS CAPITAL */}
        {isSimulatorOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 overflow-y-auto no-print">
            <div className="bg-slate-900 border border-slate-700/80 text-white rounded-[2.5rem] shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-200 my-8">
              
              {/* Header */}
              <div className="p-6 md:p-8 bg-gradient-to-r from-blue-900/60 to-indigo-900/60 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="p-3.5 bg-blue-600 text-white rounded-2xl shadow-lg shadow-blue-600/30">
                    <Scale size={24} />
                  </div>
                  <div>
                    <h3 className="text-lg font-black uppercase tracking-tight text-white">
                      Simulador & Classificador de Despesas
                    </h3>
                    <p className="text-[10px] font-bold text-blue-300 uppercase tracking-widest mt-0.5">
                      Análise Contábil • Custeio vs Capital • SEDUC-MT / Portaria STN nº 448
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsSimulatorOpen(false)}
                  className="p-2.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-all"
                >
                  <X size={22} />
                </button>
              </div>

              {/* Corpo */}
              <div className="p-6 md:p-8 space-y-6">
                
                {/* Entradas do Simulador */}
                <div className="space-y-4">
                  <div>
                    <label className="text-[10px] font-black text-slate-300 uppercase tracking-widest block mb-2">
                      O que você planeja comprar ou contratar na escola?
                    </label>
                    <input
                      type="text"
                      value={simItemName}
                      onChange={e => setSimItemName(e.target.value)}
                      placeholder="Ex: 5 Aparelhos de Ar-Condicionado 18k BTUs, Conserto da Bomba D'água, 10 Resmas A4..."
                      className="w-full p-4 bg-slate-800 border border-slate-700 rounded-2xl text-sm font-bold text-white outline-none focus:ring-2 focus:ring-blue-500 focus:bg-slate-800/80 transition-all placeholder-slate-500"
                      autoFocus
                    />
                  </div>

                  {/* Atalhos rápidos de teste */}
                  <div className="flex flex-wrap gap-1.5 items-center">
                    <span className="text-[9px] font-black uppercase text-slate-500 mr-1">Exemplos rápidos:</span>
                    {[
                      'Ar-Condicionado 18.000 BTUs',
                      'Manutenção de Ar-Condicionado',
                      '5 Resmas de Papel A4',
                      'Smart TV 55 Polegadas',
                      'Conserto de Bomba D\'água',
                      'Armário de Aço',
                      'Pintura do Muro Escolar',
                      'Recarga de Extintores'
                    ].map(ex => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => setSimItemName(ex)}
                        className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg text-[9px] font-bold transition-colors"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-300 uppercase tracking-widest block mb-2">
                      Valor Estimado do Orçamento (R$)
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-black text-xs">R$</span>
                      <input
                        type="number"
                        step="0.01"
                        value={simValue}
                        onChange={e => setSimValue(e.target.value)}
                        placeholder="0,00 (Opcional para cálculo de impacto)"
                        className="w-full pl-12 pr-4 py-4 bg-slate-800 border border-slate-700 rounded-2xl text-base font-black text-white outline-none focus:ring-2 focus:ring-blue-500 focus:bg-slate-800/80 transition-all placeholder-slate-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Card de Análise & Classificação */}
                {simItemName.trim().length > 0 && (() => {
                  const result = classifyPurchaseItem(simItemName, Number(simValue) || 0);
                  const isCapital = result.group === 'CAPITAL';
                  const parsedVal = parseFloat(simValue) || 0;

                  const tetoRubrica = isCapital ? RU_OFFICIAL_BUDGET_2026.capital : RU_OFFICIAL_BUDGET_2026.custeio;
                  const gastoAtual = isCapital ? (stats?.expensesCapital || 0) : (stats?.expensesCusteio || 0);
                  const saldoAtualRubrica = tetoRubrica - gastoAtual;
                  const saldoAposCompra = saldoAtualRubrica - parsedVal;
                  const saldoContaReal = stats?.balance || 0;
                  const saldoContaAposCompra = saldoContaReal - parsedVal;

                  const excedeRubrica = parsedVal > 0 && saldoAposCompra < 0;
                  const excedeConta = parsedVal > 0 && saldoContaAposCompra < 0;

                  return (
                    <div className={`p-6 rounded-3xl border transition-all space-y-4 ${
                      isCapital ? 'bg-purple-950/40 border-purple-500/40' : 'bg-blue-950/40 border-blue-500/40'
                    }`}>
                      {/* Badge Principal */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <span className={`px-4 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 shadow-lg ${
                            isCapital
                              ? 'bg-purple-600 text-white shadow-purple-600/30'
                              : 'bg-blue-600 text-white shadow-blue-600/30'
                          }`}>
                            {isCapital ? '🏛️ CAPITAL (Material Permanente)' : '📦 CUSTEIO (Consumo / Serviço)'}
                          </span>
                          <span className="text-[11px] font-bold text-slate-300">
                            {result.title}
                          </span>
                        </div>

                        <span className="text-[10px] font-bold text-slate-400 bg-slate-800/80 px-3 py-1 rounded-lg border border-slate-700">
                          Sugestão: <strong>{result.categorySuggestion}</strong>
                        </span>
                      </div>

                      {/* Fundamento Legal */}
                      <div className="bg-slate-900/70 p-4 rounded-2xl border border-white/5 space-y-1.5">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                          Base Normativa & Contábil
                        </p>
                        <p className="text-xs text-slate-300 font-medium">
                          {result.legalBasis}
                        </p>
                      </div>

                      {/* Regras e Cuidados para Prestação de Contas */}
                      <div className="space-y-1.5">
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                          Procedimento Obrigatório na Prestação de Contas:
                        </p>
                        <ul className="space-y-1">
                          {result.accountingRules.map((rule, idx) => (
                            <li key={idx} className="text-xs text-slate-300 flex items-start gap-2">
                              <span className="text-blue-400 font-bold">•</span>
                              <span>{rule}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* Impacto Financeiro da Compra Simulada */}
                      {parsedVal > 0 && (
                        <div className="pt-3 border-t border-white/10 space-y-3">
                          <p className="text-[10px] font-black text-slate-300 uppercase tracking-widest">
                            Simulação de Impacto Financeiro (PAF 2026):
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="bg-slate-900/80 p-3.5 rounded-2xl border border-slate-700">
                              <p className="text-[8px] font-black uppercase text-slate-400">Teto {isCapital ? 'Capital' : 'Custeio'}</p>
                              <p className="text-sm font-black text-white">R$ {tetoRubrica.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                              <p className="text-[8px] text-slate-400 mt-0.5">Gasto atual: R$ {gastoAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                            </div>

                            <div className="bg-slate-900/80 p-3.5 rounded-2xl border border-slate-700">
                              <p className="text-[8px] font-black uppercase text-slate-400">Saldo Restante na Rubrica</p>
                              <p className={`text-sm font-black ${saldoAposCompra < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                                R$ {saldoAposCompra.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                              </p>
                              <p className="text-[8px] text-slate-400 mt-0.5">Após deduzir R$ {parsedVal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                            </div>

                            <div className="bg-slate-900/80 p-3.5 rounded-2xl border border-slate-700">
                              <p className="text-[8px] font-black uppercase text-slate-400">Saldo em Conta Real</p>
                              <p className={`text-sm font-black ${saldoContaAposCompra < 0 ? 'text-rose-400' : 'text-white'}`}>
                                R$ {saldoContaAposCompra.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                              </p>
                              <p className="text-[8px] text-slate-400 mt-0.5">Disponível em banco hoje</p>
                            </div>
                          </div>

                          {/* Status da Compra */}
                          <div className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
                            excedeRubrica || excedeConta
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          }`}>
                            {excedeRubrica || excedeConta ? (
                              <>
                                <AlertCircle size={16} className="text-rose-400 shrink-0" />
                                <span>ALERTA: Esta compra ultrapassa o limite orçamentário da rubrica ou o saldo disponível em conta!</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                                <span>COMPRA SEGURA: O valor está dentro do limite da rubrica e do caixa atual da escola!</span>
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Botão de Transferir para o Formulário de Lançamento */}
                      <div className="pt-2 flex justify-end gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setNewTx({
                              ...newTx,
                              description: simItemName.toUpperCase(),
                              value: simValue || '',
                              type: 'EXPENSE',
                              group: isCapital ? 'CAPITAL' : 'CUSTEIO',
                              category: result.categorySuggestion
                            });
                            setIsSimulatorOpen(false);
                            setIsModalOpen(true);
                          }}
                          className="px-5 py-2.5 bg-white text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-md active:scale-95"
                        >
                          <span>Abrir Lançamento Pré-Preenchido</span>
                          <ChevronRight size={14} />
                        </button>
                      </div>

                    </div>
                  );
                })()}

              </div>

              {/* Footer */}
              <div className="p-6 bg-slate-950/60 border-t border-white/5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setIsSimulatorOpen(false)}
                  className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-black uppercase tracking-wider transition-colors"
                >
                  Fechar Simulador
                </button>
              </div>

            </div>
          </div>
        )}
        <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
        .custom-scrollbar:hover::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.2); }
        @media print {
          body { background: white !important; color: black !important; }
          tr { page-break-inside: avoid; }
        }
      `}</style>
      </div>
    </div>
  );
};

export default FinanceModule;

