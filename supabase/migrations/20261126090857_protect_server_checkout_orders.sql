CREATE SCHEMA IF NOT EXISTS private;

-- `api-ord-` is reserved for orders priced and written by the checkout service.
CREATE FUNCTION private.guard_sangoub_api_order() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_setting('role', true) IN ('anon', 'authenticated') THEN
    IF TG_OP <> 'DELETE' AND NEW.client_request_id LIKE 'api-ord-%' THEN
      IF TG_OP = 'INSERT' OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id THEN
        RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF TG_OP <> 'INSERT' AND OLD.client_request_id LIKE 'api-ord-%' THEN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
      END IF;
      IF NEW.client_request_id IS DISTINCT FROM OLD.client_request_id OR
         NEW.id IS DISTINCT FROM OLD.id OR NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
        RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
      END IF;
      IF (OLD.payment_method = 'geidea' OR NEW.payment_method = 'geidea') AND (
        ROW(NEW.payment_method, NEW.payment_status, NEW.payment_confirmed_at,
            NEW.total_amount, NEW.subtotal, NEW.delivery_fee, NEW.discount, NEW.tip,
            NEW.tax_total, NEW.included_tax, NEW.additional_tax, NEW.store_id, NEW.store_ids)
          IS DISTINCT FROM
        ROW(OLD.payment_method, OLD.payment_status, OLD.payment_confirmed_at,
            OLD.total_amount, OLD.subtotal, OLD.delivery_fee, OLD.discount, OLD.tip,
            OLD.tax_total, OLD.included_tax, OLD.additional_tax, OLD.store_id, OLD.store_ids)
        OR (OLD.payment_status IS DISTINCT FROM 'paid' AND
            ROW(NEW.status, NEW.courier_id, NEW.kitchen_status, NEW.picked_up_store_ids)
              IS DISTINCT FROM ROW(OLD.status, OLD.courier_id, OLD.kitchen_status, OLD.picked_up_store_ids))
      ) THEN
        RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION private.guard_sangoub_api_order_items() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  order_ids uuid[];
BEGIN
  IF current_setting('role', true) IN ('anon', 'authenticated') THEN
    CASE TG_OP
      WHEN 'INSERT' THEN order_ids := ARRAY[NEW.order_id];
      WHEN 'UPDATE' THEN order_ids := ARRAY[OLD.order_id, NEW.order_id];
      WHEN 'DELETE' THEN order_ids := ARRAY[OLD.order_id];
    END CASE;
    IF EXISTS (
      SELECT 1 FROM public.orders
      WHERE id = ANY(order_ids) AND client_request_id LIKE 'api-ord-%'
        AND payment_method = 'geidea'
    ) THEN
      RAISE EXCEPTION 'SERVER_CHECKOUT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_sangoub_api_order(), private.guard_sangoub_api_order_items()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_sangoub_api_order
  BEFORE INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.guard_sangoub_api_order();

CREATE TRIGGER guard_sangoub_api_order_items
  BEFORE INSERT OR UPDATE OR DELETE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION private.guard_sangoub_api_order_items();
