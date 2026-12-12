import assert from 'node:assert/strict';
import test from 'node:test';
import { activeLaunchPopup, validateLaunchPopup } from './launchPopup.ts';

const now = Date.parse('2026-12-12T10:00:00Z');
const form = {
  enabled: true,
  imageUrl: 'https://cdn.example.com/popup.webp',
  targetType: 'store',
  targetId: 'store-1',
  startsAt: '2026-12-12T00:00:00Z',
  endsAt: '2026-12-20T00:00:00Z',
  frequency: 'once',
};

test('a valid form is saved with a fresh id', () => {
  const popup = validateLaunchPopup(form, now);
  assert.equal(popup.id, `popup-${now}`);
  assert.equal(popup.targetId, 'store-1');
  assert.equal(popup.endsAt, '2026-12-20T00:00:00.000Z');
});

test('the form is checked field by field', () => {
  assert.throws(() => validateLaunchPopup({ ...form, extra: 1 }, now));
  assert.throws(() => validateLaunchPopup({ ...form, imageUrl: 'http://x.com/a.png' }, now));
  assert.throws(() => validateLaunchPopup({ ...form, imageUrl: 'javascript:alert(1)' }, now));
  assert.throws(() => validateLaunchPopup({ ...form, targetId: '' }, now));
  assert.throws(() => validateLaunchPopup({ ...form, frequency: 'hourly' }, now));
  assert.throws(() => validateLaunchPopup({ ...form, endsAt: '2026-12-01T00:00:00Z' }, now));
  assert.equal(validateLaunchPopup({ ...form, targetType: 'offers' }, now).targetId, '');
});

test('only an enabled popup inside its dates is active', () => {
  const popup = validateLaunchPopup(form, now);
  assert.ok(activeLaunchPopup(popup, now));
  assert.equal(activeLaunchPopup({ ...popup, enabled: false }, now), null);
  assert.equal(activeLaunchPopup(popup, Date.parse('2026-12-21T00:00:00Z')), null);
  assert.equal(activeLaunchPopup(null, now), null);
});
