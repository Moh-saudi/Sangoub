import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrderBellState, reconcileOrderBellState } from './orderBell';

test('loading followed by first loaded batch with existing old orders does not ring or repeat', () => {
  let state = createOrderBellState('store-a');

  const loading = reconcileOrderBellState(state, [], false, 'store-a');
  state = loading.state;
  assert.equal(loading.shouldRingNow, false);
  assert.equal(loading.shouldRepeat, false);
  assert.equal(state.initialized, false);

  const initial = reconcileOrderBellState(state, ['old-1'], true, 'store-a');
  state = initial.state;
  assert.equal(initial.shouldRingNow, false);
  assert.equal(initial.shouldRepeat, false);
  assert.equal(state.initialized, true);
  assert.equal(state.seenIds.has('old-1'), true);
});

test('brand-new empty store stays silent', () => {
  const result = reconcileOrderBellState(createOrderBellState('new-store'), [], true, 'new-store');
  assert.equal(result.shouldRingNow, false);
  assert.equal(result.shouldRepeat, false);
  assert.equal(result.state.initialized, true);
});

test('new order arriving after init rings and repeats until accepted', () => {
  let state = createOrderBellState('store-a');
  state = reconcileOrderBellState(state, ['old-1'], true, 'store-a').state;

  const arrived = reconcileOrderBellState(state, ['old-1', 'new-2'], true, 'store-a');
  state = arrived.state;
  assert.equal(arrived.shouldRingNow, true);
  assert.equal(arrived.shouldRepeat, true);

  // Subsequent poll while still waiting does not re-trigger immediate ring, keeps repeating.
  const waiting = reconcileOrderBellState(state, ['old-1', 'new-2'], true, 'store-a');
  state = waiting.state;
  assert.equal(waiting.shouldRingNow, false);
  assert.equal(waiting.shouldRepeat, true);

  // Accepted/removed from waiting list -> stops repeating immediately.
  const accepted = reconcileOrderBellState(state, ['old-1'], true, 'store-a');
  assert.equal(accepted.shouldRingNow, false);
  assert.equal(accepted.shouldRepeat, false);
});

test('transient empty reload never re-rings previously seen orders', () => {
  let state = createOrderBellState('store-a');
  state = reconcileOrderBellState(state, ['old-1'], true, 'store-a').state;

  const empty = reconcileOrderBellState(state, [], true, 'store-a');
  state = empty.state;
  assert.equal(empty.shouldRingNow, false);
  assert.equal(empty.shouldRepeat, false);

  const restored = reconcileOrderBellState(state, ['old-1'], true, 'store-a');
  assert.equal(restored.shouldRingNow, false);
  assert.equal(restored.shouldRepeat, false);
});

test('switching scopeKey resets baseline without ringing for the new store existing orders', () => {
  let state = createOrderBellState('store-a');
  state = reconcileOrderBellState(state, ['a-1'], true, 'store-a').state;
  state = reconcileOrderBellState(state, ['a-1', 'a-2'], true, 'store-a').state;

  const switched = reconcileOrderBellState(state, ['b-old-1'], true, 'store-b');
  assert.equal(switched.shouldRingNow, false);
  assert.equal(switched.shouldRepeat, false);
  assert.equal(switched.state.scopeKey, 'store-b');
  assert.equal(switched.state.seenIds.has('b-old-1'), true);
});
