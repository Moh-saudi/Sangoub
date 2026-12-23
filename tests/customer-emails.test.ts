import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerEmailsHandler, resetCustomerEmailLimits } from '../server/handlers/customer-emails.ts';
import { sendOrderInvoiceEmail } from '../server/orderInvoiceEmail.ts';

const USER = { id: 'u-1', email: 'Client@Example.com', user_metadata: {} };
const ORDER_ID = '11111111-2222-4333-8444-555555555555';

type Db = { order?: any; profile?: any; unsubscribed?: boolean; claimRows?: any[] };

function fakeClient(db: Db = {}) {
  const writes: any[] = [];
  const query = (table: string) => {
    const state: any = { filters: [] as any[], op: 'select', values: null };
    const result = () => {
      if (state.op === 'update' && table === 'profiles') {
        if (state.filters.some(([k]: any) => k === 'welcome_email_sent_at')) return { data: db.claimRows ?? [{ id: USER.id }], error: null };
        Object.assign(db.profile ||= {}, state.values);
        return { data: null, error: null };
      }
      if (table === 'email_unsubscribes' && state.op === 'upsert') { db.unsubscribed = true; return { data: null, error: null }; }
      if (table === 'email_unsubscribes' && state.op === 'delete') { db.unsubscribed = false; return { data: null, error: null }; }
      return { data: null, error: null };
    };
    const chain: any = {
      select: () => chain,
      eq: (k: string, v: any) => { state.filters.push([k, v]); return chain; },
      is: (k: string, v: any) => { state.filters.push([k, v]); return chain; },
      update: (values: any) => { state.op = 'update'; state.values = values; writes.push({ table, op: 'update', values }); return chain; },
      upsert: (values: any) => { state.op = 'upsert'; writes.push({ table, op: 'upsert', values }); return chain; },
      delete: () => { state.op = 'delete'; writes.push({ table, op: 'delete' }); return chain; },
      maybeSingle: async () => {
        if (table === 'orders') return { data: db.order ?? null, error: null };
        if (table === 'email_unsubscribes') return { data: db.unsubscribed ? { email: 'client@example.com' } : null, error: null };
        return { data: db.profile ?? null, error: null };
      },
      then: (resolve: any, reject: any) => Promise.resolve(result()).then(resolve, reject),
    };
    return chain;
  };
  return {
    db,
    writes,
    client: {
      auth: {
        getUser: async (token: string) => (token === 'good' ? { data: { user: USER }, error: null } : { data: { user: null }, error: new Error('bad') }),
        admin: { getUserById: async () => ({ data: { user: USER }, error: null }) },
      },
      from: query,
    } as any,
  };
}

function call(handler: any, body: any, token = 'good') {
  return new Promise<{ status: number; json: any }>((resolve) => {
    let status = 200;
    const res: any = {
      setHeader() {},
      status(code: number) { status = code; return res; },
      json(payload: any) { resolve({ status, json: payload }); return res; },
      end() { resolve({ status, json: null }); return res; },
    };
    handler({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body, env: {} }, res);
  });
}

function withFetch(ok: boolean) {
  const sent: any[] = [];
  const original = globalThis.fetch;
  process.env.RESEND_API_KEY = 're_test';
  globalThis.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    sent.push(Array.isArray(body) ? body[0] : body);
    return new Response(JSON.stringify(ok ? { id: 'm1' } : { message: 'no' }), { status: ok ? 200 : 500 });
  }) as any;
  return { sent, restore() { globalThis.fetch = original; delete process.env.RESEND_API_KEY; } };
}

const ORDER = {
  id: ORDER_ID, customer_id: USER.id, order_number: 'SN-100', created_at: '2026-12-01T10:00:00Z',
  subtotal: 100, delivery_fee: 20, discount: 0, tip: 0, additional_tax: 0, total_amount: 125, payment_method: 'cash',
  order_items: [{ product_name: 'Burger', price: 50, extra_price: 0, quantity: 2 }],
};

test('rejects calls without a valid session', async () => {
  resetCustomerEmailLimits();
  const { client } = fakeClient();
  assert.equal((await call(createCustomerEmailsHandler(() => client), { action: 'preferences' }, 'bad')).status, 401);
});

test('the per-order invoice request is gone', async () => {
  resetCustomerEmailLimits();
  const { client } = fakeClient();
  assert.equal((await call(createCustomerEmailsHandler(() => client), { action: 'invoice', orderId: ORDER_ID })).status, 400);
});

test('reads and saves the email preferences', async () => {
  resetCustomerEmailLimits();
  const fake = fakeClient({ profile: { email_invoices: true } });
  const handler = createCustomerEmailsHandler(() => fake.client);
  assert.deepEqual((await call(handler, { action: 'preferences' })).json, { email: 'client@example.com', invoices: true, offers: true });
  assert.deepEqual((await call(handler, { action: 'set-preferences', invoices: false, offers: false })).json, { email: 'client@example.com', invoices: false, offers: false });
  assert.deepEqual((await call(handler, { action: 'set-preferences', offers: true })).json, { email: 'client@example.com', invoices: false, offers: true });
  assert.equal((await call(handler, { action: 'set-preferences', invoices: 'no' })).status, 400);
});

test('delivered orders email the invoice to the customer', async () => {
  const fetch = withFetch(true);
  try {
    const fake = fakeClient({ order: ORDER, profile: { email_invoices: true } });
    assert.equal(await sendOrderInvoiceEmail(ORDER_ID, fake.client, process.env), 'sent');
    assert.equal(fetch.sent.length, 1);
    assert.deepEqual(fetch.sent[0].to, ['client@example.com']);
    assert.match(fetch.sent[0].subject, /SN-100/);
    assert.match(fetch.sent[0].html, /Burger/);
  } finally { fetch.restore(); }
});

test('no invoice email when the customer turned it off', async () => {
  const fetch = withFetch(true);
  try {
    const fake = fakeClient({ order: ORDER, profile: { email_invoices: false } });
    assert.equal(await sendOrderInvoiceEmail(ORDER_ID, fake.client, process.env), 'skipped');
    assert.equal(fetch.sent.length, 0);
  } finally { fetch.restore(); }
});

test('sends the welcome once to new customers only', async () => {
  resetCustomerEmailLimits();
  const fetch = withFetch(true);
  try {
    const fresh = fakeClient({ profile: { id: USER.id, role: 'employee', full_name: 'Sara', welcome_email_sent_at: null } });
    assert.deepEqual((await call(createCustomerEmailsHandler(() => fresh.client), { action: 'welcome' })).json, { ok: true, sent: true });
    const done = fakeClient({ profile: { id: USER.id, role: 'employee', welcome_email_sent_at: '2026-12-01' } });
    assert.deepEqual((await call(createCustomerEmailsHandler(() => done.client), { action: 'welcome' })).json, { ok: true, sent: false });
    resetCustomerEmailLimits();
    const merchant = fakeClient({ profile: { id: USER.id, role: 'restaurant', welcome_email_sent_at: null } });
    assert.deepEqual((await call(createCustomerEmailsHandler(() => merchant.client), { action: 'welcome' })).json, { ok: true, sent: false });
    assert.equal(fetch.sent.length, 1);
  } finally { fetch.restore(); }
});

test('limits welcome requests per account', async () => {
  resetCustomerEmailLimits();
  const { client } = fakeClient({ profile: { id: USER.id, role: 'employee', welcome_email_sent_at: '2026-12-01' } });
  const handler = createCustomerEmailsHandler(() => client);
  const statuses = [];
  for (let i = 0; i < 3; i += 1) statuses.push((await call(handler, { action: 'welcome' })).status);
  assert.deepEqual(statuses, [200, 200, 429]);
});

test('releases the welcome claim when sending fails', async () => {
  resetCustomerEmailLimits();
  const fetch = withFetch(false);
  try {
    const fresh = fakeClient({ profile: { id: USER.id, role: 'employee', welcome_email_sent_at: null } });
    const result = await call(createCustomerEmailsHandler(() => fresh.client), { action: 'welcome' });
    assert.deepEqual(result.json, { ok: true, sent: false });
    assert.deepEqual(fresh.writes.at(-1).values, { welcome_email_sent_at: null });
  } finally { fetch.restore(); }
});

test('invoice lines show the service fee held in the total and name the coupon', async () => {
  const { invoiceLines } = await import('../server/customerEmails.ts');
  // A real coupon order: 175 items, 15 off with MOHP01, 8 delivery, saved total 175 (4% service fee = 7).
  const { lines, total } = invoiceLines({
    id: 'o-1', subtotal: '175.00', discount: '15.00', coupon_code: 'MOHP01', delivery_fee: '8.00', tip: '0.00', additional_tax: '0.00', total_amount: '175.00',
  });
  assert.equal(total, 175);
  assert.deepEqual(lines, [['قيمة المنتجات', 175], ['التوصيل', 8], ['رسوم الخدمة', 7], ['خصم الكوبون MOHP01', -15]]);
  assert.deepEqual(invoiceLines({ id: 'o-2', subtotal: 100, discount: 10, delivery_fee: 0, total_amount: 94 }).lines.at(-1), ['الخصم', -10]);
});

test('invoice email adds what the customer saved on offers', async () => {
  const { invoiceOfferSavings } = await import('../server/customerEmails.ts');
  assert.equal(invoiceOfferSavings([
    { price: 28, original_price: 35, quantity: 2 },
    { price: 48, original_price: null, quantity: 1 },
    { price: 50, original_price: 45, quantity: 1 },
  ]), 14);
});
