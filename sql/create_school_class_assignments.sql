-- Tabela de Atribuição de Aulas por Ano Letivo (Módulo Secretaria)
CREATE TABLE IF NOT EXISTS public.school_class_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year INTEGER NOT NULL UNIQUE,
  plan_data JSONB NOT NULL,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índice para busca rápida por ano letivo
CREATE INDEX IF NOT EXISTS idx_school_class_assignments_year
  ON public.school_class_assignments (academic_year);

-- Habilita RLS com política permissiva compatível com o padrão do Portal
ALTER TABLE public.school_class_assignments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'school_class_assignments'
      AND policyname = 'Allow full access to school_class_assignments'
  ) THEN
    CREATE POLICY "Allow full access to school_class_assignments"
      ON public.school_class_assignments
      FOR ALL
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
