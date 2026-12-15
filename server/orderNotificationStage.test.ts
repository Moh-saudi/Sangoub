import assert from 'node:assert/strict';
import test from 'node:test';
import { orderNotificationStage } from './handlers/operations.ts';

test('order status maps to the customer notification stage', () => {
  assert.equal(orderNotificationStage('preparing'), 'preparing');
  assert.equal(orderNotificationStage('ready'), 'ready');
  assert.equal(orderNotificationStage('picked_up'), 'with_courier');
  assert.equal(orderNotificationStage('with_courier'), 'with_courier');
  assert.equal(orderNotificationStage('delivered'), 'delivered');
  assert.equal(orderNotificationStage('canceled'), 'cancelled');
  assert.equal(orderNotificationStage('pending'), null);
  assert.equal(orderNotificationStage('assigned'), null);
});
