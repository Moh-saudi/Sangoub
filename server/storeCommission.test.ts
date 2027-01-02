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
    create table public.stores (id uuid primary key, owner_id uuid, name text, commission_rate numeric);
    create table public.products (id int primary key, store_id uuid, merchant_price numeric, price numeric);
    create function sangoub_private.is_system_admin() returns boolean language sql stable security definer as
      $$ select auth.uid() = '${ADMIN}'::uuid $$;
    create function sangoub_private.stores_reprice_products() returns trigger language plpgsql security definer as $$
    begin
      update public.products set price = round(merchant_price * (1 + coalesce(new.commission_rate, 0) / 100), 2) where store_id = new.id;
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
    insert into public.stores values ('${STORE}', '${MERCHANT}', 'store', 10);
    insert into public.products values (1, '${STORE}', 100, 110);
  `);
  const file = new URL('../supabase/migrations/20270106090000_commission_by_admin_only.sql', import.meta.url);
  const migration = readFileSync(file, 'utf8');
  await db.exec(migration);
  await db.exec(migration); // Safe to run again.

  const as = async (role: string, uid: string, sql: string) => {
    await db.exec(`set role ${role}; set test.uid = '${uid}';`);
    try { return (await db.query(sql)).affectedRows; }
    finally { await db.exec('reset role; reset test.uid;'); }
  };
  const now = async () => (await db.query<{ name: string; rate: number | null; price: number }>(
    'select s.name, s.commission_rate::float8 as rate, p.price::float8 as price from public.stores s join public.products p on p.store_id = s.id')).rows[0];
  return { as, now, close: () => db.close() };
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
