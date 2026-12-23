-- Keep what the invoice needs at the moment of ordering:
--   order_items.original_price  the unit price before an offer, when the item was on offer.
--   orders.store_snapshots      each store's share of the order (items, discount, delivery,
--                               service fee, tax), so a store's invoice shows its own figures.
-- Both are nullable: older orders keep working and show what they had before.

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS original_price numeric(12,2)
  CHECK (original_price IS NULL OR original_price >= 0);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS store_snapshots jsonb
  CHECK (store_snapshots IS NULL OR jsonb_typeof(store_snapshots) = 'array');

CREATE OR REPLACE FUNCTION public.create_sangoub_order(p_customer_id uuid, p_request_id text, p_order jsonb, p_items jsonb, p_otp text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_existing public.orders%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_count integer;
  v_coupon public.coupons%ROWTYPE;
  v_coupon_code text := NULLIF(p_order->>'couponCode','');
BEGIN
  IF p_customer_id IS NULL OR p_request_id IS NULL OR length(p_request_id) > 128 OR p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ORDER_INPUT' USING ERRCODE = '22023';
  END IF;
  IF p_otp !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'INVALID_OTP' USING ERRCODE = '22023'; END IF;

  SELECT * INTO v_existing FROM public.orders
  WHERE customer_id = p_customer_id AND client_request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('created', false, 'order', to_jsonb(v_existing));
  END IF;

  INSERT INTO public.order_limits(customer_id,window_started_at,request_count)
  VALUES (p_customer_id,now(),1)
  ON CONFLICT (customer_id) DO UPDATE SET
    window_started_at = CASE WHEN public.order_limits.window_started_at < now() - interval '24 hours' THEN now() ELSE public.order_limits.window_started_at END,
    request_count = CASE WHEN public.order_limits.window_started_at < now() - interval '24 hours' THEN 1 ELSE public.order_limits.request_count + 1 END
  RETURNING request_count INTO v_count;
  IF v_count > 30 THEN RAISE EXCEPTION 'ORDER_RATE_LIMIT' USING ERRCODE = 'P0001'; END IF;

  IF v_coupon_code IS NOT NULL THEN
    SELECT * INTO v_coupon FROM public.coupons WHERE code = v_coupon_code FOR UPDATE;
    IF NOT FOUND OR NOT v_coupon.active OR (v_coupon.starts_at IS NOT NULL AND v_coupon.starts_at > now())
       OR (v_coupon.expires_at IS NOT NULL AND v_coupon.expires_at <= now())
       OR (v_coupon.max_uses IS NOT NULL AND v_coupon.used_count >= v_coupon.max_uses)
       OR COALESCE((p_order->>'subtotal')::numeric,0) < v_coupon.min_order THEN
      RAISE EXCEPTION 'COUPON_UNAVAILABLE' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.coupons SET used_count = used_count + 1, updated_at = now() WHERE code = v_coupon_code;
  END IF;

  INSERT INTO public.orders (
    customer_id,client_request_id,order_number,customer_name,customer_phone,store_id,store_ids,restaurant_name,
    status,subtotal,delivery_fee,total_amount,discount,tip,tax_total,included_tax,additional_tax,
    delivery_address,delivery_lat,delivery_lng,coordinates,delivery_ministry,delivery_floor,delivery_room,
    payment_method,payment_status,notes,coupon_code,kitchen_status,fulfillment_version,estimated_delivery,
    is_scheduled,scheduled_delivery_time,store_snapshots,created_at,updated_at
  ) VALUES (
    p_customer_id,p_request_id,NULLIF(p_order->>'orderNumber',''),NULLIF(p_order->>'profileName',''),NULLIF(p_order->>'phone',''),
    (p_order->'storeIds'->>0)::uuid,ARRAY(SELECT jsonb_array_elements_text(p_order->'storeIds')::uuid),
    NULLIF(p_order->>'restaurantName',''),COALESCE(NULLIF(p_order->>'orderStatus',''),'received'),
    COALESCE((p_order->>'subtotal')::numeric,0),COALESCE((p_order->>'deliveryFee')::numeric,0),COALESCE((p_order->>'total')::numeric,0),
    COALESCE((p_order->>'discount')::numeric,0),COALESCE((p_order->>'tip')::numeric,0),COALESCE((p_order->>'taxTotal')::numeric,0),
    COALESCE((p_order->>'includedTax')::numeric,0),COALESCE((p_order->>'additionalTax')::numeric,0),
    NULLIF(p_order->>'deliveryAddress',''),(p_order->'coordinates'->>'latitude')::double precision,(p_order->'coordinates'->>'longitude')::double precision,
    NULLIF(p_order->'coordinates','null'::jsonb),NULLIF(p_order->>'ministry',''),NULLIF(p_order->>'floorNumber',''),NULLIF(p_order->>'roomNumber',''),
    COALESCE(NULLIF(p_order->>'paymentMethod',''),'cash'),
    CASE WHEN p_order->>'paymentMethod' = 'cash' THEN 'cash_on_delivery' ELSE 'pending' END,
    NULLIF(p_order->>'notes',''),v_coupon_code,COALESCE(p_order->'kitchenStatus','{}'::jsonb),2,
    NULLIF(p_order->>'estimatedDelivery',''),COALESCE((p_order->>'isScheduled')::boolean,false),NULLIF(p_order->>'scheduledDeliveryTime',''),
    CASE WHEN jsonb_typeof(p_order->'storeSnapshots') = 'array' THEN p_order->'storeSnapshots' END,
    now(),now()
  ) RETURNING * INTO v_order;

  INSERT INTO public.order_items(order_id,product_id,product_name,price,quantity,selected_options,store_id,extra_price,notes,original_price)
  SELECT v_order.id,NULLIF(item->'product'->>'id','')::uuid,
    COALESCE(item->'product'->>'name','صنف'),COALESCE((item->'product'->>'price')::numeric,0),
    COALESCE((item->>'quantity')::integer,1),COALESCE(item->'selectedOptions','{}'::jsonb),
    NULLIF(item->'product'->>'storeId','')::uuid,COALESCE((item->>'extraPrice')::numeric,0),NULLIF(item->>'notes',''),
    CASE WHEN jsonb_typeof(item->'product'->'originalPrice') = 'number'
          AND (item->'product'->>'originalPrice')::numeric > COALESCE((item->'product'->>'price')::numeric,0)
         THEN round((item->'product'->>'originalPrice')::numeric, 2) END
  FROM jsonb_array_elements(p_items) AS item;

  INSERT INTO public.order_fulfillments(order_id,store_id,items)
  SELECT v_order.id,(item->'product'->>'storeId')::uuid,jsonb_agg(item)
  FROM jsonb_array_elements(p_items) AS item
  GROUP BY (item->'product'->>'storeId')::uuid;

  INSERT INTO public.order_secrets(order_id,otp_code) VALUES(v_order.id,p_otp);
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,after_state,source)
    VALUES(p_customer_id,'orders.create','orders',v_order.id::text,jsonb_build_object('status',v_order.status,'total',v_order.total_amount),'orders-api');
  RETURN jsonb_build_object('created', true, 'order', to_jsonb(v_order));
END;
$function$;
