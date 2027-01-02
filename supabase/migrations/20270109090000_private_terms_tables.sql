-- Step 1 of 2. What a store agreed with Sangoub and the merchant's own prices
-- get tables of their own, read only by the administration, the store's staff
-- and the server. The public columns on stores, products and order_items keep
-- working and are copied here until step 2 empties them. They are not dropped
-- or revoked: installed apps read these tables with select=*.
create table if not exists public.store_terms (
  store_id uuid primary key references public.stores(id) on delete cascade deferrable initially deferred,
  commission_rate numeric check (commission_rate between 0 and 10),
  tax_number text,
  tax_registration_number text,
  commercial_register text
);
create table if not exists public.product_terms (
  product_id uuid primary key references public.products(id) on delete cascade deferrable initially deferred,
  merchant_price numeric(12,2) not null check (merchant_price between 0 and 100000)
);
create table if not exists public.order_item_terms (
  order_item_id uuid primary key references public.order_items(id) on delete cascade deferrable initially deferred,
  merchant_price numeric(12,2) not null
);

alter table public.store_terms enable row level security;
alter table public.product_terms enable row level security;
alter table public.order_item_terms enable row level security;

-- Anonymous readers may ask (the same query serves the shop and the dashboards) and get no row.
revoke all on public.store_terms, public.product_terms, public.order_item_terms from anon, authenticated;
grant select on public.store_terms, public.product_terms to anon, authenticated;
grant all on public.store_terms, public.product_terms, public.order_item_terms to service_role;

drop policy if exists "Staff read their store terms" on public.store_terms;
create policy "Staff read their store terms" on public.store_terms for select to authenticated
  using ((select sangoub_private.is_system_admin())
    or sangoub_private.can_manage_store(store_id)
    or sangoub_private.can_read_store_order(store_id, null));
drop policy if exists "Staff read their merchant prices" on public.product_terms;
create policy "Staff read their merchant prices" on public.product_terms for select to authenticated
  using ((select sangoub_private.is_system_admin())
    or exists (select 1 from public.products p
      where p.id = product_id and p.store_id = any ((select sangoub_private.managed_store_ids())::uuid[])));
-- order_item_terms has no policy: only the server reads it, for the settlement.

create or replace function sangoub_private.copy_private_terms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'stores' then
    insert into public.store_terms (store_id, commission_rate, tax_number, tax_registration_number, commercial_register)
      values (new.id, new.commission_rate, new.tax_number, new.tax_registration_number, new.commercial_register)
      on conflict (store_id) do update set commission_rate = excluded.commission_rate, tax_number = excluded.tax_number,
        tax_registration_number = excluded.tax_registration_number, commercial_register = excluded.commercial_register;
  elsif tg_table_name = 'products' then
    if new.merchant_price is null then
      delete from public.product_terms where product_id = new.id;
    else
      insert into public.product_terms values (new.id, new.merchant_price)
        on conflict (product_id) do update set merchant_price = excluded.merchant_price;
    end if;
  elsif new.merchant_price is not null then
    insert into public.order_item_terms values (new.id, new.merchant_price) on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke all on function sangoub_private.copy_private_terms() from public;

create or replace trigger copy_private_terms
  after insert or update of commission_rate, tax_number, tax_registration_number, commercial_register on public.stores
  for each row execute function sangoub_private.copy_private_terms();
create or replace trigger copy_private_terms after insert or update of merchant_price on public.products
  for each row execute function sangoub_private.copy_private_terms();
create or replace trigger copy_private_terms after insert on public.order_items
  for each row execute function sangoub_private.copy_private_terms();

insert into public.store_terms (store_id, commission_rate, tax_number, tax_registration_number, commercial_register)
  select id, commission_rate, tax_number, tax_registration_number, commercial_register from public.stores
  on conflict do nothing;
insert into public.product_terms select id, merchant_price from public.products where merchant_price is not null
  on conflict do nothing;
insert into public.order_item_terms select id, merchant_price from public.order_items where merchant_price is not null
  on conflict do nothing;
