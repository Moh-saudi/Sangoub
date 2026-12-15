import assert from 'node:assert/strict';
import test from 'node:test';
import { settlementAmounts } from './settlements.ts';
import type { Order } from '../src/types';

const store = 'store-1';
const order = (items: Array<{ price: number; merchantPrice?: number; quantity: number; extraPrice?: number }>): Order => {
  const subtotal = items.reduce((total, item) => total + (item.price + (item.extraPrice || 0)) * item.quantity, 0);
  return {
    id: 'order-1', orderStatus: 'delivered', paymentStatus: 'paid', subtotal, discount: 0,
    items: items.map((item, index) => ({
      id: `item-${index}`, quantity: item.quantity, extraPrice: item.extraPrice || 0, selectedOptions: {},
      product: {
        id: `product-${index}`, storeId: store, name: 'صنف', price: item.price,
        ...(item.merchantPrice === undefined ? {} : { merchantPrice: item.merchantPrice }),
      },
    })),
  } as unknown as Order;
};

test('the merchant gets their menu price and Sangoub the difference', () => {
  // 45 at 10% sells for 49.50; two of them.
  const amounts = settlementAmounts(order([{ price: 49.5, merchantPrice: 45, quantity: 2 }]), store, 10);
  assert.equal(amounts.gross, 99);
  assert.equal(amounts.commission, 9);
  assert.equal(amounts.net, 90);
});

test('add-ons go to the merchant in full', () => {
  const amounts = settlementAmounts(order([{ price: 49.5, merchantPrice: 45, quantity: 1, extraPrice: 10 }]), store, 10);
  assert.equal(amounts.gross, 59.5);
  assert.equal(amounts.commission, 4.5);
  assert.equal(amounts.net, 55);
});

test('a single-priced item still pays the percentage from the merchant', () => {
  const amounts = settlementAmounts(order([{ price: 100, quantity: 1 }]), store, 10);
  assert.equal(amounts.commission, 10);
  assert.equal(amounts.net, 90);
});

test('an order mixing both counts each item its own way', () => {
  const amounts = settlementAmounts(order([
    { price: 49.5, merchantPrice: 45, quantity: 2 },
    { price: 100, quantity: 1 },
  ]), store, 10);
  assert.equal(amounts.gross, 199);
  assert.equal(amounts.commission, 19);
  assert.equal(amounts.net, 180);
});
