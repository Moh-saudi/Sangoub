-- Customers could change any column of their own orders straight from the
-- browser (policy "Public update orders": USING true / WITH CHECK true),
-- including payment_status, payment_confirmed_at and the totals, and anyone,
-- signed in or not, could insert an order for any customer_id. A customer
-- could mark an unpaid Vodafone Cash / InstaPay / cash order as paid and set
-- its total to 1. Payment is confirmed only by the server (Geidea callback,
-- transfer review, courier delivery RPCs), which runs as service_role and is
-- not affected here.
--
-- After this migration:
--   * Only signed-in users touch orders from the client, and only orders they
--     take part in (customer, assigned courier, store staff, system admin).
--   * Store staff, the assigned courier and system admins keep their current
--     client updates (status, courier assignment, pickup).
--   * The customer may change only notes (used for the order rating).
--   * A client insert must belong to the caller and cannot arrive paid,
--     confirmed or already assigned to a courier.

DROP POLICY IF EXISTS "Public update orders" ON public.orders;
DROP POLICY IF EXISTS "Users can insert own orders" ON public.orders;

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

CREATE POLICY "Customers insert own orders" ON public.orders
  FOR INSERT TO authenticated
  WITH CHECK (customer_id = (SELECT auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.orders FROM anon;

CREATE OR REPLACE FUNCTION private.guard_customer_order_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
BEGIN
  IF current_setting('role', true) NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.payment_status IS NOT DISTINCT FROM 'paid'
       OR NEW.payment_confirmed_at IS NOT NULL
       OR NEW.courier_id IS NOT NULL THEN
      RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
    END IF;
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

REVOKE ALL ON FUNCTION private.guard_customer_order_fields() FROM PUBLIC;

DROP TRIGGER IF EXISTS guard_customer_order_fields ON public.orders;
CREATE TRIGGER guard_customer_order_fields
  BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.guard_customer_order_fields();
