-- Harden Supabase Security Advisor warnings:
--   1. Helper sangoub_private.can_manage_store(uuid) for store-scoped RLS
--   2. Fix function_search_path_mutable (0011) on trigger/helper functions
--   3. Revoke public RPC EXECUTE on internal SECURITY DEFINER triggers (0028 / 0029)
--   4. Move pg_trgm extension out of public schema (0014)
--   5. Replace permissive USING/WITH CHECK (true) RLS policies (0024)
--   6. Drop broad storage listing policy on catalog-images bucket (0025)

CREATE SCHEMA IF NOT EXISTS sangoub_private;
REVOKE ALL ON SCHEMA sangoub_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA sangoub_private TO authenticated;

-- 1. Store management helper (supports owner_id, user_roles, and profiles.store_id)
CREATE OR REPLACE FUNCTION sangoub_private.can_manage_store(target_store uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT target_store IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.stores store
      WHERE store.id = target_store
        AND store.owner_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM public.user_roles assignment
      JOIN public.roles role ON role.id = assignment.role_id
      WHERE assignment.user_id = (SELECT auth.uid())
        AND assignment.store_id = target_store
        AND lower(coalesce(role.name_en, role.name_ar, '')) IN (
          'store owner', 'store manager', 'merchant', 'restaurant',
          'صاحب متجر', 'مدير متجر'
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles prof
      WHERE prof.id = (SELECT auth.uid())
        AND prof.store_id = target_store
        AND lower(coalesce(prof.role, '')) IN (
          'merchant', 'restaurant', 'store_owner', 'store_manager'
        )
    )
  );
$$;

REVOKE ALL ON FUNCTION sangoub_private.can_manage_store(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION sangoub_private.can_manage_store(uuid) TO authenticated;

-- 2. Fix 0011_function_search_path_mutable without breaking unqualified references
DO $$
BEGIN
  IF to_regprocedure('public.check_user_permission(uuid, text, uuid)') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.check_user_permission(uuid, text, uuid) SET search_path = public, pg_temp';
  END IF;
  IF to_regprocedure('public.handle_customer_registration()') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.handle_customer_registration() SET search_path = public, pg_temp';
  END IF;
  IF to_regprocedure('public.handle_new_user()') IS NOT NULL THEN
    EXECUTE 'ALTER FUNCTION public.handle_new_user() SET search_path = public, pg_temp';
  END IF;
END $$;

-- 3. Fix 0028 / 0029 for internal trigger and maintenance functions
--    (Client-called RPCs like launch_popups_for_me, record_launch_popup_event,
--     record_sangoub_site_visit, customer_order_courier_contact,
--     launch_popup_audience_size, launch_popup_stats_summary, and
--     save_sangoub_app_content are intentionally kept executable.)
DO $$
DECLARE
  v_used_in_policy boolean := false;
BEGIN
  IF to_regprocedure('public.handle_customer_registration()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_customer_registration() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.handle_new_user()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
  IF to_regprocedure('public.check_user_permission(uuid, text, uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.check_user_permission(uuid, text, uuid) FROM PUBLIC, anon';
    SELECT EXISTS (
      SELECT 1
      FROM pg_policies
      WHERE schemaname = 'public'
        AND (
          coalesce(qual, '') ILIKE '%check_user_permission%'
          OR coalesce(with_check, '') ILIKE '%check_user_permission%'
        )
    ) INTO v_used_in_policy;
    IF NOT v_used_in_policy THEN
      EXECUTE 'REVOKE EXECUTE ON FUNCTION public.check_user_permission(uuid, text, uuid) FROM authenticated';
    END IF;
  END IF;
END $$;

-- 4. Move pg_trgm extension out of public (0014_extension_in_public)
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO postgres, anon, authenticated, service_role;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension ext
    JOIN pg_namespace ns ON ns.oid = ext.extnamespace
    WHERE ext.extname = 'pg_trgm'
      AND ns.nspname = 'public'
  ) THEN
    EXECUTE 'ALTER EXTENSION pg_trgm SET SCHEMA extensions';
  END IF;
END $$;

-- 5. Lock down overly permissive RLS policies (0024_permissive_rls_policy)

-- 5a. public.orders
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public update orders" ON public.orders;
DROP POLICY IF EXISTS "Users can insert own orders" ON public.orders;
DROP POLICY IF EXISTS "Participants update orders" ON public.orders;

REVOKE INSERT, UPDATE, DELETE ON public.orders FROM anon;
REVOKE INSERT ON public.orders FROM authenticated;

CREATE POLICY "Participants update orders" ON public.orders
  FOR UPDATE TO authenticated
  USING (
    customer_id = (SELECT auth.uid())
    OR courier_id = (SELECT auth.uid())
    OR (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_read_store_order(store_id, store_ids)
  )
  WITH CHECK (
    customer_id = (SELECT auth.uid())
    OR courier_id = (SELECT auth.uid())
    OR (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_read_store_order(store_id, store_ids)
  );

CREATE OR REPLACE FUNCTION sangoub_private.guard_customer_order_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF current_setting('role', true) NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF v_actor IS NOT NULL AND (
       OLD.courier_id IS NOT DISTINCT FROM v_actor
       OR sangoub_private.is_system_admin()
       OR sangoub_private.can_read_store_order(OLD.store_id, OLD.store_ids)
     ) THEN
    RETURN NEW;
  END IF;

  IF (to_jsonb(NEW) - 'notes' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'notes' - 'updated_at') THEN
    RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION sangoub_private.guard_customer_order_fields() FROM PUBLIC;

DROP TRIGGER IF EXISTS guard_customer_order_fields ON public.orders;
CREATE TRIGGER guard_customer_order_fields
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION sangoub_private.guard_customer_order_fields();

-- 5b. public.order_items
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public update order_items" ON public.order_items;
DROP POLICY IF EXISTS "Users can insert own order items" ON public.order_items;
DROP POLICY IF EXISTS "Admin manages order items" ON public.order_items;

REVOKE INSERT, UPDATE, DELETE ON public.order_items FROM anon;

CREATE POLICY "Admin manages order items" ON public.order_items
  FOR ALL TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

-- 5c. public.stores
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public update stores" ON public.stores;
DROP POLICY IF EXISTS "Authorized staff update stores" ON public.stores;

REVOKE INSERT, UPDATE, DELETE ON public.stores FROM anon;

CREATE POLICY "Authorized staff update stores" ON public.stores
  FOR UPDATE TO authenticated
  USING (
    (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_manage_store(id)
  )
  WITH CHECK (
    (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_manage_store(id)
  );

-- 5d. public.products
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public insert products" ON public.products;
DROP POLICY IF EXISTS "Allow public update products" ON public.products;
DROP POLICY IF EXISTS "Public update products" ON public.products;
DROP POLICY IF EXISTS "Authorized staff insert products" ON public.products;
DROP POLICY IF EXISTS "Authorized staff update products" ON public.products;

REVOKE INSERT, UPDATE, DELETE ON public.products FROM anon;

CREATE POLICY "Authorized staff insert products" ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_manage_store(store_id)
  );

CREATE POLICY "Authorized staff update products" ON public.products
  FOR UPDATE TO authenticated
  USING (
    (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_manage_store(store_id)
  )
  WITH CHECK (
    (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_manage_store(store_id)
  );

-- 5e. public.audit_logs
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authenticated users insert audit logs" ON public.audit_logs;

CREATE POLICY "Authenticated users insert audit logs" ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IS NOT NULL
    AND (
      actor_id IS NULL
      OR actor_id = (SELECT auth.uid())
      OR (SELECT sangoub_private.is_system_admin())
    )
  );

-- 6. Remove broad listing SELECT policy on public storage bucket (0025_public_bucket_allows_listing)
--    Public buckets still serve object URLs directly without allowing directory listing.
DROP POLICY IF EXISTS "Public access to catalog images" ON storage.objects;
