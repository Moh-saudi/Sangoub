import test from 'node:test';
import assert from 'node:assert/strict';
import { customerBill } from './portalOrders.ts';
import { withoutTip } from '../src/utils/tipPrivacy.ts';

const store = '22085bd5-419b-46a9-a928-c5e077b08bc4';
const other = '33333333-3333-3333-3333-333333333333';

test('a one-store order prints what the customer pays', () => {
  assert.deepEqual(customerBill({
    store_id: store, store_ids: [store], subtotal: 53.5, delivery_fee: 25, discount: 0, tip: 0, total_amount: 83.4,
    store_snapshots: [{ id: store, serviceFee: 4.9, deliveryFee: 25, total: 83.4 }],
  }, store), { deliveryFee: 25, serviceFee: 4.9, discount: 0, total: 83.4, couponCode: undefined });
});

test('the store is not told of the tip, in the fee or in the total', () => {
  assert.deepEqual(customerBill({
    store_id: store, subtotal: 100, delivery_fee: 20, discount: 10, tip: 5, total_amount: 120, coupon_code: ' NEW10 ',
  }, store), { deliveryFee: 20, serviceFee: 5, discount: 10, total: 115, couponCode: 'NEW10' });
});

test('a store in a shared order prints its own saved share', () => {
  const row = {
    store_id: store, store_ids: [store, other], delivery_fee: 30, total_amount: 200, tip: 10,
    store_snapshots: [
      { id: store, deliveryFee: 15, serviceFee: 2, discount: 5, total: 92 },
      { id: other, deliveryFee: 15, serviceFee: 2, discount: 5, total: 98 },
    ],
  };
  assert.deepEqual(customerBill(row, store), { deliveryFee: 15, serviceFee: 2, discount: 5, total: 92, couponCode: undefined });
  assert.equal(customerBill({ ...row, store_snapshots: [] }, store), undefined);
});

test('an order read by its store carries no tip, and its total says nothing of it', () => {
  assert.deepEqual(withoutTip({ total_amount: 120, tip: 5, subtotal: 90 }), { total_amount: 115, tip: 0, subtotal: 90 });
  assert.deepEqual(withoutTip({ total: 120, amountToCollect: 120, tip: 5.5 }), { total: 114.5, amountToCollect: 114.5, tip: 0 });
  const plain = { total: 120, tip: 0 };
  assert.equal(withoutTip(plain), plain);
  assert.deepEqual(withoutTip(withoutTip({ total: 120, tip: 5 })), { total: 115, tip: 0 });
});
