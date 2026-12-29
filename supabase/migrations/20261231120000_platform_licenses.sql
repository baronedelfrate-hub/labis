-- Licenças e gestão de empresas (dono da plataforma).
-- Empresas existentes continuam ativas e sem vencimento. Empresa nova nasce em teste de 14 dias, até 5 usuários.
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS license_status text NOT NULL DEFAULT 'active';
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS license_expires_at timestamptz;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS max_users integer;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'companies_license_status_chk') THEN
    ALTER TABLE public.companies ADD CONSTRAINT companies_license_status_chk CHECK (license_status IN ('trial','active','suspended'));
  END IF;
END $$;

-- Quem administra a plataforma (só você). Sem políticas: o acesso é só pelas funções abaixo.
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.platform_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_admins WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.platform_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_is_admin() TO authenticated;

-- Licença vale quando a empresa está ativa, não suspensa e não vencida (a empresa modelo sempre vale).
-- Com a licença inválida, get_user_company_id() devolve nulo e as regras de segurança bloqueiam leitura e gravação.
CREATE OR REPLACE FUNCTION public.get_user_company_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.company_id
    FROM public.profiles p
    JOIN public.companies c ON c.id = p.company_id
   WHERE p.id = auth.uid() AND p.active = true
     AND (c.is_template OR (c.active AND c.license_status <> 'suspended'
          AND (c.license_expires_at IS NULL OR c.license_expires_at > now())))
$$;

-- Situação da licença da empresa do usuário logado (para o aviso e a tela de bloqueio).
CREATE OR REPLACE FUNCTION public.my_license()
RETURNS TABLE(company_name text, license_status text, expires_at timestamptz, max_users integer,
              license_ok boolean, days_left integer, is_platform_admin boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.name, c.license_status, c.license_expires_at, c.max_users,
         (c.is_template OR (c.active AND c.license_status <> 'suspended'
            AND (c.license_expires_at IS NULL OR c.license_expires_at > now()))),
         CASE WHEN c.license_expires_at IS NULL THEN NULL
              ELSE GREATEST(0, CEIL(EXTRACT(EPOCH FROM (c.license_expires_at - now())) / 86400))::int END,
         EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.user_id = auth.uid())
    FROM public.profiles p JOIN public.companies c ON c.id = p.company_id
   WHERE p.id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.my_license() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_license() TO authenticated;

-- Painel da plataforma
CREATE OR REPLACE FUNCTION public.platform_list_companies()
RETURNS TABLE(id uuid, name text, license_status text, license_expires_at timestamptz, max_users integer,
              active boolean, created_at timestamptz, users_active bigint, orders_total bigint,
              last_order_at timestamptz, admin_email text)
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
           WHERE r.role = 'admin' AND p.company_id = c.id ORDER BY p.created_at LIMIT 1)
    FROM public.companies c
   WHERE NOT c.is_template
   ORDER BY c.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_list_companies() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_list_companies() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_update_company(_company_id uuid, _status text, _expires timestamptz, _max_users integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.platform_is_admin() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _status NOT IN ('trial','active','suspended') THEN RAISE EXCEPTION 'Situação inválida'; END IF;
  IF _max_users IS NOT NULL AND _max_users < 1 THEN RAISE EXCEPTION 'Limite de usuários inválido'; END IF;
  UPDATE public.companies
     SET license_status = _status, license_expires_at = _expires, max_users = _max_users, updated_at = now()
   WHERE id = _company_id AND NOT is_template;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_update_company(uuid, text, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_update_company(uuid, text, timestamptz, integer) TO authenticated;

-- Cria a empresa já com o conteúdo padrão (cópia da empresa modelo). O administrador entra por convite.
CREATE OR REPLACE FUNCTION public.platform_create_company(_name text, _days integer, _max_users integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF NOT public.platform_is_admin() THEN RAISE EXCEPTION 'Sem permissão'; END IF;
  IF _name IS NULL OR char_length(btrim(_name)) < 2 THEN RAISE EXCEPTION 'Informe o nome da empresa'; END IF;
  INSERT INTO public.companies (name, license_status, license_expires_at, max_users)
  VALUES (btrim(_name), CASE WHEN _days IS NULL THEN 'active' ELSE 'trial' END,
          CASE WHEN _days IS NULL THEN NULL ELSE now() + make_interval(days => _days) END, _max_users)
  RETURNING id INTO v_id;
  BEGIN
    PERFORM public.clone_company_defaults((SELECT id FROM public.companies WHERE is_template LIMIT 1), v_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'clone_company_defaults falhou para a empresa %: %', v_id, SQLERRM;
  END;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_create_company(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_create_company(text, integer, integer) TO authenticated;

-- Cadastro sem convite: empresa nova em teste de 14 dias, até 5 usuários.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  new_company_id uuid;
  display_name text;
  company_name text;
  inv record;
BEGIN
  display_name := COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email, '');

  SELECT * INTO inv
  FROM public.invitations
  WHERE lower(email) = lower(NEW.email)
    AND status = 'pending'
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1;

  IF inv.id IS NOT NULL THEN
    INSERT INTO public.profiles (id, full_name, company_id)
    VALUES (NEW.id, display_name, inv.company_id);

    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, inv.role);

    UPDATE public.invitations
       SET status = 'accepted', updated_at = now()
     WHERE id = inv.id;
  ELSE
    company_name := COALESCE(NEW.raw_user_meta_data->>'company_name',
                             'Laboratório de ' || display_name);

    INSERT INTO public.companies (name, license_status, license_expires_at, max_users)
    VALUES (company_name, 'trial', now() + interval '14 days', 5)
    RETURNING id INTO new_company_id;

    INSERT INTO public.profiles (id, full_name, company_id)
    VALUES (NEW.id, display_name, new_company_id);

    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.id, 'admin');

    BEGIN
      PERFORM public.clone_company_defaults((SELECT id FROM public.companies WHERE is_template LIMIT 1), new_company_id);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'clone_company_defaults falhou para a empresa %: %', new_company_id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$$;

-- Depois de rodar este arquivo, cadastre VOCÊ como administrador da plataforma (troque pelo seu e-mail de login):
--   INSERT INTO public.platform_admins (user_id) SELECT id FROM auth.users WHERE email = 'SEU_EMAIL_AQUI';
