import assert from 'node:assert/strict';
import test from 'node:test';
import {
  launchPopupPath, launchPopupShownThisVisit, markLaunchPopupShown, resetLaunchPopupVisit, shouldShowLaunchPopup,
} from './launchPopupMemory.ts';

const memory = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
};
const popup = (frequency: string, id = 'p1') => ({ id, imageUrl: '/a.jpg', frequency });
const today = new Date(2026, 11, 12, 10);
const tomorrow = new Date(2026, 11, 13, 10);

test('launch popup "once" shows a single time across visits', () => {
  resetLaunchPopupVisit();
  const storage = memory();
  assert.equal(shouldShowLaunchPopup(popup('once'), storage, today), true);
  markLaunchPopupShown(popup('once'), storage, today);
  assert.equal(launchPopupShownThisVisit(), true);
  resetLaunchPopupVisit();
  assert.equal(shouldShowLaunchPopup(popup('once'), storage, tomorrow), false);
});

test('launch popup "daily" waits for the next day, "every_open" for the next visit', () => {
  resetLaunchPopupVisit();
  const storage = memory();
  markLaunchPopupShown(popup('daily'), storage, today);
  markLaunchPopupShown(popup('every_open', 'p2'), storage, today);
  assert.equal(shouldShowLaunchPopup(popup('every_open', 'p2'), storage, today), false);
  resetLaunchPopupVisit();
  assert.equal(shouldShowLaunchPopup(popup('daily'), storage, today), false);
  assert.equal(shouldShowLaunchPopup(popup('daily'), storage, tomorrow), true);
  assert.equal(shouldShowLaunchPopup(popup('every_open', 'p2'), storage, today), true);
});

test('launch popup memory survives damaged or missing storage', () => {
  resetLaunchPopupVisit();
  const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
  assert.equal(shouldShowLaunchPopup(popup('once'), broken, today), true);
  markLaunchPopupShown(popup('once'), broken, today);
  assert.equal(shouldShowLaunchPopup(popup('once'), null, today), false);
  resetLaunchPopupVisit();
});

test('launch popup targets open the matching storefront page', () => {
  assert.equal(launchPopupPath({ id: 'a', imageUrl: 'x', targetType: 'offers' }), '/offers');
  assert.equal(launchPopupPath({ id: 'a', imageUrl: 'x', targetType: 'store', targetId: 'abc' }), '/stores/abc');
  assert.equal(launchPopupPath({ id: 'a', imageUrl: 'x', targetType: 'product', targetId: 'p 1' }), '/products/p%201');
  assert.equal(launchPopupPath({ id: 'a', imageUrl: 'x', targetType: 'product' }), null);
  assert.equal(launchPopupPath({ id: 'a', imageUrl: 'x', targetType: 'none' }), null);
});
