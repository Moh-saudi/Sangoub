-- Large store catalogs (thousands of products) are read one page at a time
-- instead of with the whole catalog the app loads when it opens, and every
-- product can carry its full category path (main category first).

alter table public.stores
  add column if not exists catalog_on_demand boolean not null default false;

alter table public.products
  add column if not exists category_path text[];

create index if not exists products_store_path_idx
  on public.products using btree (store_id, category_path)
  where archived = false and is_available = true;

-- The public list leaves out products of on-demand stores, so app versions
-- that load every product at start never download those catalogs. Staff of
-- the store and system admins still read them directly.
drop policy if exists "Public reads products" on public.products;
create policy "Public reads products" on public.products
  for select to anon, authenticated
  using (
    not exists (
      select 1 from public.stores store
      where store.id = products.store_id and store.catalog_on_demand
    )
  );

-- Stores the signed-in user manages, worked out once per query rather than
-- once per product row.
create or replace function sangoub_private.managed_store_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct id), '{}'::uuid[]) from (
    select store.id from public.stores store
    where store.owner_id = (select auth.uid())
    union
    select assignment.store_id from public.user_roles assignment
    join public.roles role on role.id = assignment.role_id
    where assignment.user_id = (select auth.uid())
      and assignment.store_id is not null
      and lower(coalesce(role.name_en, role.name_ar, '')) in (
        'store owner', 'store manager', 'merchant', 'restaurant',
        'صاحب متجر', 'مدير متجر'
      )
    union
    select prof.store_id from public.profiles prof
    where prof.id = (select auth.uid())
      and prof.store_id is not null
      and lower(coalesce(prof.role, '')) in (
        'merchant', 'restaurant', 'store_owner', 'store_manager'
      )
  ) managed;
$$;
revoke all on function sangoub_private.managed_store_ids() from public;
grant execute on function sangoub_private.managed_store_ids() to authenticated;

drop policy if exists "Staff read on-demand products" on public.products;
create policy "Staff read on-demand products" on public.products
  for select to authenticated
  using (
    (select sangoub_private.is_system_admin())
    or store_id = any ((select sangoub_private.managed_store_ids())::uuid[])
  );

-- Category paths of a store with the number of products ready to order.
create or replace function public.store_catalog_tree(p_store_id uuid)
returns table (path text[], product_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p.category_path, array[coalesce(nullif(trim(p.category), ''), 'عام')]) as path,
         count(*)::integer as product_count
  from public.products p
  where p.store_id = p_store_id
    and p.archived = false
    and p.is_available = true
  group by 1
  order by 1;
$$;

-- One page of a store's products ready to order, inside a category path
-- (its prefix) and matching a search word in the name, English name or
-- description.
create or replace function public.store_catalog_page(
  p_store_id uuid,
  p_path text[] default null,
  p_search text default null,
  p_limit integer default 40,
  p_offset integer default 0
)
returns setof public.products
language sql
stable
security definer
set search_path = ''
as $$
  select p.*
  from public.products p
  where p.store_id = p_store_id
    and p.archived = false
    and p.is_available = true
    and (
      coalesce(cardinality(p_path), 0) = 0
      or (coalesce(p.category_path, array[coalesce(nullif(trim(p.category), ''), 'عام')]))[1:cardinality(p_path)] = p_path
    )
    and (
      coalesce(trim(p_search), '') = ''
      or p.name ilike '%' || trim(p_search) || '%'
      or p.name_en ilike '%' || trim(p_search) || '%'
      or p.description ilike '%' || trim(p_search) || '%'
    )
  order by p.category_path nulls last, p.name, p.id
  limit least(greatest(coalesce(p_limit, 40), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- Products by id from any store, for favourites, notifications and orders
-- that point at a product of an on-demand store.
create or replace function public.catalog_products_by_ids(p_ids uuid[])
returns setof public.products
language sql
stable
security definer
set search_path = ''
as $$
  select p.* from public.products p
  where p.id = any(p_ids[1:200]);
$$;

revoke all on function public.store_catalog_tree(uuid) from public;
revoke all on function public.store_catalog_page(uuid, text[], text, integer, integer) from public;
revoke all on function public.catalog_products_by_ids(uuid[]) from public;
grant execute on function public.store_catalog_tree(uuid) to anon, authenticated;
grant execute on function public.store_catalog_page(uuid, text[], text, integer, integer) to anon, authenticated;
grant execute on function public.catalog_products_by_ids(uuid[]) to anon, authenticated;
