-- Sizes and add-ons are sold at the app price too. products.options, which
-- every app and the server read, holds the customer's prices; the merchant's
-- own ones are kept in product_terms.options, read by the store's staff only.
-- Dashboards write products.merchant_options, as they do merchant_price: the
-- value goes to the terms table and the column itself stays empty.

lock table public.products, public.order_items, public.store_terms in share row exclusive mode;

alter table public.products add column if not exists merchant_options jsonb;
alter table public.product_terms add column if not exists options jsonb not null default '[]'::jsonb;
alter table public.order_item_terms add column if not exists merchant_extra numeric(12,2);

update public.product_terms t set options = p.options
  from public.products p where p.id = t.product_id and jsonb_typeof(p.options) = 'array';

-- The same option groups with the store's percentage on every price in them.
create or replace function sangoub_private.app_options(p_options jsonb, p_rate numeric)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_options) <> 'array' or coalesce(p_rate, 0) = 0 then p_options else (
    select coalesce(jsonb_agg(
      case when jsonb_typeof(g.value -> 'options') = 'array' then jsonb_set(g.value, '{options}', (
        select coalesce(jsonb_agg(
          case when jsonb_typeof(o.value) = 'object' then o.value || (
            select coalesce(jsonb_object_agg(f.key, sangoub_private.app_price((f.value #>> '{}')::numeric, p_rate)), '{}'::jsonb)
            from jsonb_each(o.value) f
            where f.key in ('price', 'priceValue', 'price_value', 'priceModifier', 'extra_price', 'additionalPrice')
              and jsonb_typeof(f.value) = 'number'
          ) else o.value end order by o.ordinality), '[]'::jsonb)
        from jsonb_array_elements(g.value -> 'options') with ordinality o
      )) else g.value end order by g.ordinality), '[]'::jsonb)
    from jsonb_array_elements(p_options) with ordinality g
  ) end;
$$;

-- What the chosen options add to the product's price: the sum the order
-- server makes (server/orderBuilder.ts).
create or replace function sangoub_private.options_extra(p_options jsonb, p_selected jsonb, p_price numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  grp jsonb;
  opt jsonb;
  chosen text;
  names text[];
  multi boolean;
  amount numeric;
  base numeric := p_price;
  addons numeric := 0;
begin
  if jsonb_typeof(p_options) is distinct from 'array' or jsonb_typeof(p_selected) is distinct from 'object' then return 0; end if;
  for grp in select value from jsonb_array_elements(p_options) loop
    chosen := btrim(p_selected ->> (grp ->> 'title'));
    continue when coalesce(chosen, '') = '' or jsonb_typeof(grp -> 'options') is distinct from 'array';
    multi := case
      when grp ->> 'selectionType' = 'multiple' or grp ->> 'type' = 'checkbox' then true
      when grp ->> 'selectionType' = 'single' or grp ->> 'type' = 'radio' then false
      else coalesce(grp ->> 'isAddonGroup' = 'true' or grp ->> 'multiple' = 'true', false) end;
    names := array[chosen];
    if multi and not exists (select 1 from jsonb_array_elements(grp -> 'options') o where o ->> 'name' = chosen) then
      select array_agg(btrim(part)) into names from regexp_split_to_table(chosen, ' \+ |،\s*') part;
    end if;
    for opt in select distinct on (o.value ->> 'name') o.value from jsonb_array_elements(grp -> 'options') with ordinality o
      where o.value ->> 'name' = any (names) order by o.value ->> 'name', o.ordinality loop
      amount := coalesce(
        case when jsonb_typeof(opt -> 'priceValue') = 'number' then (opt ->> 'priceValue')::numeric end,
        case when jsonb_typeof(opt -> 'price') = 'number' then (opt ->> 'price')::numeric end,
        case when jsonb_typeof(opt -> 'priceModifier') = 'number' then (opt ->> 'priceModifier')::numeric end, 0);
      if multi then addons := addons + amount;
      elsif opt ->> 'pricingMode' = 'override' and amount > 0 then base := amount;
      else base := base + amount;
      end if;
    end loop;
  end loop;
  return round(base + addons - p_price, 2);
end;
$$;

-- As before, and the options go in and out of the terms with the price.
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
      -- Sangoub's own price: the options are sold as they are written.
      new.merchant_options := coalesce(new.merchant_options,
        (select t.options from public.product_terms t where t.product_id = new.id));
      delete from public.product_terms t where t.product_id = new.id;
    end if;
    return new;
  end if;
  insert into public.product_terms (product_id, merchant_price, options)
    values (new.id, new.merchant_price, coalesce(new.merchant_options, new.options, '[]'::jsonb))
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
  own public.product_terms%rowtype;
  rate numeric;
begin
  if tg_op = 'INSERT' and exists (select 1 from public.products p where p.id = new.id) then return new; end if;
  if new.merchant_options is not null and jsonb_typeof(new.merchant_options) <> 'array' then
    raise exception 'Options must be a list' using errcode = '22023';
  end if;
  select * into own from public.product_terms t where t.product_id = new.id;
  if not found then
    new.options := coalesce(new.merchant_options, new.options);
  else
    if new.merchant_options is not null then
      update public.product_terms t set options = new.merchant_options where t.product_id = new.id;
      own.options := new.merchant_options;
    elsif tg_op = 'UPDATE' and new.options is distinct from old.options and new.options is distinct from own.options then
      -- A page opened before this change: it shows the customer's prices and
      -- would save them as the merchant's, with the percentage added twice.
      raise exception 'حدّث الصفحة ثم احفظ الأحجام والإضافات مرة أخرى.' using errcode = 'P0001';
    end if;
    select s.commission_rate into rate from public.store_terms s where s.store_id = new.store_id;
    new.price := sangoub_private.app_price(own.merchant_price, rate);
    new.options := sangoub_private.app_options(own.options, rate);
  end if;
  new.merchant_options := null;
  return new;
end;
$$;

-- A new percentage reprices the store's whole menu at once. The product's
-- trigger works out the options along with the price.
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
        and (p.price is distinct from sangoub_private.app_price(t.merchant_price, new.commission_rate)
          or p.options is distinct from sangoub_private.app_options(t.options, new.commission_rate));
  end if;
  return null;
end;
$$;

-- Each ordered item keeps the merchant's prices of the moment, for the
-- settlement. merchant_extra stays empty when the customer's extra is not the
-- one of today's menu; the settlement then takes the percentage from it.
create or replace function sangoub_private.order_items_keep_merchant_price()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  own_price numeric := new.merchant_price;
  own_extra numeric;
begin
  if own_price is null then
    select t.merchant_price,
        case when sangoub_private.options_extra(p.options, new.selected_options, p.price) = coalesce(new.extra_price, 0)
          then sangoub_private.options_extra(t.options, new.selected_options, t.merchant_price) end
      into own_price, own_extra
      from public.products p join public.product_terms t on t.product_id = p.id
      where p.id = new.product_id and p.price = new.price;
  end if;
  if own_price is not null then
    insert into public.order_item_terms (order_item_id, merchant_price, merchant_extra) values (new.id, own_price, own_extra);
  end if;
  new.merchant_price := null;
  return new;
end;
$$;

revoke all on function sangoub_private.app_options(jsonb, numeric), sangoub_private.options_extra(jsonb, jsonb, numeric) from public;

drop trigger if exists products_apply_app_price on public.products;
create trigger products_apply_app_price
  before insert or update of merchant_price, price, store_id, options, merchant_options on public.products
  for each row execute function sangoub_private.products_apply_app_price();

-- Linking a product to the shared catalog writes its options the new way.
do $$
declare
  body text;
begin
  select pg_get_functiondef(p.oid) into body from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'link_sangoub_catalog_product';
  if body like '%,options=v_catalog.option_groups%' then
    execute replace(body, ',options=v_catalog.option_groups', ',merchant_options=v_catalog.option_groups');
  end if;
end;
$$;

-- Two older tables hold the same merchant prices and were open to everyone.
-- The dashboards read the first; nothing reads the second.
do $$
begin
  if to_regclass('public.addon_items') is not null then
    drop policy if exists "Public can view addon items" on public.addon_items;
    drop policy if exists "Staff view addon items" on public.addon_items;
    create policy "Staff view addon items" on public.addon_items for select to authenticated
      using ((select sangoub_private.is_system_admin()) or store_id = any ((select sangoub_private.managed_store_ids())::uuid[]));
  end if;
  if to_regclass('public.product_option_values') is not null then
    drop policy if exists "Public can view product option values" on public.product_option_values;
  end if;
end;
$$;

-- Today's menu.
update public.products p set price = p.price
  from public.product_terms t, public.store_terms s
  where t.product_id = p.id and s.store_id = p.store_id
    and p.options is distinct from sangoub_private.app_options(t.options, s.commission_rate);
