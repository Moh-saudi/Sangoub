import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clusterMapMarkers,
  groupCouriersForRoster,
  courierStatusGroup,
  matchesCourierScope,
  metersBetween,
  ordersWaitingForCourier,
  shouldPlotCourierOnMap,
  type CourierFleetStatus,
} from './couriersMapHelpers.ts';

test('matchesCourierScope filters all, fleet, and store couriers accurately', () => {
  assert.equal(matchesCourierScope('', 'all'), true);
  assert.equal(matchesCourierScope('store-1', 'all'), true);
  assert.equal(matchesCourierScope(null, 'all'), true);

  assert.equal(matchesCourierScope('', 'fleet'), true);
  assert.equal(matchesCourierScope('   ', 'fleet'), true);
  assert.equal(matchesCourierScope(undefined, 'fleet'), true);
  assert.equal(matchesCourierScope('store-1', 'fleet'), false);

  assert.equal(matchesCourierScope('store-1', 'store'), true);
  assert.equal(matchesCourierScope('  store-2  ', 'store'), true);
  assert.equal(matchesCourierScope('', 'store'), false);
  assert.equal(matchesCourierScope('   ', 'store'), false);
  assert.equal(matchesCourierScope(null, 'store'), false);
});

test('groupCouriersForRoster places all 7 statuses in the right section with expected defaults', () => {
  const sample: Array<{ id: string; status: CourierFleetStatus }> = [
    { id: 'c-in-trip', status: 'in_trip' },
    { id: 'c-moving', status: 'moving' },
    { id: 'c-stopped', status: 'stopped' },
    { id: 'c-gps-off', status: 'gps_off' },
    { id: 'c-lost', status: 'lost' },
    { id: 'c-off', status: 'off' },
    { id: 'c-offline', status: 'offline' },
  ];

  const sections = groupCouriersForRoster(sample, (c) => c.status);
  assert.equal(sections.length, 3);

  assert.equal(sections[0].key, 'active');
  assert.equal(sections[0].defaultOpen, true);
  assert.deepEqual(
    sections[0].items.map((c) => c.id),
    ['c-in-trip', 'c-moving', 'c-stopped']
  );

  assert.equal(sections[1].key, 'attention');
  assert.equal(sections[1].defaultOpen, true);
  assert.deepEqual(
    sections[1].items.map((c) => c.id),
    ['c-gps-off', 'c-lost']
  );

  assert.equal(sections[2].key, 'inactive');
  assert.equal(sections[2].defaultOpen, false);
  assert.deepEqual(
    sections[2].items.map((c) => c.id),
    ['c-off', 'c-offline']
  );
});

test('clusterMapMarkers merges nearby points within radiusPx at zoom 13 and keeps distant points separate', () => {
  const scale = 10000;
  const project = (lat: number, lng: number) => ({ x: lng * scale, y: lat * scale });

  const points = [
    { id: 'b', lat: 30.0170, lng: 31.7450, item: 'B' },
    { id: 'a', lat: 30.0185, lng: 31.7460, item: 'A' },
    { id: 'c', lat: 30.0500, lng: 31.7800, item: 'C' },
  ];

  const clusters = clusterMapMarkers(points, project, {
    radiusPx: 44,
    maxClusterZoom: 16,
    zoom: 13,
  });

  assert.equal(clusters.length, 2);
  const merged = clusters.find((c) => c.items.length === 2);
  assert.ok(merged);
  assert.equal(merged.id, 'cluster-a,b');
  assert.deepEqual(merged.items, ['B', 'A']);

  const solo = clusters.find((c) => c.items.length === 1);
  assert.ok(solo);
  assert.equal(solo.id, 'c');
  assert.deepEqual(solo.items, ['C']);
});

test('shouldPlotCourierOnMap hides offline/off couriers by default unless toggled, filtered, or selected', () => {
  for (const active of ['in_trip', 'moving', 'stopped', 'gps_off', 'lost']) {
    assert.equal(
      shouldPlotCourierOnMap({ status: active, showOfflineOnMap: false, activeFilter: 'all', isSelected: false }),
      true
    );
  }

  for (const inactive of ['offline', 'off']) {
    assert.equal(
      shouldPlotCourierOnMap({ status: inactive, showOfflineOnMap: false, activeFilter: 'all', isSelected: false }),
      false
    );
    assert.equal(
      shouldPlotCourierOnMap({ status: inactive, showOfflineOnMap: true, activeFilter: 'all', isSelected: false }),
      true
    );
    assert.equal(
      shouldPlotCourierOnMap({ status: inactive, showOfflineOnMap: false, activeFilter: 'all', isSelected: true }),
      true
    );
    assert.equal(
      shouldPlotCourierOnMap({ status: inactive, showOfflineOnMap: false, activeFilter: inactive, isSelected: false }),
      true
    );
  }
});

test('clusterMapMarkers splits all points at zoom >= 16 and spreads coincident coordinates', () => {
  const project = (lat: number, lng: number) => ({ x: lng * 100000, y: lat * 100000 });

  const points = [
    { id: 'p1', lat: 30.01732, lng: 31.74569, item: '1' },
    { id: 'p2', lat: 30.01732, lng: 31.74569, item: '2' },
    { id: 'p3', lat: 30.01733, lng: 31.74570, item: '3' },
  ];

  const spread = clusterMapMarkers(points, project, {
    radiusPx: 44,
    maxClusterZoom: 16,
    zoom: 16,
  });

  assert.equal(spread.length, 3);
  assert.ok(spread.every((c) => c.items.length === 1));

  for (let i = 0; i < spread.length; i += 1) {
    for (let j = i + 1; j < spread.length; j += 1) {
      const sameLat = Math.abs(spread[i].lat - spread[j].lat) < 1e-6;
      const sameLng = Math.abs(spread[i].lng - spread[j].lng) < 1e-6;
      assert.equal(sameLat && sameLng, false, `points ${i} and ${j} must not overlap`);
    }
  }
});

test('orders waiting for a courier put the stuck ones first, then the longest wait', () => {
  const order = (id: string, minute: number, extra = {}) => ({
    id, orderStatus: 'ready', createdAt: '2027-01-01T09:00:00Z', readyAt: `2027-01-01T10:0${minute}:00Z`, ...extra,
  });
  const search = (orderId: string, status: 'searching' | 'exhausted') =>
    ({ orderId, status, round: 1, startedAt: '2027-01-01T10:00:00Z', asked: 3 });
  const waiting = ordersWaitingForCourier(
    [order('new', 5), order('old', 1), order('stuck', 7), order('taken', 0, { courierId: 'c' }), order('cooking', 0, { orderStatus: 'preparing' })],
    [search('new', 'searching'), search('stuck', 'exhausted')]
  );
  assert.deepEqual(waiting.map((entry) => entry.order.id), ['stuck', 'old', 'new']);
  assert.equal(waiting[1].search, null);
});

test('status groups and distances', () => {
  assert.deepEqual(
    (['in_trip', 'moving', 'stopped', 'gps_off', 'lost', 'off', 'offline'] as const).map(courierStatusGroup),
    ['in_trip', 'available', 'available', 'attention', 'attention', 'off', 'off']
  );
  const meters = metersBetween({ latitude: 30, longitude: 31 }, { latitude: 30.01, longitude: 31 });
  assert.ok(Math.abs(meters - 1112) < 2);
});
