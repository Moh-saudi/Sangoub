-- Fix Supabase Linter 0010_security_definer_view on public.vw_store_catalog.
-- All underlying tables (store_offers, master_spu, product_modifier_groups) already have SELECT RLS policies.
DO $$
BEGIN
  IF to_regclass('public.vw_store_catalog') IS NOT NULL THEN
    EXECUTE 'ALTER VIEW public.vw_store_catalog SET (security_invoker = true)';
  END IF;
END $$;
