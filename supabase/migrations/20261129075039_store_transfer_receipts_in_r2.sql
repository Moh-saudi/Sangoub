-- Record the private R2 key and keep existing inline receipts readable.
CREATE FUNCTION public.submit_sangoub_transfer_receipt_r2(
  p_order_id uuid,
  p_customer_id uuid,
  p_payment_method text,
  p_receipt text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('instapay', 'vodafone_cash')
    OR p_order_id IS NULL OR p_receipt IS NULL
    OR p_receipt !~ ('^receipts/' || p_order_id::text || '/[a-f0-9-]{36}[.](jpg|png|webp)$')
  THEN RETURN 'invalid'; END IF;

  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND customer_id = p_customer_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  IF v_order.payment_method IS DISTINCT FROM p_payment_method
    OR v_order.payment_status IS NULL OR v_order.payment_status NOT IN ('pending', 'failed')
    OR v_order.payment_confirmed_at IS NOT NULL
    OR v_order.status IS NULL OR v_order.status IN ('cancelled', 'delivered')
    OR v_order.courier_checklist->>'collectedPayment' = 'true'
  THEN RETURN 'ineligible'; END IF;

  IF nullif(btrim(v_order.receipt_url), '') IS NOT NULL THEN
    RETURN CASE WHEN v_order.receipt_url = p_receipt THEN 'saved' ELSE 'already_received' END;
  END IF;

  UPDATE public.orders SET receipt_url = p_receipt, updated_at = now() WHERE id = p_order_id;
  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, after_state, source)
    VALUES (p_customer_id, 'payment.receipt_submitted', 'orders', p_order_id::text,
      jsonb_build_object('payment_method', p_payment_method), 'orders-api');
  RETURN 'saved';
END;
$$;

REVOKE ALL ON FUNCTION public.submit_sangoub_transfer_receipt_r2(uuid, uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_sangoub_transfer_receipt_r2(uuid, uuid, text, text)
TO service_role;

CREATE FUNCTION private.guard_sangoub_receipt_reference() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_setting('role', true) IN ('anon', 'authenticated') THEN
    IF (TG_OP = 'INSERT' AND NEW.receipt_url IS NOT NULL)
      OR (TG_OP = 'UPDATE' AND NEW.receipt_url IS DISTINCT FROM OLD.receipt_url) THEN
      RAISE EXCEPTION 'RECEIPT_UPLOAD_REQUIRED' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.guard_sangoub_receipt_reference() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_sangoub_receipt_reference
  BEFORE INSERT OR UPDATE OF receipt_url ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.guard_sangoub_receipt_reference();
