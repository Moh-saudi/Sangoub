import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const file = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;
const STORE = id(1), OTHER_STORE = id(2), CASHIER = id(90);
const A = id(10), B = id(11), STORE_COURIER = id(12);

async function database(t: { after(fn: () => unknown): void }) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema sangoub_private;
    create table stores (id uuid primary key, name text, latitude double precision, longitude double precision);
    create table profiles (id uuid primary key, role text, courier_status text, store_id uuid, full_name text, phone text,
      off_duty boolean default false, vehicle_type text);
    create table user_roles (user_id uuid, store_id uuid);
    create table orders (id uuid primary key, store_id uuid, store_ids uuid[], order_number text, status text, courier_id uuid,
      courier_name text, courier_phone text, updated_at timestamptz, payment_method text default 'cash',
      payment_status text default 'pending', payment_confirmed_at timestamptz, fulfillment_version integer default 1,
      delivery_fee numeric, tip numeric default 0, total_amount numeric);
    create table order_fulfillments (order_id uuid, status text, issue_open boolean default false);
    create table delivery_service_coverage (id boolean primary key, config jsonb);
    create table courier_presence (courier_id uuid primary key, receiving boolean, latitude double precision, longitude double precision,
      location_at timestamptz, last_seen_at timestamptz);
    create table courier_locations (courier_id uuid primary key, latitude double precision, longitude double precision, updated_at timestamptz);
    ${file('20261205170131_nearby_courier_dispatch.sql')}
    ${file('20261231090000_courier_accounts.sql')}
    ${file('20261231120000_broadcast_dispatch_and_store_couriers.sql')}
    ${file('20261231133000_broadcast_include_closed_app_couriers.sql')}
    ${file('20261231143000_dispatch_push_metrics.sql')}
    ${file('20270101090000_dispatch_many_orders.sql')}
    ${file('20270102120000_picker_present_couriers.sql')}
    ${file('20270104090000_courier_own_commission.sql')}
    insert into delivery_service_coverage values (true, '{"pricing":{"courierCommissionPercent":15,"courierCashLimit":500}}');
    insert into stores values ('${STORE}', 'محل', 30, 31), ('${OTHER_STORE}', 'محل تاني', 30, 31);
    insert into profiles(id, role, courier_status, store_id, full_name) values
      ('${A}', 'courier', 'active', null, 'أ'), ('${B}', 'courier', 'active', null, 'ب'),
      ('${STORE_COURIER}', 'courier', 'active', '${OTHER_STORE}', 'مندوب محل');
    insert into orders(id, store_id, order_number, status, delivery_fee, total_amount) values
      ('${id(20)}', '${STORE}', '1', 'ready', 40, 240), ('${id(21)}', '${STORE}', '2', 'ready', 40, 240),
      ('${id(22)}', '${OTHER_STORE}', '3', 'ready', 40, 240);
  `);
  const call = async (name: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    const { rows } = await db.query<{ result: any }>(
      `select ${name}(${keys.map((key, index) => `p_${key} => $${index + 1}`).join(', ')}) as result`, Object.values(args));
    return rows[0].result;
  };
  return {
    db,
    near: (action: string, args: Record<string, unknown>) => call('sangoub_nearby_dispatch', { action, ...args }),
    store: (action: string, args: Record<string, unknown>) => call('sangoub_store_dispatch', { action, ...args }),
    sweep: () => call('sangoub_dispatch_sweep', { limit: 50 }),
    /** Lets a minute pass for the searches and the offers. */
    minute: () => db.exec(`update nearby_dispatch_searches set next_step_at = next_step_at - interval '60 seconds', started_at = started_at - interval '60 seconds';
      update nearby_dispatch_requests set expires_at = expires_at - interval '60 seconds';`),
  };
}

const broadcast = (order: number, store = STORE) => ({ actor_id: CASHIER, store_id: store, order_id: id(order) });

test('orders ready at the same moment reach the same couriers, who each take one', async t => {
  const { near, db } = await database(t);
  const first = await near('broadcast-nearby-order', broadcast(20));
  const second = await near('broadcast-nearby-order', broadcast(21));
  assert.equal(first.count, 3);
  assert.equal(second.count, 3, 'the first order does not reserve the couriers');
  assert.deepEqual((await near('broadcast-nearby-order', broadcast(20))).requestedCourierIds, [], 'a second press rings nobody');

  const inbox = async (courier: string) => (await near('courier-dispatch-inbox', { actor_id: courier })).requests;
  const ofA = await inbox(A), ofB = await inbox(B);
  assert.equal(ofA.length, 2);
  const answer = (courier: string, requests: any[], number: string, accept = true) =>
    near('respond-to-dispatch', { actor_id: courier, request_id: requests.find(r => r.orderNumber === number).id, accept });

  assert.equal((await answer(A, ofA, '1')).assigned, true);
  assert.equal((await answer(B, ofB, '1')).error, 'ORDER_TAKEN');
  assert.equal((await answer(A, ofA, '2')).error, 'COURIER_BUSY');
  assert.equal((await inbox(A)).length, 0, 'nothing is offered during a trip');
  assert.equal((await near('nearby-couriers', broadcast(21))).pendingCount, 2, 'a busy courier is not counted');
  assert.equal((await answer(B, ofB, '2')).assigned, true);
  const { rows } = await db.query<any>(`select courier_id from orders where id in ('${id(20)}','${id(21)}') order by order_number`);
  assert.deepEqual(rows.map(row => row.courier_id), [A, B]);
  const dated = await db.query<any>(`select count(*)::int n from nearby_dispatch_requests where status = 'accepted' and responded_at is not null`);
  assert.equal(dated.rows[0].n, 2);
});

test('the server reminds, alerts, asks again and stops by itself', async t => {
  const { near, sweep, minute } = await database(t);
  await near('broadcast-nearby-order', broadcast(20));
  const early = await sweep();
  assert.deepEqual([early.pushes, early.alerts], [[], []], 'nothing before the minute is over');
  assert.ok(early.nextInMs > 0 && early.nextInMs <= 60_000);

  const requests = (await near('courier-dispatch-inbox', { actor_id: B })).requests;
  await near('respond-to-dispatch', { actor_id: B, request_id: requests[0].id, accept: false });

  const seen: Array<[number, string[]]> = [];
  const asked: number[] = [];
  for (let step = 1; step <= 9; step += 1) {
    await minute();
    const result = await sweep();
    assert.ok(!result.pushes.some((push: any) => push.courierId === B), 'who declined is left alone');
    asked.push(result.pushes.length);
    if (result.alerts.length) seen.push([step, result.alerts.map((alert: any) => String(alert.final))]);
    assert.deepEqual((await sweep()).pushes, [], 'a step is taken once');
  }
  assert.deepEqual(asked, [2, 0, 2, 2, 0, 2, 2, 0, 0]);
  assert.deepEqual(seen, [[2, ['false']], [9, ['true']]]);
  const state = await near('nearby-couriers', broadcast(20));
  assert.equal(state.search.status, 'exhausted');
  assert.equal((await sweep()).nextInMs, null);

  const again = await near('broadcast-nearby-order', broadcast(20));
  assert.equal(again.count, 3, 'a new search by the merchant asks everyone');
});

test('the search stops when the order is taken, and waits while it is on hold', async t => {
  const { db, near, sweep, minute } = await database(t);
  await db.exec(`update orders set fulfillment_version = 2; insert into order_fulfillments values ('${id(20)}','ready'), ('${id(21)}','ready')`);
  await near('broadcast-nearby-order', broadcast(20));
  await near('broadcast-nearby-order', broadcast(21));
  await db.exec(`update orders set courier_id = '${A}' where id = '${id(20)}'; update order_fulfillments set issue_open = true where order_id = '${id(21)}'`);
  await minute();
  assert.deepEqual((await sweep()).pushes, []);
  const { rows } = await db.query<any>('select status, step from nearby_dispatch_searches order by order_id');
  assert.deepEqual(rows, [{ status: 'finished', step: 0 }, { status: 'searching', step: 0 }]);
});

test('a courier who becomes available later is asked at the next step', async t => {
  const { db, near, sweep, minute } = await database(t);
  await db.exec(`update profiles set off_duty = true where id <> '${A}'`);
  assert.equal((await near('broadcast-nearby-order', broadcast(20))).count, 1);
  await db.exec(`update profiles set off_duty = false where id = '${B}'`);
  await minute(); await minute();
  await sweep();
  assert.equal((await near('courier-dispatch-inbox', { actor_id: B })).requests.length, 1);
});

test('a courier over the cash limit is not asked and cannot accept', async t => {
  const { db, near } = await database(t);
  await near('broadcast-nearby-order', broadcast(20));
  const request = (await near('courier-dispatch-inbox', { actor_id: A })).requests[0];
  await db.exec(`insert into courier_ledger(courier_id, kind, amount) values ('${A}', 'settlement', -501)`);
  assert.equal((await near('respond-to-dispatch', { actor_id: A, request_id: request.id, accept: true })).error, 'CASH_LIMIT');
  const offered = await near('broadcast-nearby-order', broadcast(21));
  assert.ok(!offered.requestedCourierIds.includes(A));
});

test('a store courier owes Sangoub its commission only for other stores', async t => {
  const { db } = await database(t);
  await db.exec(`update orders set courier_id = '${STORE_COURIER}' where id in ('${id(20)}', '${id(22)}');
    update orders set status = 'delivered' where id in ('${id(20)}', '${id(22)}')`);
  const { rows } = await db.query<any>('select order_id, commission::float, amount::float from courier_ledger');
  assert.deepEqual(rows, [{ order_id: id(20), commission: 6, amount: 34 - 240 }]);
});

test('each courier pays their own percentage, and a recorded trip keeps the one it had', async t => {
  const { db } = await database(t);
  await db.exec(`insert into courier_commissions(courier_id, percent) values ('${A}', 10), ('${STORE_COURIER}', 0);
    update orders set courier_id = '${A}', tip = 5 where id = '${id(20)}';
    update orders set courier_id = '${B}' where id = '${id(21)}';
    update orders set status = 'delivered' where id in ('${id(20)}', '${id(21)}');
    update courier_commissions set percent = 30 where courier_id = '${A}'`);
  const { rows } = await db.query<any>('select courier_id, commission_rate::float rate, commission::float, amount::float from courier_ledger order by courier_id');
  assert.deepEqual(rows, [
    { courier_id: A, rate: 10, commission: 4, amount: 36 + 5 - 240 },
    { courier_id: B, rate: 15, commission: 6, amount: 34 - 240 },
  ]);
  await db.exec(`update orders set store_id = '${STORE}', courier_id = '${STORE_COURIER}', status = 'delivered' where id = '${id(22)}'`);
  const zero = await db.query<any>(`select commission::float from courier_ledger where courier_id = '${STORE_COURIER}'`);
  assert.deepEqual(zero.rows, [{ commission: 0 }], 'zero is a percentage, not a missing one');
  await assert.rejects(db.exec(`insert into courier_commissions(courier_id, percent) values ('${B}', 51)`));
  await assert.rejects(db.exec(`set role authenticated; select * from courier_commissions`), /permission denied/);
  await db.exec('reset role');
});

test('the cashier app says how many couriers were asked, and may still pick one', async t => {
  const { near, store, db } = await database(t);
  await db.exec(`insert into courier_presence select id, true, 30.001, 31.001, now(), now() from profiles`);
  await near('broadcast-nearby-order', broadcast(20));
  await near('broadcast-nearby-order', broadcast(21));
  const state = await store('state', broadcast(20));
  assert.equal(state.pending.name, 'أقرب 3 مناديب');
  assert.equal(state.couriers.length, 3, 'couriers with other offers stay in the list');
  assert.equal((await store('request', { ...broadcast(20), courier_id: A })).pending, true);
});

test('the cashier list shows only couriers who are there now, and who was asked', async t => {
  const { near, store, db } = await database(t);
  await db.exec(`insert into courier_presence values
    ('${A}', true, 30.001, 31.001, now() - interval '2 minutes', now()),
    ('${B}', true, 30.001, 31.001, now() - interval '36 hours', now() - interval '36 hours');`);
  const names = async () => (await store('state', broadcast(20))).couriers.map((c: any) => [c.id, c.asked, c.latitude]);
  assert.deepEqual(await names(), [[A, false, 30.001]], 'an old position or none is not a courier nearby');

  assert.equal((await near('broadcast-nearby-order', broadcast(20))).count, 3, 'everyone approved is still notified');
  assert.deepEqual(await names(), [[A, true, 30.001]]);

  await db.exec(`update courier_presence set receiving = false where courier_id = '${A}'`);
  assert.deepEqual(await names(), [], 'who stopped receiving leaves the list');
});

test('the repeat runs on the worker that can send notifications', () => {
  const config = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  assert.match(config('wrangler.mobile-checkout.jsonc'), /"crons": \["\* \* \* \* \*"\]/);
  assert.match(config('wrangler.jsonc'), /"crons": \[\]/);
  assert.match(config('worker.mobile-checkout.ts'), /runDispatchSweep\(/);
});
