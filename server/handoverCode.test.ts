import test from 'node:test';
import assert from 'node:assert/strict';
import { handoverCode, handoverCodeMatches } from './handoverCode.ts';

const order = '11111111-1111-1111-1111-111111111111';
const store = '22222222-2222-2222-2222-222222222222';
const courier = '33333333-3333-3333-3333-333333333333';
const other = '44444444-4444-4444-4444-444444444444';

test('a handover code is four digits and stable for one order, store and courier', () => {
  const code = handoverCode(order, store, courier, 'secret');
  assert.match(code, /^\d{4}$/);
  assert.equal(handoverCode(order, store, courier, 'secret'), code);
});

test('the code changes with the courier, the store or the secret', () => {
  const codes = new Set([
    handoverCode(order, store, courier, 'secret'),
    handoverCode(order, store, other, 'secret'),
    handoverCode(order, other, courier, 'secret'),
    handoverCode(order, store, courier, 'another'),
  ]);
  assert.ok(codes.size >= 3);
});

test('only the exact four digits are accepted', () => {
  const code = handoverCode(order, store, courier, 'secret');
  assert.equal(handoverCodeMatches(code, code), true);
  assert.equal(handoverCodeMatches(code, ` ${code} `), true);
  assert.equal(handoverCodeMatches(code, code === '0000' ? '0001' : '0000'), false);
  assert.equal(handoverCodeMatches(code, '12345'), false);
  assert.equal(handoverCodeMatches(code, 1234), false);
  assert.equal(handoverCodeMatches(code, ''), false);
  assert.equal(handoverCodeMatches(code, undefined), false);
  assert.equal(handoverCodeMatches(code, null), false);
});
