-- Código SUS por exame e tipo de código usado no faturamento de cada convênio.
--   exams.sus_codigo            = código do procedimento na tabela SUS (ex.: 02.02.02.038-0), diferente do TUSS
--   insurance_plans.code_type   = 'tuss' (padrão) ou 'sus': qual código aparece no relatório de faturamento
-- Mudança aditiva. Colunas novas de exams/insurance_plans são copiadas sozinhas para empresas novas.
ALTER TABLE public.exams ADD COLUMN IF NOT EXISTS sus_codigo text;
ALTER TABLE public.insurance_plans ADD COLUMN IF NOT EXISTS code_type text NOT NULL DEFAULT 'tuss';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'insurance_plans_code_type_chk') THEN
    ALTER TABLE public.insurance_plans
      ADD CONSTRAINT insurance_plans_code_type_chk CHECK (code_type IN ('tuss', 'sus'));
  END IF;
END $$;
