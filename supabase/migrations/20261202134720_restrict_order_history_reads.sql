CREATE FUNCTION sangoub_private.can_read_store_order(primary_store uuid, participating_stores uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.stores store
    WHERE store.owner_id = (SELECT auth.uid())
      AND (store.id = primary_store OR store.id = ANY(participating_stores))
  ) OR EXISTS (
    SELECT 1 FROM public.user_roles assignment
    JOIN public.roles role ON role.id = assignment.role_id
    WHERE assignment.user_id = (SELECT auth.uid())
      AND (assignment.store_id = primary_store OR assignment.store_id = ANY(participating_stores))
      AND lower(coalesce(role.name_en, '')) IN ('store owner', 'store manager', 'store accountant', 'kitchen & prep staff')
  );
$$;

REVOKE ALL ON FUNCTION sangoub_private.can_read_store_order(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION sangoub_private.can_read_store_order(uuid, uuid[]) TO authenticated;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
REVOKE SELECT ON public.orders, public.order_items FROM PUBLIC, anon;
GRANT SELECT ON public.orders, public.order_items TO authenticated;

DROP POLICY IF EXISTS "Admins read all orders" ON public.orders;
DROP POLICY IF EXISTS "Order participants read orders" ON public.orders;
DROP POLICY IF EXISTS "Users read own orders" ON public.orders;
CREATE POLICY "Read order as a participant" ON public.orders FOR SELECT TO authenticated
  USING (
    customer_id = (SELECT auth.uid()) OR courier_id = (SELECT auth.uid())
    OR (SELECT sangoub_private.is_system_admin())
    OR sangoub_private.can_read_store_order(store_id, store_ids)
  );

DROP POLICY IF EXISTS "Order participants read items" ON public.order_items;
DROP POLICY IF EXISTS "Users read own order items" ON public.order_items;
CREATE POLICY "Read items as an order participant" ON public.order_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders visible_order WHERE visible_order.id = order_items.order_id));
