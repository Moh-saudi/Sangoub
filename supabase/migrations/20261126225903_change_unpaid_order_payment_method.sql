ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS receipt_url text;

CREATE FUNCTION public.change_sangoub_order_payment(
  p_order_id uuid,
  p_customer_id uuid,
  p_previous_method text,
  p_payment_method text,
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
  v_status text;
BEGIN
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash','geidea','instapay','vodafone_cash') THEN
    RETURN jsonb_build_object('state', 'ineligible');
  END IF;
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND customer_id = p_customer_id AND client_request_id LIKE 'api-ord-%'
    FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('state', 'not_found'); END IF;
  IF v_order.payment_method IS NULL OR v_order.payment_method NOT IN ('cash','geidea','instapay','vodafone_cash')
    OR v_order.payment_status IS NULL OR v_order.payment_status NOT IN ('pending','failed','cash_on_delivery')
    OR v_order.payment_confirmed_at IS NOT NULL
    OR v_order.status IS NULL OR v_order.status NOT IN ('pending','accepted','received','preparing','ready','assigned')
    OR v_order.courier_checklist->>'collectedPayment' = 'true'
  THEN RETURN jsonb_build_object('state', 'ineligible'); END IF;
  IF v_order.payment_method = p_payment_method THEN
    RETURN jsonb_build_object('state', 'switched', 'payment_status', v_order.payment_status);
  END IF;
  IF v_order.payment_method IS DISTINCT FROM p_previous_method THEN
    RETURN jsonb_build_object('state', 'ineligible');
  END IF;
  IF v_order.payment_method IN ('instapay','vodafone_cash') AND nullif(btrim(v_order.receipt_url), '') IS NOT NULL THEN
    RETURN jsonb_build_object('state', 'transfer_under_review');
  END IF;
  IF v_order.total_amount IS NULL OR v_order.total_amount <= 0 THEN
    RETURN jsonb_build_object('state', 'ineligible');
  END IF;
  IF p_payment_method = 'cash' AND (p_cash_limit IS NULL OR v_order.total_amount > p_cash_limit) THEN
    RETURN jsonb_build_object('state', 'cash_unavailable');
  END IF;

  SELECT * INTO v_payment FROM public.order_payments WHERE order_id = p_order_id FOR UPDATE;
  IF FOUND THEN
    IF v_order.payment_method = 'geidea' THEN
      IF v_payment.state <> 'ready' OR v_payment.session_id IS NULL OR v_payment.reference_id IS NULL THEN
        RETURN jsonb_build_object('state', 'payment_pending');
      END IF;
      IF now() < v_payment.updated_at + interval '15 minutes' THEN
        RETURN jsonb_build_object('state', 'session_active');
      END IF;
      IF p_checked_session_at IS DISTINCT FROM v_payment.updated_at THEN
        RETURN jsonb_build_object('state', 'verify', 'sessionUpdatedAt', v_payment.updated_at,
          'referenceId', v_payment.reference_id, 'providerId', v_payment.provider_id);
      END IF;
    ELSIF v_order.cash_payment_switched_at IS NULL OR v_payment.state <> 'ready' THEN
      RETURN jsonb_build_object('state', 'payment_pending');
    END IF;
    -- Fresh card selections require a new session and a distinct merchant reference.
    DELETE FROM public.order_payments WHERE order_id = p_order_id;
  END IF;

  v_status := CASE WHEN p_payment_method = 'cash' THEN 'cash_on_delivery' ELSE 'pending' END;
  -- Retain the original marker used to guard the invoice against direct client edits.
  UPDATE public.orders SET payment_method = p_payment_method, payment_status = v_status,
      cash_payment_switched_at = coalesce(cash_payment_switched_at, now()), updated_at = now()
    WHERE id = p_order_id;
  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, before_state, after_state, source)
    VALUES (p_customer_id, 'payment.method_changed', 'orders', p_order_id::text,
      jsonb_build_object('payment_method', v_order.payment_method, 'payment_status', v_order.payment_status,
        'retired_reference', v_payment.reference_id),
      jsonb_build_object('payment_method', p_payment_method, 'payment_status', v_status), 'orders-api');
  RETURN jsonb_build_object('state', 'switched', 'payment_status', v_status);
END;
$$;

REVOKE ALL ON FUNCTION public.change_sangoub_order_payment(uuid, uuid, text, text, numeric, timestamptz)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_sangoub_order_payment(uuid, uuid, text, text, numeric, timestamptz)
TO service_role;

CREATE OR REPLACE FUNCTION public.switch_sangoub_order_to_cash(
  p_order_id uuid, p_customer_id uuid, p_cash_limit numeric,
  p_checked_session_at timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.change_sangoub_order_payment(
    p_order_id, p_customer_id, 'geidea', 'cash', p_cash_limit, p_checked_session_at
  );
$$;
