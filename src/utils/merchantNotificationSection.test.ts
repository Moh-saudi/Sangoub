import test from 'node:test';
import assert from 'node:assert/strict';
import { merchantNotificationSection } from './merchantNotificationSection.ts';

test('order notifications open the orders board', () => {
  assert.equal(merchantNotificationSection({ type: 'order', target_screen: 'home', data: { orderId: 'x' } }), 'orders');
  assert.equal(merchantNotificationSection({ type: null, target_screen: 'merchant-orders' }), 'orders');
});

test('other notifications open their own page', () => {
  assert.equal(merchantNotificationSection({ type: 'review' }), 'reviews');
  assert.equal(merchantNotificationSection({ type: 'settlement' }), 'payments');
  assert.equal(merchantNotificationSection({ type: 'support_ticket' }), 'support');
});
