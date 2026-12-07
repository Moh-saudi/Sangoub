import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import worker from '../worker.ts';
import { buildOrder } from '../server/orderBuilder.ts';
import { sendCustomerOrderStage } from '../server/handlers/notifications.ts';
import type { Product, Store } from '../src/types/index.ts';

const id = (number: number) => `ab000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const customer = id(1);
const merchant = id(2);
const admin = id(3);
const courier = id(4);
const outsider = id(5);
const store = id(6);
const product = id(7);
const otp = '1742';

test('customer stage push reuses the recorded event and does not insert another message', async (t) => {
  const previous = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-stage-notification-test';
  t.after(() => {
    if (previous === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previous;
  });
  let claimed = false;
  let deviceLookups = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/rest/v1/rpc/claim_sangoub_customer_order_push') {
      assert.deepEqual(JSON.parse(String(init?.body)), { p_order_id: id(31), p_stage: 'delivered' });
      if (claimed) return Response.json([]);
      claimed = true;
      return Response.json([{ recipient_id: customer, message_title: 'تم تسليم طلبك', message_body: 'طلب محلي' }]);
    }
    assert.equal(url.pathname, '/rest/v1/notification_devices');
    assert.equal(url.searchParams.get('user_id'), `in.(${customer})`);
    deviceLookups++;
    return Response.json([]);
  });

  assert.equal((await sendCustomerOrderStage(id(31), 'delivered'))?.fcmDeliveryStatus, 'recorded_only');
  assert.equal(await sendCustomerOrderStage(id(31), 'delivered'), undefined);
  assert.equal(deviceLookups, 1);
});

test('Worker routes orders, portals and delivery to JSON handlers', async () => {
  const env = {
    ASSETS: { fetch: async () => new Response('storefront') },
    CATALOG_IMAGES: {} as Parameters<typeof worker.fetch>[1]['CATALOG_IMAGES'],
    SANGOUB_GEIDEA_ENABLED: 'false',
  };
  for (const path of ['/api/orders', '/api/operations', '/api/admin-data', '/api/order-delivery', '/api/notifications']) {
    const response = await worker.fetch(new Request(`https://local.example${path}`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: '{}',
    }), env);
    assert.equal(response.status, 401, path);
    assert.match(response.headers.get('content-type') || '', /application\/json/, path);
  }
  const response = await worker.fetch(new Request('https://local.example/api/geidea/callback', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: '{}',
  }), env);
  assert.equal(response.status, 503);
  assert.equal(await (await worker.fetch(new Request('https://local.example/checkout/success'), env)).text(), 'storefront');
});

test('legacy merchant preparation queues the confirmed order stage once', async (t) => {
  const previousSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-merchant-notification-test';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previousSecret;
  });
  const orderId = id(19);
  const order = {
    id: orderId, status: 'received', store_id: store, store_ids: [store],
    kitchen_status: {}, payment_method: 'instapay', payment_status: 'pending',
    payment_confirmed_at: null, fulfillment_version: 1,
    updated_at: '2026-11-25T12:00:00Z',
  };
  const dispatched: string[] = [];
  const pendingTasks: Promise<unknown>[] = [];
  let lostUpdate = true;

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    switch (url.pathname) {
      case '/auth/v1/user':
        return Response.json({ id: merchant, email_confirmed_at: '2026-11-25T12:00:00Z' });
      case '/rest/v1/profiles':
        return Response.json([{}]);
      case '/rest/v1/user_roles':
        return Response.json([{ store_id: store, roles: { name_en: 'Store Owner' } }]);
      case '/rest/v1/orders':
        if (init?.method !== 'PATCH') return Response.json([order]);
        assert.equal(url.searchParams.get('updated_at'), `eq.${order.updated_at}`);
        if (lostUpdate) return Response.json([]);
        Object.assign(order, JSON.parse(String(init.body)));
        return Response.json([{ id: orderId }]);
      case '/rest/v1/rpc/claim_sangoub_customer_order_push': {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.p_order_id, orderId);
        dispatched.push(body.p_stage);
        return Response.json([{ recipient_id: customer, message_title: 'تم تحديث الطلب', message_body: 'طلب اختبار' }]);
      }
      case '/rest/v1/notification_devices':
        return Response.json([]);
      default:
        throw new Error(`Unexpected local fixture request ${url.pathname}`);
    }
  });

  const advance = (next: 'preparing' | 'ready') =>
    worker.fetch(new Request('https://local.example/api/operations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-merchant-token' },
      body: JSON.stringify({ action: 'legacy-prepare', id: orderId, storeId: store, next }),
    }), {
      ASSETS: { fetch: async () => new Response('storefront') },
      CATALOG_IMAGES: {} as Parameters<typeof worker.fetch>[1]['CATALOG_IMAGES'],
    }, { waitUntil: task => pendingTasks.push(task) });

  assert.equal((await advance('preparing')).status, 409);
  assert.equal(pendingTasks.length, 0);
  lostUpdate = false;
  assert.equal((await advance('preparing')).status, 200);
  assert.equal((await advance('preparing')).status, 409);
  assert.equal((await advance('ready')).status, 200);
  await Promise.all(pendingTasks);
  assert.deepEqual(dispatched, ['preparing', 'ready']);
  assert.equal(order.payment_status, 'pending');
});

test('a checkout retry returns the same saved order before consulting the catalog', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const requestId = `ord-${id(20)}`;
  const observed: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    observed.push(url.pathname);
    if (url.pathname === '/auth/v1/user') {
      return Response.json({ id: customer, email_confirmed_at: '2026-11-25T12:00:00Z' });
    }
    if (url.pathname === '/rest/v1/profiles') return Response.json([{}]);
    if (url.pathname === '/rest/v1/user_roles') return Response.json([]);
    if (url.pathname === '/rest/v1/orders') {
      assert.equal(url.searchParams.get('customer_id'), `eq.${customer}`);
      assert.equal(url.searchParams.get('client_request_id'), `eq.api-${requestId}`);
      return Response.json([{
        id: id(21), customer_id: customer, status: 'ready', payment_method: 'cash',
        payment_status: 'cash_on_delivery', total_amount: 72.9,
        order_items: [{ id: id(22), product_id: product, product_name: 'الصنف المحفوظ', quantity: 2, price: 30 }],
      }]);
    }
    throw new Error(`Unexpected local fixture request ${url.pathname}`);
  });

  const response = await worker.fetch(new Request('https://local.example/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer local-customer-token' },
    body: JSON.stringify({
      id: requestId, items: [{ product: { id: id(89) }, quantity: 1 }],
      paymentMethod: 'geidea', quoteHash: 'previous-quote',
    }),
  }), {
    ASSETS: { fetch: async () => new Response('storefront') },
    CATALOG_IMAGES: {} as Parameters<typeof worker.fetch>[1]['CATALOG_IMAGES'],
    SANGOUB_GEIDEA_ENABLED: 'false',
  });

  assert.equal(response.status, 200);
  const { order, sessionId } = await response.json();
  assert.equal(order.id, id(21));
  assert.equal(order.total, 72.9);
  assert.equal(order.paymentMethod, 'cash');
  assert.equal(order.items[0].quantity, 2);
  assert.equal(sessionId, null);
  assert.deepEqual(observed, ['/auth/v1/user', '/rest/v1/profiles', '/rest/v1/user_roles', '/rest/v1/orders']);
});

async function localDatabase() {
  const db = new PGlite({ extensions: { uuid_ossp } });
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, phone text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    grant usage on schema auth to authenticated, service_role;
    create table public.roles(id int primary key, name_en text, name_ar text);
    create table public.user_roles(user_id uuid, role_id int references public.roles(id), store_id uuid);
    grant select on public.roles, public.user_roles to authenticated;
    create publication supabase_realtime;
  `);
  for (const file of [
    'supabase_schema.sql', 'supabase_orders_v2.sql', 'supabase_operations_v1.sql',
    'supabase_admin_orders_v1.sql', 'supabase_admin_rls_v1.sql', 'supabase_tracking_rls.sql',
  ]) {
    await db.exec(await readFile(new URL(`../scripts/${file}`, import.meta.url), 'utf8'));
  }
  await db.exec(await readFile(new URL('../supabase/migrations/20261126090857_protect_server_checkout_orders.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261126193312_allow_unpaid_order_cash_payment.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261126225903_change_unpaid_order_payment_method.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261127144228_renew_order_payment_session.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261128220500_verify_cancelled_card_payment_before_switch.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261128223000_customer_transfer_payment_receipts.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261129071846_allow_manual_transfer_order_fulfillment.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261129075039_store_transfer_receipts_in_r2.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202611060001_notifications_campaigns_and_devices.sql', import.meta.url), 'utf8'));
  await db.exec('alter table public.profiles add column if not exists store_id uuid');
  await db.exec(await readFile(new URL('../supabase/migrations/20261128113528_single_customer_order_notification_per_stage.sql', import.meta.url), 'utf8'));
  for (const uid of [customer, merchant, admin, courier, outsider]) {
    await db.query('insert into auth.users values ($1, $2, $3, $4)', [
      uid, null, null, { full_name: 'حساب اختبار محلي' },
    ]);
  }
  await db.query('insert into stores(id, owner_id, name) values ($1,$2,$3)', [store, merchant, 'متجر الاختبار']);
  await db.query('update profiles set store_id=$1 where id=$2', [store, merchant]);
  await db.query('insert into products(id, store_id, name, price) values ($1,$2,$3,30)', [product, store, 'صنف الاختبار']);
  await db.exec("insert into roles(id,name_en) values (1,'Store Owner'),(2,'Super Admin');");
  await db.query('insert into user_roles values ($1,1,$2),($3,2,null)', [merchant, store, admin]);
  return db;
}

test('only one verified renewal can start for an expired unpaid card order', async () => {
  const db = await localDatabase();
  try {
    const orderId = id(30);
    const previousSession = id(31);
    const previousReference = 'previous-card-reference';
    await db.query(`insert into orders(id,customer_id,store_id,order_number,status,total_amount,
      payment_method,payment_status,client_request_id)
      values ($1,$2,$3,$4,'received',52.9,'geidea','pending',$5)`,
      [orderId, customer, store, orderId, `api-ord-${orderId}`]);
    const statement = 'select claim_sangoub_payment_session($1,$2,$3,$4) as result';
    const claim = async (owner = customer, time: string | null = null, reference: string | null = null) =>
      (await db.query<{ result: { state: string; sessionId?: string; sessionUpdatedAt?: string } }>(
        statement, [orderId, owner, time, reference],
      )).rows[0].result;
    const finish = 'select finish_sangoub_payment_session($1,$2,$3,$4,$5) as result';
    await db.exec('set role authenticated');
    await assert.rejects(claim(), /permission denied/i);
    await db.exec('set role service_role');
    assert.equal((await claim(outsider)).state, 'invalid');
    assert.equal((await claim()).state, 'new');
    await db.query(finish, [orderId, 'ready', previousReference, null, previousSession]);
    assert.equal((await claim()).sessionId, previousSession);

    await db.query("update order_payments set updated_at = now() - interval '20 minutes' where order_id=$1", [orderId]);
    const expired = await claim();
    assert.equal(expired.state, 'verify');
    assert.ok(expired.sessionUpdatedAt);
    assert.equal(expired.sessionId, undefined);
    assert.equal((await claim(customer, expired.sessionUpdatedAt, 'wrong-attempt')).state, 'verify');
    assert.equal((await claim(customer, '2026-11-01T00:00:00Z', previousReference)).state, 'verify');
    const [first, second] = await Promise.all([
      claim(customer, expired.sessionUpdatedAt, previousReference),
      claim(customer, expired.sessionUpdatedAt, previousReference),
    ]);
    assert.deepEqual([first.state, second.state].sort(), ['creating', 'new']);
    const nextSession = id(32);
    const nextReference = 'renewed-card-reference';
    await db.query(finish, [orderId, 'ready', nextReference, null, nextSession]);
    assert.equal((await claim(customer, expired.sessionUpdatedAt, previousReference)).sessionId, nextSession);
    const { rows: [order] } = await db.query('select total_amount, payment_status, order_number from orders where id=$1', [orderId]);
    assert.deepEqual(order, { total_amount: '52.90', payment_status: 'pending', order_number: orderId });
    const confirm = 'select confirm_sangoub_payment($1,$2,$3,$4) as result';
    assert.deepEqual((await db.query(confirm, [orderId, id(33), previousReference, 52.9])).rows, [{ result: false }]);
    assert.deepEqual((await db.query(confirm, [orderId, id(34), nextReference, 52.9])).rows, [{ result: true }]);
    assert.equal((await claim()).state, 'paid');
  } finally {
    await db.close();
  }
});

test('switching an existing card order to cash respects ownership, session age and payment state', async () => {
  const db = await localDatabase();
  try {
    const orderId = id(28);
    const otherOrderId = id(29);
    const insertOrder = `insert into orders(id,customer_id,store_id,order_number,status,total_amount,
      payment_method,payment_status,client_request_id)
      values ($1,$2,$3,$4,'received',52.9,'geidea','pending',$5)`;
    for (const order of [orderId, otherOrderId]) {
      await db.query(insertOrder, [order, customer, store, order, `api-ord-${order}`]);
    }
    const method = 'select switch_sangoub_order_to_cash($1,$2,$3,$4) as result';
    await db.exec('set role authenticated');
    await assert.rejects(db.query(method, [orderId, customer, 100000, null]), /permission denied/i);
    await db.exec('set role service_role');
    const change = async (order: string, owner: string, limit: number, checkedAt: string | null = null) =>
      (await db.query<{result: {state: string; sessionUpdatedAt?: string}}>(method, [order, owner, limit, checkedAt])).rows[0].result;
    assert.equal((await change(orderId, outsider, 100000)).state, 'not_found');
    assert.equal((await change(orderId, customer, 10)).state, 'cash_unavailable');
    assert.equal((await change(otherOrderId, customer, 100000)).state, 'switched');
    await db.query('select claim_sangoub_payment($1,$2)', [orderId, customer]);
    assert.equal((await change(orderId, customer, 100000)).state, 'payment_pending');
    await db.query('select finish_sangoub_payment_session($1,$2,$3,$4,$5)', [
      orderId, 'ready', 'cash-switch-provider-reference', null, id(97),
    ]);
    assert.equal((await change(orderId, customer, 100000)).state, 'session_active');
    await db.query("update order_payments set updated_at = now() - interval '20 minutes' where order_id=$1", [orderId]);
    assert.equal((await change(orderId, customer, 100000, '2026-11-01T00:00:00Z')).state, 'verify');
    const proof = await change(orderId, customer, 100000);
    assert.equal(proof.state, 'verify');
    assert.ok(proof.sessionUpdatedAt);
    assert.equal((await change(orderId, customer, 100000, proof.sessionUpdatedAt)).state, 'switched');
    assert.equal((await change(orderId, customer, 100000)).state, 'switched');
    const { rows: [updated] } = await db.query(
      'select id,order_number,total_amount,payment_method,payment_status from orders where id=$1',
      [orderId],
    );
    assert.deepEqual(updated, {
      id: orderId, order_number: orderId, total_amount: '52.90',
      payment_method: 'cash', payment_status: 'cash_on_delivery',
    });
    const { rows: [claim] } = await db.query('select claim_sangoub_payment($1,$2) as result', [orderId, customer]);
    assert.deepEqual(claim, { result: { state: 'invalid' } });
    const { rows: [callback] } = await db.query('select confirm_sangoub_payment($1,$2,$3,$4) as result', [
      orderId, 'unexpected-callback-id', 'cash-switch-provider-reference', 52.9,
    ]);
    assert.deepEqual(callback, { result: false });
    const { rows: audit } = await db.query("select id from audit_logs where action='payment.method_changed' and entity_id=$1", [orderId]);
    assert.equal(audit.length, 1);

    const changeMethod = async (from: string, to: string) => {
      const { rows } = await db.query<{result: {state: string; payment_status?: string}}>(
        'select change_sangoub_order_payment($1,$2,$3,$4,$5) as result',
        [otherOrderId, customer, from, to, 100000],
      );
      return rows[0].result;
    };
    assert.deepEqual(await changeMethod('cash', 'instapay'), { state: 'switched', payment_status: 'pending' });
    assert.equal((await changeMethod('cash', 'geidea')).state, 'ineligible');
    await db.query("update orders set receipt_url='receipt-test' where id=$1", [otherOrderId]);
    assert.equal((await changeMethod('instapay', 'vodafone_cash')).state, 'transfer_under_review');
    await db.query('update orders set receipt_url=null where id=$1', [otherOrderId]);
    assert.deepEqual(await changeMethod('instapay', 'vodafone_cash'), { state: 'switched', payment_status: 'pending' });
    assert.deepEqual(await changeMethod('vodafone_cash', 'geidea'), { state: 'switched', payment_status: 'pending' });
    const { rows: [freshClaim] } = await db.query('select claim_sangoub_payment($1,$2) as result', [otherOrderId, customer]);
    assert.deepEqual(freshClaim, { result: { state: 'new', amount: 52.9, customerName: null, referenceId: null } });
    const earlyReference = 'cancelled-card-reference';
    await db.query('select finish_sangoub_payment_session($1,$2,$3,$4,$5)', [
      otherOrderId, 'ready', earlyReference, null, id(98),
    ]);
    const earlyChange = 'select change_sangoub_order_payment_v2($1,$2,$3,$4,$5,$6,$7) as result';
    const earlyArgs = [otherOrderId, customer, 'geidea', 'vodafone_cash', 100000];
    const changeAfterCancellation = async (checkedAt: string | null, reference: string | null) =>
      (await db.query<{ result: Record<string, unknown> }>(earlyChange, [...earlyArgs, checkedAt, reference])).rows[0].result;
    const earlyProof = await changeAfterCancellation(null, null);
    assert.equal(earlyProof.state, 'verify');
    assert.equal(earlyProof.requiresCancellation, true);
    assert.equal(earlyProof.referenceId, earlyReference);
    assert.equal((await changeAfterCancellation(earlyProof.sessionUpdatedAt as string, 'old-reference')).state, 'verify');
    await db.exec('set role authenticated');
    await assert.rejects(db.query(earlyChange, [...earlyArgs, earlyProof.sessionUpdatedAt, earlyReference]), /permission denied/i);
    await db.exec('set role service_role');
    assert.deepEqual(await changeAfterCancellation(earlyProof.sessionUpdatedAt as string, earlyReference),
      { state: 'switched', payment_status: 'pending' });
    const receiptSql = 'select submit_sangoub_transfer_receipt_r2($1,$2,$3,$4) as result';
    const receipt = `receipts/${otherOrderId}/${id(77)}.jpg`;
    await db.exec('set role authenticated');
    await assert.rejects(db.query(receiptSql, [otherOrderId, customer, 'vodafone_cash', receipt]), /permission denied/i);
    await assert.rejects(db.query('select * from store_transfer_payment_settings'), /permission denied/i);
    await db.exec('set role service_role');
    const submit = async (owner: string, method: string, image: string) =>
      (await db.query(receiptSql, [otherOrderId, owner, method, image])).rows[0];
    assert.deepEqual(await submit(outsider, 'vodafone_cash', receipt), { result: 'not_found' });
    assert.deepEqual(await submit(customer, 'instapay', receipt), { result: 'ineligible' });
    assert.deepEqual(await submit(customer, 'vodafone_cash', `receipts/${orderId}/${id(77)}.jpg`), { result: 'invalid' });
    assert.deepEqual(await submit(customer, 'vodafone_cash', 'data:image/png;base64,AA=='), { result: 'invalid' });
    assert.deepEqual(await submit(customer, 'vodafone_cash', receipt), { result: 'saved' });
    assert.deepEqual(await submit(customer, 'vodafone_cash', receipt), { result: 'saved' });
    assert.deepEqual(await submit(customer, 'vodafone_cash', `receipts/${otherOrderId}/${id(78)}.jpg`), { result: 'already_received' });
    const { rows: [paymentAndReceipt] } = await db.query(
      'select payment_status, has_payment_receipt(orders) as has_receipt, receipt_url from orders where id=$1', [otherOrderId],
    );
    assert.deepEqual(paymentAndReceipt, { payment_status: 'pending', has_receipt: true, receipt_url: receipt });
    assert.equal((await changeMethod('vodafone_cash', 'cash')).state, 'transfer_under_review');
    const reviewSql = 'select review_sangoub_transfer_receipt($1,$2,$3) as result';
    await db.exec('set role authenticated');
    await assert.rejects(db.query(reviewSql, [otherOrderId, customer, 'txn-ref']), /permission denied/i);
    await db.exec('set role service_role');
    assert.deepEqual((await db.query(reviewSql, [orderId, admin, 'txn-ref'])).rows[0], { result: false });
    assert.deepEqual((await db.query(reviewSql, [otherOrderId, admin, 'txn-ref'])).rows[0], { result: true });
    assert.deepEqual((await db.query(reviewSql, [otherOrderId, admin, 'txn-ref'])).rows[0], { result: false });
    assert.deepEqual((await db.query(
      'select payment_status,payment_reference from orders where id=$1', [otherOrderId],
    )).rows[0], { payment_status: 'paid', payment_reference: 'txn-ref' });
    assert.deepEqual((await db.query('select confirm_sangoub_payment($1,$2,$3,$4) as result', [
      otherOrderId, 'provider-id', earlyReference, 52.9,
    ])).rows[0], { result: false });

    await db.exec(`reset role;
      grant update on orders to authenticated;
      create policy checkout_test_update on orders for update to authenticated using (true) with check (true);
      set role authenticated;`);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [customer]);
    await assert.rejects(db.query('update orders set total_amount=1 where id=$1', [orderId]), /SERVER_CHECKOUT_REQUIRED/);
    await assert.rejects(db.query("update orders set payment_status='paid' where id=$1", [orderId]), /SERVER_CHECKOUT_REQUIRED/);
    await assert.rejects(db.query('update orders set courier_id=$2 where id=$1', [orderId, customer]), /SERVER_CHECKOUT_REQUIRED/);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [merchant]);
    await db.query("update orders set courier_id=$2, status='ready' where id=$1", [orderId, courier]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [courier]);
    await db.query("update orders set status='delivered', payment_status='paid' where id=$1", [orderId]);
    const { rows } = await db.query<{ payment_status: string }>('select payment_status from orders where id=$1', [orderId]);
    assert.equal(rows[0].payment_status, 'paid');
  } finally {
    await db.close();
  }
});

test('local Postgres fulfills cash, card and manual transfers across all four roles', async () => {
  const db = await localDatabase();
  try {
    const rpc = async (statement: string, params: unknown[]) => {
      await db.exec('set role service_role');
      try {
        return (await db.query<{ result: any }>(statement, params)).rows[0]?.result;
      } finally {
        await db.exec('reset role');
      }
    };
    const asCustomerSession = async (uid: string, statement: string, params: unknown[]) => {
      await db.exec('set role authenticated');
      try {
        await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
        return (await db.query(statement, params)).rows;
      } finally {
        await db.exec('reset role');
      }
    };
    const productRow = { id: product, storeId: store, name: 'صنف الاختبار', price: 30, inStock: true } as Product;
    const storefront = { id: store, name: 'متجر الاختبار', status: 'open', minOrder: 0, deliveryFee: 8 } as Store;
    for (const [index, method] of ['cash', 'instapay', 'vodafone_cash', 'geidea'].entries()) {
      const manualTransfer = method === 'instapay' || method === 'vodafone_cash';
      const requestId = `ord-${id(20 + index)}`;
      const quote = buildOrder({
        id: requestId, profileName: 'عميل الاختبار', phone: '01000000000',
        ministry: 'عنوان اختبار محلي', floorNumber: '', roomNumber: '',
        items: [{product: {id: product}, quantity: 2}], paymentMethod: method,
      }, customer, new Map([[product, productRow]]), new Map([[store, storefront]]));
      const create = 'select create_sangoub_order($1,$2,$3,$4,$5) as result';
      const command = [customer, `api-${requestId}`, quote, quote.items, otp];
      const created = await rpc(create, command);
      const orderId = created.order.id;
      assert.equal(created.created, true);
      assert.equal((await rpc(create, command)).order.id, orderId);
      assert.equal((await asCustomerSession(customer, 'select id from orders where id=$1', [orderId])).length, 1);
      assert.equal((await asCustomerSession(outsider, 'select id from orders where id=$1', [orderId])).length, 0);
      await assert.rejects(asCustomerSession(customer, create, command), /permission denied/i);
      await assert.rejects(asCustomerSession(customer, 'update orders set payment_status=\'paid\' where id=$1', [orderId]), /permission denied/i);
      await assert.rejects(asCustomerSession(customer, 'select * from order_secrets where order_id=$1', [orderId]), /permission denied/i);

      const prepare = "select update_sangoub_fulfillment($1,$2,$3,'prepare',$4,$5) as result";
      await assert.rejects(rpc(prepare, [orderId, store, outsider, 'preparing', []]), /STORE_REQUIRED/);
      if (method === 'geidea') {
        // Match the existing live storefront's grants while checking the new order boundary.
        await db.exec(`grant execute on function public.create_sangoub_order(uuid,text,jsonb,jsonb,text) to authenticated;
          grant update on public.orders to authenticated;
          create policy checkout_test_update on public.orders for update to authenticated using (true) with check (true);`);
        await assert.rejects(asCustomerSession(customer, create, [
          customer, `api-ord-${id(98)}`, quote, quote.items, otp,
        ]), /SERVER_CHECKOUT_REQUIRED/);
        assert.equal((await asCustomerSession(customer, create, [
          customer, `ord-${id(98)}`, { ...quote, orderNumber: 'SG-LEGACY-TEST' }, quote.items, otp,
        ])).length, 1);
        await assert.rejects(asCustomerSession(customer, 'update orders set payment_status=\'paid\' where id=$1', [orderId]), /SERVER_CHECKOUT_REQUIRED/);
        await assert.rejects(asCustomerSession(customer, 'update orders set total_amount=1 where id=$1', [orderId]), /SERVER_CHECKOUT_REQUIRED/);
        await assert.rejects(rpc(prepare, [orderId, store, merchant, 'preparing', []]), /FULFILLMENT_NOT_READY/);
        const claim = 'select claim_sangoub_payment($1,$2) as result';
        assert.equal((await rpc(claim, [orderId, outsider])).state, 'invalid');
        assert.equal((await rpc(claim, [orderId, customer])).state, 'new');
        assert.equal((await rpc(claim, [orderId, customer])).state, 'creating');
        const reference = 'local-provider-reference';
        const payment = 'select confirm_sangoub_payment($1,$2,$3,$4) as result';
        assert.equal(await rpc('select finish_sangoub_payment_session($1,$2,$3,$4,$5) as result', [
          orderId, 'ready', reference, 'local-payment', id(99),
        ]), true);
        assert.equal(await rpc(payment, [orderId, 'local-payment', reference, quote.total + 1]), false);
        assert.equal(await rpc(payment, [orderId, 'local-payment', reference, quote.total]), true);
        assert.equal(await rpc(payment, [orderId, 'local-payment', reference, quote.total]), true);
      }

      assert.equal((await rpc(prepare, [orderId, store, merchant, 'preparing', []])).orderStatus, 'preparing');
      if (manualTransfer) {
        assert.deepEqual(await asCustomerSession(customer, 'select status,payment_status,receipt_url from orders where id=$1', [orderId]), [
          { status: 'preparing', payment_status: 'pending', receipt_url: null },
        ]);
      }
      await assert.rejects(rpc(prepare, [orderId, store, merchant, 'ready', []]), /ITEM_CHECKLIST_REQUIRED/);
      assert.equal((await rpc(prepare, [orderId, store, merchant, 'ready', ['item-0']])).orderStatus, 'ready');
      assert.equal((await asCustomerSession(admin, 'select order_id from order_items where order_id=$1', [orderId])).length, 1);
      assert.equal((await rpc('select admin_update_sangoub_order($1,$2,null,$3) as result', [orderId, admin, courier])).courier_id, courier);

      const depart = 'select depart_sangoub_order($1,$2) as result';
      const pickup = 'select pickup_sangoub_order_store($1,$2,$3) as result';
      assert.equal((await rpc(depart, [orderId, courier])).status, 409);
      assert.equal((await rpc(pickup, [orderId, store, outsider])).status, 403);
      assert.equal((await rpc(pickup, [orderId, store, courier])).status, 200);
      assert.equal((await rpc(depart, [orderId, courier])).status, 200);
      await db.query(`insert into courier_locations(courier_id,latitude,longitude)
        values ($1,30.04,31.23) on conflict (courier_id) do nothing`, [courier]);
      const location = 'select latitude from courier_locations where courier_id=$1';
      assert.deepEqual(await asCustomerSession(customer, location, [courier]), [{ latitude: 30.04 }]);
      assert.deepEqual(await asCustomerSession(outsider, location, [courier]), []);
      const code = 'select get_sangoub_order_otp($1,$2) as result';
      assert.equal(await rpc(code, [orderId, outsider]), null);
      assert.equal(await rpc(code, [orderId, customer]), otp);
      const deliver = 'select complete_sangoub_delivery($1,$2,$3,$4) as result';
      const collected = method === 'cash' ? quote.total : 0;
      assert.equal((await rpc(deliver, [orderId, courier, otp, collected + 1])).status, 400);
      if (manualTransfer) {
        const confirmTransfer = 'select complete_sangoub_delivery_v2($1,$2,$3,$4,$5) as result';
        const reference = `local-transfer-${index}`;
        await assert.rejects(asCustomerSession(customer, confirmTransfer, [orderId, courier, otp, 0, reference]), /permission denied/i);
        assert.equal((await rpc(deliver, [orderId, courier, otp, 0])).error, 'TRANSFER_CONFIRMATION_REQUIRED');
        assert.equal((await rpc(confirmTransfer, [orderId, outsider, otp, 0, reference])).error, 'NOT_ASSIGNED');
        assert.equal((await rpc(confirmTransfer, [orderId, courier, '0000', 0, reference])).error, 'OTP_INVALID');
        assert.equal((await rpc(confirmTransfer, [orderId, courier, otp, quote.total, reference])).error, 'TRANSFER_CONFIRMATION_REQUIRED');
        assert.equal((await rpc(confirmTransfer, [orderId, courier, otp, 0, reference])).status, 200);
        assert.deepEqual((await db.query('select payment_reference,payment_confirmed_at is not null as confirmed, receipt_url from orders where id=$1', [orderId])).rows, [
          { payment_reference: reference, confirmed: true, receipt_url: null },
        ]);
      } else {
        assert.equal((await rpc(deliver, [orderId, courier, otp, collected])).status, 200);
      }
      assert.equal((await rpc(deliver, [orderId, courier, otp, collected])).status, 200);
      assert.deepEqual(await asCustomerSession(customer, 'select status,payment_status from orders where id=$1', [orderId]), [
        { status: 'delivered', payment_status: 'paid' },
      ]);
      assert.equal(await rpc(code, [orderId, customer]), null);

      const notices = (await db.query<{ stage: string; screen: string }>(`
        select data->>'customerOrderStage' as stage, target_screen as screen
        from notifications where user_id=$1 and data->>'orderId'=$2 order by created_at,id`,
        [customer, orderId])).rows;
      assert.deepEqual(notices.map(notice => notice.stage).sort(),
        ['delivered', 'preparing', 'ready', 'received', 'with_courier']);
      assert.ok(notices.every(notice => notice.screen === 'track'));
      const legacyInsert = (userId: string, title: string, type = 'order') => db.query(`
        insert into notifications(user_id,title,body,type,data)
        values ($1,$2,'رسالة اختبار محلية',$3,jsonb_build_object('orderId',$4::text)) returning id`,
        [userId, title, type, orderId]);
      assert.equal((await legacyInsert(customer, `تم تأكيد طلبك بنجاح #${orderId}`, 'operational')).rows.length, 0);
      assert.equal((await legacyInsert(customer, 'تم تسليم طلبك بنجاح')).rows.length, 0);
      assert.equal((await legacyInsert(customer, 'تم سداد وتأكيد طلبك بنجاح')).rows.length, 1);
      assert.equal((await db.query(`select id from notifications
        where user_id=$1 and data->>'orderId'=$2`, [merchant, orderId])).rows.length, 2);

      const push = `select row_to_json(claim) as result
        from claim_sangoub_customer_order_push($1,$2) claim`;
      await assert.rejects(asCustomerSession(customer, push, [orderId, 'delivered']), /permission denied/i);
      assert.equal(await rpc(push, [orderId, 'cancelled']), undefined);
      assert.equal((await rpc(push, [orderId, 'delivered'])).recipient_id, customer);
      assert.equal(await rpc(push, [orderId, 'delivered']), undefined);
    }
  } finally {
    await db.close();
  }
});
