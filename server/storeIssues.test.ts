import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketView } from './storeIssues.ts';

test('a ticket reaches the administration with what the store said', () => {
  const view = ticketView({
    order_id: 'o', store_id: 's', status: 'received', issue: 'مش موجود: 2 أرز', issue_open: true,
    items: [{ id: 'i', quantity: 2, product: { name: 'أرز' }, selectedOptions: { الحجم: 'كبير' }, notes: 'من غير بصل' }],
    stores: { name: 'الشبراوي' }, orders: { order_number: 'SNG-7' },
  });
  assert.deepEqual([view.orderId, view.storeId, view.storeName, view.orderNumber], ['o', 's', 'الشبراوي', 'SNG-7']);
  assert.deepEqual([view.issueOpen, view.issue], [true, 'مش موجود: 2 أرز']);
  assert.deepEqual(view.items, [{ id: 'i', quantity: 2, product: { name: 'أرز' }, selectedOptions: { الحجم: 'كبير' }, notes: 'من غير بصل' }]);
});

test('a ticket with missing details is still readable', () => {
  const view = ticketView({ order_id: 'o', store_id: 's', status: 'received', items: null });
  assert.deepEqual([view.items, view.issueOpen, view.storeName], [[], false, 'المتجر']);
});
