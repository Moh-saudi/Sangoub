import assert from 'node:assert/strict';
import test from 'node:test';
import { settlementAmounts, soldAtOwnPrice } from './settlements.ts';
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

test('add-ons, sold at the merchant price, pay the percentage too', () => {
  const amounts = settlementAmounts(order([{ price: 49.5, merchantPrice: 45, quantity: 1, extraPrice: 10 }]), store, 10);
  assert.equal(amounts.gross, 59.5);
  assert.equal(amounts.commission, 5.5);
  assert.equal(amounts.net, 54);
});

test('a size with its own price pays the percentage of that price', () => {
  // Base 100, shown at 110; the customer pays the price of the size they choose.
  for (const [paid, commission] of [[100, 10], [200, 20], [400, 40], [50, 5]]) {
    const amounts = settlementAmounts(order([{ price: 110, merchantPrice: 100, quantity: 1, extraPrice: paid - 110 }]), store, 10, new Set(['item-0']));
    assert.deepEqual([amounts.gross, amounts.commission, amounts.net], [paid, commission, paid - commission]);
  }
});

test('a size costs its own price only when the option says so', () => {
  const size = { title: 'size', type: 'radio', options: [
    { name: 'kilo', price: 300, priceValue: 400, pricingMode: 'override' }, { name: 'large', price: 20, priceValue: 20, pricingMode: 'delta' },
    { name: 'as is', price: 0, priceValue: 0, pricingMode: 'override' }] };
  const addOns = { title: 'extra', type: 'checkbox', options: [{ name: 'tahini', price: 5, priceValue: 5, pricingMode: 'override' }] };
  const options = [size, addOns];
  assert.equal(soldAtOwnPrice(options, { size: 'kilo' }, 290), true);
  assert.equal(soldAtOwnPrice(options, { size: 'large' }, 20), false);
  assert.equal(soldAtOwnPrice(options, { size: 'as is' }, 0), false);
  assert.equal(soldAtOwnPrice(options, { extra: 'tahini' }, 5), false);
  // The product was deleted or its sizes changed since.
  assert.equal(soldAtOwnPrice(null, { size: 'half' }, -10), true);
  assert.equal(soldAtOwnPrice(null, {}, 0), false);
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
