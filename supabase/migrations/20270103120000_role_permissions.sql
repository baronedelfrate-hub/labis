-- Permissões por PAPEL (editáveis pelo administrador de cada empresa). Substituem as permissões por usuário:
-- a tabela user_permissions continua existindo, mas deixa de valer.
CREATE TABLE IF NOT EXISTS public.role_permissions (
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  permissions text[] NOT NULL DEFAULT '{}',
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, role)
);
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "role_permissions_select" ON public.role_permissions;
CREATE POLICY "role_permissions_select" ON public.role_permissions FOR SELECT TO authenticated
  USING (company_id = public.get_user_company_id());

DROP POLICY IF EXISTS "role_permissions_admin_write" ON public.role_permissions;
CREATE POLICY "role_permissions_admin_write" ON public.role_permissions FOR ALL TO authenticated
  USING (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin'))
  WITH CHECK (company_id = public.get_user_company_id() AND public.has_role(auth.uid(), 'admin') AND role <> 'admin');

-- Administrador: tudo. Demais: a lista gravada para o papel da empresa; sem lista, o padrão do papel
-- (só as duas permissões que o banco confere).
CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _perm text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company uuid;
  v_role public.app_role;
  v_perms text[];
BEGIN
  IF _user_id IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;
  SELECT company_id INTO v_company FROM public.profiles WHERE id = _user_id;
  FOR v_role IN SELECT r.role FROM public.user_roles r WHERE r.user_id = _user_id LOOP
    SELECT permissions INTO v_perms FROM public.role_permissions WHERE company_id = v_company AND role = v_role;
    IF FOUND THEN
      IF _perm = ANY(v_perms) THEN RETURN true; END IF;
    ELSIF _perm = 'resultados.liberar' AND v_role = 'bioquimico' THEN RETURN true;
    ELSIF _perm = 'resultados.lancar' AND v_role IN ('bioquimico', 'tecnico') THEN RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.has_permission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text) TO authenticated;

-- Troca de papel em UMA chamada e de forma atômica (antes eram ~8 idas e voltas ao banco).
CREATE OR REPLACE FUNCTION public.change_user_role(_user_id uuid, _role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_company uuid := public.get_user_company_id();
  v_target_company uuid;
BEGIN
  IF v_company IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Apenas administradores podem executar esta ação';
  END IF;
  SELECT company_id INTO v_target_company FROM public.profiles WHERE id = _user_id;
  IF v_target_company IS DISTINCT FROM v_company THEN RAISE EXCEPTION 'Usuário de outra empresa'; END IF;
  IF _role <> 'admin' AND public.has_role(_user_id, 'admin') THEN
    IF (SELECT count(*) FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id AND r.role = 'admin'
         WHERE p.company_id = v_company AND p.active) <= 1 THEN
      RAISE EXCEPTION 'Não é possível remover o único administrador da empresa';
    END IF;
  END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (_user_id, _role) ON CONFLICT DO NOTHING;
  DELETE FROM public.user_roles WHERE user_id = _user_id AND role <> _role;
END;
$$;
REVOKE ALL ON FUNCTION public.change_user_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_user_role(uuid, public.app_role) TO authenticated;
