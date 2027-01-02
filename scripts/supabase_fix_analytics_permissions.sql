-- ==============================================================================
-- SanGoub Analytics Tables Permission Fix
-- Keeps raw visitor IP/hash table (site_visitors) secure.
-- ==============================================================================

-- Visitor figures: read by the administration only. The rules are in
-- supabase/migrations/20270111090000_visitor_stats_admin_only.sql

-- 1. Ensure initial totals row exists so queries never return empty
INSERT INTO public.site_visitor_totals (id, visitors, started_at, analytics_started_at)
VALUES (true, 0, now(), now())
ON CONFLICT (id) DO NOTHING;

-- 2. Grant execute on the visit recording RPC function
GRANT EXECUTE ON FUNCTION public.record_sangoub_site_visit(text, date, text, text) TO anon, authenticated;

