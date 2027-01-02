import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { withPrivateTerms } from '../src/utils/privateTerms.ts';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const STORE = id(1), NEW_STORE = id(2), MERCHANT = id(3), ADMIN = id(4), OTHER = id(5);
const P1 = id(11), OWN = id(12), P3 = id(13), P4 = id(14), OLD_ITEM = id(21);
const sql = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

async function database(steps = 2) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema sangoub_private;
    grant usage on schema public, auth, sangoub_private to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.stores (id uuid primary key, owner_id uuid, name text, commission_rate numeric, tax_rate numeric,
      tax_number text, tax_registration_number text, commercial_register text, updated_at timestamptz);
    create table public.products (id uuid primary key default gen_random_uuid(), store_id uuid references public.stores(id) on delete cascade, name text, price numeric);
    create table public.order_items (id uuid primary key default gen_random_uuid(), product_id uuid, price numeric);
    create function sangoub_private.is_system_admin() returns boolean language sql stable security definer as
      $$ select coalesce(auth.uid() = '${ADMIN}'::uuid, false) $$;
    create function sangoub_private.can_manage_store(target uuid) returns boolean language sql stable security definer as
      $$ select exists (select 1 from public.stores where id = target and owner_id = auth.uid()) $$;
    create function sangoub_private.can_read_store_order(a uuid, b uuid[]) returns boolean language sql stable as $$ select false $$;
    create function sangoub_private.managed_store_ids() returns uuid[] language sql stable security definer as
      $$ select coalesce(array_agg(id), '{}') from public.stores where owner_id = auth.uid() $$;
    alter table public.stores enable row level security;
    alter table public.products enable row level security;
    create policy r on public.stores for select using (true);
    create policy r on public.products for select using (true);
    create policy w on public.stores for all to authenticated using (sangoub_private.is_system_admin() or owner_id = auth.uid());
    create policy w on public.products for all to authenticated using (sangoub_private.is_system_admin() or sangoub_private.can_manage_store(store_id));
    grant all on public.stores, public.products, public.order_items to anon, authenticated, service_role;
  `);
  await db.exec(sql('20261213120000_merchant_price_markup'));
  await db.exec(`
    insert into public.stores values ('${STORE}', '${MERCHANT}', 'store', 10, 0, 'T1', 'T1', 'C1');
    insert into public.products values ('${P1}', '${STORE}', 'p1', 0, 100), ('${OWN}', '${STORE}', 'own', 50, null);
    insert into public.order_items (id, product_id, price) values ('${OLD_ITEM}', '${P1}', 110);
  `);
  const names = ['20270106090000_commission_by_admin_only', '20270108090000_store_terms_by_admin_only',
    '20270109090000_private_terms_tables', '20270110090000_private_terms_only'];
  for (const name of names.slice(0, 2 + steps)) await db.exec(sql(name));
  const as = async (role: string, uid: string, query: string) => {
    await db.exec(`set role ${role}; set test.uid = '${uid}';`);
    try { return (await db.query<any>(query)).rows; }
    finally { await db.exec('reset role; reset test.uid;'); }
  };
  const all = async (query: string) => (await db.query<any>(query)).rows;
  const product = async (key: string) => (await all(`select p.price::float8 price, p.merchant_price public_mp, t.merchant_price::float8 mp
    from public.products p left join public.product_terms t on t.product_id = p.id where p.id = '${key}'`))[0];
  const terms = async (key = STORE) => (await all(`select commission_rate::float8 rate, tax_number tax, commercial_register register from public.store_terms where store_id = '${key}'`))[0];
  const denied = (uid: string, query: string) => assert.rejects(as('authenticated', uid, query), (error: any) => error.code === '42501', query);
  return { as, all, product, terms, denied, merchant: (q: string) => as('authenticated', MERCHANT, q), admin: (q: string) => as('authenticated', ADMIN, q), close: () => db.close() };
}

test('step 1 copies what is there and follows every change; the public columns still answer', async () => {
  const db = await database(1);
  assert.deepEqual(await db.terms(), { rate: 10, tax: 'T1', register: 'C1' });
  await db.merchant(`update public.products set merchant_price = 200 where id = '${P1}'`);
  assert.deepEqual(await db.product(P1), { price: 220, public_mp: '200.00', mp: 200 });
  await db.admin(`update public.stores set commission_rate = 5`);
  assert.equal((await db.terms()).rate, 5);
  assert.equal((await db.product(P1)).price, 210);
  await db.all(`insert into public.order_items (product_id, price) values ('${P1}', 210)`);
  assert.deepEqual((await db.all('select merchant_price::float8 mp from public.order_item_terms order by 1')).map(row => row.mp), [100, 200]);
  await db.close();
});

test('nothing private is left in the public rows, and only staff and the administration read it', async () => {
  const db = await database();
  for (const table of ['stores', 'products', 'order_items']) {
    const row = JSON.stringify(await db.as('anon', '', `select * from public.${table}`));
    assert.ok(row.includes('"price"') || row.includes('"tax_rate"'), 'select * still works');
    assert.doesNotMatch(row, /T1|C1|"(commission_rate|merchant_price)":"/);
  }
  for (const [role, uid, count] of [['anon', '', 0], ['authenticated', OTHER, 0], ['authenticated', MERCHANT, 1], ['authenticated', ADMIN, 1]] as const) {
    assert.equal((await db.as(role, uid, 'select * from public.store_terms')).length, count, role + uid);
    assert.equal((await db.as(role, uid, 'select * from public.product_terms')).length, count, role + uid);
  }
  await db.denied(MERCHANT, 'select * from public.order_item_terms');
  await db.denied(MERCHANT, 'update public.store_terms set commission_rate = 0');
  await db.denied(MERCHANT, 'update public.product_terms set merchant_price = 0');
  assert.equal((await db.as('service_role', '', 'select * from public.order_item_terms')).length, 1);
  await db.close();
});

test('the store: same writes as before, same refusals', async () => {
  const db = await database();
  await db.merchant(`update public.stores set name = 'n'`);
  for (const set of ['commission_rate = 0', `tax_number = 'x'`, 'tax_rate = 14']) await db.denied(MERCHANT, `update public.stores set ${set}`);
  await db.merchant('update public.stores set commission_rate = null, tax_number = null');
  assert.deepEqual(await db.terms(), { rate: 10, tax: 'T1', register: 'C1' });
  // One column changes, the others stay; then the whole store saved as the dashboard does.
  await db.admin('update public.stores set commission_rate = 7');
  assert.deepEqual(await db.terms(), { rate: 7, tax: 'T1', register: 'C1' });
  assert.equal((await db.product(P1)).price, 107);
  const save = (key: string, rate: string) => `insert into public.stores (id, name, commission_rate, tax_number) values ('${key}', 's', ${rate}, 'T2')
    on conflict (id) do update set name = excluded.name, commission_rate = excluded.commission_rate, tax_number = excluded.tax_number`;
  await db.admin(save(STORE, '8'));
  assert.deepEqual(await db.terms(), { rate: 8, tax: 'T2', register: 'C1' });
  await db.admin(save(STORE, 'null'));
  assert.equal((await db.terms()).rate, null);
  assert.equal((await db.product(P1)).price, 100);
  await db.admin(save(NEW_STORE, '3'));
  assert.equal((await db.terms(NEW_STORE)).rate, 3);
  await assert.rejects(db.admin('update public.stores set commission_rate = 11'), (error: any) => error.code === '23514');
  assert.deepEqual(await db.all('select 1 from public.stores where coalesce(commission_rate::text, tax_number) is not null'), []);
  await db.close();
});

test('the product: the app price follows the merchant price on every way of saving', async () => {
  const db = await database();
  const saved = await db.merchant(`update public.products set merchant_price = 200 where id = '${P1}' returning price::float8`);
  assert.equal(saved[0].price, 220);
  await db.merchant(`update public.products set price = 1 where id = '${P1}'`);
  assert.deepEqual(await db.product(P1), { price: 220, public_mp: null, mp: 200 });
  const save = (key: string, price: number, mp: string) => `insert into public.products (id, store_id, name, price, merchant_price) values ('${key}', '${STORE}', 'x', ${price}, ${mp})
    on conflict (id) do update set name = excluded.name, price = excluded.price, merchant_price = excluded.merchant_price`;
  await db.merchant(save(P1, 300, '300'));
  assert.deepEqual(await db.product(P1), { price: 330, public_mp: null, mp: 300 });
  await db.merchant(save(P3, 40, '40'));
  assert.deepEqual(await db.product(P3), { price: 44, public_mp: null, mp: 40 });
  await db.merchant(save(P4, 20, 'null'));
  assert.deepEqual(await db.product(P4), { price: 22, public_mp: null, mp: 20 });
  await db.denied(MERCHANT, `update public.products set merchant_price = null, price = 9 where id = '${P1}'`);
  await db.denied(MERCHANT, save(P1, 9, 'null'));
  // Sangoub's own price.
  await db.merchant(`update public.products set price = 60 where id = '${OWN}'`);
  assert.deepEqual(await db.product(OWN), { price: 60, public_mp: null, mp: null });
  await db.admin(save(P1, 95, 'null'));
  assert.deepEqual(await db.product(P1), { price: 95, public_mp: null, mp: null });
  await db.all(`delete from public.stores where id = '${STORE}'`);
  assert.deepEqual(await db.all('select * from public.product_terms'), []);
  await db.close();
});

test('an ordered item keeps its merchant price out of the customer\'s sight', async () => {
  const db = await database();
  await db.all(`insert into public.order_items (product_id, price) values ('${P1}', 110), ('${P1}', 90), ('${OWN}', 50)`);
  assert.deepEqual(await db.all('select merchant_price::float8 mp from public.order_item_terms'), [{ mp: 100 }, { mp: 100 }]);
  assert.deepEqual(await db.all('select 1 from public.order_items where merchant_price is not null'), []);
  await db.close();
});

test('a row read with its terms looks as it did before', () => {
  assert.deepEqual(withPrivateTerms({ id: 1, commission_rate: null, store_terms: { commission_rate: 7 } }), { id: 1, commission_rate: 7 });
  assert.deepEqual(withPrivateTerms({ id: 1, merchant_price: null, product_terms: null }), { id: 1, merchant_price: null });
  assert.equal(withPrivateTerms(null), null);
});
