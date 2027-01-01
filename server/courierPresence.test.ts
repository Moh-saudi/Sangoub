import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyPresence, isCourierVisibleOnLiveMap, nextPresenceRow, readLocationStatus, readPresencePoint, summarizeCourierDispatchStats, summarizeDispatchSearches } from './courierPresence.ts';

const t0 = '2026-12-22T10:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(t0) + seconds * 1000).toISOString();
const ms = (seconds: number) => Date.parse(t0) + seconds * 1000;
const capital = { latitude: 30.01732, longitude: 31.74569, accuracy: 10 };

test('first point counts as a move and turning receiving on is timestamped', () => {
  const row = nextPresenceRow('c1', null, { receiving: true, point: capital }, t0);
  assert.equal(row.receiving, true);
  assert.equal(row.receiving_changed_at, t0);
  assert.equal(row.last_moved_at, t0);
  assert.equal(classifyPresence(row, ms(30)).state, 'moving');
});

test('a courier who stays within 40 m becomes stopped, with the time they stopped', () => {
  let row = nextPresenceRow('c1', null, { receiving: true, point: capital }, t0);
  for (let s = 30; s <= 300; s += 30) {
    row = nextPresenceRow('c1', row, { receiving: true, point: { ...capital, latitude: capital.latitude + 0.0001 } }, at(s));
  }
  assert.equal(row.receiving_changed_at, t0);
  assert.equal(row.last_moved_at, t0);
  const result = classifyPresence(row, ms(310));
  assert.equal(result.state, 'stopped');
  assert.equal(result.stoppedSince, t0);
});

test('leaving the circle or driving speed marks a new move', () => {
  let row = nextPresenceRow('c1', null, { receiving: true, point: capital }, t0);
  row = nextPresenceRow('c1', row, { point: { ...capital, latitude: capital.latitude + 0.001 } }, at(200));
  assert.equal(row.last_moved_at, at(200));
  row = nextPresenceRow('c1', row, { point: { ...row, latitude: row.latitude!, longitude: row.longitude!, speed: 5 } }, at(400));
  assert.equal(row.last_moved_at, at(400));
  assert.equal(classifyPresence(row, ms(420)).state, 'moving');
});

test('silence makes a receiving courier lost and an idle one offline', () => {
  const receiving = nextPresenceRow('c1', null, { receiving: true, point: capital }, t0);
  assert.equal(classifyPresence(receiving, ms(240)).state, 'lost');
  const off = nextPresenceRow('c2', receiving, { receiving: false }, at(10));
  assert.equal(off.receiving_changed_at, at(10));
  assert.equal(off.latitude, capital.latitude, 'keeps the last location when receiving stops');
  assert.equal(classifyPresence(off, ms(200)).state, 'off');
  assert.equal(classifyPresence(off, ms(10 + 7 * 60)).state, 'offline');
  assert.equal(classifyPresence(null, ms(0)).state, 'offline');
});

test('invalid points are ignored', () => {
  assert.equal(readPresencePoint({ latitude: 91, longitude: 31 }), null);
  assert.equal(readPresencePoint(null), null);
  assert.deepEqual(readPresencePoint({ latitude: 30, longitude: 31, speed: -1 }), {
    latitude: 30, longitude: 31, accuracy: null, speed: null, heading: null,
  });
});

test('gps_off and permission_denied are reported while app is alive and cleared by a valid fix', () => {
  assert.equal(readLocationStatus('gps_off'), 'gps_off');
  assert.equal(readLocationStatus('permission_denied'), 'permission_denied');
  assert.equal(readLocationStatus('bad_value'), null);

  const gpsOff = nextPresenceRow('c3', null, { receiving: false, locationStatus: 'gps_off' }, t0);
  assert.equal(classifyPresence(gpsOff, ms(60)).state, 'gps_off');
  assert.equal(classifyPresence(gpsOff, ms(7 * 60)).state, 'offline');

  const permDenied = nextPresenceRow('c4', null, { receiving: true, locationStatus: 'permission_denied' }, t0);
  assert.equal(classifyPresence(permDenied, ms(60)).state, 'gps_off');
  assert.equal(classifyPresence(permDenied, ms(240)).state, 'lost');

  const recovered = nextPresenceRow('c3', gpsOff, { receiving: true, point: capital }, at(120));
  assert.equal(recovered.location_status, 'ok');
  assert.equal(classifyPresence(recovered, ms(130)).state, 'moving');
});

test('on-duty store courier with receiving=false and fresh heartbeat appears stopped (available)', () => {
  const row = nextPresenceRow('s1', null, { receiving: false, locationStatus: 'ok' }, t0);
  const res = classifyPresence(row, ms(60), { isStoreCourierOnDuty: true });
  assert.equal(res.state, 'stopped');
  assert.equal(res.stoppedSince, null);
});

test('on-duty store courier becomes offline after 6 minutes of silence', () => {
  const row = nextPresenceRow('s2', null, { receiving: false, locationStatus: 'ok' }, t0);
  assert.equal(classifyPresence(row, ms(5 * 60), { isStoreCourierOnDuty: true }).state, 'stopped');
  assert.equal(classifyPresence(row, ms(6 * 60 + 1), { isStoreCourierOnDuty: true }).state, 'offline');
});

test('on-duty store courier with gps_off reports gps_off', () => {
  const row = nextPresenceRow('s3', null, { receiving: false, locationStatus: 'gps_off' }, t0);
  assert.equal(classifyPresence(row, ms(60), { isStoreCourierOnDuty: true }).state, 'gps_off');
});

test('off-duty store courier (isStoreCourierOnDuty=false) appears off', () => {
  const row = nextPresenceRow('s4', null, { receiving: false, locationStatus: 'ok' }, t0);
  assert.equal(classifyPresence(row, ms(60), { isStoreCourierOnDuty: false }).state, 'off');
});

test('isCourierVisibleOnLiveMap hides suspended/inactive couriers unless they carry an active order', () => {
  assert.equal(isCourierVisibleOnLiveMap('active'), true);
  assert.equal(isCourierVisibleOnLiveMap('approved'), true);
  assert.equal(isCourierVisibleOnLiveMap(''), true);
  assert.equal(isCourierVisibleOnLiveMap(null), true);

  assert.equal(isCourierVisibleOnLiveMap('suspended'), false);
  assert.equal(isCourierVisibleOnLiveMap('rejected'), false);
  assert.equal(isCourierVisibleOnLiveMap('pending'), false);
  assert.equal(isCourierVisibleOnLiveMap('inactive'), false);

  assert.equal(isCourierVisibleOnLiveMap('suspended', true), true);
  assert.equal(isCourierVisibleOnLiveMap('inactive', true), true);
});

test('summarizeCourierDispatchStats aggregates reachability and explicit/legacy dispatch counters', () => {
  const nowMs = Date.parse('2026-12-31T12:00:00.000Z');
  const map = summarizeCourierDispatchStats({
    courierIds: ['c-ready', 'c-muted', 'c-nodev'],
    devices: [
      { user_id: 'c-ready', enabled: true, muted: false },
      { user_id: 'c-ready', enabled: true, muted: true },
      { user_id: 'c-muted', enabled: true, muted: true },
      { user_id: 'c-nodev', enabled: false, muted: false },
    ],
    requests: [
      { courier_id: 'c-ready', status: 'accepted', push_status: 'sent' },
      { courier_id: 'c-ready', status: 'declined', push_status: 'sent' },
      { courier_id: 'c-ready', status: 'taken_by_other', push_status: 'sent' },
      { courier_id: 'c-ready', status: 'pending', expires_at: '2026-12-31T11:55:00.000Z', push_status: 'failed' },
      { courier_id: 'c-ready', status: 'pending', expires_at: '2026-12-31T12:05:00.000Z', push_status: null },
      { courier_id: 'c-muted', status: 'pending', expires_at: '2026-12-31T11:00:00.000Z', push_status: 'muted' },
      { courier_id: 'c-nodev', status: 'pending', expires_at: '2026-12-31T11:00:00.000Z', push_status: null },
    ],
    nowMs,
  });

  const ready = map.get('c-ready')!;
  assert.equal(ready.pushReachability, 'ready');
  assert.deepEqual(ready.dispatchStats, {
    total: 5,
    reached: 4,
    notReached: 1,
    accepted: 1,
    declined: 1,
    takenByOther: 1,
    expired: 1,
    pending: 1,
  });

  const muted = map.get('c-muted')!;
  assert.equal(muted.pushReachability, 'muted');
  assert.equal(muted.dispatchStats.reached, 1);
  assert.equal(muted.dispatchStats.expired, 1);

  const nodev = map.get('c-nodev')!;
  assert.equal(nodev.pushReachability, 'no_device');
  assert.equal(nodev.dispatchStats.notReached, 1);
  assert.equal(nodev.dispatchStats.reached, 0);
});

test('the map knows each waiting order round and how many phones still show it', () => {
  const summary = summarizeDispatchSearches(
    [{ order_id: 'a', status: 'searching', step: 4, started_at: 't' }, { order_id: 'b', status: 'exhausted', step: 9, started_at: 't' }],
    [{ order_id: 'a' }, { order_id: 'a' }, { order_id: 'c' }],
  );
  assert.deepEqual(summary.map(s => [s.orderId, s.status, s.round, s.asked]),
    [['a', 'searching', 2, 2], ['b', 'exhausted', 3, 0], ['c', null, 1, 1]]);
});
