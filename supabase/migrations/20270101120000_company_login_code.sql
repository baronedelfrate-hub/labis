-- Código da empresa (usado no login de usuários sem e-mail) e troca do nome pela plataforma.
CREATE SEQUENCE IF NOT EXISTS public.company_login_code_seq START 1001;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS login_code text;
UPDATE public.companies SET login_code = nextval('public.company_login_code_seq')::text WHERE login_code IS NULL;
ALTER TABLE public.companies ALTER COLUMN login_code SET DEFAULT nextval('public.company_login_code_seq')::text;
ALTER TABLE public.companies ALTER COLUMN login_code SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS companies_login_code_key ON public.companies (login_code);

-- Lista com o código (mudou o retorno: precisa recriar)
DROP FUNCTION IF EXISTS public.platform_list_companies();
CREATE FUNCTION public.platform_list_companies()
RETURNS TABLE(id uuid, name text, license_status text, license_expires_at timestamptz, max_users integer,
              active boolean, created_at timestamptz, users_active bigint, orders_total bigint,
              last_order_at timestamptz, admin_email text, login_code text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.platform_is_admin() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  RETURN QUERY
  SELECT c.id, c.name, c.license_status, c.license_expires_at, c.max_users, c.active, c.created_at,
         (SELECT count(*) FROM public.profiles p WHERE p.company_id = c.id AND p.active),
         (SELECT count(*) FROM public.orders o WHERE o.company_id = c.id),
         (SELECT max(o.created_at) FROM public.orders o WHERE o.company_id = c.id),
         (SELECT u.email::text FROM public.user_roles r
            JOIN public.profiles p ON p.id = r.user_id
            JOIN auth.users u ON u.id = p.id
           WHERE r.role = 'admin' AND p.company_id = c.id ORDER BY p.created_at LIMIT 1),
         c.login_code
    FROM public.companies c
   WHERE NOT c.is_template
   ORDER BY c.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_list_companies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_list_companies() TO authenticated;

-- Atualização agora também troca o nome
DROP FUNCTION IF EXISTS public.platform_update_company(uuid, text, timestamptz, integer);
CREATE FUNCTION public.platform_update_company(_company_id uuid, _name text, _status text, _expires timestamptz, _max_users integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.platform_is_admin() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _name IS NULL OR char_length(btrim(_name)) < 2 THEN RAISE EXCEPTION 'Informe o nome da empresa'; END IF;
  IF _status NOT IN ('trial','active','suspended') THEN RAISE EXCEPTION 'Situação inválida'; END IF;
  IF _max_users IS NOT NULL AND _max_users < 1 THEN RAISE EXCEPTION 'Limite de usuários inválido'; END IF;
  UPDATE public.companies
     SET name = btrim(_name), license_status = _status, license_expires_at = _expires, max_users = _max_users, updated_at = now()
   WHERE id = _company_id AND NOT is_template;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_update_company(uuid, text, text, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_update_company(uuid, text, text, timestamptz, integer) TO authenticated;
