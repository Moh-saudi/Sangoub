import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(new URL('../supabase/migrations/20261205174747_volt_courier_quotes.sql', import.meta.url), 'utf8');
const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;

test('Volt reserves an eligible courier, preserves the agreed quote and requires paid status for delivery', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
    grant usage on schema auth to authenticated;
    create publication supabase_realtime;
    create table profiles (id uuid primary key, role text, courier_status text, store_id uuid, full_name text);
    create table stores (id uuid primary key, latitude double precision, longitude double precision);
    create table user_roles (user_id uuid, store_id uuid);
    create table orders (id uuid primary key default gen_random_uuid(), customer_id uuid, customer_name text,
      customer_phone text, store_id uuid not null, store_ids uuid[], courier_id uuid, courier_name text, restaurant_name text,
      order_number text, status text, subtotal numeric, delivery_fee numeric, total_amount numeric, payment_method text,
      payment_status text, delivery_address text, coordinates jsonb, delivery_lat double precision, delivery_lng double precision,
      client_request_id text unique, notes text, updated_at timestamptz, delivered_at timestamptz);
    create table order_payments (order_id uuid primary key);
    create table nearby_dispatch_settings (id boolean primary key, enabled boolean, radius_meters integer);
    create table nearby_courier_availability (courier_id uuid, latitude double precision, longitude double precision, expires_at timestamptz);
    create table nearby_dispatch_requests (courier_id uuid, status text, expires_at timestamptz);
    grant select on all tables in schema public to service_role;
    grant update on profiles to service_role;
    grant insert, update on orders to service_role;
    ${migration}
    insert into nearby_dispatch_settings values (true, true, 500);
    insert into stores values ('${id(1)}', 30, 31);
    insert into profiles values
      ('${id(10)}','courier','active',null,'أقرب مندوب'),
      ('${id(11)}','courier','active',null,'المندوب الثاني'),
      ('${id(12)}','courier','active','${id(1)}','مندوب المتجر'),
      ('${id(13)}','courier','active',null,'بعيد'),
      ('${id(14)}','courier','active',null,'موقع قديم'),
      ('${id(20)}','employee',null,null,'العميل'),
      ('${id(21)}','employee',null,null,'عميل آخر');
    insert into nearby_courier_availability values
      ('${id(10)}',30.001,31,now() + interval '5 minutes'),
      ('${id(11)}',30.003,31,now() + interval '5 minutes'),
      ('${id(12)}',30,31,now() + interval '5 minutes'),
      ('${id(13)}',30.010,31,now() + interval '5 minutes'),
      ('${id(14)}',30,31,now() - interval '5 minutes');
  `);
  await db.exec('set role authenticated');
  await assert.rejects(() => db.query('select * from volt_delivery_requests'), /permission denied/);
  await assert.rejects(() => db.query('select sangoub_volt_action($1,$2,$3)', ['book', id(20), id(30)]), /permission denied/);
  await db.exec('reset role; set role service_role');

  const pickup = { latitude: 30, longitude: 31, address: 'نقطة الاستلام' };
  const destination = { latitude: 30.01, longitude: 31.01, address: 'وجهة الطرد' };
  async function act(action: string, actor: number, request = 30, amount?: number) {
    const { rows } = await db.query<{ result: { ok?: boolean; error?: string; orderId?: string } }>(
      'select sangoub_volt_action($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',
      [action, id(actor), id(request), amount ?? null, JSON.stringify(pickup), JSON.stringify(destination), 'طرد وثائق', 'العميل', ''],
    );
    return rows[0].result;
  }
  assert.equal((await act('request', 20)).ok, true);
  assert.equal((await act('request', 20)).ok, true);
  assert.equal((await act('request', 20, 31)).error, 'OPEN_REQUEST');
  const merchantCandidates = await db.query<{ courier_id: string }>('select courier_id from sangoub_available_nearby_couriers($1,500)', [id(1)]);
  assert(!merchantCandidates.rows.some(row => row.courier_id === id(10)));
  await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub = '${id(21)}'`);
  assert.equal((await db.query('select request_id from volt_delivery_updates')).rows.length, 0);
  await db.exec(`set request.jwt.claim.sub = '${id(10)}'`);
  assert.deepEqual((await db.query('select request_id from volt_delivery_updates')).rows, [{ request_id: id(30) }]);
  await db.exec('reset role; set role service_role');
  assert.equal((await act('quote', 11, 30, 45)).error, 'NOT_FOUND');
  assert.equal((await act('decline', 10)).ok, true);
  assert.equal((await act('retry', 20)).ok, true);
  assert.equal((await act('quote', 11, 30, 45)).ok, true);
  assert.equal((await act('accept', 21)).error, 'NOT_FOUND');
  assert.equal((await act('accept', 20)).ok, true);
  const booked = await act('book', 20);
  assert(booked.orderId);
  assert.equal((await act('book', 20)).orderId, booked.orderId);
  const order = await db.query('select store_id, total_amount, payment_status from orders where id = $1', [booked.orderId]);
  assert.deepEqual(order.rows[0], { store_id: null, total_amount: '45.00', payment_status: 'pending' });
  assert.equal((await act('picked-up', 11)).error, 'NOT_AVAILABLE');
  await assert.rejects(() => db.query("update orders set payment_method = 'cash' where id = $1", [booked.orderId]), /VOLT_CARD_REQUIRED/);
  await db.query("update orders set payment_status = 'paid' where id = $1", [booked.orderId]);
  assert.equal((await act('delivered', 11)).error, 'NOT_AVAILABLE');
  assert.equal((await act('picked-up', 11)).ok, true);
  assert.equal((await act('delivered', 11)).ok, true);
  assert.equal((await act('delivered', 11)).ok, true);
  const delivered = await db.query('select status, delivered_at is not null as completed from orders where id = $1', [booked.orderId]);
  assert.deepEqual(delivered.rows[0], { status: 'delivered', completed: true });
});

test('guest courier summary checks coordinates and throttles each caller before reading couriers', async () => {
  const { voltNearbySummary } = await import('./voltDelivery.ts');
  await assert.rejects(voltNearbySummary({ latitude: 'x', longitude: 31.7 }, 'guest-a'), (e: any) => e.status === 400);
  // The first call goes on to the database (unconfigured here); the second
  // call from the same caller is refused before reaching it.
  await voltNearbySummary({ latitude: 30.12, longitude: 31.73 }, 'guest-b').catch(() => undefined);
  await assert.rejects(voltNearbySummary({ latitude: 30.12, longitude: 31.73 }, 'guest-b'), (e: any) => e.status === 429);
});
