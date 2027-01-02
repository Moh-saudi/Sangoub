import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const ORDER = id(1), STORE = id(2), STAFF = id(3), COURIER = id(4), CUSTOMER = id(5), ADMIN = id(6), OTHER = id(7);

async function database(status = 'ready') {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema sangoub_private;
    grant usage on schema public, auth, sangoub_private to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.orders (id uuid primary key, customer_id uuid, store_id uuid, store_ids uuid[], courier_id uuid,
      courier_name text, courier_phone text, status text, payment_method text, payment_status text, subtotal numeric,
      delivery_fee numeric, tip numeric, total_amount numeric, notes text, updated_at timestamptz);
    create function sangoub_private.is_system_admin() returns boolean language sql stable security definer as
      $$ select coalesce(auth.uid() = '${ADMIN}'::uuid, false) $$;
    create function sangoub_private.can_read_store_order(primary_store uuid, participating_stores uuid[]) returns boolean
      language sql stable security definer as
      $$ select coalesce(auth.uid() = '${STAFF}'::uuid and '${STORE}'::uuid = any (participating_stores || primary_store), false) $$;
    create function sangoub_private.guard_customer_order_fields() returns trigger language plpgsql as $$ begin return new; end; $$;
    create trigger guard_customer_order_fields before update on public.orders
      for each row execute function sangoub_private.guard_customer_order_fields();
    alter table public.orders enable row level security;
    create policy write on public.orders for all to authenticated using (customer_id = auth.uid() or courier_id = auth.uid()
      or sangoub_private.is_system_admin() or sangoub_private.can_read_store_order(store_id, store_ids));
    grant select, update on public.orders to anon, authenticated, service_role;
    insert into public.orders values ('${ORDER}', '${CUSTOMER}', '${STORE}', array['${STORE}'::uuid], '${COURIER}',
      'courier', '010', '${status}', 'cash', 'cash_on_delivery', 200, 25, 5, 230, null, now());
  `);
  await db.exec(readFileSync(new URL('../supabase/migrations/20270107090000_order_amounts_by_server_only.sql', import.meta.url), 'utf8'));
  const as = async (role: string, uid: string, set: string) => {
    await db.exec(`set role ${role}; set test.uid = '${uid}';`);
    try { return (await db.query(`update public.orders set ${set}`)).affectedRows; }
    finally { await db.exec('reset role; reset test.uid;'); }
  };
  const refused = (uid: string, set: string) => assert.rejects(as('authenticated', uid, set), (error: any) => error.code === '42501', set);
  return { as, refused, close: () => db.close() };
}

const MONEY = ['total_amount = 1', 'subtotal = 1', 'delivery_fee = 500', 'tip = 0', `payment_status = 'paid'`,
  `payment_method = 'transfer'`, `status = 'delivered'`, `status = 'cancelled'`];

test('the store, the courier and the customer cannot write amounts, payment or stage', async () => {
  const db = await database();
  for (const person of [STAFF, COURIER, CUSTOMER]) {
    for (const set of MONEY) await db.refused(person, set);
    // Nor along with something they may write.
    await db.refused(person, `notes = 'x', total_amount = 1`);
    assert.equal(await db.as('authenticated', person, `notes = 'note', updated_at = now()`), 1);
  }
  await db.close();
});

test('only the store chooses who delivers, and only until the order is over', async () => {
  const db = await database();
  await db.refused(COURIER, `courier_name = 'x'`);
  await db.refused(CUSTOMER, `courier_id = '${OTHER}'`);
  assert.equal(await db.as('authenticated', STAFF, `courier_id = '${OTHER}', courier_name = 'new', courier_phone = '011', updated_at = now()`), 1);
  await db.close();
  for (const over of ['delivered', 'cancelled']) {
    const ended = await database(over);
    await ended.refused(STAFF, `courier_id = '${OTHER}'`);
    await ended.close();
  }
});

test('the administration and the server still write everything', async () => {
  const db = await database();
  assert.equal(await db.as('authenticated', ADMIN, `status = 'preparing', total_amount = 240`), 1);
  assert.equal(await db.as('service_role', '', `status = 'delivered', payment_status = 'paid', total_amount = 230`), 1);
  await db.close();
});
