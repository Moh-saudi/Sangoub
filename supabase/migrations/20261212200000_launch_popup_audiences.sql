-- Launch popups aimed at an audience: new customers, guests, customers by
-- last order value or time since it, and delivery zone or location text.
-- The popups themselves live in app_content.content.launchPopups (public).
-- Order history stays on the server: launch_popups_for_me answers only for
-- the caller, and launch_popup_audience_size gives admins a count.

CREATE OR REPLACE FUNCTION sangoub_private.launch_audience_matches(
  p_audience jsonb,
  p_signed_in boolean,
  p_orders integer,
  p_last_total numeric,
  p_last_at timestamptz,
  p_lat double precision,
  p_lng double precision,
  p_place text,
  p_zones jsonb
) RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  v_segment text := coalesce(p_audience->>'segment', 'all');
  v_zone jsonb;
  v_in_zone boolean := false;
  v_lat0 double precision;
  v_lng0 double precision;
  v_distance double precision;
BEGIN
  IF p_audience IS NULL OR jsonb_typeof(p_audience) <> 'object' THEN
    RETURN true;
  END IF;

  IF v_segment = 'guest' AND p_signed_in THEN RETURN false; END IF;
  IF v_segment = 'new' AND (NOT p_signed_in OR p_orders > 0) THEN RETURN false; END IF;
  IF v_segment = 'customers' AND (NOT p_signed_in OR p_orders = 0) THEN RETURN false; END IF;
  IF v_segment NOT IN ('all', 'guest', 'new', 'customers') THEN RETURN false; END IF;

  IF jsonb_typeof(p_audience->'lastOrderMin') = 'number'
     AND (p_last_total IS NULL OR p_last_total < (p_audience->>'lastOrderMin')::numeric) THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(p_audience->'lastOrderMax') = 'number'
     AND (p_last_total IS NULL OR p_last_total > (p_audience->>'lastOrderMax')::numeric) THEN
    RETURN false;
  END IF;
  IF jsonb_typeof(p_audience->'inactiveDays') = 'number'
     AND (p_last_at IS NULL OR p_last_at > now() - make_interval(days => (p_audience->>'inactiveDays')::integer)) THEN
    RETURN false;
  END IF;

  IF jsonb_typeof(p_audience->'zoneIds') = 'array' AND jsonb_array_length(p_audience->'zoneIds') > 0 THEN
    IF p_lat IS NULL OR p_lng IS NULL OR jsonb_typeof(p_zones) <> 'array' THEN RETURN false; END IF;
    FOR v_zone IN SELECT value FROM jsonb_array_elements(p_zones) LOOP
      CONTINUE WHEN NOT (p_audience->'zoneIds' ? (v_zone->>'id'));
      CONTINUE WHEN coalesce((v_zone->>'active')::boolean, true) = false;
      CONTINUE WHEN jsonb_typeof(v_zone->'center') <> 'array' OR jsonb_typeof(v_zone->'radiusMeters') <> 'number';
      v_lat0 := (v_zone->'center'->>0)::double precision;
      v_lng0 := (v_zone->'center'->>1)::double precision;
      v_distance := 2 * 6371000 * asin(sqrt(
        power(sin(radians(p_lat - v_lat0) / 2), 2)
        + cos(radians(v_lat0)) * cos(radians(p_lat)) * power(sin(radians(p_lng - v_lng0) / 2), 2)
      ));
      IF v_distance <= (v_zone->>'radiusMeters')::double precision THEN
        v_in_zone := true;
        EXIT;
      END IF;
    END LOOP;
    IF NOT v_in_zone THEN RETURN false; END IF;
  END IF;

  IF coalesce(p_audience->>'locationText', '') <> ''
     AND strpos(lower(coalesce(p_place, '')), lower(p_audience->>'locationText')) = 0 THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION sangoub_private.launch_audience_matches(jsonb, boolean, integer, numeric, timestamptz, double precision, double precision, text, jsonb) FROM PUBLIC, anon, authenticated;

-- The active popups whose audience matches the caller, highest priority
-- first, without their audience rules. The app passes the delivery point it
-- has selected; a signed-in customer without one is placed at the last
-- order's delivery point.
CREATE OR REPLACE FUNCTION public.launch_popups_for_me(
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_location text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_content jsonb;
  v_popups jsonb;
  v_zones jsonb;
  v_orders integer := 0;
  v_last_total numeric;
  v_last_at timestamptz;
  v_last_lat double precision;
  v_last_lng double precision;
  v_last_place text;
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_place text := left(btrim(coalesce(p_location, '')), 300);
  v_popup jsonb;
  v_result jsonb := '[]'::jsonb;
BEGIN
  SELECT content INTO v_content FROM public.app_content WHERE id;
  v_popups := CASE
    WHEN jsonb_typeof(v_content->'launchPopups') = 'array' THEN v_content->'launchPopups'
    WHEN jsonb_typeof(v_content->'launchPopup') = 'object' THEN jsonb_build_array(v_content->'launchPopup')
    ELSE '[]'::jsonb
  END;
  IF jsonb_array_length(v_popups) = 0 THEN RETURN '[]'::jsonb; END IF;

  IF v_lat IS NULL OR v_lng IS NULL OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180 THEN
    v_lat := NULL;
    v_lng := NULL;
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT count(*) INTO v_orders FROM public.orders
    WHERE customer_id = v_uid AND status NOT IN ('cancelled', 'canceled', 'rejected', 'failed');
    SELECT total_amount, created_at, delivery_lat, delivery_lng, coalesce(nullif(delivery_ministry, ''), delivery_address)
      INTO v_last_total, v_last_at, v_last_lat, v_last_lng, v_last_place
    FROM public.orders
    WHERE customer_id = v_uid AND status NOT IN ('cancelled', 'canceled', 'rejected', 'failed')
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;
  IF v_lat IS NULL THEN
    v_lat := v_last_lat;
    v_lng := v_last_lng;
  END IF;
  IF v_place = '' THEN v_place := coalesce(v_last_place, ''); END IF;

  SELECT config->'zones' INTO v_zones FROM public.delivery_service_coverage WHERE id;

  FOR v_popup IN
    SELECT value FROM jsonb_array_elements(v_popups)
    ORDER BY CASE WHEN value->>'priority' ~ '^[0-9]{1,3}$' THEN (value->>'priority')::integer ELSE 0 END DESC,
             value->>'id' DESC
  LOOP
    BEGIN
      CONTINUE WHEN coalesce(v_popup->>'enabled', 'false') <> 'true';
      CONTINUE WHEN coalesce(v_popup->>'imageUrl', '') = '';
      CONTINUE WHEN now() < (v_popup->>'startsAt')::timestamptz OR now() > (v_popup->>'endsAt')::timestamptz;
      CONTINUE WHEN NOT sangoub_private.launch_audience_matches(
        v_popup->'audience', v_uid IS NOT NULL, v_orders, v_last_total, v_last_at,
        v_lat, v_lng, v_place, v_zones
      );
      v_result := v_result || jsonb_build_array(v_popup - 'audience');
    EXCEPTION WHEN others THEN
      -- A malformed popup is skipped; the others still show.
      NULL;
    END;
  END LOOP;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.launch_popups_for_me(double precision, double precision, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.launch_popups_for_me(double precision, double precision, text) TO anon, authenticated, service_role;

-- For the dashboard: how many known customers an audience reaches now.
-- Customers are customer accounts plus anyone who has ordered; location
-- conditions use the last order's delivery point. Guests are not counted.
CREATE OR REPLACE FUNCTION public.launch_popup_audience_size(p_audience jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_zones jsonb;
  v_total integer;
  v_matched integer;
BEGIN
  IF NOT (SELECT sangoub_private.is_system_admin()) THEN
    RAISE EXCEPTION 'LAUNCH_POPUP_ADMIN_ONLY' USING ERRCODE = '42501';
  END IF;
  IF p_audience IS NOT NULL AND jsonb_typeof(p_audience) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_AUDIENCE' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_audience->>'segment', 'all') = 'guest' THEN
    RETURN jsonb_build_object('matched', NULL, 'total', NULL, 'guests', true);
  END IF;

  SELECT config->'zones' INTO v_zones FROM public.delivery_service_coverage WHERE id;

  WITH customers AS (
    SELECT p.id FROM public.profiles p
    WHERE p.role IN ('employee', 'customer', 'client', 'user') AND p.store_id IS NULL
    UNION
    SELECT o.customer_id FROM public.orders o WHERE o.customer_id IS NOT NULL
  ), facts AS (
    SELECT c.id,
      (SELECT count(*) FROM public.orders o
        WHERE o.customer_id = c.id AND o.status NOT IN ('cancelled', 'canceled', 'rejected', 'failed'))::integer AS orders,
      last.total_amount, last.created_at, last.delivery_lat, last.delivery_lng, last.place
    FROM customers c
    LEFT JOIN LATERAL (
      SELECT o.total_amount, o.created_at, o.delivery_lat, o.delivery_lng,
             coalesce(nullif(o.delivery_ministry, ''), o.delivery_address) AS place
      FROM public.orders o
      WHERE o.customer_id = c.id AND o.status NOT IN ('cancelled', 'canceled', 'rejected', 'failed')
      ORDER BY o.created_at DESC
      LIMIT 1
    ) last ON true
  )
  SELECT count(*),
         count(*) FILTER (WHERE sangoub_private.launch_audience_matches(
           p_audience, true, orders, total_amount, created_at,
           delivery_lat, delivery_lng, place, v_zones))
    INTO v_total, v_matched
  FROM facts;

  RETURN jsonb_build_object('matched', v_matched, 'total', v_total, 'guests', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.launch_popup_audience_size(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.launch_popup_audience_size(jsonb) TO authenticated, service_role;
