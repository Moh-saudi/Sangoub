-- Daily view and tap counts for each launch popup, for the dashboard.
-- The customer app records an event; only admins read the totals.

CREATE TABLE IF NOT EXISTS public.launch_popup_stats (
  popup_id text NOT NULL,
  day date NOT NULL,
  views integer NOT NULL DEFAULT 0,
  taps integer NOT NULL DEFAULT 0,
  PRIMARY KEY (popup_id, day)
);

ALTER TABLE public.launch_popup_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.launch_popup_stats FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.launch_popup_stats TO service_role;

-- Counts one view or tap of a popup that exists in app content; anything
-- else is ignored, so random ids cannot fill the table.
CREATE OR REPLACE FUNCTION public.record_launch_popup_event(p_popup_id text, p_event text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_content jsonb;
  v_known boolean;
BEGIN
  IF p_event NOT IN ('view', 'tap') OR p_popup_id IS NULL OR p_popup_id !~ '^[A-Za-z0-9_.-]{1,64}$' THEN
    RETURN;
  END IF;
  SELECT content INTO v_content FROM public.app_content WHERE id;
  SELECT EXISTS (
    SELECT 1 FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(v_content->'launchPopups') = 'array' THEN v_content->'launchPopups'
        WHEN jsonb_typeof(v_content->'launchPopup') = 'object' THEN jsonb_build_array(v_content->'launchPopup')
        ELSE '[]'::jsonb
      END) AS popup
    WHERE popup->>'id' = p_popup_id
  ) INTO v_known;
  IF NOT v_known THEN RETURN; END IF;

  INSERT INTO public.launch_popup_stats AS s (popup_id, day, views, taps)
  VALUES (
    p_popup_id,
    (now() AT TIME ZONE 'Africa/Cairo')::date,
    CASE WHEN p_event = 'view' THEN 1 ELSE 0 END,
    CASE WHEN p_event = 'tap' THEN 1 ELSE 0 END
  )
  ON CONFLICT (popup_id, day) DO UPDATE SET
    views = s.views + EXCLUDED.views,
    taps = s.taps + EXCLUDED.taps;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_launch_popup_event(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_launch_popup_event(text, text) TO anon, authenticated, service_role;

-- Totals per popup, all time and today (Cairo), for admins.
CREATE OR REPLACE FUNCTION public.launch_popup_stats_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT sangoub_private.is_system_admin() THEN
    RAISE EXCEPTION 'LAUNCH_POPUP_ADMIN_ONLY' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_object_agg(popup_id, jsonb_build_object(
      'views', views, 'taps', taps, 'viewsToday', views_today, 'tapsToday', taps_today))
    FROM (
      SELECT popup_id,
        sum(views)::integer AS views,
        sum(taps)::integer AS taps,
        coalesce(sum(views) FILTER (WHERE day = (now() AT TIME ZONE 'Africa/Cairo')::date), 0)::integer AS views_today,
        coalesce(sum(taps) FILTER (WHERE day = (now() AT TIME ZONE 'Africa/Cairo')::date), 0)::integer AS taps_today
      FROM public.launch_popup_stats
      GROUP BY popup_id
    ) totals
  ), '{}'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.launch_popup_stats_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.launch_popup_stats_summary() TO authenticated, service_role;
