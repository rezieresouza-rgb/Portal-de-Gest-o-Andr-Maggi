import React, { useState, useMemo, useRef } from 'react';
import {
  ReceiptText,
  Plus,
  Search,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Copy,
  Printer,
  FileText,
  ScanLine,
  Loader2,
  Sparkles,
  Trash2,
  Pencil,
  X,
  CheckSquare,
  Square,
  ArrowRight,
  Undo2,
  Building2,
  UserCheck,
  Target,
  Sprout,
  Scale,
  ExternalLink,
  Layers,
  Wallet,
  Database,
  ChevronDown,
  ChevronUp,
  BadgeDollarSign,
  Filter
} from 'lucide-react';
import { supabase } from '../supabaseClient';
import { extractFiadoReceiptInfo } from '../geminiService';
import { useToast } from './Toast';
import { PAF_OFFICIAL_CLASSES_2026 } from './PAFPlanManager';
import { User } from '../types';

export type FundKey = 'ru' | 'merenda' | 'pdde_basico' | 'pdde_qualidade';

export interface PayableBatch {
  id: string;
  supplier_name: string;
  fund_key: FundKey;
  funding_source?: 'FEDERAL' | 'ESTADUAL' | null;
  tx_group: 'CUSTEIO' | 'CAPITAL';
  category: string;
  integrated_action?: string | null;
  is_family_agriculture: boolean;
  is_individual_producer: boolean;
  invoice_number: string;
  invoice_date?: string | null;
  due_date?: string | null;
  items_total: number;
  invoice_value: number;
  adjustment_note: string;
  status: 'AGUARDANDO_PAGAMENTO' | 'PAGO' | 'CANCELADO';
  invoice_url?: string | null;
  transaction_id?: string | null;
  paid_at?: string | null;
  paid_time?: string | null;
  notes: string;
  created_by?: string | null;
  created_at?: string;
}

export interface PayableItem {
  id: string;
  batch_id?: string | null;
  supplier_name: string;
  purchase_date: string;
  description: string;
  receipt_code: string;
  value: number;
  fund_key: FundKey;
  funding_source?: 'FEDERAL' | 'ESTADUAL' | null;
  tx_group: 'CUSTEIO' | 'CAPITAL';
  category: string;
  integrated_action?: string | null;
  requester: string;
  receipt_url?: string | null;
  status: 'FIADO' | 'LOTE_NF' | 'PAGO' | 'CANCELADO';
  notes: string;
  created_by?: string | null;
  created_at?: string;
}

export interface CommittedSummary {
  total: number;
  fiadoTotal: number;
  awaitingTotal: number;
  fiadoCount: number;
  awaitingCount: number;
  overdueCount: number;
  dueSoonCount: number;
  byFund: {
    ru: number;
    merenda_federal: number;
    merenda_estadual: number;
    merenda_indefinido: number;
    pdde_basico: number;
    pdde_qualidade: number;
  };
}

export function computeCommittedSummary(items: PayableItem[], batches: PayableBatch[]): CommittedSummary {
  const today = getLocalDateStr();
  const in3Days = addDaysStr(today, 3);

  const byFund = {
    ru: 0,
    merenda_federal: 0,
    merenda_estadual: 0,
    merenda_indefinido: 0,
    pdde_basico: 0,
    pdde_qualidade: 0
  };

  const addToFund = (fundKey: FundKey, source: string | null | undefined, amount: number) => {
    if (fundKey === 'ru') byFund.ru += amount;
    else if (fundKey === 'pdde_basico') byFund.pdde_basico += amount;
    else if (fundKey === 'pdde_qualidade') byFund.pdde_qualidade += amount;
    else if (fundKey === 'merenda') {
      if (source === 'FEDERAL') byFund.merenda_federal += amount;
      else if (source === 'ESTADUAL') byFund.merenda_estadual += amount;
      else byFund.merenda_indefinido += amount;
    }
  };

  let fiadoTotal = 0;
  let fiadoCount = 0;
  for (const it of items) {
    if (it.status === 'FIADO') {
      const v = Number(it.value) || 0;
      fiadoTotal += v;
      fiadoCount += 1;
      addToFund(it.fund_key, it.funding_source, v);
    }
  }

  let awaitingTotal = 0;
  let awaitingCount = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;
  for (const b of batches) {
    if (b.status === 'AGUARDANDO_PAGAMENTO') {
      const v = Number(b.invoice_value || b.items_total) || 0;
      awaitingTotal += v;
      awaitingCount += 1;
      addToFund(b.fund_key, b.funding_source, v);
      if (b.due_date) {
        if (b.due_date < today) overdueCount += 1;
        else if (b.due_date <= in3Days) dueSoonCount += 1;
      }
    }
  }

  return {
    total: fiadoTotal + awaitingTotal,
    fiadoTotal,
    awaitingTotal,
    fiadoCount,
    awaitingCount,
    overdueCount,
    dueSoonCount,
    byFund
  };
}

function getLocalDateStr(): string {
  const d = new Date();
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffset).toISOString().split('T')[0];
}

function getLocalTimeStr(): string {
  return new Date().toTimeString().split(' ')[0];
}

function addDaysStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatBRDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatBRL(value: number): string {
  return (Number(value) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const FUND_LABELS: Record<FundKey, string> = {
  ru: 'Recurso Único (RU)',
  merenda: 'Alimentação Escolar',
  pdde_basico: 'PDDE Básico',
  pdde_qualidade: 'PDDE Qualidade'
};

const REQUESTER_SUGGESTIONS = [
  'Direção',
  'Secretaria',
  'Cozinha / Merenda',
  'Manutenção / Predial',
  'Coordenação Pedagógica',
  'Limpeza / Serviços Gerais',
  'Almoxarifado',
  'Biblioteca / APA'
];

const PDDE_QUALIDADE_ACTIONS = [
  'Escola das Adolescências',
  'Educação Conectada',
  'Escola e Comunidade'
];

function getCategoriesForFund(fundKey: FundKey, group: 'CUSTEIO' | 'CAPITAL'): string[] {
  if (fundKey === 'ru') {
    return PAF_OFFICIAL_CLASSES_2026.filter(c => c.group === group).map(c => c.name);
  }
  if (group === 'CAPITAL') {
    return [
      'Equipamentos e Material Permanente',
      'Mobiliário Escolar',
      'Equipamentos de Informática',
      'Utensílios de Cozinha (Bens Permanentes)',
      'Eletrodomésticos',
      'Máquinas e Equipamentos'
    ];
  }
  const common = [
    'Material de Consumo',
    'Pequenos Reparos e Manutenção Predial',
    'Serviços de Terceiros - Pessoa Jurídica',
    'Material de Expediente',
    'Material de Limpeza e Higiene',
    'Material Pedagógico e Esportivo',
    'Gás',
    'EPI e Uniformes',
    'Internet',
    'Telefone'
  ];
  if (fundKey === 'merenda') return ['Aquisição de Gêneros Alimentícios', 'Gás de Cozinha', 'Material de Higiene (Cozinha)', ...common];
  if (fundKey === 'pdde_qualidade') return ['Material de Apoio Pedagógico', 'Conectividade e Internet', 'Capacitação e Formação', ...common];
  return common;
}

const SETUP_SQL_SNIPPET = `CREATE TABLE IF NOT EXISTS public.payable_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_name TEXT NOT NULL,
  fund_key TEXT NOT NULL DEFAULT 'ru' CHECK (fund_key IN ('ru', 'merenda', 'pdde_basico', 'pdde_qualidade')),
  funding_source TEXT CHECK (funding_source IS NULL OR funding_source IN ('FEDERAL', 'ESTADUAL')),
  tx_group TEXT NOT NULL DEFAULT 'CUSTEIO' CHECK (tx_group IN ('CUSTEIO', 'CAPITAL')),
  category TEXT NOT NULL DEFAULT '',
  integrated_action TEXT,
  is_family_agriculture BOOLEAN NOT NULL DEFAULT false,
  is_individual_producer BOOLEAN NOT NULL DEFAULT false,
  invoice_number TEXT NOT NULL DEFAULT '',
  invoice_date DATE,
  due_date DATE,
  items_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (items_total >= 0),
  invoice_value NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (invoice_value >= 0),
  adjustment_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'AGUARDANDO_PAGAMENTO' CHECK (status IN ('AGUARDANDO_PAGAMENTO', 'PAGO', 'CANCELADO')),
  invoice_url TEXT,
  transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
  paid_at DATE,
  paid_time TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.payable_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID REFERENCES public.payable_batches(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  purchase_date DATE NOT NULL,
  description TEXT NOT NULL,
  receipt_code TEXT NOT NULL DEFAULT '',
  value NUMERIC(12, 2) NOT NULL CHECK (value >= 0),
  fund_key TEXT NOT NULL DEFAULT 'ru' CHECK (fund_key IN ('ru', 'merenda', 'pdde_basico', 'pdde_qualidade')),
  funding_source TEXT CHECK (funding_source IS NULL OR funding_source IN ('FEDERAL', 'ESTADUAL')),
  tx_group TEXT NOT NULL DEFAULT 'CUSTEIO' CHECK (tx_group IN ('CUSTEIO', 'CAPITAL')),
  category TEXT NOT NULL DEFAULT '',
  integrated_action TEXT,
  requester TEXT NOT NULL DEFAULT '',
  receipt_url TEXT,
  status TEXT NOT NULL DEFAULT 'FIADO' CHECK (status IN ('FIADO', 'LOTE_NF', 'PAGO', 'CANCELADO')),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_payable_batches_status_due ON public.payable_batches (status, due_date);
CREATE INDEX IF NOT EXISTS idx_payable_batches_fund ON public.payable_batches (fund_key, funding_source);
CREATE INDEX IF NOT EXISTS idx_payable_batches_supplier ON public.payable_batches (supplier_name);
CREATE INDEX IF NOT EXISTS idx_payable_batches_transaction ON public.payable_batches (transaction_id);
CREATE INDEX IF NOT EXISTS idx_payable_items_batch ON public.payable_items (batch_id);
CREATE INDEX IF NOT EXISTS idx_payable_items_status_supplier ON public.payable_items (status, supplier_name);
CREATE INDEX IF NOT EXISTS idx_payable_items_fund ON public.payable_items (fund_key, funding_source);
CREATE INDEX IF NOT EXISTS idx_payable_items_purchase_date ON public.payable_items (purchase_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payable_batches TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payable_items TO anon, authenticated;

ALTER TABLE public.payable_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payable_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payable_batches_select" ON public.payable_batches;
DROP POLICY IF EXISTS "payable_batches_insert" ON public.payable_batches;
DROP POLICY IF EXISTS "payable_batches_update" ON public.payable_batches;
DROP POLICY IF EXISTS "payable_batches_delete" ON public.payable_batches;
CREATE POLICY "payable_batches_select" ON public.payable_batches FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "payable_batches_insert" ON public.payable_batches FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "payable_batches_update" ON public.payable_batches FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "payable_batches_delete" ON public.payable_batches FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "payable_items_select" ON public.payable_items;
DROP POLICY IF EXISTS "payable_items_insert" ON public.payable_items;
DROP POLICY IF EXISTS "payable_items_update" ON public.payable_items;
DROP POLICY IF EXISTS "payable_items_delete" ON public.payable_items;
CREATE POLICY "payable_items_select" ON public.payable_items FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "payable_items_insert" ON public.payable_items FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "payable_items_update" ON public.payable_items FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "payable_items_delete" ON public.payable_items FOR DELETE TO anon, authenticated USING (true);`;

interface FundBalancesProp {
  ru: { balance: number; dbId?: string; spentByCategory: Record<string, number> };
  merenda: { federalBalance: number; estadualBalance: number; dbId?: string };
  pdde_basico: { balance: number; dbId?: string };
  pdde_qualidade: { balance: number; dbId?: string };
}

interface AccountsPayableManagerProps {
  user: User;
  items: PayableItem[];
  batches: PayableBatch[];
  tablesMissing: boolean;
  fundBalances: FundBalancesProp;
  supplierSuggestions: string[];
  onRefreshAll: () => Promise<void>;
  onNavigateToFund?: (fundKey: FundKey) => void;
}

const AccountsPayableManager: React.FC<AccountsPayableManagerProps> = ({
  user,
  items,
  batches,
  tablesMissing,
  fundBalances,
  supplierSuggestions,
  onRefreshAll,
  onNavigateToFund
}) => {
  const { addToast } = useToast();

  const [subTab, setSubTab] = useState<'fiado' | 'aguardando' | 'pagos'>('fiado');
  const [searchTerm, setSearchTerm] = useState('');
  const [fundFilter, setFundFilter] = useState<'ALL' | FundKey>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedBatchIds, setExpandedBatchIds] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);

  // Modal A: Nova/Editar Compra Fiado
  const [isFiadoModalOpen, setIsFiadoModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PayableItem | null>(null);
  const [isScanningFiado, setIsScanningFiado] = useState(false);
  const [fiadoFile, setFiadoFile] = useState<File | null>(null);
  const fiadoFileRef = useRef<HTMLInputElement>(null);
  const [fiadoForm, setFiadoForm] = useState({
    supplier_name: '',
    purchase_date: getLocalDateStr(),
    description: '',
    receipt_code: '',
    value: '',
    fund_key: 'ru' as FundKey,
    funding_source: '' as '' | 'FEDERAL' | 'ESTADUAL',
    tx_group: 'CUSTEIO' as 'CUSTEIO' | 'CAPITAL',
    category: PAF_OFFICIAL_CLASSES_2026.find(c => c.group === 'CUSTEIO')?.name || '',
    integrated_action: '',
    requester: '',
    notes: ''
  });

  // Modal B/C: Consolidar Lote para NF OU Nova NF/Conta Avulsa
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<PayableBatch | null>(null);
  const [batchSelectedItems, setBatchSelectedItems] = useState<PayableItem[]>([]);
  const [isScanningBatch, setIsScanningBatch] = useState(false);
  const [batchFile, setBatchFile] = useState<File | null>(null);
  const batchFileRef = useRef<HTMLInputElement>(null);
  const [batchForm, setBatchForm] = useState({
    supplier_name: '',
    fund_key: 'ru' as FundKey,
    funding_source: '' as '' | 'FEDERAL' | 'ESTADUAL',
    tx_group: 'CUSTEIO' as 'CUSTEIO' | 'CAPITAL',
    category: '',
    integrated_action: '',
    is_family_agriculture: false,
    is_individual_producer: false,
    invoice_number: '',
    invoice_date: getLocalDateStr(),
    due_date: '',
    invoice_value: '',
    adjustment_note: '',
    notes: ''
  });

  // Modal D: Dar Baixa / Pagar (Lançar no Livro Caixa)
  const [payingBatch, setPayingBatch] = useState<PayableBatch | null>(null);
  const [payForm, setPayForm] = useState({
    paid_at: getLocalDateStr(),
    paid_time: getLocalTimeStr(),
    invoice_number: '',
    invoice_date: '',
    invoice_value: '',
    fund_key: 'ru' as FundKey,
    funding_source: '' as '' | 'FEDERAL' | 'ESTADUAL',
    tx_group: 'CUSTEIO' as 'CUSTEIO' | 'CAPITAL',
    category: '',
    integrated_action: '',
    is_family_agriculture: false,
    is_individual_producer: false,
    description: ''
  });

  const summary = useMemo(() => computeCommittedSummary(items, batches), [items, batches]);

  const allSupplierOptions = useMemo(() => {
    const set = new Set<string>();
    supplierSuggestions.forEach(s => { if (s && s.trim()) set.add(s.trim().toUpperCase()); });
    items.forEach(i => { if (i.supplier_name?.trim()) set.add(i.supplier_name.trim().toUpperCase()); });
    batches.forEach(b => { if (b.supplier_name?.trim()) set.add(b.supplier_name.trim().toUpperCase()); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [supplierSuggestions, items, batches]);

  // Agrupamento de itens FIADO por fornecedor
  const openFiadoGroups = useMemo(() => {
    const q = searchTerm.trim().toUpperCase();
    const open = items.filter(it => {
      if (it.status !== 'FIADO') return false;
      if (fundFilter !== 'ALL' && it.fund_key !== fundFilter) return false;
      if (q) {
        const hay = `${it.supplier_name} ${it.description} ${it.receipt_code} ${it.requester} ${it.category}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const map = new Map<string, { supplierName: string; items: PayableItem[]; total: number; oldestDate: string }>();
    for (const it of open) {
      const key = (it.supplier_name || 'FORNECEDOR NÃO INFORMADO').trim().toUpperCase();
      const existing = map.get(key) || {
        supplierName: key,
        items: [],
        total: 0,
        oldestDate: it.purchase_date
      };
      existing.items.push(it);
      existing.total += Number(it.value) || 0;
      if (it.purchase_date < existing.oldestDate) existing.oldestDate = it.purchase_date;
      map.set(key, existing);
    }

    return Array.from(map.values())
      .map(g => ({
        ...g,
        items: g.items.sort((a, b) => a.purchase_date.localeCompare(b.purchase_date))
      }))
      .sort((a, b) => b.total - a.total);
  }, [items, searchTerm, fundFilter]);

  // Lotes aguardando pagamento (vencidas primeiro)
  const awaitingBatches = useMemo(() => {
    const q = searchTerm.trim().toUpperCase();
    return batches
      .filter(b => {
        if (b.status !== 'AGUARDANDO_PAGAMENTO') return false;
        if (fundFilter !== 'ALL' && b.fund_key !== fundFilter) return false;
        if (q) {
          const hay = `${b.supplier_name} ${b.invoice_number} ${b.category} ${b.notes}`.toUpperCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
        if (a.due_date) return -1;
        if (b.due_date) return 1;
        return (b.created_at || '').localeCompare(a.created_at || '');
      });
  }, [batches, searchTerm, fundFilter]);

  // Lotes pagos
  const paidBatches = useMemo(() => {
    const q = searchTerm.trim().toUpperCase();
    return batches
      .filter(b => {
        if (b.status !== 'PAGO') return false;
        if (fundFilter !== 'ALL' && b.fund_key !== fundFilter) return false;
        if (q) {
          const hay = `${b.supplier_name} ${b.invoice_number} ${b.category} ${b.notes}`.toUpperCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.paid_at || b.created_at || '').localeCompare(a.paid_at || a.created_at || ''));
  }, [batches, searchTerm, fundFilter]);

  // Itens agrupados por batch_id para expansão nos cards de lotes
  const itemsByBatchId = useMemo(() => {
    const map = new Map<string, PayableItem[]>();
    for (const it of items) {
      if (it.batch_id) {
        const arr = map.get(it.batch_id) || [];
        arr.push(it);
        map.set(it.batch_id, arr);
      }
    }
    map.forEach(arr => arr.sort((a, b) => a.purchase_date.localeCompare(b.purchase_date)));
    return map;
  }, [items]);

  // Upload de arquivo para Supabase Storage
  const uploadAttachment = async (file: File, folder: string): Promise<string> => {
    const ext = file.name.split('.').pop() || 'jpg';
    const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
    const filePath = `${folder}/${fileName}`;
    const { error } = await supabase.storage.from('finance-documents').upload(filePath, file);
    if (error) throw error;
    const { data: { publicUrl } } = supabase.storage.from('finance-documents').getPublicUrl(filePath);
    return publicUrl;
  };

  // === SCANNER IA: CUPOM FIADO ===
  const handleScanFiadoReceipt = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFiadoFile(file);
    setIsScanningFiado(true);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const base64 = String(ev.target?.result || '').split(',')[1];
        const extracted = await extractFiadoReceiptInfo(base64, file.type);
        if (extracted && (extracted.supplierName || extracted.totalValue || extracted.description)) {
          setFiadoForm(prev => ({
            ...prev,
            supplier_name: extracted.supplierName ? String(extracted.supplierName).toUpperCase() : prev.supplier_name,
            purchase_date: extracted.date && /^\d{4}-\d{2}-\d{2}$/.test(extracted.date) ? extracted.date : prev.purchase_date,
            receipt_code: extracted.receiptCode || prev.receipt_code,
            value: extracted.totalValue ? String(extracted.totalValue) : prev.value,
            description: extracted.description || prev.description
          }));
          addToast('Cupom lido com IA! Confira os campos antes de salvar.', 'success');
        } else {
          addToast('Arquivo anexado. Preencha os dados manualmente se a foto estiver clara/borrada.', 'warning');
        }
      } catch {
        addToast('Erro ao ler cupom com IA. O arquivo continua anexado.', 'warning');
      } finally {
        setIsScanningFiado(false);
      }
    };
    reader.readAsDataURL(file);
  };

  // === SCANNER IA: NF CONSOLIDADA / AVULSA ===
  const handleScanBatchInvoice = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBatchFile(file);
    setIsScanningBatch(true);
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const base64 = String(ev.target?.result || '').split(',')[1];
        const extracted = await extractFiadoReceiptInfo(base64, file.type);
        if (extracted && (extracted.supplierName || extracted.totalValue || extracted.receiptCode)) {
          setBatchForm(prev => ({
            ...prev,
            supplier_name: prev.supplier_name || (extracted.supplierName ? String(extracted.supplierName).toUpperCase() : ''),
            invoice_number: extracted.receiptCode || prev.invoice_number,
            invoice_date: extracted.date && /^\d{4}-\d{2}-\d{2}$/.test(extracted.date) ? extracted.date : prev.invoice_date,
            due_date: extracted.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(extracted.dueDate) ? extracted.dueDate : prev.due_date,
            invoice_value: extracted.totalValue ? String(extracted.totalValue) : prev.invoice_value,
            notes: prev.notes || extracted.description || ''
          }));
          addToast('Nota Fiscal lida com IA! Confira os valores.', 'success');
        } else {
          addToast('Arquivo anexado à conta.', 'success');
        }
      } catch {
        addToast('Erro ao ler NF com IA. O arquivo continua anexado.', 'warning');
      } finally {
        setIsScanningBatch(false);
      }
    };
    reader.readAsDataURL(file);
  };

  // === ABRIR MODAL FIADO ===
  const openNewFiadoModal = (prefillSupplier = '') => {
    setEditingItem(null);
    setFiadoFile(null);
    const defaultFund: FundKey = fundFilter !== 'ALL' ? fundFilter : 'ru';
    const cats = getCategoriesForFund(defaultFund, 'CUSTEIO');
    setFiadoForm({
      supplier_name: prefillSupplier,
      purchase_date: getLocalDateStr(),
      description: '',
      receipt_code: '',
      value: '',
      fund_key: defaultFund,
      funding_source: '',
      tx_group: 'CUSTEIO',
      category: cats[0] || '',
      integrated_action: '',
      requester: '',
      notes: ''
    });
    setIsFiadoModalOpen(true);
  };

  const openEditFiadoModal = (it: PayableItem) => {
    setEditingItem(it);
    setFiadoFile(null);
    setFiadoForm({
      supplier_name: it.supplier_name,
      purchase_date: it.purchase_date,
      description: it.description,
      receipt_code: it.receipt_code || '',
      value: String(it.value),
      fund_key: it.fund_key,
      funding_source: (it.funding_source || '') as '' | 'FEDERAL' | 'ESTADUAL',
      tx_group: it.tx_group,
      category: it.category || '',
      integrated_action: it.integrated_action || '',
      requester: it.requester || '',
      notes: it.notes || ''
    });
    setIsFiadoModalOpen(true);
  };

  // === SALVAR COMPRA FIADO ===
  const handleSaveFiado = async (e: React.FormEvent) => {
    e.preventDefault();
    const supplier = fiadoForm.supplier_name.trim().toUpperCase();
    const val = parseFloat(fiadoForm.value);
    if (!supplier || !fiadoForm.description.trim() || isNaN(val) || val <= 0) {
      addToast('Preencha fornecedor, descrição e um valor válido.', 'warning');
      return;
    }

    // Anti-duplicidade
    if (!editingItem) {
      const dupe = items.some(it =>
        it.status !== 'CANCELADO' &&
        it.supplier_name.trim().toUpperCase() === supplier &&
        it.purchase_date === fiadoForm.purchase_date &&
        Math.abs(Number(it.value) - val) < 0.01
      );
      if (dupe) {
        const ok = window.confirm(
          'ALERTA ANTI-DUPLICIDADE: Já existe uma compra fiado cadastrada para este fornecedor na mesma data e com o mesmo valor.\n\nDeseja salvar mesmo assim?'
        );
        if (!ok) return;
      }
    }

    setIsSaving(true);
    try {
      let receiptUrl = editingItem?.receipt_url || null;
      if (fiadoFile) {
        try {
          receiptUrl = await uploadAttachment(fiadoFile, 'fiado');
        } catch (upErr) {
          console.error('Upload cupom falhou:', upErr);
          addToast('Aviso: não foi possível subir a imagem do cupom, salvando apenas os dados.', 'warning');
        }
      }

      const payload = {
        supplier_name: supplier,
        purchase_date: fiadoForm.purchase_date,
        description: fiadoForm.description.trim().toUpperCase(),
        receipt_code: fiadoForm.receipt_code.trim().toUpperCase(),
        value: val,
        fund_key: fiadoForm.fund_key,
        funding_source: fiadoForm.fund_key === 'merenda' ? (fiadoForm.funding_source || null) : null,
        tx_group: fiadoForm.tx_group,
        category: fiadoForm.category,
        integrated_action: fiadoForm.fund_key === 'pdde_qualidade' ? (fiadoForm.integrated_action || null) : null,
        requester: fiadoForm.requester.trim(),
        receipt_url: receiptUrl,
        notes: fiadoForm.notes.trim(),
        created_by: user.name
      };

      if (editingItem) {
        const { error } = await supabase.from('payable_items').update(payload).eq('id', editingItem.id);
        if (error) throw error;
        addToast('Compra fiado atualizada!', 'success');
      } else {
        const { error } = await supabase.from('payable_items').insert([{ ...payload, status: 'FIADO' }]);
        if (error) throw error;
        addToast('Compra fiado registrada! Ela será acumulada no saldo do fornecedor.', 'success');
      }

      setIsFiadoModalOpen(false);
      setEditingItem(null);
      setFiadoFile(null);
      await onRefreshAll();
    } catch (err: any) {
      addToast('Erro ao salvar compra fiado: ' + (err.message || 'verifique o banco de dados'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteFiado = async (it: PayableItem) => {
    if (!window.confirm(`Excluir esta compra fiado de R$ ${formatBRL(it.value)} (${it.supplier_name})?`)) return;
    try {
      const { error } = await supabase.from('payable_items').delete().eq('id', it.id);
      if (error) throw error;
      setSelectedIds(prev => { const n = new Set(prev); n.delete(it.id); return n; });
      addToast('Compra fiado removida.', 'success');
      await onRefreshAll();
    } catch (err: any) {
      addToast('Erro ao excluir: ' + err.message, 'error');
    }
  };

  // === SELEÇÃO DE ITENS POR FORNECEDOR ===
  const toggleItemSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllForSupplier = (supplierItems: PayableItem[]) => {
    const allChecked = supplierItems.every(it => selectedIds.has(it.id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      supplierItems.forEach(it => {
        if (allChecked) next.delete(it.id);
        else next.add(it.id);
      });
      return next;
    });
  };

  // === WHATSAPP & IMPRESSÃO DE ROMANEIO ===
  const copyWhatsAppSummary = async (supplierName: string, list: PayableItem[], batch?: PayableBatch) => {
    const sum = list.reduce((acc, it) => acc + (Number(it.value) || 0), 0);
    const lines: string[] = [
      `📋 *FECHAMENTO PARA NOTA FISCAL*`,
      `🏫 *E.E. André Antônio Maggi — Colíder/MT*`,
      `🏪 *Fornecedor:* ${supplierName}`,
      batch?.invoice_number ? `🧾 *NF:* ${batch.invoice_number}` : '',
      ``,
      `*Itens / Cupons Conferidos (${list.length}):*`
    ].filter(Boolean);

    list.forEach((it, idx) => {
      const cupom = it.receipt_code ? ` [Cupom ${it.receipt_code}]` : '';
      const req = it.requester ? ` — Ret.: ${it.requester}` : '';
      lines.push(`${idx + 1}. ${formatBRDate(it.purchase_date)}${cupom} • ${it.description}${req} → *R$ ${formatBRL(it.value)}*`);
    });

    lines.push('');
    lines.push(`💰 *TOTAL DOS CUPONS: R$ ${formatBRL(sum)}*`);
    if (batch && Math.abs(Number(batch.invoice_value) - sum) >= 0.01) {
      lines.push(`✅ *VALOR DA NF: R$ ${formatBRL(batch.invoice_value)}*${batch.adjustment_note ? ` (${batch.adjustment_note})` : ''}`);
    }
    lines.push('');
    lines.push('Por favor, confira os valores acima para emissão da Nota Fiscal em nome do *CDCE da E.E. André Antônio Maggi (CNPJ 11.906.357/0001-50)*.');

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      addToast('Resumo copiado! Agora é só colar no WhatsApp do fornecedor.', 'success');
    } catch {
      window.prompt('Copie o texto abaixo (Ctrl+C):', lines.join('\n'));
    }
  };

  const printRomaneio = (supplierName: string, list: PayableItem[], batch?: PayableBatch) => {
    const sum = list.reduce((acc, it) => acc + (Number(it.value) || 0), 0);
    const finalVal = batch ? Number(batch.invoice_value || sum) : sum;
    const diff = finalVal - sum;
    const rowsHtml = list.map((it, idx) => `
      <tr>
        <td style="text-align:center">${idx + 1}</td>
        <td style="text-align:center">${formatBRDate(it.purchase_date)}</td>
        <td style="text-align:center">${it.receipt_code || '—'}</td>
        <td>${it.description}</td>
        <td>${it.requester || '—'}</td>
        <td style="text-align:center">${it.tx_group}</td>
        <td style="text-align:right;font-weight:700">R$ ${formatBRL(it.value)}</td>
      </tr>
    `).join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Romaneio de Conferência - ${supplierName}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #111827; padding: 28px; font-size: 12px; }
    .header { border-bottom: 2px solid #111827; padding-bottom: 12px; margin-bottom: 18px; display: flex; justify-content: space-between; align-items: flex-end; }
    h1 { font-size: 16px; margin: 0 0 4px 0; text-transform: uppercase; }
    .sub { font-size: 11px; color: #4b5563; margin: 0; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 20px; background: #f3f4f6; padding: 12px 16px; border-radius: 8px; margin-bottom: 18px; }
    .meta b { text-transform: uppercase; font-size: 10px; color: #4b5563; display: block; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
    th, td { border: 1px solid #d1d5db; padding: 7px 8px; }
    th { background: #111827; color: #fff; font-size: 10px; text-transform: uppercase; }
    .totals { width: 320px; margin-left: auto; border: 1px solid #111827; border-radius: 6px; padding: 10px 14px; }
    .totals .row { display: flex; justify-content: space-between; margin: 4px 0; }
    .totals .big { font-size: 15px; font-weight: 800; border-top: 1px solid #d1d5db; padding-top: 6px; margin-top: 6px; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 56px; text-align: center; }
    .sig-line { border-top: 1px solid #111827; padding-top: 6px; font-size: 11px; }
    @media print { body { padding: 10px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Romaneio de Conferência — Compras Fiado / NF</h1>
      <p class="sub">CDCE da Escola Estadual André Antônio Maggi • CNPJ 11.906.357/0001-50 • Colíder/MT</p>
    </div>
    <div style="text-align:right;font-size:11px">
      Emitido em: <b>${formatBRDate(getLocalDateStr())}</b>
    </div>
  </div>
  <div class="meta">
    <div><b>Fornecedor</b>${supplierName}</div>
    <div><b>Fonte / Natureza</b>${batch ? FUND_LABELS[batch.fund_key] : (list[0] ? FUND_LABELS[list[0].fund_key] : '—')}${batch?.funding_source ? ` (${batch.funding_source})` : ''} • ${batch?.tx_group || list[0]?.tx_group || 'CUSTEIO'}</div>
    <div><b>Nº Nota Fiscal</b>${batch?.invoice_number || 'A emitir'}</div>
    <div><b>Emissão / Vencimento</b>${formatBRDate(batch?.invoice_date)} / ${formatBRDate(batch?.due_date)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:32px">#</th>
        <th style="width:82px">Data</th>
        <th style="width:90px">Cupom/Req.</th>
        <th>Descrição dos Itens</th>
        <th style="width:120px">Retirado por</th>
        <th style="width:72px">Grupo</th>
        <th style="width:96px">Valor</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div class="row"><span>Soma dos Cupons (${list.length} itens):</span><b>R$ ${formatBRL(sum)}</b></div>
    ${Math.abs(diff) >= 0.01 ? `<div class="row"><span>Ajuste / Desconto na NF:</span><b>${diff > 0 ? '+' : ''}R$ ${formatBRL(diff)}</b></div>` : ''}
    ${batch?.adjustment_note ? `<div class="row" style="font-size:10px;color:#4b5563"><span>Obs.: ${batch.adjustment_note}</span></div>` : ''}
    <div class="row big"><span>TOTAL DA NOTA FISCAL:</span><span>R$ ${formatBRL(finalVal)}</span></div>
  </div>
  <div class="sigs">
    <div class="sig-line">Conferido por / Tesouraria CDCE<br/><span style="font-size:10px;color:#6b7280">${user.name}</span></div>
    <div class="sig-line">Direção Escolar / Fornecedor<br/><span style="font-size:10px;color:#6b7280">Assinatura e Carimbo</span></div>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;
    const w = window.open('', '_blank', 'width=900,height=700');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
    } else {
      addToast('Permita pop-ups no navegador para imprimir o romaneio.', 'warning');
    }
  };

  // === ABRIR MODAL DE CONSOLIDAÇÃO (FECHAR LOTE PARA NF) ===
  const openConsolidateModal = (supplierName: string, chosenItems: PayableItem[]) => {
    const groups = new Set(chosenItems.map(i => i.tx_group));
    const fundsSet = new Set(chosenItems.map(i => i.fund_key));
    const sourcesSet = new Set(chosenItems.filter(i => i.fund_key === 'merenda' && i.funding_source).map(i => i.funding_source));

    if (groups.size > 1) {
      const proceed = window.confirm(
        '⚠️ ATENÇÃO — MISTURA DE CUSTEIO E CAPITAL:\n\nVocê selecionou compras de CUSTEIO junto com compras de CAPITAL. Na prestação de contas, o ideal é emitir Notas Fiscais separadas para Custeio e Capital.\n\nDeseja continuar mesmo assim?'
      );
      if (!proceed) return;
    }
    if (fundsSet.size > 1 || sourcesSet.size > 1) {
      const proceed = window.confirm(
        '⚠️ ATENÇÃO — FONTES DIFERENTES:\n\nOs itens selecionados pertencem a fontes/origens diferentes (ex.: RU + Merenda, ou Federal + Estadual). Confira qual fonte pagará esta Nota Fiscal.\n\nDeseja continuar?'
      );
      if (!proceed) return;
    }

    const totalSum = chosenItems.reduce((acc, it) => acc + (Number(it.value) || 0), 0);
    const first = chosenItems[0];

    setEditingBatch(null);
    setBatchSelectedItems(chosenItems);
    setBatchFile(null);
    setBatchForm({
      supplier_name: supplierName,
      fund_key: first.fund_key,
      funding_source: (first.funding_source || '') as '' | 'FEDERAL' | 'ESTADUAL',
      tx_group: first.tx_group,
      category: first.category || getCategoriesForFund(first.fund_key, first.tx_group)[0] || '',
      integrated_action: first.integrated_action || '',
      is_family_agriculture: false,
      is_individual_producer: false,
      invoice_number: '',
      invoice_date: getLocalDateStr(),
      due_date: '',
      invoice_value: totalSum.toFixed(2),
      adjustment_note: '',
      notes: ''
    });
    setIsBatchModalOpen(true);
  };

  // === ABRIR MODAL DE CONTA / NF AVULSA ===
  const openNewStandaloneBatchModal = () => {
    const defaultFund: FundKey = fundFilter !== 'ALL' ? fundFilter : 'ru';
    setEditingBatch(null);
    setBatchSelectedItems([]);
    setBatchFile(null);
    setBatchForm({
      supplier_name: '',
      fund_key: defaultFund,
      funding_source: '',
      tx_group: 'CUSTEIO',
      category: getCategoriesForFund(defaultFund, 'CUSTEIO')[0] || '',
      integrated_action: '',
      is_family_agriculture: false,
      is_individual_producer: false,
      invoice_number: '',
      invoice_date: getLocalDateStr(),
      due_date: '',
      invoice_value: '',
      adjustment_note: '',
      notes: ''
    });
    setIsBatchModalOpen(true);
  };

  const openEditBatchModal = (batch: PayableBatch) => {
    setEditingBatch(batch);
    setBatchSelectedItems(itemsByBatchId.get(batch.id) || []);
    setBatchFile(null);
    setBatchForm({
      supplier_name: batch.supplier_name,
      fund_key: batch.fund_key,
      funding_source: (batch.funding_source || '') as '' | 'FEDERAL' | 'ESTADUAL',
      tx_group: batch.tx_group,
      category: batch.category || '',
      integrated_action: batch.integrated_action || '',
      is_family_agriculture: batch.is_family_agriculture || false,
      is_individual_producer: batch.is_individual_producer || false,
      invoice_number: batch.invoice_number || '',
      invoice_date: batch.invoice_date || '',
      due_date: batch.due_date || '',
      invoice_value: String(batch.invoice_value || batch.items_total || ''),
      adjustment_note: batch.adjustment_note || '',
      notes: batch.notes || ''
    });
    setIsBatchModalOpen(true);
  };

  // === SALVAR LOTE / NF A PAGAR ===
  const handleSaveBatch = async (e: React.FormEvent, goToPayImmediately = false) => {
    e.preventDefault();
    const supplier = batchForm.supplier_name.trim().toUpperCase();
    const invVal = parseFloat(batchForm.invoice_value);
    if (!supplier || isNaN(invVal) || invVal <= 0) {
      addToast('Informe o fornecedor e o valor da Nota Fiscal / conta.', 'warning');
      return;
    }

    // Anti-duplicidade para NF avulsa
    if (!editingBatch && batchSelectedItems.length === 0 && batchForm.invoice_number.trim()) {
      const dupe = batches.some(b =>
        b.status !== 'CANCELADO' &&
        b.supplier_name.trim().toUpperCase() === supplier &&
        b.invoice_number.trim().toUpperCase() === batchForm.invoice_number.trim().toUpperCase()
      );
      if (dupe) {
        const ok = window.confirm('ALERTA: Já existe uma conta a pagar cadastrada com este mesmo fornecedor e número de NF.\n\nContinuar mesmo assim?');
        if (!ok) return;
      }
    }

    const itemsTotal = batchSelectedItems.length > 0
      ? batchSelectedItems.reduce((acc, it) => acc + (Number(it.value) || 0), 0)
      : invVal;

    setIsSaving(true);
    try {
      let invoiceUrl = editingBatch?.invoice_url || null;
      if (batchFile) {
        try {
          invoiceUrl = await uploadAttachment(batchFile, 'receipts');
        } catch {
          addToast('Aviso: não foi possível subir o anexo da NF, salvando os dados mesmo assim.', 'warning');
        }
      }

      const payload = {
        supplier_name: supplier,
        fund_key: batchForm.fund_key,
        funding_source: batchForm.fund_key === 'merenda' ? (batchForm.funding_source || null) : null,
        tx_group: batchForm.tx_group,
        category: batchForm.category,
        integrated_action: batchForm.fund_key === 'pdde_qualidade' ? (batchForm.integrated_action || null) : null,
        is_family_agriculture: batchForm.fund_key === 'merenda' ? batchForm.is_family_agriculture : false,
        is_individual_producer: batchForm.fund_key === 'merenda' ? batchForm.is_individual_producer : false,
        invoice_number: batchForm.invoice_number.trim().toUpperCase(),
        invoice_date: batchForm.invoice_date || null,
        due_date: batchForm.due_date || null,
        items_total: Number(itemsTotal.toFixed(2)),
        invoice_value: Number(invVal.toFixed(2)),
        adjustment_note: batchForm.adjustment_note.trim(),
        invoice_url: invoiceUrl,
        notes: batchForm.notes.trim(),
        updated_at: new Date().toISOString()
      };

      let savedBatch: PayableBatch;

      if (editingBatch) {
        const { data, error } = await supabase
          .from('payable_batches')
          .update(payload)
          .eq('id', editingBatch.id)
          .select()
          .single();
        if (error) throw error;
        savedBatch = data;
        addToast('Conta / NF atualizada!', 'success');
      } else {
        const { data, error } = await supabase
          .from('payable_batches')
          .insert([{ ...payload, status: 'AGUARDANDO_PAGAMENTO', created_by: user.name }])
          .select()
          .single();
        if (error) throw error;
        savedBatch = data;

        // Vincular os itens fiado selecionados ao lote
        if (batchSelectedItems.length > 0) {
          const ids = batchSelectedItems.map(i => i.id);
          const { error: linkErr } = await supabase
            .from('payable_items')
            .update({ batch_id: savedBatch.id, status: 'LOTE_NF' })
            .in('id', ids);
          if (linkErr) throw linkErr;
          setSelectedIds(prev => {
            const next = new Set(prev);
            ids.forEach(id => next.delete(id));
            return next;
          });
        }
        addToast(
          batchSelectedItems.length > 0
            ? `Lote de ${batchSelectedItems.length} compras fechado para NF!`
            : 'Conta a pagar cadastrada!',
          'success'
        );
      }

      setIsBatchModalOpen(false);
      setEditingBatch(null);
      setBatchSelectedItems([]);
      setBatchFile(null);
      await onRefreshAll();

      if (goToPayImmediately) {
        openPayModal(savedBatch);
      } else {
        setSubTab('aguardando');
      }
    } catch (err: any) {
      addToast('Erro ao salvar lote/NF: ' + (err.message || 'erro desconhecido'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // === DESFAZER LOTE (DEVOLVE ITENS PARA FIADO) ===
  const handleUndoBatch = async (batch: PayableBatch) => {
    const linked = itemsByBatchId.get(batch.id) || [];
    const msg = linked.length > 0
      ? `Desfazer este lote? As ${linked.length} compras fiado voltarão para "Fiado em Aberto" de ${batch.supplier_name}.`
      : `Excluir esta conta a pagar (${batch.supplier_name} — R$ ${formatBRL(batch.invoice_value)})?`;
    if (!window.confirm(msg)) return;

    try {
      if (linked.length > 0) {
        const { error: upErr } = await supabase
          .from('payable_items')
          .update({ batch_id: null, status: 'FIADO' })
          .eq('batch_id', batch.id);
        if (upErr) throw upErr;
      }
      const { error: delErr } = await supabase.from('payable_batches').delete().eq('id', batch.id);
      if (delErr) throw delErr;
      addToast(linked.length > 0 ? 'Lote desfeito! Compras devolvidas ao fiado em aberto.' : 'Conta excluída.', 'success');
      await onRefreshAll();
    } catch (err: any) {
      addToast('Erro ao desfazer lote: ' + err.message, 'error');
    }
  };

  // === ABRIR MODAL DAR BAIXA / PAGAR ===
  const openPayModal = (batch: PayableBatch) => {
    setPayingBatch(batch);
    setPayForm({
      paid_at: getLocalDateStr(),
      paid_time: getLocalTimeStr(),
      invoice_number: batch.invoice_number || '',
      invoice_date: batch.invoice_date || '',
      invoice_value: String(batch.invoice_value || batch.items_total || ''),
      fund_key: batch.fund_key,
      funding_source: (batch.funding_source || '') as '' | 'FEDERAL' | 'ESTADUAL',
      tx_group: batch.tx_group,
      category: batch.category || '',
      integrated_action: batch.integrated_action || '',
      is_family_agriculture: batch.is_family_agriculture || false,
      is_individual_producer: batch.is_individual_producer || false,
      description: batch.supplier_name
    });
  };

  // === CONFIRMAR BAIXA -> CRIA LANÇAMENTO NO LIVRO CAIXA ===
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingBatch) return;

    const val = parseFloat(payForm.invoice_value);
    if (isNaN(val) || val <= 0) {
      addToast('Informe o valor exato pago no banco.', 'warning');
      return;
    }
    if (payForm.fund_key === 'merenda' && !payForm.funding_source) {
      addToast('Selecione obrigatoriamente a origem: Federal ou Estadual.', 'warning');
      return;
    }

    const dbFundId =
      payForm.fund_key === 'ru' ? fundBalances.ru.dbId
      : payForm.fund_key === 'merenda' ? fundBalances.merenda.dbId
      : payForm.fund_key === 'pdde_basico' ? fundBalances.pdde_basico.dbId
      : fundBalances.pdde_qualidade.dbId;

    if (!dbFundId) {
      addToast('Fundo financeiro não encontrado no banco de dados.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const taxValue = (payForm.fund_key === 'merenda' && payForm.is_family_agriculture && payForm.is_individual_producer)
        ? Number((val * 0.015).toFixed(2))
        : 0;
      const netValue = Number((val - taxValue).toFixed(2));

      const txPayload: any = {
        fund_id: dbFundId,
        date: `${payForm.paid_at}T12:00:00.000Z`,
        description: payForm.description.trim().toUpperCase(),
        invoice_number: payForm.invoice_number.trim().toUpperCase(),
        invoice_date: payForm.invoice_date || null,
        type: 'EXPENSE',
        tx_group: payForm.tx_group,
        gross_value: val,
        tax_value: taxValue,
        net_value: netValue,
        category: payForm.fund_key === 'merenda' ? '' : (payForm.category || ''),
        integrated_action: payForm.fund_key === 'pdde_qualidade' ? (payForm.integrated_action || null) : null,
        funding_source: payForm.fund_key === 'merenda' ? payForm.funding_source : null,
        is_family_agriculture: payForm.fund_key === 'merenda' ? payForm.is_family_agriculture : false,
        is_individual_producer: payForm.fund_key === 'merenda' ? payForm.is_individual_producer : false,
        time: payForm.paid_time || null,
        ...(payingBatch.invoice_url ? { receipt_url: payingBatch.invoice_url } : {})
      };

      const { data: createdTx, error: txErr } = await supabase
        .from('transactions')
        .insert([txPayload])
        .select('id')
        .single();
      if (txErr) throw txErr;

      const { error: batchErr } = await supabase
        .from('payable_batches')
        .update({
          status: 'PAGO',
          transaction_id: createdTx.id,
          paid_at: payForm.paid_at,
          paid_time: payForm.paid_time,
          invoice_number: payForm.invoice_number.trim().toUpperCase(),
          invoice_date: payForm.invoice_date || null,
          invoice_value: val,
          fund_key: payForm.fund_key,
          funding_source: payForm.fund_key === 'merenda' ? payForm.funding_source : null,
          tx_group: payForm.tx_group,
          category: payForm.category,
          updated_at: new Date().toISOString()
        })
        .eq('id', payingBatch.id);
      if (batchErr) throw batchErr;

      const { error: itemsErr } = await supabase
        .from('payable_items')
        .update({ status: 'PAGO' })
        .eq('batch_id', payingBatch.id);
      if (itemsErr) throw itemsErr;

      addToast(`Pagamento de R$ ${formatBRL(val)} baixado e lançado no Livro Caixa (${FUND_LABELS[payForm.fund_key]})!`, 'success');
      setPayingBatch(null);
      await onRefreshAll();
    } catch (err: any) {
      addToast('Erro ao dar baixa e lançar no Livro Caixa: ' + (err.message || 'erro desconhecido'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // === SENTINELA: SALDO LIVRE + PAF PARA O FORMULÁRIO DE FIADO ===
  const fiadoSentinel = useMemo(() => {
    const thisVal = parseFloat(fiadoForm.value) || 0;
    const prevVal = editingItem && editingItem.status === 'FIADO' ? Number(editingItem.value) || 0 : 0;
    const delta = thisVal - prevVal;

    let bankBal = 0;
    let committed = 0;
    let label = FUND_LABELS[fiadoForm.fund_key];

    if (fiadoForm.fund_key === 'ru') {
      bankBal = fundBalances.ru.balance;
      committed = summary.byFund.ru;
    } else if (fiadoForm.fund_key === 'pdde_basico') {
      bankBal = fundBalances.pdde_basico.balance;
      committed = summary.byFund.pdde_basico;
    } else if (fiadoForm.fund_key === 'pdde_qualidade') {
      bankBal = fundBalances.pdde_qualidade.balance;
      committed = summary.byFund.pdde_qualidade;
    } else if (fiadoForm.fund_key === 'merenda') {
      if (fiadoForm.funding_source === 'FEDERAL') {
        bankBal = fundBalances.merenda.federalBalance;
        committed = summary.byFund.merenda_federal;
        label = 'Alimentação — Federal';
      } else if (fiadoForm.funding_source === 'ESTADUAL') {
        bankBal = fundBalances.merenda.estadualBalance;
        committed = summary.byFund.merenda_estadual;
        label = 'Alimentação — Estadual';
      } else {
        bankBal = fundBalances.merenda.federalBalance + fundBalances.merenda.estadualBalance;
        committed = summary.byFund.merenda_federal + summary.byFund.merenda_estadual + summary.byFund.merenda_indefinido;
        label = 'Alimentação (Total)';
      }
    }

    const projectedFree = bankBal - committed - delta;

    // PAF class check for RU
    let pafInfo: { name: string; budget: number; spentBank: number; committedClass: number; after: number } | null = null;
    if (fiadoForm.fund_key === 'ru' && fiadoForm.category) {
      const pafClass = PAF_OFFICIAL_CLASSES_2026.find(c => c.name === fiadoForm.category);
      if (pafClass) {
        const spentBank = fundBalances.ru.spentByCategory[pafClass.name] || 0;
        const committedClass =
          items.filter(i => i.status === 'FIADO' && i.fund_key === 'ru' && i.category === pafClass.name && i.id !== editingItem?.id)
            .reduce((s, i) => s + (Number(i.value) || 0), 0) +
          batches.filter(b => b.status === 'AGUARDANDO_PAGAMENTO' && b.fund_key === 'ru' && b.category === pafClass.name)
            .reduce((s, b) => s + (Number(b.invoice_value || b.items_total) || 0), 0);
        pafInfo = {
          name: pafClass.name,
          budget: pafClass.budgetedValue,
          spentBank,
          committedClass,
          after: pafClass.budgetedValue - spentBank - committedClass - thisVal
        };
      }
    }

    return { label, bankBal, committed, projectedFree, pafInfo };
  }, [fiadoForm, editingItem, fundBalances, summary, items, batches]);

  // Helper de status de vencimento
  const getDueStatus = (dueDate?: string | null) => {
    if (!dueDate) return { label: 'Sem vencimento', cls: 'bg-white/10 text-white/60 border-white/10', isOverdue: false };
    const today = getLocalDateStr();
    const diffMs = new Date(`${dueDate}T12:00:00`).getTime() - new Date(`${today}T12:00:00`).getTime();
    const days = Math.round(diffMs / 86400000);
    if (days < 0) return { label: `VENCIDA há ${Math.abs(days)}d`, cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse', isOverdue: true };
    if (days === 0) return { label: 'VENCE HOJE', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40 animate-pulse', isOverdue: false };
    if (days <= 3) return { label: `Vence em ${days}d`, cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', isOverdue: false };
    return { label: `Vence ${formatBRDate(dueDate)}`, cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', isOverdue: false };
  };

  if (tablesMissing) {
    return (
      <div className="bg-white/5 backdrop-blur-md p-10 rounded-[2.5rem] border border-amber-500/30 shadow-2xl space-y-6 animate-in fade-in">
        <div className="flex items-start gap-5">
          <div className="p-4 bg-amber-500/20 text-amber-400 rounded-3xl border border-amber-500/30 shrink-0">
            <Database size={36} />
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white uppercase tracking-tight">Ativar Tabelas de Contas a Pagar / Fiado</h2>
            <p className="text-sm text-white/70 leading-relaxed">
              O submódulo já está pronto no Portal, mas falta criar as duas tabelas (<code>payable_batches</code> e <code>payable_items</code>) uma única vez no SQL Editor do Supabase.
            </p>
            <p className="text-xs text-amber-300 font-bold">
              Abra o arquivo <code>sql/create_accounts_payable.sql</code> no projeto, cole no SQL Editor do Supabase e clique em Run. Depois clique em Recarregar abaixo.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onRefreshAll()}
            className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all shadow-lg"
          >
            Já executei o SQL — Recarregar
          </button>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(SETUP_SQL_SNIPPET);
              addToast('SQL completo copiado! Cole no SQL Editor do Supabase e clique em Run.', 'success');
            }}
            className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2"
          >
            <Copy size={14} /> Copiar SQL Completo p/ Supabase
          </button>
        </div>
      </div>
    );
  }

  const fundProjectionCards = [
    { key: 'ru' as FundKey, label: 'R.U (PAF)', bank: fundBalances.ru.balance, committed: summary.byFund.ru, color: 'blue' },
    { key: 'merenda' as FundKey, label: 'Alim. Estadual', bank: fundBalances.merenda.estadualBalance, committed: summary.byFund.merenda_estadual, color: 'indigo' },
    { key: 'merenda' as FundKey, label: 'Alim. Federal', bank: fundBalances.merenda.federalBalance, committed: summary.byFund.merenda_federal, color: 'emerald' },
    { key: 'pdde_basico' as FundKey, label: 'PDDE Básico', bank: fundBalances.pdde_basico.balance, committed: summary.byFund.pdde_basico, color: 'amber' },
    { key: 'pdde_qualidade' as FundKey, label: 'PDDE Qualidade', bank: fundBalances.pdde_qualidade.balance, committed: summary.byFund.pdde_qualidade, color: 'purple' }
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      {/* CABEÇALHO + BOTÕES PRINCIPAIS */}
      <div className="bg-white/5 backdrop-blur-md p-6 md:p-8 rounded-[2.5rem] border border-white/10 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="p-4 bg-gradient-to-br from-amber-500 to-orange-600 text-white rounded-3xl shadow-xl shadow-amber-500/20 shrink-0">
            <ReceiptText size={34} />
          </div>
          <div>
            <h2 className="text-2xl md:text-3xl font-black text-white uppercase tracking-tight">Contas a Pagar & Fiado</h2>
            <p className="text-white/50 font-bold text-xs uppercase tracking-widest mt-1">
              Controle de compras fiado por fornecedor, fechamento de NF e baixa automática no Livro Caixa
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => openNewFiadoModal()}
            className="px-5 py-3.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-xl shadow-amber-600/25 flex items-center gap-2 transition-all active:scale-95"
          >
            <Plus size={16} strokeWidth={3} /> Nova Compra Fiado
          </button>
          <button
            type="button"
            onClick={openNewStandaloneBatchModal}
            className="px-5 py-3.5 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-xl shadow-blue-600/25 flex items-center gap-2 transition-all active:scale-95"
          >
            <FileText size={16} /> Nova NF / Boleto Avulso
          </button>
        </div>
      </div>

      {/* CARDS DE RESUMO GLOBAL */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-amber-500/10 border border-amber-500/25 p-6 rounded-[2rem] backdrop-blur-md">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black text-amber-300 uppercase tracking-widest">Fiado em Aberto (Aguard. NF)</span>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 text-[10px] font-black">
              {summary.fiadoCount} cupom(ns)
            </span>
          </div>
          <p className="text-3xl font-black text-white tracking-tight">R$ {formatBRL(summary.fiadoTotal)}</p>
          <p className="text-[10px] text-amber-200/70 font-bold uppercase mt-2">
            {openFiadoGroups.length} fornecedor(es) com compras acumuladas
          </p>
        </div>

        <div className="bg-blue-500/10 border border-blue-500/25 p-6 rounded-[2rem] backdrop-blur-md">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black text-blue-300 uppercase tracking-widest">NFs Aguardando Pagamento</span>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-200 text-[10px] font-black">
              {summary.awaitingCount} NF(s)
            </span>
          </div>
          <p className="text-3xl font-black text-white tracking-tight">R$ {formatBRL(summary.awaitingTotal)}</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {summary.overdueCount > 0 && (
              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-500/25 text-rose-300 border border-rose-500/30">
                ⚠️ {summary.overdueCount} vencida(s)
              </span>
            )}
            {summary.dueSoonCount > 0 && (
              <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                ⏰ {summary.dueSoonCount} vence em até 3d
              </span>
            )}
            {summary.overdueCount === 0 && summary.dueSoonCount === 0 && (
              <span className="text-[10px] text-emerald-300/80 font-bold uppercase">✓ Nenhuma conta atrasada</span>
            )}
          </div>
        </div>

        <div className="bg-white/5 border border-white/10 p-6 rounded-[2rem] backdrop-blur-md">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[10px] font-black text-white/60 uppercase tracking-widest">Total Comprometido</span>
            <BadgeDollarSign size={18} className="text-emerald-400" />
          </div>
          <p className="text-3xl font-black text-white tracking-tight">R$ {formatBRL(summary.total)}</p>
          <p className="text-[10px] text-white/50 font-bold uppercase mt-2">
            Não altera o saldo bancário até dar baixa
          </p>
        </div>
      </div>

      {/* SENTINELA DE SALDO LIVRE PROJETADO POR FONTE */}
      <div className="bg-white/5 border border-white/10 p-5 rounded-[2rem] backdrop-blur-md">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[10px] font-black text-white/60 uppercase tracking-widest flex items-center gap-2">
            <Wallet size={13} className="text-emerald-400" /> Sentinela de Saldo Livre Projetado (Banco − Fiado/A Pagar)
          </p>
          {summary.byFund.merenda_indefinido > 0 && (
            <span className="text-[10px] font-bold text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2.5 py-0.5 rounded-full">
              Merenda sem origem definida: R$ {formatBRL(summary.byFund.merenda_indefinido)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {fundProjectionCards.map(fc => {
            const free = fc.bank - fc.committed;
            return (
              <button
                key={fc.label}
                type="button"
                onClick={() => onNavigateToFund?.(fc.key)}
                className="text-left p-3.5 rounded-2xl bg-slate-950/50 hover:bg-slate-900/70 border border-white/10 transition-all"
              >
                <p className="text-[9px] font-black text-white/50 uppercase tracking-widest">{fc.label}</p>
                <p className={`text-base font-black mt-1 ${free < 0 ? 'text-rose-400' : 'text-emerald-300'}`}>
                  Livre: R$ {formatBRL(free)}
                </p>
                <div className="flex justify-between text-[9px] font-bold text-white/40 mt-1.5 pt-1.5 border-t border-white/5">
                  <span>Banco: R$ {formatBRL(fc.bank)}</span>
                  <span className={fc.committed > 0 ? 'text-amber-300' : ''}>
                    -{formatBRL(fc.committed)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* BARRA DE ABAS + FILTROS */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white/5 p-3 rounded-[2rem] border border-white/10">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('fiado')}
            className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
              subTab === 'fiado'
                ? 'bg-amber-500 text-slate-950 shadow-lg'
                : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Layers size={15} /> Fiado em Aberto ({summary.fiadoCount})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('aguardando')}
            className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
              subTab === 'aguardando'
                ? 'bg-blue-600 text-white shadow-lg'
                : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Clock size={15} /> Aguardando Pagamento ({summary.awaitingCount})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('pagos')}
            className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 ${
              subTab === 'pagos'
                ? 'bg-emerald-600 text-white shadow-lg'
                : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <CheckCircle2 size={15} /> Pagos ({paidBatches.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Buscar fornecedor, item, cupom, NF..."
              className="w-full pl-9 pr-4 py-2.5 bg-slate-950/60 border border-white/10 rounded-xl text-xs font-bold text-white placeholder-white/30 outline-none focus:border-amber-400/50"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2">
            <Filter size={13} className="text-white/40" />
            <select
              value={fundFilter}
              onChange={e => setFundFilter(e.target.value as 'ALL' | FundKey)}
              className="bg-transparent text-xs font-black uppercase text-white outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900">Todas Fontes</option>
              <option value="ru" className="bg-slate-900">Recurso Único (RU)</option>
              <option value="merenda" className="bg-slate-900">Alimentação Escolar</option>
              <option value="pdde_basico" className="bg-slate-900">PDDE Básico</option>
              <option value="pdde_qualidade" className="bg-slate-900">PDDE Qualidade</option>
            </select>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* ABA 1: FIADO EM ABERTO AGRUPADO POR FORNECEDOR                      */}
      {/* =================================================================== */}
      {subTab === 'fiado' && (
        <div className="space-y-5">
          {openFiadoGroups.length === 0 ? (
            <div className="bg-white/5 border border-white/10 rounded-[2.5rem] p-14 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
                <ReceiptText size={32} />
              </div>
              <h3 className="text-lg font-black text-white uppercase">Nenhuma compra fiado em aberto</h3>
              <p className="text-xs text-white/50 max-w-md mx-auto">
                Registre compras fiado/notinhas de balcão aqui conforme forem sendo retiradas. Elas ficam agrupadas por fornecedor até fechar a Nota Fiscal.
              </p>
              <button
                type="button"
                onClick={() => openNewFiadoModal()}
                className="px-6 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl text-xs font-black uppercase tracking-wider inline-flex items-center gap-2 transition-all"
              >
                <Plus size={15} /> Registrar Primeira Compra Fiado
              </button>
            </div>
          ) : (
            openFiadoGroups.map(group => {
              const selectedInGroup = group.items.filter(it => selectedIds.has(it.id));
              const selectedSum = selectedInGroup.reduce((s, it) => s + (Number(it.value) || 0), 0);
              const allChecked = group.items.every(it => selectedIds.has(it.id));

              // Detecção de mistura de Custeio/Capital ou Fontes nos selecionados
              const selGroups = new Set(selectedInGroup.map(i => i.tx_group));
              const selFunds = new Set(selectedInGroup.map(i => i.fund_key));
              const selSources = new Set(selectedInGroup.filter(i => i.fund_key === 'merenda' && i.funding_source).map(i => i.funding_source));
              const hasMixedNature = selGroups.size > 1;
              const hasMixedFund = selFunds.size > 1 || selSources.size > 1;

              return (
                <div
                  key={group.supplierName}
                  className="bg-white/5 border border-white/10 rounded-[2.2rem] overflow-hidden shadow-xl backdrop-blur-md"
                >
                  {/* HEADER DO FORNECEDOR */}
                  <div className="p-5 md:p-6 bg-white/[0.03] border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => toggleSelectAllForSupplier(group.items)}
                        className="p-2.5 rounded-xl bg-white/5 hover:bg-amber-500/20 text-amber-300 border border-white/10 transition-all"
                        title={allChecked ? 'Desmarcar todos' : 'Selecionar todos deste fornecedor'}
                      >
                        {allChecked ? <CheckSquare size={20} /> : <Square size={20} />}
                      </button>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Building2 size={16} className="text-amber-400" />
                          <h3 className="text-base md:text-lg font-black text-white uppercase tracking-tight">
                            {group.supplierName}
                          </h3>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            {group.items.length} compra(s)
                          </span>
                        </div>
                        <p className="text-[10px] text-white/40 font-bold uppercase mt-1">
                          Compra mais antiga: {formatBRDate(group.oldestDate)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-right mr-2">
                        <p className="text-[9px] font-black text-white/40 uppercase tracking-widest">Total em Aberto</p>
                        <p className="text-2xl font-black text-amber-300 tracking-tight">R$ {formatBRL(group.total)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openNewFiadoModal(group.supplierName)}
                        className="px-3.5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                        title="Adicionar nova compra fiado para este fornecedor"
                      >
                        <Plus size={14} /> + Fiado
                      </button>
                      <button
                        type="button"
                        onClick={() => copyWhatsAppSummary(group.supplierName, selectedInGroup.length > 0 ? selectedInGroup : group.items)}
                        className="px-3.5 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                        title="Copiar resumo pronto para mandar no WhatsApp do fornecedor"
                      >
                        <Copy size={14} /> WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => printRomaneio(group.supplierName, selectedInGroup.length > 0 ? selectedInGroup : group.items)}
                        className="px-3.5 py-2.5 bg-white/10 hover:bg-white/15 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all"
                        title="Imprimir romaneio de conferência"
                      >
                        <Printer size={14} /> Romaneio
                      </button>
                      <button
                        type="button"
                        onClick={() => openConsolidateModal(group.supplierName, selectedInGroup.length > 0 ? selectedInGroup : group.items)}
                        className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shadow-lg flex items-center gap-1.5 transition-all"
                      >
                        <FileText size={14} />
                        {selectedInGroup.length > 0
                          ? `Fechar NF (${selectedInGroup.length})`
                          : 'Fechar Todas p/ NF'}
                      </button>
                    </div>
                  </div>

                  {/* BARRA DE SELEÇÃO + AVISO ANTI-MISTURA */}
                  {selectedInGroup.length > 0 && (
                    <div className={`px-6 py-3 border-b flex flex-wrap items-center justify-between gap-3 ${
                      hasMixedNature || hasMixedFund
                        ? 'bg-rose-500/15 border-rose-500/30'
                        : 'bg-blue-500/10 border-blue-500/20'
                    }`}>
                      <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                        <span className="text-white font-black uppercase">
                          ✓ {selectedInGroup.length} selecionada(s) = <span className="text-amber-300">R$ {formatBRL(selectedSum)}</span>
                        </span>
                        {hasMixedNature && (
                          <span className="px-2.5 py-1 rounded-lg bg-rose-500/25 text-rose-200 text-[10px] font-black uppercase flex items-center gap-1">
                            <AlertTriangle size={12} /> Custeio e Capital misturados! Separe em NFs distintas.
                          </span>
                        )}
                        {hasMixedFund && (
                          <span className="px-2.5 py-1 rounded-lg bg-amber-500/25 text-amber-200 text-[10px] font-black uppercase flex items-center gap-1">
                            <AlertCircle size={12} /> Fontes/Origens diferentes selecionadas.
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openConsolidateModal(group.supplierName, selectedInGroup)}
                        className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5"
                      >
                        Consolidar Selecionadas <ArrowRight size={12} />
                      </button>
                    </div>
                  )}

                  {/* LISTA DE COMPRAS FIADO DO FORNECEDOR */}
                  <div className="divide-y divide-white/5">
                    {group.items.map(it => {
                      const isChecked = selectedIds.has(it.id);
                      return (
                        <div
                          key={it.id}
                          className={`px-5 md:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isChecked ? 'bg-blue-500/10' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-start gap-3.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleItemSelection(it.id)}
                              className={`mt-0.5 transition-colors ${isChecked ? 'text-blue-400' : 'text-white/30 hover:text-white/70'}`}
                            >
                              {isChecked ? <CheckSquare size={18} /> : <Square size={18} />}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-black text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
                                  {formatBRDate(it.purchase_date)}
                                </span>
                                {it.receipt_code && (
                                  <span className="text-[10px] font-black text-white/60 bg-white/5 px-2 py-0.5 rounded-lg border border-white/10 uppercase">
                                    Cupom {it.receipt_code}
                                  </span>
                                )}
                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-lg bg-blue-500/15 text-blue-300 border border-blue-500/20">
                                  {FUND_LABELS[it.fund_key]}{it.funding_source ? ` • ${it.funding_source}` : ''}
                                </span>
                                <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-lg border ${
                                  it.tx_group === 'CAPITAL'
                                    ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                                    : 'bg-white/5 text-white/60 border-white/10'
                                }`}>
                                  {it.tx_group}
                                </span>
                              </div>
                              <p className="text-sm font-bold text-white mt-1.5 break-words">{it.description}</p>
                              <div className="flex flex-wrap items-center gap-3 mt-1 text-[10px] font-bold text-white/45">
                                {it.category && <span>Classe/Cat.: {it.category}</span>}
                                {it.requester && (
                                  <span className="flex items-center gap-1 text-emerald-300/80">
                                    <UserCheck size={11} /> Retirado por: {it.requester}
                                  </span>
                                )}
                                {it.notes && <span className="italic">Obs.: {it.notes}</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-3 shrink-0">
                            <span className="text-base font-black text-white">R$ {formatBRL(it.value)}</span>
                            {it.receipt_url && (
                              <a
                                href={it.receipt_url}
                                target="_blank"
                                rel="noreferrer"
                                className="p-2 rounded-xl bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/20"
                                title="Ver foto do cupom/notinha"
                              >
                                <ExternalLink size={14} />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditFiadoModal(it)}
                              className="p-2 rounded-xl bg-white/5 text-white/60 hover:text-white hover:bg-white/15"
                              title="Editar compra fiado"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFiado(it)}
                              className="p-2 rounded-xl bg-white/5 text-white/40 hover:text-rose-400 hover:bg-rose-500/15"
                              title="Excluir"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* ABA 2: AGUARDANDO PAGAMENTO (NFS CONSOLIDADAS E AVULSAS)            */}
      {/* =================================================================== */}
      {subTab === 'aguardando' && (
        <div className="space-y-4">
          {awaitingBatches.length === 0 ? (
            <div className="bg-white/5 border border-white/10 rounded-[2.5rem] p-14 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center border border-blue-500/20">
                <Clock size={32} />
              </div>
              <h3 className="text-lg font-black text-white uppercase">Nenhuma NF aguardando pagamento</h3>
              <p className="text-xs text-white/50 max-w-md mx-auto">
                Feche um lote de compras fiado na aba anterior ou cadastre uma NF/boleto avulso para controlar vencimentos e dar baixa no Livro Caixa.
              </p>
            </div>
          ) : (
            awaitingBatches.map(batch => {
              const due = getDueStatus(batch.due_date);
              const linkedItems = itemsByBatchId.get(batch.id) || [];
              const isExpanded = expandedBatchIds.has(batch.id);
              const diff = Number(batch.invoice_value) - Number(batch.items_total);

              return (
                <div
                  key={batch.id}
                  className={`bg-white/5 border rounded-[2.2rem] overflow-hidden shadow-xl backdrop-blur-md ${
                    due.isOverdue ? 'border-rose-500/40' : 'border-white/10'
                  }`}
                >
                  <div className="p-5 md:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border ${due.cls}`}>
                          {due.label}
                        </span>
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-blue-500/15 text-blue-300 border border-blue-500/25">
                          {FUND_LABELS[batch.fund_key]}{batch.funding_source ? ` • ${batch.funding_source}` : ''}
                        </span>
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-white/5 text-white/60 border border-white/10">
                          {batch.tx_group}
                        </span>
                        {batch.invoice_number && (
                          <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                            NF {batch.invoice_number}
                          </span>
                        )}
                      </div>

                      <h3 className="text-lg font-black text-white uppercase tracking-tight">{batch.supplier_name}</h3>

                      <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-white/50">
                        {batch.invoice_date && <span>Emissão NF: {formatBRDate(batch.invoice_date)}</span>}
                        {batch.category && <span>Cat.: {batch.category}</span>}
                        {linkedItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedBatchIds(prev => {
                              const n = new Set(prev);
                              if (n.has(batch.id)) n.delete(batch.id); else n.add(batch.id);
                              return n;
                            })}
                            className="text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 font-black uppercase text-[10px]"
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            Ver {linkedItems.length} cupom(ns) deste lote (Soma: R$ {formatBRL(batch.items_total)})
                          </button>
                        )}
                      </div>

                      {linkedItems.length > 0 && Math.abs(diff) >= 0.01 && (
                        <p className={`text-[11px] font-bold ${diff < 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                          Ajuste na NF: {diff < 0 ? `Desconto de R$ ${formatBRL(Math.abs(diff))}` : `Acréscimo de R$ ${formatBRL(diff)}`}
                          {batch.adjustment_note ? ` — ${batch.adjustment_note}` : ''}
                        </p>
                      )}
                      {batch.notes && <p className="text-xs text-white/50 italic">Obs.: {batch.notes}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right mr-2">
                        <p className="text-[9px] font-black text-white/40 uppercase tracking-widest">Valor da NF</p>
                        <p className="text-2xl font-black text-white">R$ {formatBRL(batch.invoice_value)}</p>
                      </div>

                      {batch.invoice_url && (
                        <a
                          href={batch.invoice_url}
                          target="_blank"
                          rel="noreferrer"
                          className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                          title="Abrir anexo da NF/Boleto"
                        >
                          <ExternalLink size={15} />
                        </a>
                      )}
                      {linkedItems.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyWhatsAppSummary(batch.supplier_name, linkedItems, batch)}
                            className="p-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25"
                            title="Copiar resumo p/ WhatsApp"
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => printRomaneio(batch.supplier_name, linkedItems, batch)}
                            className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                            title="Imprimir romaneio"
                          >
                            <Printer size={15} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditBatchModal(batch)}
                        className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white/80"
                        title="Editar NF / Vencimento"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUndoBatch(batch)}
                        className="p-2.5 rounded-xl bg-white/5 hover:bg-rose-500/20 text-white/50 hover:text-rose-300"
                        title={linkedItems.length > 0 ? 'Desfazer lote e devolver compras ao fiado' : 'Excluir conta'}
                      >
                        {linkedItems.length > 0 ? <Undo2 size={15} /> : <Trash2 size={15} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openPayModal(batch)}
                        className="px-5 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-xl shadow-emerald-600/25 flex items-center gap-2 transition-all active:scale-95"
                      >
                        <CheckCircle2 size={16} /> Dar Baixa / Pagar
                      </button>
                    </div>
                  </div>

                  {isExpanded && linkedItems.length > 0 && (
                    <div className="bg-slate-950/50 border-t border-white/10 px-6 py-4 space-y-2">
                      <p className="text-[10px] font-black text-amber-300 uppercase tracking-widest mb-2">
                        Compras fiado consolidadas nesta NF:
                      </p>
                      {linkedItems.map(it => (
                        <div key={it.id} className="flex flex-wrap justify-between items-center text-xs py-1.5 border-b border-white/5 last:border-0 gap-2">
                          <div className="flex items-center gap-2 text-white/80">
                            <span className="text-amber-300 font-bold">{formatBRDate(it.purchase_date)}</span>
                            {it.receipt_code && <span className="text-white/40">[Cupom {it.receipt_code}]</span>}
                            <span className="font-semibold">{it.description}</span>
                            {it.requester && <span className="text-[10px] text-white/40">({it.requester})</span>}
                          </div>
                          <span className="font-black text-white">R$ {formatBRL(it.value)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* ABA 3: HISTÓRICO DE PAGOS (RASTREABILIDADE COMPLETA)                */}
      {/* =================================================================== */}
      {subTab === 'pagos' && (
        <div className="space-y-4">
          {paidBatches.length === 0 ? (
            <div className="bg-white/5 border border-white/10 rounded-[2.5rem] p-14 text-center space-y-3">
              <CheckCircle2 size={36} className="mx-auto text-emerald-400/50" />
              <h3 className="text-lg font-black text-white uppercase">Nenhum pagamento baixado ainda</h3>
              <p className="text-xs text-white/50">Quando você der baixa em uma conta, ela fica arquivada aqui vinculada ao lançamento do Livro Caixa.</p>
            </div>
          ) : (
            paidBatches.map(batch => {
              const linkedItems = itemsByBatchId.get(batch.id) || [];
              const isExpanded = expandedBatchIds.has(batch.id);
              return (
                <div key={batch.id} className="bg-white/5 border border-emerald-500/20 rounded-[2rem] overflow-hidden backdrop-blur-md">
                  <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          ✓ Pago em {formatBRDate(batch.paid_at)}{batch.paid_time ? ` às ${batch.paid_time.slice(0, 5)}` : ''}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-white/5 text-white/60 border border-white/10">
                          {FUND_LABELS[batch.fund_key]}{batch.funding_source ? ` • ${batch.funding_source}` : ''}
                        </span>
                        {batch.invoice_number && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-blue-500/15 text-blue-300">
                            NF {batch.invoice_number}
                          </span>
                        )}
                      </div>
                      <h4 className="text-base font-black text-white uppercase">{batch.supplier_name}</h4>
                      {linkedItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedBatchIds(prev => {
                            const n = new Set(prev);
                            if (n.has(batch.id)) n.delete(batch.id); else n.add(batch.id);
                            return n;
                          })}
                          className="text-amber-300 text-[10px] font-black uppercase inline-flex items-center gap-1"
                        >
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          {linkedItems.length} compra(s) fiado vinculadas
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xl font-black text-emerald-300">R$ {formatBRL(batch.invoice_value)}</span>
                      {linkedItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => printRomaneio(batch.supplier_name, linkedItems, batch)}
                          className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                          title="Imprimir romaneio para prestação de contas"
                        >
                          <Printer size={15} />
                        </button>
                      )}
                      {batch.invoice_url && (
                        <a href={batch.invoice_url} target="_blank" rel="noreferrer" className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white">
                          <ExternalLink size={15} />
                        </a>
                      )}
                    </div>
                  </div>
                  {isExpanded && linkedItems.length > 0 && (
                    <div className="bg-slate-950/50 border-t border-white/10 px-6 py-4 space-y-1.5">
                      {linkedItems.map(it => (
                        <div key={it.id} className="flex justify-between text-xs py-1 border-b border-white/5 last:border-0">
                          <span className="text-white/75">
                            <b className="text-emerald-300">{formatBRDate(it.purchase_date)}</b>
                            {it.receipt_code ? ` [Cupom ${it.receipt_code}]` : ''} • {it.description}
                            {it.requester ? ` (${it.requester})` : ''}
                          </span>
                          <span className="font-black text-white">R$ {formatBRL(it.value)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL A: NOVA / EDITAR COMPRA FIADO                                 */}
      {/* =================================================================== */}
      {isFiadoModalOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-white text-gray-900 rounded-[2.5rem] w-full max-w-2xl max-h-[94vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="px-8 pt-7 pb-5 border-b border-gray-100 flex items-center justify-between bg-amber-50/60">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight text-gray-900">
                  {editingItem ? 'Editar Compra Fiado' : 'Nova Compra Fiado'}
                </h3>
                <p className="text-[11px] font-bold text-amber-700 uppercase">
                  Fica acumulada no fornecedor sem alterar o saldo do banco
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFiadoModalOpen(false)}
                className="p-2.5 rounded-xl bg-white hover:bg-rose-50 text-gray-400 hover:text-rose-500 border border-gray-200"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveFiado} className="flex-1 overflow-y-auto p-8 space-y-5 custom-scrollbar">
              {/* LEITOR IA DE CUPOM / NOTINHA */}
              <div className="p-4 rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/50 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-white text-amber-600 flex items-center justify-center shadow-sm shrink-0">
                    {isScanningFiado ? <Loader2 size={22} className="animate-spin" /> : <ScanLine size={22} />}
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase text-gray-900 flex items-center gap-1.5">
                      <Sparkles size={13} className="text-amber-500" />
                      {isScanningFiado ? 'Lendo cupom com IA...' : 'Foto do Cupom / Notinha (Leitura IA)'}
                    </p>
                    <p className="text-[10px] font-bold text-gray-500">
                      {fiadoFile ? `Anexado: ${fiadoFile.name}` : 'Preenche fornecedor, data, valor e itens automaticamente + salva a foto'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isScanningFiado}
                  onClick={() => fiadoFileRef.current?.click()}
                  className="px-4 py-2 bg-gray-900 hover:bg-amber-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0 transition-all"
                >
                  Selecionar Foto/PDF
                </button>
                <input ref={fiadoFileRef} type="file" accept="image/*,application/pdf" onChange={handleScanFiadoReceipt} className="hidden" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Fornecedor / Estabelecimento *</label>
                  <input
                    type="text"
                    required
                    list="payable-suppliers-list"
                    value={fiadoForm.supplier_name}
                    onChange={e => setFiadoForm({ ...fiadoForm, supplier_name: e.target.value })}
                    placeholder="Ex: FERRAGEM CENTRAL / MERCADO BOM JESUS..."
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold uppercase focus:bg-white focus:border-amber-400 outline-none"
                  />
                  <datalist id="payable-suppliers-list">
                    {allSupplierOptions.map(s => <option key={s} value={s} />)}
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Valor (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={fiadoForm.value}
                    onChange={e => setFiadoForm({ ...fiadoForm, value: e.target.value })}
                    placeholder="0,00"
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-lg font-black focus:bg-white focus:border-amber-400 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Data da Compra *</label>
                  <input
                    type="date"
                    required
                    value={fiadoForm.purchase_date}
                    onChange={e => setFiadoForm({ ...fiadoForm, purchase_date: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold focus:bg-white focus:border-amber-400 outline-none"
                  />
                </div>

                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Descrição dos Itens Comprados *</label>
                  <input
                    type="text"
                    required
                    value={fiadoForm.description}
                    onChange={e => setFiadoForm({ ...fiadoForm, description: e.target.value })}
                    placeholder="Ex: 2 sacos de cimento, 1 torneira de metal, fita veda rosca..."
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold focus:bg-white focus:border-amber-400 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Nº Cupom / Notinha / Req.</label>
                  <input
                    type="text"
                    value={fiadoForm.receipt_code}
                    onChange={e => setFiadoForm({ ...fiadoForm, receipt_code: e.target.value })}
                    placeholder="Ex: 004512"
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold uppercase focus:bg-white focus:border-amber-400 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Retirado por / Setor</label>
                  <input
                    type="text"
                    list="requesters-list"
                    value={fiadoForm.requester}
                    onChange={e => setFiadoForm({ ...fiadoForm, requester: e.target.value })}
                    placeholder="Ex: Manutenção, Cozinha, Direção..."
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold focus:bg-white focus:border-amber-400 outline-none"
                  />
                  <datalist id="requesters-list">
                    {REQUESTER_SUGGESTIONS.map(r => <option key={r} value={r} />)}
                    <option value={user.name} />
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Fonte Prevista *</label>
                  <select
                    value={fiadoForm.fund_key}
                    onChange={e => {
                      const fk = e.target.value as FundKey;
                      const cats = getCategoriesForFund(fk, fiadoForm.tx_group);
                      setFiadoForm({ ...fiadoForm, fund_key: fk, funding_source: '', category: cats[0] || '' });
                    }}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold focus:bg-white focus:border-amber-400 outline-none"
                  >
                    <option value="ru">Recurso Único (RU)</option>
                    <option value="merenda">Alimentação Escolar</option>
                    <option value="pdde_basico">PDDE Básico</option>
                    <option value="pdde_qualidade">PDDE Qualidade</option>
                  </select>
                </div>

                {fiadoForm.fund_key === 'merenda' ? (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Origem (Merenda)</label>
                    <div className="flex bg-gray-100 p-1 rounded-2xl">
                      <button type="button" onClick={() => setFiadoForm({ ...fiadoForm, funding_source: 'FEDERAL' })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${fiadoForm.funding_source === 'FEDERAL' ? 'bg-emerald-600 text-white' : 'text-gray-500'}`}>Federal</button>
                      <button type="button" onClick={() => setFiadoForm({ ...fiadoForm, funding_source: 'ESTADUAL' })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${fiadoForm.funding_source === 'ESTADUAL' ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>Estadual</button>
                      <button type="button" onClick={() => setFiadoForm({ ...fiadoForm, funding_source: '' })} className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase ${fiadoForm.funding_source === '' ? 'bg-gray-800 text-white' : 'text-gray-400'}`}>Depois</button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Natureza *</label>
                    <div className="flex bg-gray-100 p-1 rounded-2xl">
                      <button type="button" onClick={() => {
                        const cats = getCategoriesForFund(fiadoForm.fund_key, 'CUSTEIO');
                        setFiadoForm({ ...fiadoForm, tx_group: 'CUSTEIO', category: cats[0] || '' });
                      }} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${fiadoForm.tx_group === 'CUSTEIO' ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>Custeio</button>
                      <button type="button" onClick={() => {
                        const cats = getCategoriesForFund(fiadoForm.fund_key, 'CAPITAL');
                        setFiadoForm({ ...fiadoForm, tx_group: 'CAPITAL', category: cats[0] || '' });
                      }} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${fiadoForm.tx_group === 'CAPITAL' ? 'bg-purple-600 text-white' : 'text-gray-500'}`}>Capital</button>
                    </div>
                  </div>
                )}

                {fiadoForm.fund_key === 'pdde_qualidade' && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Ação Integrada (PDDE Qualidade)</label>
                    <select
                      value={fiadoForm.integrated_action}
                      onChange={e => setFiadoForm({ ...fiadoForm, integrated_action: e.target.value })}
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none"
                    >
                      <option value="">Selecione...</option>
                      {PDDE_QUALIDADE_ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                )}

                {fiadoForm.fund_key !== 'merenda' && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">
                      {fiadoForm.fund_key === 'ru' ? 'Classe PAF 2026 (SYDLE)' : 'Categoria Contábil'}
                    </label>
                    <select
                      value={fiadoForm.category}
                      onChange={e => setFiadoForm({ ...fiadoForm, category: e.target.value })}
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold uppercase outline-none"
                    >
                      {getCategoriesForFund(fiadoForm.fund_key, fiadoForm.tx_group).map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* SENTINELA EM TEMPO REAL: SALDO LIVRE + TETO PAF */}
              <div className={`p-4 rounded-2xl border space-y-2 ${
                fiadoSentinel.projectedFree < 0
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}>
                <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
                  <span className="flex items-center gap-1.5"><Wallet size={13} /> Sentinela — {fiadoSentinel.label}</span>
                  <span>Banco: R$ {formatBRL(fiadoSentinel.bankBal)}</span>
                </div>
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Já comprometido: R$ {formatBRL(fiadoSentinel.committed)}</span>
                  <span className={fiadoSentinel.projectedFree < 0 ? 'text-rose-600 font-black' : 'text-emerald-700 font-black'}>
                    Saldo Livre após compra: R$ {formatBRL(fiadoSentinel.projectedFree)}
                  </span>
                </div>
                {fiadoSentinel.pafInfo && (
                  <div className={`pt-2 mt-2 border-t text-[11px] font-bold flex flex-wrap justify-between gap-2 ${
                    fiadoSentinel.pafInfo.after < 0 ? 'border-rose-200 text-rose-700' : 'border-emerald-200 text-blue-900'
                  }`}>
                    <span className="flex items-center gap-1"><Target size={12} /> Teto PAF: R$ {formatBRL(fiadoSentinel.pafInfo.budget)}</span>
                    <span>Restante na Classe: <b>R$ {formatBRL(fiadoSentinel.pafInfo.after)}</b></span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={isSaving}
                className="w-full py-4 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white rounded-2xl text-xs font-black uppercase tracking-[0.2em] shadow-xl flex items-center justify-center gap-2 transition-all"
              >
                {isSaving ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                {editingItem ? 'Salvar Alterações' : 'Salvar Compra Fiado'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL B/C: CONSOLIDAR LOTE PARA NF OU CADASTRAR NF AVULSA           */}
      {/* =================================================================== */}
      {isBatchModalOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-white text-gray-900 rounded-[2.5rem] w-full max-w-2xl max-h-[94vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="px-8 pt-7 pb-5 border-b border-gray-100 flex items-center justify-between bg-blue-50/70">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight text-gray-900">
                  {editingBatch
                    ? 'Editar Nota Fiscal a Pagar'
                    : batchSelectedItems.length > 0
                    ? `Fechar Lote para NF (${batchSelectedItems.length} compras)`
                    : 'Nova NF / Boleto a Pagar'}
                </h3>
                <p className="text-[11px] font-bold text-blue-700 uppercase">
                  Aguarda pagamento até dar baixa e ir para o Livro Caixa
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="p-2.5 rounded-xl bg-white hover:bg-rose-50 text-gray-400 hover:text-rose-500 border border-gray-200"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={e => handleSaveBatch(e, false)} className="flex-1 overflow-y-auto p-8 space-y-5 custom-scrollbar">
              {/* SCANNER IA DA NF */}
              <div className="p-4 rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50/40 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-white text-blue-600 flex items-center justify-center shadow-sm shrink-0">
                    {isScanningBatch ? <Loader2 size={22} className="animate-spin" /> : <ScanLine size={22} />}
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase text-gray-900">
                      {isScanningBatch ? 'Lendo Nota Fiscal com IA...' : 'Anexar PDF/Foto da NF ou Boleto (IA)'}
                    </p>
                    <p className="text-[10px] font-bold text-gray-500">
                      {batchFile ? `Anexado: ${batchFile.name}` : 'Preenche Nº da NF, emissão, vencimento e valor automaticamente'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isScanningBatch}
                  onClick={() => batchFileRef.current?.click()}
                  className="px-4 py-2 bg-gray-900 hover:bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shrink-0"
                >
                  Selecionar NF
                </button>
                <input ref={batchFileRef} type="file" accept="image/*,application/pdf" onChange={handleScanBatchInvoice} className="hidden" />
              </div>

              {/* RESUMO DO LOTE E CONFERÊNCIA DE DIFERENÇA */}
              {batchSelectedItems.length > 0 && (() => {
                const itemsSum = batchSelectedItems.reduce((s, it) => s + (Number(it.value) || 0), 0);
                const nfVal = parseFloat(batchForm.invoice_value) || 0;
                const diff = nfVal - itemsSum;
                return (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
                    <div className="flex justify-between text-xs font-black text-amber-900 uppercase">
                      <span>Soma dos {batchSelectedItems.length} cupons selecionados</span>
                      <span>R$ {formatBRL(itemsSum)}</span>
                    </div>
                    {Math.abs(diff) >= 0.01 && (
                      <div className={`text-xs font-bold flex justify-between pt-2 border-t border-amber-200 ${diff < 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        <span>Diferença na NF ({diff < 0 ? 'Desconto' : 'Acréscimo'}):</span>
                        <span>{diff > 0 ? '+' : ''}R$ {formatBRL(diff)}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Fornecedor *</label>
                  <input
                    type="text"
                    required
                    list="payable-suppliers-list"
                    value={batchForm.supplier_name}
                    onChange={e => setBatchForm({ ...batchForm, supplier_name: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold uppercase outline-none focus:bg-white focus:border-blue-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Valor Real da NF (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={batchForm.invoice_value}
                    onChange={e => setBatchForm({ ...batchForm, invoice_value: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-lg font-black outline-none focus:bg-white focus:border-blue-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Número da NF / Boleto</label>
                  <input
                    type="text"
                    value={batchForm.invoice_number}
                    onChange={e => setBatchForm({ ...batchForm, invoice_number: e.target.value })}
                    placeholder="Ex: 17863 (pode preencher depois)"
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold uppercase outline-none focus:bg-white focus:border-blue-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Data Emissão NF</label>
                  <input
                    type="date"
                    value={batchForm.invoice_date}
                    onChange={e => setBatchForm({ ...batchForm, invoice_date: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none focus:bg-white focus:border-blue-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Data de Vencimento</label>
                  <input
                    type="date"
                    value={batchForm.due_date}
                    onChange={e => setBatchForm({ ...batchForm, due_date: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none focus:bg-white focus:border-blue-400"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Fonte de Recurso *</label>
                  <select
                    value={batchForm.fund_key}
                    onChange={e => {
                      const fk = e.target.value as FundKey;
                      setBatchForm({ ...batchForm, fund_key: fk, funding_source: '', category: getCategoriesForFund(fk, batchForm.tx_group)[0] || '' });
                    }}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none"
                  >
                    <option value="ru">Recurso Único (RU)</option>
                    <option value="merenda">Alimentação Escolar</option>
                    <option value="pdde_basico">PDDE Básico</option>
                    <option value="pdde_qualidade">PDDE Qualidade</option>
                  </select>
                </div>

                {batchForm.fund_key === 'merenda' ? (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Origem (Merenda)</label>
                    <div className="flex bg-gray-100 p-1 rounded-2xl">
                      <button type="button" onClick={() => setBatchForm({ ...batchForm, funding_source: 'FEDERAL' })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${batchForm.funding_source === 'FEDERAL' ? 'bg-emerald-600 text-white' : 'text-gray-500'}`}>Federal</button>
                      <button type="button" onClick={() => setBatchForm({ ...batchForm, funding_source: 'ESTADUAL' })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${batchForm.funding_source === 'ESTADUAL' ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>Estadual</button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Natureza *</label>
                    <div className="flex bg-gray-100 p-1 rounded-2xl">
                      <button type="button" onClick={() => setBatchForm({ ...batchForm, tx_group: 'CUSTEIO', category: getCategoriesForFund(batchForm.fund_key, 'CUSTEIO')[0] || '' })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${batchForm.tx_group === 'CUSTEIO' ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>Custeio</button>
                      <button type="button" onClick={() => setBatchForm({ ...batchForm, tx_group: 'CAPITAL', category: getCategoriesForFund(batchForm.fund_key, 'CAPITAL')[0] || '' })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${batchForm.tx_group === 'CAPITAL' ? 'bg-purple-600 text-white' : 'text-gray-500'}`}>Capital</button>
                    </div>
                  </div>
                )}

                {batchForm.fund_key !== 'merenda' && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Categoria / Classe PAF</label>
                    <select
                      value={batchForm.category}
                      onChange={e => setBatchForm({ ...batchForm, category: e.target.value })}
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold uppercase outline-none"
                    >
                      {getCategoriesForFund(batchForm.fund_key, batchForm.tx_group).map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                )}

                {batchSelectedItems.length > 0 && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Observação de Ajuste / Desconto (opcional)</label>
                    <input
                      type="text"
                      value={batchForm.adjustment_note}
                      onChange={e => setBatchForm({ ...batchForm, adjustment_note: e.target.value })}
                      placeholder="Ex: Fornecedor concedeu R$ 5,30 de desconto no fechamento"
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none"
                    />
                  </div>
                )}

                <div className="space-y-1.5 md:col-span-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Observações Gerais</label>
                  <input
                    type="text"
                    value={batchForm.notes}
                    onChange={e => setBatchForm({ ...batchForm, notes: e.target.value })}
                    placeholder="Detalhes adicionais..."
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-xs font-bold outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="py-4 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-2"
                >
                  {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Clock size={16} />}
                  {editingBatch ? 'Salvar Alterações' : 'Salvar (Aguard. Pagamento)'}
                </button>
                {!editingBatch && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={(e) => handleSaveBatch(e as any, true)}
                    className="py-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 size={16} /> Fechar e Dar Baixa Agora
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL D: DAR BAIXA / PAGAR (LANÇA AUTOMATICAMENTE NO LIVRO CAIXA)   */}
      {/* =================================================================== */}
      {payingBatch && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-white text-gray-900 rounded-[2.5rem] w-full max-w-xl max-h-[94vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="px-8 pt-7 pb-5 border-b border-gray-100 flex items-center justify-between bg-emerald-50">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight text-emerald-950">Dar Baixa & Lançar no Livro Caixa</h3>
                <p className="text-[11px] font-bold text-emerald-700 uppercase">
                  Cria automaticamente 1 lançamento consolidado no extrato do Portal
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingBatch(null)}
                className="p-2.5 rounded-xl bg-white text-gray-400 hover:text-rose-500 border border-gray-200"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmPayment} className="flex-1 overflow-y-auto p-8 space-y-5 custom-scrollbar">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Descrição / Fornecedor no Livro Caixa *</label>
                <input
                  type="text"
                  required
                  value={payForm.description}
                  onChange={e => setPayForm({ ...payForm, description: e.target.value })}
                  className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold uppercase outline-none focus:bg-white focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Valor Exato Pago (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={payForm.invoice_value}
                    onChange={e => setPayForm({ ...payForm, invoice_value: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-lg font-black outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Nº da Nota Fiscal</label>
                  <input
                    type="text"
                    value={payForm.invoice_number}
                    onChange={e => setPayForm({ ...payForm, invoice_number: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold uppercase outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Data do Pagamento (Pix) *</label>
                  <input
                    type="date"
                    required
                    value={payForm.paid_at}
                    onChange={e => setPayForm({ ...payForm, paid_at: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Hora do Pagamento (Extrato) *</label>
                  <input
                    type="time"
                    step="1"
                    required
                    value={payForm.paid_time}
                    onChange={e => setPayForm({ ...payForm, paid_time: e.target.value })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Conta / Recurso *</label>
                  <select
                    value={payForm.fund_key}
                    onChange={e => setPayForm({ ...payForm, fund_key: e.target.value as FundKey, funding_source: '' })}
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl text-sm font-bold outline-none"
                  >
                    <option value="ru">Recurso Único (RU)</option>
                    <option value="merenda">Alimentação Escolar</option>
                    <option value="pdde_basico">PDDE Básico</option>
                    <option value="pdde_qualidade">PDDE Qualidade</option>
                  </select>
                </div>

                {payForm.fund_key === 'merenda' && (
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-2">Origem do Recurso *</label>
                    <div className={`flex bg-gray-100 p-1 rounded-2xl ${!payForm.funding_source ? 'ring-2 ring-amber-400 bg-amber-50' : ''}`}>
                      <button type="button" onClick={() => setPayForm({ ...payForm, funding_source: 'FEDERAL' })} className={`flex-1 py-2.5 rounded-xl text-[10px] font-black uppercase ${payForm.funding_source === 'FEDERAL' ? 'bg-emerald-600 text-white' : 'text-gray-500'}`}>Federal</button>
                      <button type="button" onClick={() => setPayForm({ ...payForm, funding_source: 'ESTADUAL' })} className={`flex-1 py-2.5 rounded-xl text-[10px] font-black uppercase ${payForm.funding_source === 'ESTADUAL' ? 'bg-blue-600 text-white' : 'text-gray-500'}`}>Estadual</button>
                    </div>
                    {!payForm.funding_source && (
                      <p className="text-[9px] font-bold text-amber-600 uppercase ml-2">Selecione Federal ou Estadual</p>
                    )}
                  </div>
                )}
              </div>

              {payForm.fund_key === 'merenda' && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-emerald-900 flex items-center gap-2">
                      <Sprout size={15} /> Agricultura Familiar
                    </span>
                    <button
                      type="button"
                      onClick={() => setPayForm({ ...payForm, is_family_agriculture: !payForm.is_family_agriculture })}
                      className={`w-12 h-6 rounded-full relative transition-all ${payForm.is_family_agriculture ? 'bg-emerald-600' : 'bg-gray-300'}`}
                    >
                      <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full transition-all ${payForm.is_family_agriculture ? 'left-6' : 'left-0.5'}`} />
                    </button>
                  </div>
                  {payForm.is_family_agriculture && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setPayForm({ ...payForm, is_individual_producer: false })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${!payForm.is_individual_producer ? 'bg-emerald-200 text-emerald-900' : 'bg-white text-gray-500'}`}>Cooperativa</button>
                      <button type="button" onClick={() => setPayForm({ ...payForm, is_individual_producer: true })} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase ${payForm.is_individual_producer ? 'bg-amber-600 text-white' : 'bg-white text-gray-500'}`}>Produtor Individual (1,5%)</button>
                    </div>
                  )}
                  {payForm.is_family_agriculture && payForm.is_individual_producer && (
                    <p className="text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
                      <Scale size={13} /> Retenção Lei 15.226/25 (1,5%): R$ {formatBRL((parseFloat(payForm.invoice_value) || 0) * 0.015)}
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isSaving}
                className="w-full py-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-2xl text-xs font-black uppercase tracking-[0.2em] shadow-xl flex items-center justify-center gap-2"
              >
                {isSaving ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                Confirmar Pagamento & Lançar no Livro Caixa
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AccountsPayableManager;
