-- Manual transfers can be prepared before payment. Only verified delivery records settle them.
CREATE FUNCTION public.sangoub_pending_manual_transfer(p_method text, p_status text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $sql$
  SELECT COALESCE(p_method IN ('instapay', 'vodafone_cash') AND p_status IN ('pending', 'failed'), false);
$sql$;
REVOKE ALL ON FUNCTION public.sangoub_pending_manual_transfer(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sangoub_pending_manual_transfer(text, text) TO service_role;
CREATE OR REPLACE FUNCTION public.update_sangoub_fulfillment(p_order_id uuid, p_store_id uuid, p_actor_id uuid, p_action text, p_next text DEFAULT NULL::text, p_checked_item_ids jsonb DEFAULT '[]'::jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_ticket public.order_fulfillments%ROWTYPE; v_all_ready boolean; v_expected_count integer; v_checked_count integer;
BEGIN
  IF p_action NOT IN ('prepare','report-issue','resolve-issue') THEN RAISE EXCEPTION 'INVALID_FULFILLMENT_ACTION' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  SELECT * INTO v_ticket FROM public.order_fulfillments WHERE order_id=p_order_id AND store_id=p_store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'FULFILLMENT_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF p_action='resolve-issue' THEN
    IF NOT EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id=ur.role_id WHERE ur.user_id=p_actor_id AND lower(COALESCE(r.name_en,r.name_ar,'')) IN ('super admin','مدير النظام','مدير المنظومة')) THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
    IF length(btrim(COALESCE(p_reason,'')))<5 OR length(p_reason)>500 THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE='22023'; END IF;
    UPDATE public.order_fulfillments SET issue_open=false,resolution=btrim(p_reason),updated_at=now() WHERE order_id=p_order_id AND store_id=p_store_id;
    INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,after_state,source) VALUES(p_actor_id,'fulfillment.issue.resolved','orders',p_order_id::text,jsonb_build_object('storeId',p_store_id,'reason',btrim(p_reason)),'operations-api');
    RETURN jsonb_build_object('ok',true);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id=ur.role_id WHERE ur.user_id=p_actor_id AND ur.store_id=p_store_id AND lower(COALESCE(r.name_en,r.name_ar,'')) IN ('store owner','store manager','kitchen & prep staff','مالك المتجر','مدير المتجر','طاقم المطبخ والتحضير'))
     AND NOT EXISTS(SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id=ur.role_id WHERE ur.user_id=p_actor_id AND lower(COALESCE(r.name_en,r.name_ar,'')) IN ('super admin','مدير النظام','مدير المنظومة')) THEN RAISE EXCEPTION 'STORE_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_action='report-issue' THEN
    IF length(btrim(COALESCE(p_reason,'')))<5 OR length(p_reason)>500 OR v_ticket.status='picked_up' THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE='22023'; END IF;
    UPDATE public.order_fulfillments SET issue=btrim(p_reason),issue_open=true,updated_at=now() WHERE order_id=p_order_id AND store_id=p_store_id;
    INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,after_state,source) VALUES(p_actor_id,'fulfillment.issue','orders',p_order_id::text,jsonb_build_object('storeId',p_store_id,'reason',btrim(p_reason)),'operations-api');
    RETURN jsonb_build_object('ok',true);
  END IF;
  IF p_next IS NULL OR p_next NOT IN ('preparing','ready') OR v_ticket.issue_open
    OR v_ticket.status IN ('picked_up','cancelled') OR v_order.status IN ('cancelled','delivered')
    OR NOT COALESCE((
      v_order.payment_method = 'cash'
      OR public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status)
      OR (v_order.payment_status = 'paid' AND v_order.payment_confirmed_at IS NOT NULL)
    ), false)
  THEN RAISE EXCEPTION 'FULFILLMENT_NOT_READY' USING ERRCODE='23514'; END IF;
  IF p_next='preparing' AND v_ticket.status<>'received' OR p_next='ready' AND v_ticket.status<>'preparing' THEN
    IF v_ticket.status=p_next THEN RETURN jsonb_build_object('ok',true,'alreadyApplied',true); END IF;
    RAISE EXCEPTION 'FULFILLMENT_STALE' USING ERRCODE='40001';
  END IF;
  IF p_next='ready' THEN
    SELECT count(*) INTO v_expected_count FROM jsonb_array_elements(v_ticket.items);
    SELECT count(DISTINCT value) INTO v_checked_count FROM jsonb_array_elements_text(p_checked_item_ids);
    IF jsonb_typeof(p_checked_item_ids)<>'array' OR v_expected_count<>v_checked_count OR EXISTS(
      SELECT 1 FROM jsonb_array_elements(v_ticket.items) WITH ORDINALITY item(value,idx)
      WHERE NOT (p_checked_item_ids ? COALESCE(item.value->>'id',(item.idx-1)::text))
    ) THEN RAISE EXCEPTION 'ITEM_CHECKLIST_REQUIRED' USING ERRCODE='22023'; END IF;
  END IF;
  UPDATE public.order_fulfillments SET status=p_next,checked_item_ids=CASE WHEN p_next='ready' THEN p_checked_item_ids ELSE '[]'::jsonb END,prepared_by=p_actor_id,ready_at=CASE WHEN p_next='ready' THEN now() ELSE ready_at END,updated_at=now()
    WHERE order_id=p_order_id AND store_id=p_store_id;
  SELECT bool_and(status IN ('ready','picked_up')) INTO v_all_ready FROM public.order_fulfillments WHERE order_id=p_order_id;
  UPDATE public.orders SET status=CASE WHEN p_next='ready' AND v_all_ready THEN 'ready' ELSE 'preparing' END,ready_at=CASE WHEN p_next='ready' AND v_all_ready THEN now() ELSE ready_at END,updated_at=now() WHERE id=p_order_id;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,after_state,source) VALUES(p_actor_id,'fulfillment.'||p_next,'orders',p_order_id::text,jsonb_build_object('storeId',p_store_id,'status',p_next),'operations-api');
  RETURN jsonb_build_object('ok',true,'orderStatus',CASE WHEN p_next='ready' AND v_all_ready THEN 'ready' ELSE 'preparing' END);
END $function$;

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

-- Retain the four-argument RPC for existing callers and keep one delivery implementation.
CREATE OR REPLACE FUNCTION public.complete_sangoub_delivery(
  p_order_id uuid, p_courier_id uuid, p_otp text, p_collected_amount numeric
) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.complete_sangoub_delivery_v2($1, $2, $3, $4, NULL);
$$;

CREATE OR REPLACE FUNCTION public.admin_update_sangoub_order(p_order_id uuid, p_actor_id uuid, p_order_status text DEFAULT NULL::text, p_courier_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_courier public.profiles%ROWTYPE;
  v_before_status text;
  v_before_courier uuid;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  v_before_status:=v_order.status;
  v_before_courier:=v_order.courier_id;
  IF p_order_status IS NULL AND p_courier_id IS NULL THEN RAISE EXCEPTION 'EMPTY_ORDER_CHANGE' USING ERRCODE='22023'; END IF;
  IF p_order_status IS NOT NULL AND p_order_status <> 'cancelled' THEN RAISE EXCEPTION 'ADMIN_ORDER_STATUS_RESTRICTED' USING ERRCODE='23514'; END IF;
  IF p_order_status='cancelled' AND p_courier_id IS NOT NULL THEN RAISE EXCEPTION 'INVALID_ORDER_CHANGE' USING ERRCODE='22023'; END IF;

  IF p_courier_id IS NOT NULL THEN
    IF v_order.status <> 'ready' OR NOT COALESCE((v_order.payment_method = 'cash' OR public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status)
      OR (v_order.payment_status = 'paid' AND v_order.payment_confirmed_at IS NOT NULL)), false) THEN
      RAISE EXCEPTION 'ORDER_NOT_READY_FOR_ASSIGNMENT' USING ERRCODE='23514';
    END IF;
    IF v_order.fulfillment_version=2 AND (
      NOT EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id=p_order_id)
      OR EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id=p_order_id AND (status<>'ready' OR issue_open))
    ) THEN RAISE EXCEPTION 'FULFILLMENT_NOT_READY' USING ERRCODE='23514'; END IF;
    SELECT * INTO v_courier FROM public.profiles WHERE id=p_courier_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'COURIER_PROFILE_NOT_FOUND' USING ERRCODE='P0002'; END IF;
    UPDATE public.orders SET courier_id=p_courier_id,courier_name=v_courier.full_name,courier_phone=v_courier.phone,updated_at=now()
      WHERE id=p_order_id RETURNING * INTO v_order;
  END IF;

  IF p_order_status='cancelled' THEN
    IF v_order.status IN ('delivered','cancelled') THEN RAISE EXCEPTION 'ORDER_ALREADY_CLOSED' USING ERRCODE='23514'; END IF;
    IF v_order.payment_method<>'cash' AND v_order.payment_status='paid' THEN RAISE EXCEPTION 'PAID_ORDER_REFUND_REQUIRED' USING ERRCODE='23514'; END IF;
    IF v_order.fulfillment_version=2 THEN
      IF EXISTS (SELECT 1 FROM public.order_fulfillments WHERE order_id=p_order_id AND status='picked_up') THEN
        RAISE EXCEPTION 'ORDER_ITEMS_ALREADY_PICKED_UP' USING ERRCODE='23514';
      END IF;
      UPDATE public.order_fulfillments SET status='cancelled',updated_at=now() WHERE order_id=p_order_id AND status<>'cancelled';
    END IF;
    UPDATE public.orders SET status='cancelled',updated_at=now() WHERE id=p_order_id RETURNING * INTO v_order;
  END IF;

  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,before_state,after_state,source)
  VALUES(p_actor_id,CASE WHEN p_order_status='cancelled' THEN 'orders.cancelled' ELSE 'orders.courier.assigned' END,
    'orders',p_order_id::text,jsonb_build_object('status',v_before_status,'courier_id',v_before_courier),
    jsonb_build_object('status',v_order.status,'courier_id',v_order.courier_id),'admin-data-api');
  RETURN jsonb_build_object('id',v_order.id,'status',v_order.status,'courier_id',v_order.courier_id,
    'courier_name',v_order.courier_name,'courier_phone',v_order.courier_phone,'updated_at',v_order.updated_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.depart_sangoub_order(p_order_id uuid, p_courier_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',404,'error','ORDER_NOT_FOUND'); END IF;
  IF v_order.courier_id IS DISTINCT FROM p_courier_id THEN RETURN jsonb_build_object('status',403,'error','NOT_ASSIGNED'); END IF;
  IF v_order.status='with_courier' THEN RETURN jsonb_build_object('status',200,'ok',true); END IF;
  IF v_order.status <> 'ready' OR NOT COALESCE((v_order.payment_method = 'cash' OR v_order.payment_status = 'paid'
      OR public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status)), false)
    OR NOT EXISTS(SELECT 1 FROM public.order_fulfillments WHERE order_id=p_order_id)
    OR EXISTS(SELECT 1 FROM public.order_fulfillments WHERE order_id=p_order_id AND status <> 'picked_up')
    THEN RETURN jsonb_build_object('status',409,'error','PICKUP_INCOMPLETE'); END IF;
  UPDATE public.orders SET status='with_courier',departed_at=now(),updated_at=now() WHERE id=p_order_id;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,before_state,after_state,source)
    VALUES(p_courier_id,'orders.departed','orders',p_order_id::text,jsonb_build_object('status',v_order.status),jsonb_build_object('status','with_courier'),'operations-api');
  RETURN jsonb_build_object('status',200,'ok',true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pickup_sangoub_order_store(p_order_id uuid, p_store_id uuid, p_courier_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_ticket public.order_fulfillments%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',404,'error','ORDER_NOT_FOUND'); END IF;
  IF v_order.courier_id IS DISTINCT FROM p_courier_id THEN RETURN jsonb_build_object('status',403,'error','NOT_ASSIGNED'); END IF;
  SELECT * INTO v_ticket FROM public.order_fulfillments WHERE order_id=p_order_id AND store_id=p_store_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status',404,'error','STORE_NOT_ASSIGNED'); END IF;
  IF v_ticket.status='picked_up' AND v_ticket.picked_up_by=p_courier_id THEN RETURN jsonb_build_object('status',200,'ok',true); END IF;
  IF v_order.status <> 'ready' OR v_ticket.status <> 'ready' OR v_ticket.issue_open OR NOT COALESCE((v_order.payment_method = 'cash' OR v_order.payment_status = 'paid'
      OR public.sangoub_pending_manual_transfer(v_order.payment_method, v_order.payment_status)), false)
    THEN RETURN jsonb_build_object('status',409,'error','STORE_NOT_READY'); END IF;
  UPDATE public.order_fulfillments SET status='picked_up',picked_up_by=p_courier_id,picked_up_at=now(),updated_at=now()
    WHERE order_id=p_order_id AND store_id=p_store_id;
  UPDATE public.orders SET picked_up_store_ids=array_append(picked_up_store_ids,p_store_id),updated_at=now()
    WHERE id=p_order_id AND NOT (p_store_id=ANY(picked_up_store_ids));
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,after_state,source)
    VALUES(p_courier_id,'fulfillment.picked_up','orders',p_order_id::text,jsonb_build_object('storeId',p_store_id),'operations-api');
  RETURN jsonb_build_object('status',200,'ok',true);
END;
$function$;
