-- Two prices per product. The merchant enters merchant_price, their own
-- menu price; the customer pays price, which is merchant_price plus the
-- store's percentage (stores.commission_rate, at most 10), not rounded.
-- Products without a merchant_price keep the price written directly.
-- Each order item keeps the merchant price of the moment, so settlement
-- pays the merchant exactly their menu price.

ALTER TABLE public.products ADD COLUMN IF NOT EXISTS merchant_price numeric(12,2)
  CHECK (merchant_price IS NULL OR (merchant_price >= 0 AND merchant_price <= 100000));
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS merchant_price numeric(12,2);

ALTER TABLE public.stores DROP CONSTRAINT IF EXISTS stores_commission_rate_markup_range;
ALTER TABLE public.stores ADD CONSTRAINT stores_commission_rate_markup_range
  CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 10));

CREATE OR REPLACE FUNCTION sangoub_private.app_price(p_merchant_price numeric, p_rate numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT round(p_merchant_price * (1 + coalesce(p_rate, 0) / 100), 2);
$function$;

-- Whatever screen saves the product, the app price follows the merchant
-- price and the store's percentage.
CREATE OR REPLACE FUNCTION sangoub_private.products_apply_app_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_rate numeric;
BEGIN
  IF NEW.merchant_price IS NULL THEN RETURN NEW; END IF;
  SELECT s.commission_rate INTO v_rate FROM public.stores s WHERE s.id = NEW.store_id;
  NEW.price := sangoub_private.app_price(NEW.merchant_price, v_rate);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS products_apply_app_price ON public.products;
CREATE TRIGGER products_apply_app_price
  BEFORE INSERT OR UPDATE OF merchant_price, price, store_id ON public.products
  FOR EACH ROW EXECUTE FUNCTION sangoub_private.products_apply_app_price();

-- A new percentage reprices the store's whole menu at once.
CREATE OR REPLACE FUNCTION sangoub_private.stores_reprice_products()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.commission_rate IS DISTINCT FROM OLD.commission_rate THEN
    UPDATE public.products p
    SET price = sangoub_private.app_price(p.merchant_price, NEW.commission_rate)
    WHERE p.store_id = NEW.id AND p.merchant_price IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS stores_reprice_products ON public.stores;
CREATE TRIGGER stores_reprice_products
  AFTER UPDATE OF commission_rate ON public.stores
  FOR EACH ROW EXECUTE FUNCTION sangoub_private.stores_reprice_products();

-- Keeps the merchant price on each ordered item, when the customer paid
-- the product's current app price.
CREATE OR REPLACE FUNCTION sangoub_private.order_items_keep_merchant_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_product record;
BEGIN
  IF NEW.merchant_price IS NOT NULL OR NEW.product_id IS NULL THEN RETURN NEW; END IF;
  SELECT p.price, p.merchant_price INTO v_product FROM public.products p WHERE p.id = NEW.product_id;
  IF v_product.merchant_price IS NOT NULL AND v_product.price = NEW.price THEN
    NEW.merchant_price := v_product.merchant_price;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS order_items_keep_merchant_price ON public.order_items;
CREATE TRIGGER order_items_keep_merchant_price
  BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION sangoub_private.order_items_keep_merchant_price();

REVOKE ALL ON FUNCTION sangoub_private.app_price(numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION sangoub_private.products_apply_app_price() FROM PUBLIC;
REVOKE ALL ON FUNCTION sangoub_private.stores_reprice_products() FROM PUBLIC;
REVOKE ALL ON FUNCTION sangoub_private.order_items_keep_merchant_price() FROM PUBLIC;
