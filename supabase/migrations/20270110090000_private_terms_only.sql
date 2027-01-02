-- Step 2 of 2, once the dashboards and the server read the terms tables.
-- The columns on stores, products and order_items stay as the place to write
-- to: what is written there goes to the terms table and the public row is
-- stored without it, so neither a read nor a realtime message carries it.

lock table public.stores, public.products, public.order_items in share row exclusive mode;
drop trigger if exists copy_private_terms on public.stores;
drop trigger if exists copy_private_terms on public.products;
drop trigger if exists copy_private_terms on public.order_items;
drop function if exists sangoub_private.copy_private_terms();
drop trigger if exists stores_reprice_products on public.stores;
drop function if exists sangoub_private.stores_reprice_products();
drop trigger if exists guard_product_merchant_price on public.products;
drop function if exists sangoub_private.guard_product_merchant_price();
drop trigger if exists products_apply_app_price on public.products;
drop trigger if exists order_items_keep_merchant_price on public.order_items;

-- Signed-in people who are not the administration. The setting, not
-- current_user, which is the owner inside a security definer function.
create or replace function sangoub_private.writes_as_staff()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('role', true), '') in ('anon', 'authenticated') and not sangoub_private.is_system_admin();
$$;

-- One trigger for each column, so that only a column named in the update is
-- changed: an empty value means "remove it", not "it was not sent".
create or replace function sangoub_private.keep_store_term()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  term text := tg_argv[0];
  value text := to_jsonb(new) ->> term;
begin
  -- An upsert of a store that exists: the update that follows needs the value.
  if tg_op = 'INSERT' and exists (select 1 from public.stores s where s.id = new.id) then
    return new;
  end if;
  if sangoub_private.writes_as_staff() then
    if value is null then return new; end if;
    raise exception 'These store fields can only be changed by administration' using errcode = '42501';
  end if;
  insert into public.store_terms (store_id) values (new.id) on conflict do nothing;
  update public.store_terms t set
    commission_rate = case when term = 'commission_rate' then value::numeric else t.commission_rate end,
    tax_number = case when term = 'tax_number' then value else t.tax_number end,
    tax_registration_number = case when term = 'tax_registration_number' then value else t.tax_registration_number end,
    commercial_register = case when term = 'commercial_register' then value else t.commercial_register end
    where t.store_id = new.id;
  return jsonb_populate_record(new, jsonb_build_object(term, null));
end;
$$;

-- A product with a merchant price keeps having one: without it the store's
-- percentage is not added. Only the administration removes it, for a product
-- sold at Sangoub's own price.
create or replace function sangoub_private.keep_merchant_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.products p where p.id = new.id) then return new; end if;
    if new.merchant_price is null and sangoub_private.writes_as_staff() then
      new.merchant_price := new.price;
    end if;
  end if;
  if new.merchant_price is null then
    if sangoub_private.writes_as_staff() then
      if exists (select 1 from public.product_terms t where t.product_id = new.id) then
        raise exception 'A product keeps its merchant price' using errcode = '42501';
      end if;
    else
      delete from public.product_terms t where t.product_id = new.id;
    end if;
    return new;
  end if;
  insert into public.product_terms values (new.id, new.merchant_price)
    on conflict (product_id) do update set merchant_price = excluded.merchant_price;
  new.merchant_price := null;
  return new;
end;
$$;

-- Runs after keep_merchant_price (triggers run in the order of their names).
create or replace function sangoub_private.products_apply_app_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  own_price numeric;
begin
  if tg_op = 'INSERT' and exists (select 1 from public.products p where p.id = new.id) then return new; end if;
  select t.merchant_price into own_price from public.product_terms t where t.product_id = new.id;
  if own_price is not null then
    new.price := sangoub_private.app_price(own_price,
      (select s.commission_rate from public.store_terms s where s.store_id = new.store_id));
  end if;
  return new;
end;
$$;

-- A new percentage reprices the store's whole menu at once.
create or replace function sangoub_private.reprice_store_products()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.commission_rate is distinct from old.commission_rate then
    update public.products p set price = sangoub_private.app_price(t.merchant_price, new.commission_rate)
      from public.product_terms t
      where p.store_id = new.store_id and t.product_id = p.id
        and p.price is distinct from sangoub_private.app_price(t.merchant_price, new.commission_rate);
  end if;
  return null;
end;
$$;

-- Each ordered item keeps the merchant price of the moment, when the customer
-- paid the product's current app price, for the settlement.
create or replace function sangoub_private.order_items_keep_merchant_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  own_price numeric := new.merchant_price;
begin
  if own_price is null then
    select t.merchant_price into own_price from public.products p
      join public.product_terms t on t.product_id = p.id
      where p.id = new.product_id and p.price = new.price;
  end if;
  if own_price is not null then
    insert into public.order_item_terms values (new.id, own_price);
  end if;
  new.merchant_price := null;
  return new;
end;
$$;

revoke all on function sangoub_private.writes_as_staff(), sangoub_private.keep_store_term(),
  sangoub_private.keep_merchant_price(), sangoub_private.products_apply_app_price(),
  sangoub_private.reprice_store_products(), sangoub_private.order_items_keep_merchant_price() from public;

-- Everything is in the terms tables (step 1 copied it and kept it up to date):
-- stop here rather than lose a value.
do $$
begin
  if exists (select 1 from public.stores s left join public.store_terms t on t.store_id = s.id
      where (s.commission_rate, s.tax_number, s.tax_registration_number, s.commercial_register)
        is distinct from (t.commission_rate, t.tax_number, t.tax_registration_number, t.commercial_register))
    or exists (select 1 from public.products p left join public.product_terms t on t.product_id = p.id
      where p.merchant_price is distinct from t.merchant_price)
    or exists (select 1 from public.order_items i left join public.order_item_terms t on t.order_item_id = i.id
      where i.merchant_price is distinct from t.merchant_price) then
    raise exception 'The terms tables do not match yet';
  end if;
end;
$$;
update public.stores set commission_rate = null, tax_number = null, tax_registration_number = null, commercial_register = null
  where coalesce(commission_rate::text, tax_number, tax_registration_number, commercial_register) is not null;
update public.products set merchant_price = null where merchant_price is not null;
update public.order_items set merchant_price = null where merchant_price is not null;

create trigger keep_term_commission before insert or update of commission_rate on public.stores
  for each row execute function sangoub_private.keep_store_term('commission_rate');
create trigger keep_term_tax_number before insert or update of tax_number on public.stores
  for each row execute function sangoub_private.keep_store_term('tax_number');
create trigger keep_term_tax_registration before insert or update of tax_registration_number on public.stores
  for each row execute function sangoub_private.keep_store_term('tax_registration_number');
create trigger keep_term_register before insert or update of commercial_register on public.stores
  for each row execute function sangoub_private.keep_store_term('commercial_register');
create trigger reprice_store_products after insert or update of commission_rate on public.store_terms
  for each row execute function sangoub_private.reprice_store_products();
create trigger keep_merchant_price before insert or update of merchant_price on public.products
  for each row execute function sangoub_private.keep_merchant_price();
create trigger products_apply_app_price before insert or update of merchant_price, price, store_id on public.products
  for each row execute function sangoub_private.products_apply_app_price();
create trigger order_items_keep_merchant_price before insert on public.order_items
  for each row execute function sangoub_private.order_items_keep_merchant_price();
