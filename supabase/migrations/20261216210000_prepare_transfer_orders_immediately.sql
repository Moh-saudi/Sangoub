-- Instapay and Vodafone Cash orders go to the store at once. Sangoub, not the
-- store, collects the payment: the store prepares, the courier picks up and
-- sets off as for cash. At the door the order is settled either by Sangoub
-- confirming the receipt beforehand, or by the courier recording the
-- customer's transfer reference (complete_sangoub_delivery_v2).
CREATE OR REPLACE FUNCTION public.sangoub_pending_manual_transfer(p_method text, p_status text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $sql$
  SELECT COALESCE(p_method IN ('instapay', 'vodafone_cash') AND p_status IN ('pending', 'failed'), false);
$sql$;
REVOKE ALL ON FUNCTION public.sangoub_pending_manual_transfer(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sangoub_pending_manual_transfer(text, text) TO service_role;

-- Let a pending manual transfer through the store, assignment, pickup and
-- departure gates. Each function keeps its live body; only its payment
-- condition changes, and the migration stops if that text is not found once.
DO $migration$
DECLARE
  v_paid_confirmed constant text := $t$NOT (v_order.payment_method='cash' OR (v_order.payment_status='paid' AND v_order.payment_confirmed_at IS NOT NULL))$t$;
  v_paid_confirmed_new constant text := $t$NOT (v_order.payment_method='cash' OR public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status) OR (v_order.payment_status='paid' AND v_order.payment_confirmed_at IS NOT NULL))$t$;
  v_paid constant text := $t$NOT (v_order.payment_method='cash' OR v_order.payment_status='paid')$t$;
  v_paid_new constant text := $t$NOT (v_order.payment_method='cash' OR public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status) OR v_order.payment_status='paid')$t$;
  v_item record;
  v_def text;
BEGIN
  FOR v_item IN
    SELECT * FROM (VALUES
      ('public.update_sangoub_fulfillment(uuid,uuid,uuid,text,text,jsonb,text)', v_paid_confirmed, v_paid_confirmed_new),
      ('public.admin_update_sangoub_order(uuid,uuid,text,uuid)', v_paid_confirmed, v_paid_confirmed_new),
      ('public.pickup_sangoub_order_store(uuid,uuid,uuid)', v_paid, v_paid_new),
      ('public.depart_sangoub_order(uuid,uuid)', v_paid, v_paid_new)
    ) AS t(fn, old_text, new_text)
  LOOP
    v_def := pg_get_functiondef(v_item.fn::regprocedure);
    IF position(v_item.new_text IN v_def) > 0 THEN CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, v_item.old_text, ''))) / length(v_item.old_text) <> 1 THEN
      RAISE EXCEPTION 'Payment condition not found exactly once in %', v_item.fn;
    END IF;
    EXECUTE replace(v_def, v_item.old_text, v_item.new_text);
  END LOOP;
END
$migration$;

CREATE OR REPLACE FUNCTION public.complete_sangoub_delivery_v2(
  p_order_id uuid, p_courier_id uuid, p_otp text, p_collected_amount numeric,
  p_transfer_reference text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_secret public.order_secrets%ROWTYPE;
  v_reference text;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',404,'error','ORDER_NOT_FOUND'); END IF;
  IF v_order.courier_id IS DISTINCT FROM p_courier_id THEN RETURN jsonb_build_object('status',403,'error','NOT_ASSIGNED'); END IF;
  IF v_order.status = 'delivered' THEN RETURN jsonb_build_object('status',200,'ok',true); END IF;
  IF v_order.status <> 'with_courier' THEN RETURN jsonb_build_object('status',409,'error','ORDER_NOT_READY_FOR_DELIVERY'); END IF;
  IF EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id = p_order_id AND (status <> 'picked_up' OR picked_up_by IS DISTINCT FROM p_courier_id))
     OR NOT EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id = p_order_id) THEN
    RETURN jsonb_build_object('status',409,'error','PICKUP_INCOMPLETE');
  END IF;
  SELECT * INTO v_secret FROM public.order_secrets WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',409,'error','OTP_UNAVAILABLE'); END IF;
  IF v_secret.locked_until IS NOT NULL AND v_secret.locked_until > now() THEN
    RETURN jsonb_build_object('status',429,'error','OTP_LOCKED');
  END IF;
  IF p_otp IS NULL OR p_otp !~ '^[0-9]{4}$' OR p_otp <> v_secret.otp_code THEN
    UPDATE public.order_secrets SET attempts = CASE WHEN attempts + 1 >= 5 THEN 0 ELSE attempts + 1 END,
      locked_until = CASE WHEN attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
      WHERE order_id = p_order_id;
    RETURN jsonb_build_object('status',400,'error','OTP_INVALID');
  END IF;
  IF v_order.payment_method = 'cash' THEN
    IF p_collected_amount IS NULL OR abs(p_collected_amount - v_order.total_amount) > 0.01 THEN
      RETURN jsonb_build_object('status',400,'error','CASH_AMOUNT_MISMATCH');
    END IF;
  ELSIF public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status)
    AND v_order.payment_confirmed_at IS NULL THEN
    v_reference := NULLIF(btrim(p_transfer_reference), '');
    IF COALESCE(p_collected_amount, 0) <> 0 OR v_reference IS NULL
      OR length(v_reference) > 120 OR v_reference ~ '[[:cntrl:]]'
    THEN RETURN jsonb_build_object('status',400,'error','TRANSFER_CONFIRMATION_REQUIRED'); END IF;
  ELSIF v_order.payment_status IS DISTINCT FROM 'paid' OR COALESCE(p_collected_amount,0) <> 0 THEN
    RETURN jsonb_build_object('status',400,'error','PAYMENT_NOT_CONFIRMED');
  END IF;

  UPDATE public.orders SET status='delivered',delivered_at=now(),updated_at=now(),payment_status='paid',
    payment_confirmed_at=CASE WHEN v_reference IS NOT NULL THEN now() ELSE v_order.payment_confirmed_at END,
    payment_reference=COALESCE(v_reference, v_order.payment_reference),
    courier_checklist=jsonb_build_object('collectedPayment',true,'collectedAmount',p_collected_amount,'arrivedAtCustomerOffice',true)
    WHERE id=p_order_id;
  DELETE FROM public.order_secrets WHERE order_id=p_order_id;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,before_state,after_state,source)
    VALUES(p_courier_id,'orders.delivered','orders',p_order_id::text,jsonb_build_object('status',v_order.status,'payment_status',v_order.payment_status),jsonb_build_object('status','delivered','payment_status','paid','collectedAmount',p_collected_amount,'transferConfirmed',v_reference IS NOT NULL),'order-delivery-api');
  RETURN jsonb_build_object('status',200,'ok',true);
END;
$function$;

REVOKE ALL ON FUNCTION public.complete_sangoub_delivery_v2(uuid, uuid, text, numeric, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_sangoub_delivery_v2(uuid, uuid, text, numeric, text)
TO service_role;
