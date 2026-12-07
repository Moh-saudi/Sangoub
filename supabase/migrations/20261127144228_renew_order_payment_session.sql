CREATE FUNCTION public.claim_sangoub_payment_session(
  p_order_id uuid,
  p_customer_id uuid,
  p_checked_session_at timestamptz DEFAULT NULL,
  p_checked_reference_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_claim jsonb;
  v_payment public.order_payments%ROWTYPE;
BEGIN
  -- Reuse the existing owner check and lock order: order, then payment.
  v_claim := public.claim_sangoub_payment(p_order_id, p_customer_id);
  IF v_claim->>'state' IS DISTINCT FROM 'ready' THEN
    RETURN v_claim;
  END IF;

  SELECT * INTO STRICT v_payment FROM public.order_payments WHERE order_id = p_order_id;
  IF v_payment.updated_at + interval '15 minutes' > now() THEN
    RETURN v_claim;
  END IF;

  IF v_payment.reference_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.orders
    WHERE id = p_order_id AND payment_status IN ('pending', 'failed')
      AND payment_confirmed_at IS NULL AND total_amount > 0
  ) THEN
    RETURN jsonb_build_object('state', 'invalid');
  END IF;

  -- Proof applies only to the exact attempt observed before the provider lookup.
  IF p_checked_session_at IS DISTINCT FROM v_payment.updated_at
    OR p_checked_reference_id IS DISTINCT FROM v_payment.reference_id THEN
    RETURN jsonb_build_object('state', 'verify', 'referenceId', v_payment.reference_id,
      'providerId', v_payment.provider_id, 'sessionUpdatedAt', v_payment.updated_at);
  END IF;

  -- Keep the old reference linked until finish installs the new session so that
  -- a verified callback for the old attempt can still win while this one starts.
  UPDATE public.order_payments SET state = 'creating', updated_at = now()
    WHERE order_id = p_order_id;
  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, before_state, source)
    VALUES (p_customer_id, 'payment.session_renewed', 'orders', p_order_id::text,
      jsonb_build_object('expired_reference', v_payment.reference_id), 'orders-api');
  RETURN jsonb_build_object('state', 'new', 'amount', v_claim->'amount',
    'customerName', v_claim->'customerName');
END;
$$;

REVOKE ALL ON FUNCTION public.claim_sangoub_payment_session(uuid, uuid, timestamptz, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_sangoub_payment_session(uuid, uuid, timestamptz, text)
TO service_role;
