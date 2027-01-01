import test from 'node:test';
import assert from 'node:assert/strict';
import { printState, storePrint } from './storePrint.ts';

const STORE = '7053857b-1550-452d-aa68-be1d5a16a8ce';
const ORDER = '11111111-1111-4111-8111-111111111111';
const cashier = { role: 'restaurant', verified: true, actor: { uid: '22222222-2222-4222-8222-222222222222' }, staff: { storeId: STORE } } as any;

/** A client that answers each table with the next prepared result and keeps the calls. */
function fake(answers: Record<string, any[]>) {
  const calls: any[] = [];
  return {
    calls,
    from(table: string) {
      const call: any = { table, steps: [] };
      calls.push(call);
      const chain: any = new Proxy({}, {
        get(_t, key: string) {
          if (key === 'then') {
            const answer = answers[table].shift() ?? { data: null, error: null };
            return (done: any) => done(answer);
          }
          return (...args: any[]) => { call.steps.push([key, ...args]); return chain; };
        },
      });
      return chain;
    },
  };
}
const order = (over = {}) => ({ data: { id: ORDER, status: 'preparing', store_id: STORE, store_ids: [STORE], ...over }, error: null });

test('the cashier asks for the kitchen ticket again', async () => {
  const client = fake({ orders: [order()], store_print_jobs: [{ data: [], error: null }, { data: { id: 'j1' }, error: null }] });
  assert.deepEqual(await storePrint({ action: 'print-request', storeId: STORE, orderId: ORDER, ticket: 'kitchen' }, cashier, client), { ok: true, id: 'j1' });
  const insert = client.calls.at(-1).steps.find((s: any) => s[0] === 'insert')[1];
  assert.deepEqual([insert.store_id, insert.order_id, insert.ticket], [STORE, ORDER, 'kitchen']);
});

test('a second tap while one request waits adds nothing', async () => {
  const client = fake({ orders: [order()], store_print_jobs: [{ data: [{ id: 'j1' }], error: null }] });
  assert.deepEqual(await storePrint({ action: 'print-request', orderId: ORDER, ticket: 'kitchen' }, cashier, client), { ok: true, id: 'j1' });
  assert.equal(client.calls.some((c: any) => c.steps.some((s: any) => s[0] === 'insert')), false);
});

test('only the store’s own live orders are printed, by its staff', async () => {
  const other = fake({ orders: [order({ store_id: 'x', store_ids: ['x'] })], store_print_jobs: [] });
  await assert.rejects(storePrint({ action: 'print-request', orderId: ORDER, ticket: 'kitchen' }, cashier, other), /غير موجود/);
  const done = fake({ orders: [order({ status: 'delivered' })], store_print_jobs: [] });
  await assert.rejects(storePrint({ action: 'print-request', orderId: ORDER, ticket: 'kitchen' }, cashier, done), /الطلب خلص/);
  await assert.rejects(storePrint({ action: 'print-queue' }, { ...cashier, role: 'courier' }, done), /لفريق المتجر/);
  await assert.rejects(storePrint({ action: 'print-request', orderId: ORDER, ticket: 'x' }, cashier, done), /نوع الورقة/);
});

test('the computer takes only requests nobody took', async () => {
  const client = fake({ orders: [], store_print_jobs: [{ data: [{ id: 'j1', order_id: ORDER, ticket: 'customer' }], error: null }] });
  assert.deepEqual(await storePrint({ action: 'print-queue' }, cashier, client), { jobs: [{ id: 'j1', orderId: ORDER, ticket: 'customer' }] });
  assert.ok(client.calls[0].steps.some((s: any) => s[0] === 'is' && s[1] === 'claimed_at' && s[2] === null));
});

test('the phone is told how a ticket ended', () => {
  const at = '2027-01-02T10:00:00Z';
  const now = Date.parse(at);
  const job = { id: 'j', order_id: ORDER, ticket: 'kitchen' as const, created_at: at };
  assert.equal(printState(job, now + 10_000).state, 'waiting');
  assert.equal(printState(job, now + 90_000).state, 'missed');
  assert.equal(printState({ ...job, printed_at: at }, now + 90_000).state, 'printed');
  assert.equal(printState({ ...job, error: 'الورق خلص' }, now).error, 'الورق خلص');
});
