import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migration = readFileSync(new URL('../supabase/migrations/20261205142102_nearby_courier_dispatch.sql', import.meta.url), 'utf8');
const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;

test('nearby dispatch filters by eligibility, reserves one invitation and assigns on acceptance', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table profiles (id uuid primary key, role text, courier_status text, store_id uuid, full_name text, phone text);
    create table stores (id uuid primary key, name text, latitude double precision, longitude double precision);
    create table user_roles (user_id uuid, store_id uuid);
    create table orders (id uuid primary key, store_id uuid, order_number text, status text, courier_id uuid, courier_name text,
      courier_phone text, updated_at timestamptz, payment_method text default 'cash', payment_status text default 'pending',
      payment_confirmed_at timestamptz, fulfillment_version integer default 2);
    create table order_fulfillments (order_id uuid, status text, issue_open boolean default false);
    grant select on all tables in schema public to service_role;
    grant update on orders, profiles, order_fulfillments to service_role;
    ${migration}
    insert into stores values ('${id(1)}', 'محل الاختبار', 30, 31), ('${id(2)}', 'متجر آخر', 30, 31);
    insert into profiles values
      ('${id(10)}', 'courier', 'active', null, 'قريب', '000'),
      ('${id(11)}', 'courier', 'active', null, 'أبعد', '000'),
      ('${id(12)}', 'courier', 'active', '${id(2)}', 'تابع لمتجر', '000'),
      ('${id(13)}', 'courier', 'active', null, 'مشغول', '000'),
      ('${id(14)}', 'courier', 'active', null, 'موقع قديم', '000'),
      ('${id(15)}', 'courier', 'active', null, 'خارج النطاق', '000'),
      ('${id(16)}', 'courier', 'active', null, 'مرتبط بصلاحية متجر', '000');
    insert into user_roles values ('${id(16)}', '${id(2)}');
    insert into orders(id,store_id,order_number,status,courier_id) values
      ('${id(20)}', '${id(1)}', 'SNG-1', 'ready', null),
      ('${id(21)}', '${id(1)}', 'SNG-2', 'ready', null),
      ('${id(22)}', '${id(2)}', 'SNG-3', 'with_courier', '${id(13)}');
    insert into order_fulfillments(order_id,status) values ('${id(20)}','ready'), ('${id(21)}','ready');
    insert into nearby_courier_availability values
      ('${id(10)}', 30.001, 31, now() + interval '90 seconds'),
      ('${id(11)}', 30.003, 31, now() + interval '90 seconds'),
      ('${id(12)}', 30, 31, now() + interval '90 seconds'),
      ('${id(13)}', 30, 31, now() + interval '90 seconds'),
      ('${id(14)}', 30, 31, now() - interval '1 second'),
      ('${id(15)}', 30.005, 31, now() + interval '90 seconds'),
      ('${id(16)}', 30, 31, now() + interval '90 seconds');
  `);
  await db.exec('set role authenticated');
  await assert.rejects(() => db.query('select * from nearby_courier_availability'), /permission denied/);
  await assert.rejects(() => db.query('select * from sangoub_available_nearby_couriers($1,500)', [id(1)]), /permission denied/);
  await db.exec('reset role; set role service_role');

  async function dispatch(action: string, args: Record<string, string | boolean>) {
    const fields = Object.keys(args);
    const { rows } = await db.query<{ result: any }>(
      `select sangoub_nearby_dispatch(p_action => $1, ${fields.map((key, index) => `p_${key} => $${index + 2}`).join(', ')}) as result`,
      [action, ...Object.values(args)],
    );
    return rows[0].result;
  }
  const merchant = { actor_id: id(30), store_id: id(1), order_id: id(20) };
  const secondOrder = { ...merchant, order_id: id(21) };
  const lookup = await dispatch('nearby-couriers', merchant);
  assert.deepEqual(lookup.couriers.map(({ id: courierId }: { id: string }) => courierId), [id(10), id(11)]);
  assert.deepEqual(Object.keys(lookup.couriers[0]).sort(), ['distanceMeters', 'id', 'name']);
  assert.equal((await dispatch('nearby-couriers', { ...merchant, store_id: id(2) })).error, 'ORDER_NOT_FOUND');

  await db.exec(`update nearby_dispatch_settings set radius_meters = 200`);
  assert.equal((await dispatch('nearby-couriers', merchant)).couriers.length, 1);
  assert.equal((await dispatch('request-nearby-courier', { ...merchant, courier_id: id(11) })).error, 'COURIER_UNAVAILABLE');
  await db.exec(`update nearby_dispatch_settings set radius_meters = 500`);
  assert.equal((await dispatch('request-nearby-courier', { ...merchant, courier_id: id(10) })).pending, true);
  assert.equal((await dispatch('request-nearby-courier', { ...secondOrder, courier_id: id(10) })).error, 'COURIER_UNAVAILABLE');
  const orderBefore = await db.query('select courier_id from orders where id = $1', [id(20)]);
  assert.equal((orderBefore.rows[0] as any).courier_id, null);

  const { requests } = await dispatch('courier-dispatch-inbox', { actor_id: id(10) });
  assert.deepEqual(Object.keys(requests[0]).sort(), ['expiresAt', 'id', 'orderNumber', 'storeName']);
  assert.equal((await dispatch('respond-to-dispatch', { actor_id: id(11), request_id: requests[0].id, accept: true })).error, 'REQUEST_NOT_FOUND');
  await db.exec(`update order_fulfillments set issue_open = true where order_id = '${id(20)}'`);
  const accept = { actor_id: id(10), request_id: requests[0].id, accept: true };
  assert.equal((await dispatch('respond-to-dispatch', accept)).error, 'ORDER_NOT_READY');
  await db.exec(`update order_fulfillments set issue_open = false where order_id = '${id(20)}'`);
  assert.equal((await dispatch('respond-to-dispatch', accept)).assigned, true);
  assert.equal((await dispatch('respond-to-dispatch', accept)).assigned, true);
  const orderAfter = await db.query('select courier_id, status from orders where id = $1', [id(20)]);
  assert.deepEqual(orderAfter.rows[0], { courier_id: id(10), status: 'ready' });
  assert.equal((await dispatch('nearby-couriers', secondOrder)).couriers[0].id, id(11));

  await dispatch('request-nearby-courier', { ...secondOrder, courier_id: id(11) });
  const rejected = (await dispatch('courier-dispatch-inbox', { actor_id: id(11) })).requests[0];
  assert.equal((await dispatch('respond-to-dispatch', { actor_id: id(11), request_id: rejected.id, accept: false })).assigned, false);
  assert.equal((await dispatch('nearby-couriers', secondOrder)).pending, undefined);
  await dispatch('request-nearby-courier', { ...secondOrder, courier_id: id(11) });
  const expiring = (await dispatch('courier-dispatch-inbox', { actor_id: id(11) })).requests[0];
  await db.exec(`update nearby_dispatch_requests set expires_at = now() - interval '1 second' where order_id = '${id(21)}'`);
  assert.equal((await dispatch('respond-to-dispatch', { actor_id: id(11), request_id: expiring.id, accept: true })).error, 'REQUEST_EXPIRED');
});
