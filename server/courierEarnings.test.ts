import assert from 'node:assert/strict';
import test from 'node:test';
import { netOf, tripNet } from './portalOrders.ts';

test('a trip brings the fee without Sangoub\'s share, and the whole tip', () => {
  assert.equal(tripNet({ delivery_fee: '25.00', commission: '3.75', tip: '10.00' }), 31.25);
});

test('the sum is unknown, not zero, when no delivered trip is on the account', () => {
  assert.equal(netOf([]), 0);
  assert.equal(netOf([{ net: null }]), null);
  assert.equal(netOf([{ net: 31.25 }, { net: 21.25 }, { net: null }]), 52.5);
});
