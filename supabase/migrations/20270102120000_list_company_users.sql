-- Lista de usuários da empresa em UMA consulta (perfil + papel + e-mail), só para administradores.
-- Antes o servidor buscava o e-mail de cada usuário separadamente pela API de administração.
CREATE OR REPLACE FUNCTION public.list_company_users()
RETURNS TABLE(id uuid, full_name text, active boolean, role text, email text, company_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_company uuid := public.get_user_company_id();
BEGIN
  IF v_company IS NULL OR NOT public.has_role(_user_id => auth.uid(), _role => 'admin') THEN
    RAISE EXCEPTION 'Apenas administradores podem executar esta ação';
  END IF;
  RETURN QUERY
  SELECT p.id, p.full_name, p.active,
         (SELECT r.role::text FROM public.user_roles r WHERE r.user_id = p.id ORDER BY r.role LIMIT 1),
         u.email::text, p.company_id
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
   WHERE p.company_id = v_company
   ORDER BY p.full_name;
END;
$$;
REVOKE ALL ON FUNCTION public.list_company_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_company_users() TO authenticated;
