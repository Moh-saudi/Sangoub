import assert from 'node:assert/strict';
import test from 'node:test';
import { activeLaunchPopup, deleteLaunchPopup, launchPopupList, saveLaunchPopup, validateLaunchPopup } from './launchPopup.ts';
import { describeAudience, launchPopupStatus } from '../src/lib/launchPopupRules.ts';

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

test('a popup without audience reaches everyone', () => {
  const popup = validateLaunchPopup(form, now);
  assert.equal(popup.audience.segment, 'all');
  assert.deepEqual(popup.audience.zoneIds, []);
  assert.equal(popup.priority, 0);
});

test('audience conditions are checked', () => {
  const customers = (audience: any) => validateLaunchPopup({ ...form, audience }, now).audience;
  const a = customers({ segment: 'customers', lastOrderMin: 300, lastOrderMax: 500, inactiveDays: 14, zoneIds: ['gov-district', 'gov-district'], locationText: ' وزارة الصحة ' });
  assert.deepEqual(a, { segment: 'customers', lastOrderMin: 300, lastOrderMax: 500, inactiveDays: 14, zoneIds: ['gov-district'], locationText: 'وزارة الصحة' });
  assert.throws(() => customers({ segment: 'new', lastOrderMin: 300 }));
  assert.throws(() => customers({ segment: 'customers', lastOrderMin: 500, lastOrderMax: 300 }));
  assert.throws(() => customers({ segment: 'customers', inactiveDays: 1.5 }));
  assert.throws(() => customers({ segment: 'vip' }));
  assert.throws(() => customers({ zoneIds: ['bad id!'] }));
  assert.throws(() => customers({ extra: true }));
  assert.throws(() => validateLaunchPopup({ ...form, priority: 101 }, now));
});

test('the first single popup joins the list and saves keep the newest first', () => {
  const content: any = { launchPopup: { ...validateLaunchPopup(form, now - 1000) }, gallery: [] };
  delete content.launchPopup.audience;
  assert.equal(launchPopupList(content)[0].audience.segment, 'all');
  const added = saveLaunchPopup(content, { ...form, title: 'عرض الجدد', audience: { segment: 'new' } }, undefined, now);
  assert.equal(content.launchPopup, undefined);
  assert.deepEqual(content.launchPopups.map((p: any) => p.id), [added.id, `popup-${now - 1000}`]);
  assert.equal(content.gallery.length, 1);
  const edited = saveLaunchPopup(content, { ...form, title: 'عرض الجدد 2' }, added.id, now + 1);
  assert.deepEqual(content.launchPopups.map((p: any) => p.id), [edited.id, `popup-${now - 1000}`]);
  deleteLaunchPopup(content, edited.id);
  assert.equal(content.launchPopups.length, 1);
  assert.throws(() => deleteLaunchPopup(content, 'missing'));
});

test('status and audience read plainly in the dashboard', () => {
  const popup = validateLaunchPopup({ ...form, audience: { segment: 'customers', lastOrderMin: 300, lastOrderMax: 500, zoneIds: ['gov-district'] } }, now);
  assert.equal(launchPopupStatus(popup, now), 'live');
  assert.equal(launchPopupStatus({ ...popup, enabled: false }, now), 'off');
  assert.equal(launchPopupStatus(popup, Date.parse('2026-12-01T00:00:00Z')), 'scheduled');
  assert.equal(
    describeAudience(popup.audience, { 'gov-district': 'الحي الحكومي' }),
    'العملاء الذين طلبوا من قبل، آخر طلب من 300 إلى 500 ج.م، في الحي الحكومي',
  );
});
