-- What the administration agrees with a store (commission, tax, owner, rating,
-- catalogue mode, archiving) is not for the store's staff to write. Takes the
-- place of guard_store_commission: the columns they may write are listed, so a
-- column added later is closed until it is added here.
create or replace function sangoub_private.guard_store_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  editable text[] := array['name', 'name_en', 'type', 'category', 'status', 'stopped_at', 'updated_at',
    'delivery_time', 'min_order', 'delivery_fee', 'location_in_district', 'precise_address', 'latitude', 'longitude',
    'logo', 'logo_url', 'logo_key', 'banner', 'banner_url', 'banner_key', 'image_key'];
begin
  if current_user in ('anon', 'authenticated')
    and (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable)
    and not sangoub_private.is_system_admin() then
    raise exception 'These store fields can only be changed by administration' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_store_fields on public.stores;
create trigger guard_store_fields before update on public.stores
  for each row execute function sangoub_private.guard_store_fields();
drop trigger if exists guard_store_commission on public.stores;
drop function if exists sangoub_private.guard_store_commission();

-- A product with a merchant price keeps having one: without it the app price is
-- whatever was typed and the store's percentage is not added. A new product
-- saved by the store with one price has that as its merchant price.
-- Products already without one (sold at Sangoub's own price) stay as they are.
-- The name sorts before products_apply_app_price, which then works out the price.
create or replace function sangoub_private.guard_product_merchant_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.merchant_price is not null
    or current_user not in ('anon', 'authenticated')
    or sangoub_private.is_system_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.merchant_price := new.price;
  elsif old.merchant_price is not null then
    raise exception 'A product keeps its merchant price' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_product_merchant_price on public.products;
create trigger guard_product_merchant_price
  before insert or update of merchant_price, price on public.products
  for each row execute function sangoub_private.guard_product_merchant_price();
