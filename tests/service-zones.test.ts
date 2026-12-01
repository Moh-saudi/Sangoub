import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SERVICE_ZONES_CONFIG,
  findMatchingServiceZone,
  computeZonesBoundingBox,
  isPointInPolygon,
  parseServiceZonesConfig,
} from '../src/utils/serviceZones.ts';

test('ServiceZones: Allows Government District, R1-R8, Badr, Capital Gardens, and Zahret El Assema', () => {
  const validPoints: Array<[string, number, number]> = [
    ['الحي الحكومي', 30.0175, 31.7375],
    ['الحي السكني R2', 30.0365, 31.7010],
    ['الحي السكني R3', 30.0250, 31.7160],
    ['الحي السكني R7', 29.9920, 31.7450],
    ['مدينة بدر', 30.1360, 31.7150],
    ['حدائق العاصمة', 30.1180, 31.7750],
    ['زهرة العاصمة', 30.1235, 31.7320],
  ];

  for (const [label, lat, lng] of validPoints) {
    const result = findMatchingServiceZone(lat, lng, DEFAULT_SERVICE_ZONES_CONFIG);
    assert.equal(result.allowed, true, `Expected ${label} to be allowed`);
    assert.ok(result.matchedZone, `Expected ${label} to match a zone`);
  }
});

test('ServiceZones: Blocks points outside active service areas when strictMode is enabled', () => {
  const outsidePoints: Array<[string, number, number]> = [
    ['وسط البلد - القاهرة', 30.0444, 31.2357],
    ['الإسكندرية', 31.2001, 29.9187],
    ['المعادي', 29.9602, 31.2569],
  ];

  for (const [label, lat, lng] of outsidePoints) {
    const result = findMatchingServiceZone(lat, lng, DEFAULT_SERVICE_ZONES_CONFIG);
    assert.equal(result.allowed, false, `Expected ${label} to be blocked`);
    assert.equal(result.matchedZone, null);
    assert.ok(result.nearestZone, 'Should still identify nearest active zone');
  }
});

test('ServiceZones: Allows outside points when strictMode is disabled by Admin', () => {
  const relaxed = { ...DEFAULT_SERVICE_ZONES_CONFIG, strictMode: false };
  const result = findMatchingServiceZone(30.0444, 31.2357, relaxed);
  assert.equal(result.allowed, true);
  assert.equal(result.matchedZone, null);
});

test('ServiceZones: Supports custom polygon zones accurately', () => {
  const square: [number, number][] = [
    [30.00, 31.70],
    [30.00, 31.72],
    [30.02, 31.72],
    [30.02, 31.70],
  ];
  assert.equal(isPointInPolygon(30.01, 31.71, square), true);
  assert.equal(isPointInPolygon(30.03, 31.71, square), false);
});

test('ServiceZones: Bounding box wraps all active zones with padding', () => {
  const [[south, west], [north, east]] = computeZonesBoundingBox(DEFAULT_SERVICE_ZONES_CONFIG.zones);
  assert.ok(south < 29.9780 && north > 30.1360);
  assert.ok(west < 31.6820 && east > 31.7750);
});

test('ServiceZones: parseServiceZonesConfig falls back safely on empty/invalid content', () => {
  const fallback = parseServiceZonesConfig(null);
  assert.equal(fallback.strictMode, true);
  assert.equal(fallback.zones.length, DEFAULT_SERVICE_ZONES_CONFIG.zones.length);
});
