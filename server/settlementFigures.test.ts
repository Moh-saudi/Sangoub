import assert from 'node:assert/strict';
import test from 'node:test';
import { merchantReadModel } from './merchantReadModels.ts';
import { settlementAction, settlementFigures } from './settlements.ts';

const id = (kind: number, n: number) => `${kind}0000000-0000-4000-8000-00000000000${n}`;
const [RATED, NO_RATE] = [id(1, 1), id(1, 2)];
const [MARKED_UP, MIXED, SETTLED, UNPAID] = [id(2, 1), id(2, 2), id(2, 3), id(2, 4)];
const item = (store: string, price: number, merchantPrice: number, quantity = 1, extra = 0) => ({
  id: crypto.randomUUID(), store_id: store, product_name: 'صنف', price, quantity, extra_price: extra, selected_options: {},
  order_item_terms: { merchant_price: merchantPrice }, product: { options: [] },
});
const order = (orderId: string, items: any[], payment = 'paid') => ({
  id: orderId, status: 'delivered', payment_status: payment, discount: 0, order_items: items,
  subtotal: items.reduce((sum, row) => sum + (row.price + row.extra_price) * row.quantity, 0),
});
const orders = [
  order(MARKED_UP, [item(RATED, 107, 100), item(RATED, 21.4, 20, 2, 10)]),
  order(MIXED, [item(RATED, 107, 100), item(NO_RATE, 50, 50)]),
  order(SETTLED, [item(RATED, 107, 100)]),
  order(UNPAID, [item(RATED, 107, 100)], 'cash_on_delivery'),
];

function database(t: any) {
  const prior = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => { if (prior === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = prior; });
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const wanted = (url.searchParams.get('id') || '').match(/[0-9a-f-]{36}/g) || [];
    const rows: Record<string, unknown> = {
      orders: orders.filter(row => wanted.includes(row.id)),
      merchant_settlement_claims: [{ store_id: RATED, order_id: SETTLED, settlement_id: id(3, 1) }],
      // Settled when the rate was 5%: what was paid stays as it was recorded.
      merchant_settlements: [{ id: id(3, 1), commission_rate: 5, reference: 'IP-77', created_at: '2027-01-01T10:00:00Z',
        allocations: [{ orderId: SETTLED, gross: 107, commission: 5.35, net: 101.65 }] }],
      store_terms: [{ store_id: RATED, commission_rate: 7 }, { store_id: NO_RATE, commission_rate: null }],
      stores: [{ id: RATED, name: 'متجر', store_terms: { commission_rate: 7 } }],
    };
    const body = rows[url.pathname.replace('/rest/v1/', '')];
    assert.ok(body, url.pathname);
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
}

test('the statement and the reports show exactly what the settlement records', async t => {
  database(t);
  const all = [MARKED_UP, MIXED, SETTLED, UNPAID];
  const figures = await settlementFigures(all, RATED);
  assert.deepEqual(figures.map(row => row.state), ['due', 'due', 'settled', 'unpaid']);

  const due = figures.filter(row => row.state === 'due');
  const { quote } = await settlementAction({ action: 'settlement-preview', storeId: RATED, orderIds: due.map(row => row.orderId) }, {}) as any;
  assert.deepEqual(due.map(({ orderId, gross, commission, net, rate }) => ({ orderId, gross, commission, net, rate })),
    quote.allocations.map(({ basis, ...row }: any) => row));
  // 7 on the first item, 1.4 x 2 on the second, 7% of the 20 of add-ons: not 7% of the 169.8 total.
  assert.deepEqual([due[0].gross, due[0].commission, due[0].net], [169.8, 11.2, 158.6]);
  // An order shared with another store counts this store's items only.
  assert.deepEqual([due[1].gross, due[1].commission, due[1].net], [107, 7, 100]);

  assert.deepEqual([figures[2].commission, figures[2].net, figures[2].rate, figures[2].reference], [5.35, 101.65, 5, 'IP-77']);
});

test('the administration sees every store, and a store without a rate has no commission instead of a guessed one', async t => {
  database(t);
  const { figures } = await settlementAction({ action: 'settlement-figures', orderIds: [MIXED] }, {}) as any;
  assert.deepEqual(figures.map((row: any) => [row.storeId, row.state, row.gross, row.commission, row.net]),
    [[RATED, 'due', 107, 7, 100], [NO_RATE, 'no-rate', 50, null, null]]);
});

test('only the manager and the accountant of the store read its figures', async t => {
  database(t);
  const as = (duty: string, storeId = RATED) => merchantReadModel({ action: 'store-figures', storeId, orderIds: [MIXED] }, {
    role: 'restaurant', verified: true, actor: { uid: id(4, 1), store_id: RATED, store_ids: [RATED] },
    staff: { role: 'restaurant', storeId: RATED, storeIds: [RATED], duty },
  }) as Promise<any>;
  assert.deepEqual((await as('manager')).figures.map((row: any) => row.storeId), [RATED]);
  assert.equal((await as('accountant')).figures.length, 1);
  await assert.rejects(as('cashier'), (error: any) => error.status === 403);
  await assert.rejects(as('manager', NO_RATE), (error: any) => error.status === 403);
});
