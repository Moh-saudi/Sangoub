import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStaffReport } from './staffLog.ts';

const sara = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const omar = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const names = { [sara]: 'سارة', [omar]: 'عمر' };
const order = (id: string, at: string) => ({ id, order_number: id.slice(0, 4), created_at: at, status: 'delivered' });

test('each step is credited to whoever took it, with the store share of the order', () => {
  const report = buildStaffReport({
    names,
    orders: [order('o1', '2026-12-28T10:00:00Z')],
    items: [{ order_id: 'o1', price: 50, extra_price: 5, quantity: 2 }, { order_id: 'o1', price: 10, quantity: 1 }],
    tickets: [],
    events: [
      { order_id: 'o1', actor_id: sara, action: 'accepted', created_at: '2026-12-28T10:01:00Z' },
      { order_id: 'o1', actor_id: omar, action: 'ready', created_at: '2026-12-28T10:13:00Z' },
      { order_id: 'o1', actor_id: sara, action: 'courier_requested', created_at: '2026-12-28T10:14:00Z' },
      { order_id: 'o1', actor_id: sara, action: 'handed_over', created_at: '2026-12-28T10:20:00Z' },
    ],
  });
  const [row] = report.orders;
  assert.equal(row.amount, 120);
  assert.equal(row.acceptedBy?.name, 'سارة');
  assert.equal(row.readyBy?.name, 'عمر');
  assert.equal(row.handedOverBy?.name, 'سارة');
  assert.equal(row.prepMinutes, 12);
  const s = report.staff.find(p => p.actorId === sara)!;
  assert.deepEqual([s.accepted, s.ready, s.handedOver, s.courierRequests, s.orders, s.amount], [1, 0, 1, 1, 1, 120]);
  const o = report.staff.find(p => p.actorId === omar)!;
  assert.deepEqual([o.ready, o.orders, o.avgPrepMinutes], [1, 1, 12]);
  assert.deepEqual(report.totals, { orders: 1, amount: 120 });
});

test('orders from before the log keep the preparer their ticket remembers', () => {
  const report = buildStaffReport({
    names,
    orders: [order('o2', '2026-12-27T09:00:00Z')],
    items: [{ order_id: 'o2', price: 30, quantity: 1 }],
    tickets: [{ order_id: 'o2', prepared_by: omar, ready_at: '2026-12-27T09:20:00Z', created_at: '2026-12-27T09:00:00Z' }],
    events: [],
  });
  assert.equal(report.orders[0].readyBy?.name, 'عمر');
  assert.equal(report.orders[0].prepMinutes, 20);
  assert.equal(report.staff[0].ready, 1);
});

test('a cashier sees only the orders they worked on and only their own totals', () => {
  const report = buildStaffReport({
    names,
    onlyActor: sara,
    orders: [order('o1', '2026-12-28T10:00:00Z'), order('o3', '2026-12-28T11:00:00Z')],
    items: [{ order_id: 'o1', price: 10, quantity: 1 }, { order_id: 'o3', price: 99, quantity: 1 }],
    tickets: [],
    events: [
      { order_id: 'o1', actor_id: sara, action: 'accepted', created_at: '2026-12-28T10:01:00Z' },
      { order_id: 'o3', actor_id: omar, action: 'accepted', created_at: '2026-12-28T11:01:00Z' },
    ],
  });
  assert.deepEqual(report.orders.map(r => r.orderId), ['o1']);
  assert.deepEqual(report.staff.map(p => p.actorId), [sara]);
  assert.equal(report.totals.amount, 10);
});
