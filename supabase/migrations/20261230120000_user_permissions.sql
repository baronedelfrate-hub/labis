-- Permissões por usuário (como no XLAB). O papel (admin/recepção/técnico/bioquímico) continua existindo
-- e serve de modelo: enquanto o usuário não tiver permissões personalizadas, vale o modelo do papel.
-- Administrador sempre tem tudo.
CREATE TABLE IF NOT EXISTS public.user_permissions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  permissions text[] NOT NULL DEFAULT '{}',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_permissions_select" ON public.user_permissions;
CREATE POLICY "user_permissions_select" ON public.user_permissions FOR SELECT TO authenticated
  USING (user_id = auth.uid()
         OR (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin')));

DROP POLICY IF EXISTS "user_permissions_admin_write" ON public.user_permissions;
CREATE POLICY "user_permissions_admin_write" ON public.user_permissions FOR ALL TO authenticated
  USING (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin'));

-- Vale a permissão personalizada, se existir; senão o modelo do papel (só as duas permissões que o banco confere).
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _perm text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_perms text[];
BEGIN
  IF _user_id IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;
  SELECT permissions INTO v_perms FROM public.user_permissions WHERE user_id = _user_id;
  IF FOUND THEN RETURN _perm = ANY(v_perms); END IF;
  IF _perm = 'resultados.liberar' THEN RETURN public.has_role(_user_id, 'bioquimico'); END IF;
  IF _perm = 'resultados.lancar' THEN
    RETURN public.has_role(_user_id, 'bioquimico') OR public.has_role(_user_id, 'tecnico');
  END IF;
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated;

-- Liberar / reverter liberação: exige a permissão "resultados.liberar"
CREATE OR REPLACE FUNCTION public.check_result_release()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.released = true AND OLD.released = false THEN
    IF NOT public.has_permission(auth.uid(), 'resultados.liberar') THEN
      RAISE EXCEPTION 'Sem permissão para liberar resultado';
    END IF;
    NEW.released_by := auth.uid();
    NEW.released_at := now();
  ELSIF NEW.released = false AND OLD.released = true THEN
    IF NOT public.has_permission(auth.uid(), 'resultados.liberar') THEN
      RAISE EXCEPTION 'Sem permissão para reverter liberação';
    END IF;
    NEW.released_by := NULL;
    NEW.released_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- Lançar resultados: exige "resultados.lancar" (ou liberar, para quem libera)
DROP POLICY IF EXISTS "results_insert_writer" ON public.results;
CREATE POLICY "results_insert_writer" ON public.results
  FOR INSERT TO authenticated
  WITH CHECK (
    company_id = public.get_user_company_id()
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.active = true)
    AND (public.has_permission(auth.uid(), 'resultados.lancar') OR public.has_permission(auth.uid(), 'resultados.liberar'))
  );

DROP POLICY IF EXISTS "results_update_writer" ON public.results;
CREATE POLICY "results_update_writer" ON public.results
  FOR UPDATE TO authenticated
  USING (company_id = public.get_user_company_id())
  WITH CHECK (
    company_id = public.get_user_company_id()
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.active = true)
    AND (public.has_permission(auth.uid(), 'resultados.lancar') OR public.has_permission(auth.uid(), 'resultados.liberar'))
  );

-- Devolver resultado para correção: mesma permissão de liberar
CREATE OR REPLACE FUNCTION public.return_result_for_correction(_result_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_res public.results%ROWTYPE;
  v_snap jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF _reason IS NULL OR char_length(btrim(_reason)) < 3 THEN
    RAISE EXCEPTION 'Informe o motivo da devolução (mínimo 3 letras)';
  END IF;

  SELECT * INTO v_res FROM public.results WHERE id = _result_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resultado não encontrado'; END IF;
  IF v_res.company_id IS DISTINCT FROM public.get_user_company_id() THEN
    RAISE EXCEPTION 'Sem permissão para este resultado';
  END IF;
  IF NOT public.has_permission(auth.uid(), 'resultados.liberar') THEN
    RAISE EXCEPTION 'Sem permissão para devolver um resultado para correção';
  END IF;
  IF v_res.released THEN
    RAISE EXCEPTION 'Este resultado já foi liberado e não pode ser devolvido';
  END IF;

  v_snap := to_jsonb(v_res) || jsonb_build_object(
    'values', COALESCE((SELECT jsonb_agg(to_jsonb(v)) FROM public.result_values v WHERE v.result_id = v_res.id), '[]'::jsonb));

  INSERT INTO public.result_corrections (company_id, order_item_id, reason, returned_by, snapshot)
  VALUES (v_res.company_id, v_res.order_item_id, btrim(_reason), auth.uid(), v_snap);

  DELETE FROM public.results WHERE id = _result_id;
END;
$$;
REVOKE ALL ON FUNCTION public.return_result_for_correction(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.return_result_for_correction(uuid, text) TO authenticated;
