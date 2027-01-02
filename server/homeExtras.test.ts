import test from 'node:test';
import assert from 'node:assert/strict';
import { announcementStatus, saveAnnouncementInto, saveStoreListInto } from '../src/lib/homeExtrasRules.ts';

const now = Date.parse('2027-01-02T12:00:00Z');
const form = {
  enabled: true,
  text: '  الدفع  كاش فقط\nيوم الجمعة ',
  tone: 'warning',
  targetType: 'none',
  targetId: 'left-over',
  startsAt: '2027-01-02T00:00:00Z',
  endsAt: '2027-01-03T00:00:00Z',
};

test('an announcement is saved as one line, with a new id, next to the other content', () => {
  const content: any = { campaigns: [1] };
  const saved = saveAnnouncementInto(content, form, now);
  assert.equal(saved.text, 'الدفع كاش فقط يوم الجمعة');
  assert.equal(saved.targetId, '');
  assert.equal(saved.id, `announcement-${now}`);
  assert.deepEqual(content.campaigns, [1]);
  assert.notEqual(saveAnnouncementInto(content, form, now + 1).id, saved.id);
});

test('an announcement form is checked field by field', () => {
  for (const wrong of [
    { extra: 1 }, { text: ' ' }, { text: 'ا'.repeat(101) }, { tone: 'red' }, { enabled: 'yes' },
    { targetType: 'url' }, { targetType: 'store', targetId: '' }, { startsAt: '' }, { endsAt: form.startsAt },
  ]) {
    const content: any = {};
    assert.throws(() => saveAnnouncementInto(content, { ...form, ...wrong }, now), JSON.stringify(wrong));
    assert.deepEqual(content, {});
  }
  assert.throws(() => saveAnnouncementInto({}, null, now));
});

test('the status follows the switch and the dates', () => {
  const saved = saveAnnouncementInto({}, form, now);
  assert.equal(announcementStatus(saved, now), 'live');
  assert.equal(announcementStatus(saved, Date.parse('2027-01-01T00:00:00Z')), 'scheduled');
  assert.equal(announcementStatus(saved, Date.parse(saved.endsAt)), 'ended');
  assert.equal(announcementStatus({ ...saved, enabled: false }, now), 'off');
});

test('the chosen stores keep their order, once each', () => {
  const content: any = {};
  assert.deepEqual(saveStoreListInto(content, { enabled: true, title: ' فطار اليوم ', storeIds: ['b', 'a', 'b'] }),
    { enabled: true, title: 'فطار اليوم', storeIds: ['b', 'a'] });
  assert.throws(() => saveStoreListInto({}, { enabled: true, title: 'x', storeIds: [] }));
  assert.throws(() => saveStoreListInto({}, { enabled: true, title: '', storeIds: ['a'] }));
  assert.throws(() => saveStoreListInto({}, { enabled: true, title: 'x', storeIds: ['a b'] }));
  assert.throws(() => saveStoreListInto({}, { enabled: true, title: 'x', storeIds: Array.from({ length: 21 }, (_, i) => `s${i}`) }));
  assert.equal(saveStoreListInto({}, { enabled: false, title: '', storeIds: [] }).enabled, false);
});
