ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_reference text;

CREATE TABLE public.store_transfer_payment_settings (
  store_id uuid PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
  instapay_link text,
  instapay_handle text,
  wallet_phone text
);

ALTER TABLE public.store_transfer_payment_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_transfer_payment_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.store_transfer_payment_settings TO service_role;

-- PostgREST can return this flag without including the receipt in the order feed.
CREATE FUNCTION public.has_payment_receipt(public.orders)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT nullif(btrim(($1).receipt_url), '') IS NOT NULL;
$$;

CREATE FUNCTION public.submit_sangoub_transfer_receipt(
  p_order_id uuid,
  p_customer_id uuid,
  p_payment_method text,
  p_receipt text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('instapay', 'vodafone_cash')
    OR p_receipt IS NULL OR length(p_receipt) > 1398130
    OR p_receipt !~ '^data:image/(jpeg|png|webp);base64,'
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

REVOKE ALL ON FUNCTION public.submit_sangoub_transfer_receipt(uuid, uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_sangoub_transfer_receipt(uuid, uuid, text, text)
TO service_role;

CREATE FUNCTION public.review_sangoub_transfer_receipt(
  p_order_id uuid,
  p_reviewer_id uuid,
  p_reference text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF nullif(btrim(p_reference), '') IS NULL OR length(p_reference) > 120 THEN
    RETURN false;
  END IF;

  UPDATE public.orders SET payment_status = 'paid',
    payment_confirmed_at = now(), payment_reference = btrim(p_reference), updated_at = now()
    WHERE id = p_order_id AND payment_method IN ('instapay', 'vodafone_cash')
      AND payment_status IN ('pending', 'failed') AND payment_confirmed_at IS NULL
      AND status <> 'cancelled' AND nullif(btrim(receipt_url), '') IS NOT NULL;
  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, after_state, source)
    VALUES (p_reviewer_id, 'payment.transfer_verified', 'orders', p_order_id::text,
      jsonb_build_object('payment_status', 'paid'), 'admin-data-api');
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.review_sangoub_transfer_receipt(uuid, uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_sangoub_transfer_receipt(uuid, uuid, text)
TO service_role;
