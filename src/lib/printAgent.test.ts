import test from 'node:test';
import assert from 'node:assert/strict';
import { dueTickets, PrintedTickets } from './printAgent.ts';

const order = (id: string, kitchen: string, orderStatus = 'preparing') =>
  ({ id, orderNumber: id, orderStatus, storeIds: ['s1'], kitchenStatus: { s1: kitchen } }) as any;

test('the kitchen ticket is due once the order is accepted', () => {
  const jobs = dueTickets([order('a', 'received', 'received'), order('b', 'preparing'), order('c', 'ready', 'ready')], 's1', { autoKitchen: true, autoCustomer: false });
  assert.deepEqual(jobs.map((job) => job.key), ['b:s1:kitchen', 'c:s1:kitchen']);
});

test('the customer invoice is due when ready, only when chosen', () => {
  const orders = [order('c', 'ready', 'ready')];
  assert.deepEqual(dueTickets(orders, 's1', { autoKitchen: false, autoCustomer: true }).map((job) => job.role), ['customer']);
  assert.deepEqual(dueTickets(orders, 's1', { autoKitchen: false, autoCustomer: false }), []);
});

test('cancelled orders print nothing', () => {
  assert.deepEqual(dueTickets([order('d', 'preparing', 'cancelled')], 's1', { autoKitchen: true, autoCustomer: true }), []);
});

test('printed tickets are remembered', () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };
  const printed = new PrintedTickets('k', 2);
  printed.add(['a', 'b']);
  assert.equal(printed.has('a'), true);
  printed.add(['c']);
  assert.equal(printed.has('a'), false);
  assert.equal(printed.has('c'), true);
});
