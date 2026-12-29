-- Imagem da assinatura de cada usuário, impressa no laudo de quem liberou os resultados.
-- Guardada como data URL (PNG pequeno, redimensionado no navegador).
CREATE TABLE IF NOT EXISTS public.user_signatures (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  image text NOT NULL CHECK (image LIKE 'data:image/%' AND char_length(image) <= 300000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_signatures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_signatures_select" ON public.user_signatures;
CREATE POLICY "user_signatures_select" ON public.user_signatures FOR SELECT TO authenticated
  USING (company_id = public.get_user_company_id());

DROP POLICY IF EXISTS "user_signatures_admin_write" ON public.user_signatures;
CREATE POLICY "user_signatures_admin_write" ON public.user_signatures FOR ALL TO authenticated
  USING (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin'));
