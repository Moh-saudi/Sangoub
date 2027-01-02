-- ==============================================================================
-- SanGoub Fix: Permissions for App Content (Slider/Banners) & Site Analytics
-- Run this once in Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. APP CONTENT (Slider, Banners, Home layout, Category overrides)
-- Everyone reads it, only the administration changes it (same code as the button in the dashboard)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_content TO authenticated;
GRANT SELECT ON public.app_content TO anon;

ALTER TABLE public.app_content ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated all app_content" ON public.app_content;
DROP POLICY IF EXISTS "Admin writes app_content" ON public.app_content;
CREATE POLICY "Admin writes app_content" ON public.app_content
  FOR ALL TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

DROP POLICY IF EXISTS "Public read app_content" ON public.app_content;
CREATE POLICY "Public read app_content" ON public.app_content
  FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.app_content (id, content) VALUES (true, '{}'::jsonb) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.save_sangoub_app_content(p_content jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (SELECT sangoub_private.is_system_admin()) THEN
    RAISE EXCEPTION 'APP_CONTENT_ADMIN_ONLY' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.app_content (id, content, updated_at)
  VALUES (true, p_content, now())
  ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, updated_at = now();
  RETURN p_content;
END;
$$;
REVOKE ALL ON FUNCTION public.save_sangoub_app_content(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_sangoub_app_content(jsonb) TO authenticated;

-- 2. SITE VISITOR STATS (Analytics Dashboard)
-- Visitor figures: read by the administration only. The rules are in
-- supabase/migrations/20270111090000_visitor_stats_admin_only.sql

INSERT INTO public.site_visitor_totals (id, visitors, started_at, analytics_started_at)
VALUES (true, 0, now(), now())
ON CONFLICT (id) DO NOTHING;

GRANT EXECUTE ON FUNCTION public.record_sangoub_site_visit(text, date, text, text) TO anon, authenticated;

