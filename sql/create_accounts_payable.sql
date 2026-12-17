-- ============================================================================
-- MÓDULO FINANCEIRO: CONTAS A PAGAR & COMPRAS FIADO (LOTE PARA NOTA FISCAL)
-- Execute este script no SQL Editor do Supabase (Projeto Portal André Maggi)
-- ============================================================================

-- 1. Tabela de Lotes / Notas Fiscais a Pagar (consolidação de fiados ou NF/boleto avulso)
CREATE TABLE IF NOT EXISTS public.payable_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_name TEXT NOT NULL,
  fund_key TEXT NOT NULL DEFAULT 'ru'
    CHECK (fund_key IN ('ru', 'merenda', 'pdde_basico', 'pdde_qualidade')),
  funding_source TEXT
    CHECK (funding_source IS NULL OR funding_source IN ('FEDERAL', 'ESTADUAL')),
  tx_group TEXT NOT NULL DEFAULT 'CUSTEIO'
    CHECK (tx_group IN ('CUSTEIO', 'CAPITAL')),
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
  status TEXT NOT NULL DEFAULT 'AGUARDANDO_PAGAMENTO'
    CHECK (status IN ('AGUARDANDO_PAGAMENTO', 'PAGO', 'CANCELADO')),
  invoice_url TEXT,
  transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
  paid_at DATE,
  paid_time TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2. Tabela de Compras Fiado / Cupons / Requisições individuais
CREATE TABLE IF NOT EXISTS public.payable_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID REFERENCES public.payable_batches(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  purchase_date DATE NOT NULL,
  description TEXT NOT NULL,
  receipt_code TEXT NOT NULL DEFAULT '',
  value NUMERIC(12, 2) NOT NULL CHECK (value >= 0),
  fund_key TEXT NOT NULL DEFAULT 'ru'
    CHECK (fund_key IN ('ru', 'merenda', 'pdde_basico', 'pdde_qualidade')),
  funding_source TEXT
    CHECK (funding_source IS NULL OR funding_source IN ('FEDERAL', 'ESTADUAL')),
  tx_group TEXT NOT NULL DEFAULT 'CUSTEIO'
    CHECK (tx_group IN ('CUSTEIO', 'CAPITAL')),
  category TEXT NOT NULL DEFAULT '',
  integrated_action TEXT,
  requester TEXT NOT NULL DEFAULT '',
  receipt_url TEXT,
  status TEXT NOT NULL DEFAULT 'FIADO'
    CHECK (status IN ('FIADO', 'LOTE_NF', 'PAGO', 'CANCELADO')),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. Índices de performance (filtros, agrupamentos e chaves estrangeiras)
CREATE INDEX IF NOT EXISTS idx_payable_batches_status_due
  ON public.payable_batches (status, due_date);
CREATE INDEX IF NOT EXISTS idx_payable_batches_fund
  ON public.payable_batches (fund_key, funding_source);
CREATE INDEX IF NOT EXISTS idx_payable_batches_supplier
  ON public.payable_batches (supplier_name);
CREATE INDEX IF NOT EXISTS idx_payable_batches_transaction
  ON public.payable_batches (transaction_id);

CREATE INDEX IF NOT EXISTS idx_payable_items_batch
  ON public.payable_items (batch_id);
CREATE INDEX IF NOT EXISTS idx_payable_items_status_supplier
  ON public.payable_items (status, supplier_name);
CREATE INDEX IF NOT EXISTS idx_payable_items_fund
  ON public.payable_items (fund_key, funding_source);
CREATE INDEX IF NOT EXISTS idx_payable_items_purchase_date
  ON public.payable_items (purchase_date DESC);

-- 4. Permissões da Data API (compatível com a autenticação interna do portal)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payable_batches TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payable_items TO anon, authenticated;

-- 5. Row Level Security (RLS)
ALTER TABLE public.payable_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payable_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payable_batches_select" ON public.payable_batches;
DROP POLICY IF EXISTS "payable_batches_insert" ON public.payable_batches;
DROP POLICY IF EXISTS "payable_batches_update" ON public.payable_batches;
DROP POLICY IF EXISTS "payable_batches_delete" ON public.payable_batches;

CREATE POLICY "payable_batches_select" ON public.payable_batches
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "payable_batches_insert" ON public.payable_batches
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "payable_batches_update" ON public.payable_batches
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "payable_batches_delete" ON public.payable_batches
  FOR DELETE TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "payable_items_select" ON public.payable_items;
DROP POLICY IF EXISTS "payable_items_insert" ON public.payable_items;
DROP POLICY IF EXISTS "payable_items_update" ON public.payable_items;
DROP POLICY IF EXISTS "payable_items_delete" ON public.payable_items;

CREATE POLICY "payable_items_select" ON public.payable_items
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "payable_items_insert" ON public.payable_items
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "payable_items_update" ON public.payable_items
  FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "payable_items_delete" ON public.payable_items
  FOR DELETE TO anon, authenticated USING (true);
