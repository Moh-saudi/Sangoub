-- Optimize Supabase Performance Advisor warnings:
--   1. 0003_auth_rls_initplan: wrap auth.uid() / auth helpers in scalar subselects
--   2. 0006_multiple_permissive_policies: consolidate duplicate policies and split admin write policies from public SELECT

-- 1. public.user_saved_cards
DROP POLICY IF EXISTS "Users can view their own saved cards" ON public.user_saved_cards;
DROP POLICY IF EXISTS "Users can insert their own saved cards" ON public.user_saved_cards;
DROP POLICY IF EXISTS "Users can update their own saved cards" ON public.user_saved_cards;
DROP POLICY IF EXISTS "Users can delete their own saved cards" ON public.user_saved_cards;

CREATE POLICY "Users can view their own saved cards" ON public.user_saved_cards
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can insert their own saved cards" ON public.user_saved_cards
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update their own saved cards" ON public.user_saved_cards
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can delete their own saved cards" ON public.user_saved_cards
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 2. public.user_roles
DROP POLICY IF EXISTS "Users can view own roles" ON public.user_roles;
CREATE POLICY "Users can view own roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 3. public.customer_wallets
DROP POLICY IF EXISTS "Customer can view own wallet" ON public.customer_wallets;
CREATE POLICY "Customer can view own wallet" ON public.customer_wallets
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 4. public.customer_wallet_transactions
DROP POLICY IF EXISTS "Customer can view own wallet transactions" ON public.customer_wallet_transactions;
CREATE POLICY "Customer can view own wallet transactions" ON public.customer_wallet_transactions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- 5. public.customer_addresses (consolidate 5 duplicate policies into 1)
DROP POLICY IF EXISTS "Customer can manage own addresses" ON public.customer_addresses;
DROP POLICY IF EXISTS "Users can view own customer addresses" ON public.customer_addresses;
DROP POLICY IF EXISTS "Users can insert own customer addresses" ON public.customer_addresses;
DROP POLICY IF EXISTS "Users can update own customer addresses" ON public.customer_addresses;
DROP POLICY IF EXISTS "Users can delete own customer addresses" ON public.customer_addresses;
DROP POLICY IF EXISTS "Customer manages own addresses" ON public.customer_addresses;

CREATE POLICY "Customer manages own addresses" ON public.customer_addresses
  FOR ALL TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR customer_id = (SELECT auth.uid())
  )
  WITH CHECK (
    (user_id IS NULL OR user_id = (SELECT auth.uid()))
    AND (customer_id IS NULL OR customer_id = (SELECT auth.uid()))
    AND (
      user_id = (SELECT auth.uid())
      OR customer_id = (SELECT auth.uid())
    )
  );

-- 6. public.courier_locations (consolidate duplicate SELECT policies)
DROP POLICY IF EXISTS "Customer reads assigned courier location" ON public.courier_locations;
DROP POLICY IF EXISTS "Authorized parties can read courier location" ON public.courier_locations;

CREATE POLICY "Authorized parties can read courier location" ON public.courier_locations
  FOR SELECT TO authenticated
  USING (
    courier_id = (SELECT auth.uid())
    OR (SELECT sangoub_private.is_system_admin())
    OR EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.courier_id = courier_locations.courier_id
        AND lower(coalesce(o.status, '')) IN ('assigned', 'picked_up', 'with_courier', 'out_for_delivery')
        AND (
          o.customer_id = (SELECT auth.uid())
          OR sangoub_private.can_read_store_order(o.store_id, o.store_ids)
        )
    )
  );

-- 7. public.audit_logs (consolidate duplicate admin SELECT policies)
DROP POLICY IF EXISTS "Admins can read audit logs" ON public.audit_logs;
DROP POLICY IF EXISTS "Admins read audit logs" ON public.audit_logs;

CREATE POLICY "Admins read audit logs" ON public.audit_logs
  FOR SELECT TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

-- 8. public.job_applications
DROP POLICY IF EXISTS "job_applications_admin_select" ON public.job_applications;
DROP POLICY IF EXISTS "job_applications_admin_update" ON public.job_applications;

CREATE POLICY "job_applications_admin_select" ON public.job_applications
  FOR SELECT TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "job_applications_admin_update" ON public.job_applications
  FOR UPDATE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

-- 9. public.categories (keep "Categories viewable by everyone" for SELECT; split admin writes)
DROP POLICY IF EXISTS "Categories manageable by admins" ON public.categories;
DROP POLICY IF EXISTS "Admins insert categories" ON public.categories;
DROP POLICY IF EXISTS "Admins update categories" ON public.categories;
DROP POLICY IF EXISTS "Admins delete categories" ON public.categories;

CREATE POLICY "Admins insert categories" ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins update categories" ON public.categories
  FOR UPDATE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins delete categories" ON public.categories
  FOR DELETE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

-- 10. public.app_content (keep "Public read app_content" for SELECT; split admin writes)
DROP POLICY IF EXISTS "Admin writes app_content" ON public.app_content;
DROP POLICY IF EXISTS "Admins insert app_content" ON public.app_content;
DROP POLICY IF EXISTS "Admins update app_content" ON public.app_content;
DROP POLICY IF EXISTS "Admins delete app_content" ON public.app_content;

CREATE POLICY "Admins insert app_content" ON public.app_content
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins update app_content" ON public.app_content
  FOR UPDATE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins delete app_content" ON public.app_content
  FOR DELETE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

-- 11. public.catalog_products (single SELECT + split admin writes)
DROP POLICY IF EXISTS "Admin manages catalog products" ON public.catalog_products;
DROP POLICY IF EXISTS "Authenticated read active catalog products" ON public.catalog_products;
DROP POLICY IF EXISTS "Authenticated read catalog products" ON public.catalog_products;
DROP POLICY IF EXISTS "Admins insert catalog products" ON public.catalog_products;
DROP POLICY IF EXISTS "Admins update catalog products" ON public.catalog_products;
DROP POLICY IF EXISTS "Admins delete catalog products" ON public.catalog_products;

CREATE POLICY "Authenticated read catalog products" ON public.catalog_products
  FOR SELECT TO authenticated
  USING (
    active = true
    OR (SELECT sangoub_private.is_system_admin())
  );

CREATE POLICY "Admins insert catalog products" ON public.catalog_products
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins update catalog products" ON public.catalog_products
  FOR UPDATE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins delete catalog products" ON public.catalog_products
  FOR DELETE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

-- 12. public.coupons (single SELECT + split admin writes)
DROP POLICY IF EXISTS "Admin manages coupons" ON public.coupons;
DROP POLICY IF EXISTS "Read active coupons" ON public.coupons;
DROP POLICY IF EXISTS "Admins insert coupons" ON public.coupons;
DROP POLICY IF EXISTS "Admins update coupons" ON public.coupons;
DROP POLICY IF EXISTS "Admins delete coupons" ON public.coupons;

CREATE POLICY "Read active coupons" ON public.coupons
  FOR SELECT TO anon, authenticated
  USING (
    active = true
    OR (SELECT sangoub_private.is_system_admin())
  );

CREATE POLICY "Admins insert coupons" ON public.coupons
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins update coupons" ON public.coupons
  FOR UPDATE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins delete coupons" ON public.coupons
  FOR DELETE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

-- 13. public.order_items (keep "Read items as an order participant" for SELECT; split admin writes)
DROP POLICY IF EXISTS "Admin manages order items" ON public.order_items;
DROP POLICY IF EXISTS "Admins insert order items" ON public.order_items;
DROP POLICY IF EXISTS "Admins update order items" ON public.order_items;
DROP POLICY IF EXISTS "Admins delete order items" ON public.order_items;

CREATE POLICY "Admins insert order items" ON public.order_items
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins update order items" ON public.order_items
  FOR UPDATE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admins delete order items" ON public.order_items
  FOR DELETE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

-- 14. public.products (drop duplicate SELECT policy; keep "Public reads products")
DROP POLICY IF EXISTS "Public can view products" ON public.products;

-- 15. public.stores (consolidate duplicate SELECT, INSERT, UPDATE policies)
DROP POLICY IF EXISTS "Public can view stores" ON public.stores;
DROP POLICY IF EXISTS "Admins can insert stores" ON public.stores;
DROP POLICY IF EXISTS "Admins insert stores" ON public.stores;
DROP POLICY IF EXISTS "Admins can update stores" ON public.stores;
DROP POLICY IF EXISTS "Admins update stores" ON public.stores;

CREATE POLICY "Admins insert stores" ON public.stores
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));
