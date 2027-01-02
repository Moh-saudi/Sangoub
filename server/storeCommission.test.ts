import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const STORE = '00000000-0000-4000-8000-000000000001';
const MERCHANT = '00000000-0000-4000-8000-000000000002';
const ADMIN = '00000000-0000-4000-8000-000000000003';

async function database() {
  const db = new PGlite();
  // The roles, policy and repricing of production, as far as stores go.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema sangoub_private;
    grant usage on schema public, auth, sangoub_private to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.stores (id uuid primary key, owner_id uuid, name text, commission_rate numeric, tax_rate numeric,
      rating numeric, catalog_on_demand boolean, status text);
    create table public.products (id int primary key, store_id uuid, merchant_price numeric, price numeric);
    create function sangoub_private.is_system_admin() returns boolean language sql stable security definer as
      $$ select auth.uid() = '${ADMIN}'::uuid $$;
    create function sangoub_private.stores_reprice_products() returns trigger language plpgsql security definer as $$
    begin
      update public.products set price = round(merchant_price * (1 + coalesce(new.commission_rate, 0) / 100), 2) where store_id = new.id and merchant_price is not null;
      return new;
    end; $$;
    create trigger stores_reprice_products after update of commission_rate on public.stores
      for each row execute function sangoub_private.stores_reprice_products();
    alter table public.stores enable row level security;
    create policy read on public.stores for select to anon, authenticated using (true);
    create policy write on public.stores for update to authenticated
      using (sangoub_private.is_system_admin() or owner_id = auth.uid())
      with check (sangoub_private.is_system_admin() or owner_id = auth.uid());
    grant select, update on public.stores to anon, authenticated, service_role;
    insert into public.stores values ('${STORE}', '${MERCHANT}', 'store', 10, 0, 4, false, 'open');
    insert into public.products values (1, '${STORE}', 100, 110), (2, '${STORE}', null, 50);
    create function sangoub_private.products_apply_app_price() returns trigger language plpgsql security definer as $$
    begin
      if new.merchant_price is null then return new; end if;
      select round(new.merchant_price * (1 + coalesce(s.commission_rate, 0) / 100), 2) into new.price from public.stores s where s.id = new.store_id;
      return new;
    end; $$;
    create trigger products_apply_app_price before insert or update of merchant_price, price, store_id on public.products
      for each row execute function sangoub_private.products_apply_app_price();
    grant select, insert, update on public.products to authenticated, service_role;
  `);
  // In the order production got them, the last one twice: safe to run again.
  for (const name of ['20270106090000_commission_by_admin_only', '20270108090000_store_terms_by_admin_only', '20270108090000_store_terms_by_admin_only'])
    await db.exec(readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8'));

  const as = async (role: string, uid: string, sql: string) => {
    await db.exec(`set role ${role}; set test.uid = '${uid}';`);
    try { return (await db.query(sql)).affectedRows; }
    finally { await db.exec('reset role; reset test.uid;'); }
  };
  const now = async () => (await db.query<{ name: string; rate: number | null; price: number }>(
    'select s.name, s.commission_rate::float8 as rate, p.price::float8 as price from public.stores s join public.products p on p.store_id = s.id where p.id = 1')).rows[0];
  const product = async (number: number) => (await db.query<{ mp: number | null; price: number }>(
    `select merchant_price::float8 as mp, price::float8 as price from public.products where id = ${number}`)).rows[0];
  return { as, now, product, close: () => db.close() };
}

test('whoever manages a store cannot change its commission', async () => {
  const db = await database();
  for (const rate of ['0', '5', 'null']) {
    await assert.rejects(
      db.as('authenticated', MERCHANT, `update public.stores set name = 'x', commission_rate = ${rate}`),
      (error: any) => error.code === '42501');
  }
  assert.deepEqual(await db.now(), { name: 'store', rate: 10, price: 110 });
  await db.close();
});

test('the rest of the store is still saved, also when the same commission comes along', async () => {
  const db = await database();
  assert.equal(await db.as('authenticated', MERCHANT, `update public.stores set name = 'new name'`), 1);
  assert.equal(await db.as('authenticated', MERCHANT, `update public.stores set name = 'newer', commission_rate = 10.0`), 1);
  assert.deepEqual(await db.now(), { name: 'newer', rate: 10, price: 110 });
  await db.close();
});

test('the administration and the server change the commission, and the prices follow', async () => {
  const db = await database();
  assert.equal(await db.as('authenticated', ADMIN, 'update public.stores set commission_rate = 20'), 1);
  assert.deepEqual(await db.now(), { name: 'store', rate: 20, price: 120 });
  assert.equal(await db.as('service_role', '', 'update public.stores set commission_rate = 7'), 1);
  assert.deepEqual(await db.now(), { name: 'store', rate: 7, price: 107 });
  await db.close();
});

test('tax, rating, owner and catalogue mode are not for the store to write', async () => {
  const db = await database();
  for (const set of ['tax_rate = 14', 'rating = 5', `owner_id = '${ADMIN}'`, 'catalog_on_demand = true']) {
    await assert.rejects(db.as('authenticated', MERCHANT, `update public.stores set status = 'closed', ${set}`), (error: any) => error.code === '42501', set);
    assert.equal(await db.as('authenticated', ADMIN, `update public.stores set ${set.replace(ADMIN, MERCHANT)}`), 1);
  }
  assert.equal(await db.as('authenticated', MERCHANT, `update public.stores set status = 'closed'`), 1);
  await db.close();
});

test('a product keeps its merchant price, and the percentage is added to it', async () => {
  const db = await database();
  const merchant = (sql: string) => db.as('authenticated', MERCHANT, sql);
  await assert.rejects(merchant('update public.products set merchant_price = null, price = 90 where id = 1'), (error: any) => error.code === '42501');
  await merchant('update public.products set merchant_price = 200 where id = 1');
  assert.deepEqual(await db.product(1), { mp: 200, price: 220 });
  await merchant('update public.products set price = 1 where id = 1');
  assert.deepEqual(await db.product(1), { mp: 200, price: 220 });
  await merchant(`insert into public.products values (3, '${STORE}', null, 100)`);
  assert.deepEqual(await db.product(3), { mp: 100, price: 110 });
  await db.close();
});

test("Sangoub's own price stays a single price", async () => {
  const db = await database();
  await db.as('authenticated', MERCHANT, 'update public.products set price = 60 where id = 2');
  assert.deepEqual(await db.product(2), { mp: null, price: 60 });
  await db.as('authenticated', ADMIN, 'update public.products set merchant_price = null, price = 95 where id = 1');
  assert.deepEqual(await db.product(1), { mp: null, price: 95 });
  await db.close();
});
