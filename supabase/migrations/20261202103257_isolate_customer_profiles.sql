CREATE SCHEMA IF NOT EXISTS sangoub_private;
REVOKE ALL ON SCHEMA sangoub_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA sangoub_private TO authenticated;

CREATE FUNCTION sangoub_private.is_system_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles assignment
    JOIN public.roles role ON role.id = assignment.role_id
    WHERE assignment.user_id = (SELECT auth.uid())
      AND lower(coalesce(role.name_en, role.name_ar, '')) IN ('super admin', 'مدير النظام', 'مدير المنظومة')
  );
$$;

CREATE FUNCTION sangoub_private.can_view_store_courier(courier_store uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.stores store
    WHERE store.owner_id = (SELECT auth.uid()) AND (courier_store IS NULL OR store.id = courier_store)
  ) OR EXISTS (
    SELECT 1 FROM public.user_roles assignment
    JOIN public.roles role ON role.id = assignment.role_id
    WHERE assignment.user_id = (SELECT auth.uid()) AND assignment.store_id IS NOT NULL
      AND (courier_store IS NULL OR assignment.store_id = courier_store)
      AND lower(coalesce(role.name_en, '')) IN ('store owner', 'store manager')
  );
$$;

REVOKE ALL ON FUNCTION sangoub_private.is_system_admin(), sangoub_private.can_view_store_courier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION sangoub_private.is_system_admin(), sangoub_private.can_view_store_courier(uuid) TO authenticated;

CREATE FUNCTION sangoub_private.guard_profile_update()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  editable text[] := ARRAY['full_name','phone','email','ministry','floor_number','room_number','avatar_url',
    'updated_at','vehicle_type','vehicle_plate','vehicle_make','vehicle_model','has_thermal_box','has_thermal_backpack'];
BEGIN
  IF current_user = 'authenticated' AND NOT sangoub_private.is_system_admin()
     AND (to_jsonb(NEW) - editable) IS DISTINCT FROM (to_jsonb(OLD) - editable) THEN
    RAISE EXCEPTION 'Profile access fields can only be changed by administration' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION sangoub_private.guard_profile_update() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_customer_profile_update BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION sangoub_private.guard_profile_update();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Profile owner reads own profile" ON public.profiles;
DROP POLICY IF EXISTS "Profile owner updates safe fields" ON public.profiles;
DROP POLICY IF EXISTS "Public delete profiles" ON public.profiles;
DROP POLICY IF EXISTS "Public insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Public select profiles" ON public.profiles;
DROP POLICY IF EXISTS "Public update profiles" ON public.profiles;

REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated, service_role;

CREATE POLICY "Read permitted profile" ON public.profiles FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT sangoub_private.is_system_admin())
    OR (role IN ('courier', 'store_courier') AND sangoub_private.can_view_store_courier(store_id)));

CREATE POLICY "Create permitted profile" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK ((SELECT sangoub_private.is_system_admin()) OR (
    id = (SELECT auth.uid()) AND role IN ('employee', 'customer', 'client', 'user')
    AND store_id IS NULL AND coalesce(wallet_balance, 0) = 0
    AND coalesce(courier_status, 'pending') = 'pending'
  ));

CREATE POLICY "Update permitted profile" ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT sangoub_private.is_system_admin()))
  WITH CHECK (id = (SELECT auth.uid()) OR (SELECT sangoub_private.is_system_admin()));

CREATE POLICY "Admin deletes profile" ON public.profiles FOR DELETE TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()));

CREATE FUNCTION public.customer_order_courier_contact(p_order_id uuid)
RETURNS TABLE (courier_id uuid, phone text, avatar_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT courier.id, courier.phone, courier.avatar_url
  FROM public.orders customer_order
  JOIN public.profiles courier ON courier.id = customer_order.courier_id
  WHERE customer_order.id = p_order_id
    AND customer_order.customer_id = (SELECT auth.uid())
    AND lower(customer_order.status) IN ('pending','pendingchef','received','confirmed','accepted','processing','preparing',
      'in_progress','ready','ready_for_pickup','assigned','picked_up','with_courier','on_the_way','out_for_delivery','outfordelivery','delivering');
$$;

REVOKE ALL ON FUNCTION public.customer_order_courier_contact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_order_courier_contact(uuid) TO authenticated;
