import assert from 'node:assert/strict';
import test from 'node:test';
import { formatVoltRouteMetrics } from './voltDelivery.ts';

test('formatVoltRouteMetrics formats short meter and kilometer distances cleanly', () => {
  const shortTrip = formatVoltRouteMetrics({
    distanceMeters: 650,
    durationSeconds: 180,
    polyline: [
      [30.01, 31.73],
      [30.015, 31.735],
    ],
    isFallback: false,
    calculatedAt: 1,
  });

  assert.equal(shortTrip.distanceMeters, 650);
  assert.equal(shortTrip.distanceLabel, '650 م');
  assert.equal(shortTrip.durationMinutes, 3);
  assert.equal(shortTrip.durationLabel, '3 دقائق');
  assert.equal(shortTrip.isFallback, false);

  const longerTrip = formatVoltRouteMetrics({
    distanceMeters: 4340,
    durationSeconds: 720,
    polyline: [
      [30.01, 31.73],
      [30.04, 31.75],
    ],
    isFallback: true,
    calculatedAt: 2,
  });

  assert.equal(longerTrip.distanceLabel, '4.3 كم');
  assert.equal(longerTrip.durationMinutes, 12);
  assert.equal(longerTrip.durationLabel, '12 دقيقة');
  assert.equal(longerTrip.isFallback, true);
});
