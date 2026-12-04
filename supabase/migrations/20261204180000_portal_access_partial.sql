-- Permite gerar o acesso ao portal também para laudo parcial:
-- basta o pedido ter ao menos um resultado liberado (antes exigia pedido finalizado).
CREATE OR REPLACE FUNCTION public.portal_create_access(_order_id uuid)
RETURNS TABLE(public_code varchar, pin text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_company_id uuid;
  v_status public.order_status;
  v_user_company uuid;
  v_code varchar;
  v_pin text;
  v_hash text;
  v_released boolean;
BEGIN
  SELECT company_id, status INTO v_company_id, v_status
    FROM public.orders WHERE id = _order_id;
  IF v_company_id IS NULL THEN
    RAISE EXCEPTION 'Pedido não encontrado';
  END IF;

  v_user_company := public.get_user_company_id();
  IF v_user_company IS NULL OR v_user_company <> v_company_id THEN
    RAISE EXCEPTION 'Sem permissão para gerar acesso ao portal deste pedido';
  END IF;

  IF v_status <> 'finalizado' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.results r
      JOIN public.order_items oi ON oi.id = r.order_item_id
      WHERE oi.order_id = _order_id AND r.released = true
    ) INTO v_released;
    IF NOT v_released THEN
      RAISE EXCEPTION 'Só é possível gerar acesso ao portal depois que ao menos um exame for liberado';
    END IF;
  END IF;

  LOOP
    v_code := public.portal_generate_code();
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.portal_access WHERE portal_access.public_code = v_code);
  END LOOP;

  v_pin := lpad(floor(random() * 1000000)::int::text, 6, '0');
  v_hash := crypt(v_pin, gen_salt('bf'));

  DELETE FROM public.portal_access WHERE order_id = _order_id;
  INSERT INTO public.portal_access (company_id, order_id, public_code, pin_hash, created_by)
  VALUES (v_company_id, _order_id, v_code, v_hash, auth.uid());

  RETURN QUERY SELECT v_code, v_pin;
END;
$$;

REVOKE ALL ON FUNCTION public.portal_create_access(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_create_access(uuid) TO authenticated;
