import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerEmailsHandler, resetCustomerEmailLimits } from '../server/handlers/customer-emails.ts';

const USER = { id: 'u-1', email: 'Client@Example.com', user_metadata: {} };
const ORDER_ID = '11111111-2222-4333-8444-555555555555';

function fakeClient(opts: { order?: any; profile?: any; claimRows?: any[] } = {}) {
  const updates: any[] = [];
  const query = (table: string) => {
    const state: any = { table, filters: [] as any[], update: null };
    const chain: any = {
      select: () => chain,
      eq: (k: string, v: any) => { state.filters.push([k, v]); return chain; },
      is: (k: string, v: any) => { state.filters.push([k, v]); return chain; },
      update: (values: any) => { state.update = values; updates.push({ table, values }); return chain; },
      maybeSingle: async () => ({ data: table === 'orders' ? opts.order ?? null : opts.profile ?? null, error: null }),
      then: (resolve: any) => resolve({ data: state.update && state.filters.some(([k]: any) => k === 'welcome_email_sent_at') ? opts.claimRows ?? [{ id: USER.id }] : null, error: null }),
    };
    return chain;
  };
  return {
    updates,
    client: {
      auth: { getUser: async (token: string) => (token === 'good' ? { data: { user: USER }, error: null } : { data: { user: null }, error: new Error('bad') }) },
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
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify(ok ? { id: 'm1' } : { message: 'no' }), { status: ok ? 200 : 500 });
  }) as any;
  return { sent, restore() { globalThis.fetch = original; delete process.env.RESEND_API_KEY; } };
}

test('rejects calls without a valid session', async () => {
  resetCustomerEmailLimits();
  const { client } = fakeClient();
  const handler = createCustomerEmailsHandler(() => client);
  assert.equal((await call(handler, { action: 'invoice', orderId: ORDER_ID }, 'bad')).status, 401);
});

test('sends the invoice of the customer own order to their own email', async () => {
  resetCustomerEmailLimits();
  const fetch = withFetch(true);
  try {
    const order = { id: ORDER_ID, customer_id: USER.id, order_number: 'SN-100', created_at: '2026-12-01T10:00:00Z', subtotal: 100, delivery_fee: 20, discount: 0, tip: 0, additional_tax: 0, total_amount: 125, payment_method: 'cash', order_items: [{ product_name: 'Burger', price: 50, extra_price: 0, quantity: 2 }] };
    const { client } = fakeClient({ order });
    const result = await call(createCustomerEmailsHandler(() => client), { action: 'invoice', orderId: ORDER_ID });
    assert.equal(result.status, 200);
    assert.equal(fetch.sent.length, 1);
    const payload = Array.isArray(fetch.sent[0]) ? fetch.sent[0][0] : fetch.sent[0];
    assert.deepEqual(payload.to, ['client@example.com']);
    assert.match(payload.subject, /SN-100/);
    assert.match(payload.html, /Burger/);
  } finally { fetch.restore(); }
});

test('refuses an order that belongs to someone else', async () => {
  resetCustomerEmailLimits();
  const fetch = withFetch(true);
  try {
    const { client } = fakeClient({ order: { id: ORDER_ID, customer_id: 'other', order_items: [] } });
    const result = await call(createCustomerEmailsHandler(() => client), { action: 'invoice', orderId: ORDER_ID });
    assert.equal(result.status, 404);
    assert.equal(fetch.sent.length, 0);
  } finally { fetch.restore(); }
});

test('limits invoice requests per account', async () => {
  resetCustomerEmailLimits();
  const { client } = fakeClient();
  const handler = createCustomerEmailsHandler(() => client);
  const statuses = [];
  for (let i = 0; i < 4; i += 1) statuses.push((await call(handler, { action: 'invoice', orderId: 'not-a-uuid' })).status);
  assert.deepEqual(statuses, [400, 400, 400, 429]);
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

test('releases the welcome claim when sending fails', async () => {
  resetCustomerEmailLimits();
  const fetch = withFetch(false);
  try {
    const fresh = fakeClient({ profile: { id: USER.id, role: 'employee', welcome_email_sent_at: null } });
    const result = await call(createCustomerEmailsHandler(() => fresh.client), { action: 'welcome' });
    assert.deepEqual(result.json, { ok: true, sent: false });
    assert.deepEqual(fresh.updates.at(-1).values, { welcome_email_sent_at: null });
  } finally { fetch.restore(); }
});
