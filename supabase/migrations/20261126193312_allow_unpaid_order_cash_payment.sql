CREATE FUNCTION public.switch_sangoub_order_to_cash(
  p_order_id uuid,
  p_customer_id uuid,
  p_cash_limit numeric,
  p_checked_session_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment public.order_payments%ROWTYPE;
BEGIN
  -- Lock in the same order as the card session claim and payment confirmation.
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND customer_id = p_customer_id
      AND client_request_id LIKE 'api-ord-%'
    FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'not_found'); END IF;
  IF v_order.payment_method = 'cash' AND v_order.payment_status = 'cash_on_delivery' THEN
    RETURN jsonb_build_object('state', 'switched');
  END IF;
  IF v_order.payment_method IS DISTINCT FROM 'geidea'
    OR v_order.payment_status IS NULL OR v_order.payment_status NOT IN ('pending', 'failed')
    OR v_order.payment_confirmed_at IS NOT NULL
    OR v_order.status IS NULL OR v_order.status NOT IN ('pending','accepted','received','preparing','ready','assigned')
  THEN RETURN jsonb_build_object('state', 'ineligible'); END IF;
  IF v_order.total_amount IS NULL OR v_order.total_amount <= 0
    OR p_cash_limit IS NULL OR v_order.total_amount > p_cash_limit
  THEN RETURN jsonb_build_object('state', 'cash_unavailable'); END IF;

  SELECT * INTO v_payment FROM public.order_payments WHERE order_id = p_order_id FOR UPDATE;
  IF FOUND THEN
    IF v_payment.state <> 'ready' OR v_payment.session_id IS NULL OR v_payment.reference_id IS NULL THEN
      RETURN jsonb_build_object('state', 'payment_pending');
    END IF;
    -- The hosted session starts at the gateway, before its creation is recorded here.
    IF now() < v_payment.updated_at + interval '15 minutes' THEN
      RETURN jsonb_build_object('state', 'session_active');
    END IF;
    IF p_checked_session_at IS DISTINCT FROM v_payment.updated_at THEN
      RETURN jsonb_build_object('state', 'verify', 'sessionUpdatedAt', v_payment.updated_at,
        'referenceId', v_payment.reference_id, 'providerId', v_payment.provider_id);
    END IF;
  END IF;

  UPDATE public.orders SET payment_method = 'cash', payment_status = 'cash_on_delivery',
      cash_payment_switched_at = now(), updated_at = now()
    WHERE id = p_order_id;
  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, before_state, after_state, source)
    VALUES (p_customer_id, 'payment.method_changed', 'orders', p_order_id::text,
      jsonb_build_object('payment_method', v_order.payment_method, 'payment_status', v_order.payment_status),
      jsonb_build_object('payment_method', 'cash', 'payment_status', 'cash_on_delivery'), 'orders-api');
  RETURN jsonb_build_object('state', 'switched');
END;
$$;

REVOKE ALL ON FUNCTION public.switch_sangoub_order_to_cash(uuid, uuid, numeric, timestamptz)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.switch_sangoub_order_to_cash(uuid, uuid, numeric, timestamptz)
TO service_role;
ALTER TABLE public.orders ADD COLUMN cash_payment_switched_at timestamptz;

CREATE FUNCTION private.guard_sangoub_cash_switch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_assigned_courier boolean;
BEGIN
  IF current_setting('role', true) NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.cash_payment_switched_at IS NOT NULL THEN
      RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.cash_payment_switched_at IS DISTINCT FROM OLD.cash_payment_switched_at THEN
    RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF OLD.cash_payment_switched_at IS NULL THEN RETURN NEW; END IF;
  IF ROW(NEW.payment_method, NEW.payment_confirmed_at, NEW.total_amount, NEW.subtotal,
         NEW.delivery_fee, NEW.discount, NEW.tip, NEW.tax_total, NEW.included_tax,
         NEW.additional_tax, NEW.store_id, NEW.store_ids)
    IS DISTINCT FROM
     ROW(OLD.payment_method, OLD.payment_confirmed_at, OLD.total_amount, OLD.subtotal,
         OLD.delivery_fee, OLD.discount, OLD.tip, OLD.tax_total, OLD.included_tax,
         OLD.additional_tax, OLD.store_id, OLD.store_ids)
  THEN RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501'; END IF;

  v_assigned_courier := v_actor IS NOT NULL AND OLD.courier_id IS NOT DISTINCT FROM v_actor
    AND NEW.courier_id IS NOT DISTINCT FROM OLD.courier_id;
  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status
    AND NOT (v_assigned_courier AND OLD.payment_status IS NOT DISTINCT FROM 'cash_on_delivery'
      AND NEW.payment_status IS NOT DISTINCT FROM 'paid' AND NEW.status IS NOT DISTINCT FROM 'delivered')
  THEN RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF ROW(NEW.status, NEW.courier_id) IS DISTINCT FROM ROW(OLD.status, OLD.courier_id)
    AND NOT v_assigned_courier
    AND NOT EXISTS (SELECT 1 FROM public.stores WHERE id = OLD.store_id AND owner_id = v_actor)
    AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id = ur.role_id
        WHERE ur.user_id = v_actor
          AND lower(coalesce(r.name_en, r.name_ar, '')) IN ('super admin','مدير النظام','مدير المنظومة')
    )
  THEN RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_sangoub_cash_switch() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_sangoub_cash_switch BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.guard_sangoub_cash_switch();

CREATE OR REPLACE FUNCTION private.guard_sangoub_api_order_items() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  order_ids uuid[];
BEGIN
  IF current_setting('role', true) IN ('anon', 'authenticated') THEN
    CASE TG_OP
      WHEN 'INSERT' THEN order_ids := ARRAY[NEW.order_id];
      WHEN 'UPDATE' THEN order_ids := ARRAY[OLD.order_id, NEW.order_id];
      WHEN 'DELETE' THEN order_ids := ARRAY[OLD.order_id];
    END CASE;
    IF EXISTS (
      SELECT 1 FROM public.orders
      WHERE id = ANY(order_ids) AND client_request_id LIKE 'api-ord-%'
        AND (payment_method = 'geidea' OR cash_payment_switched_at IS NOT NULL)
    ) THEN
      RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
