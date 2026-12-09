import test from 'node:test';
import assert from 'node:assert/strict';
import { getAccurateCurrentPosition, describeGeolocationError } from './browserGeolocation';

test('getAccurateCurrentPosition refines coarse initial fix to sharp fix and calls clearWatch', async () => {
  let clearedId: number | null = null;
  let capturedOptions: PositionOptions | undefined;

  const mockGeo = {
    watchPosition(
      success: PositionCallback,
      _error?: PositionErrorCallback | null,
      options?: PositionOptions
    ): number {
      capturedOptions = options;
      queueMicrotask(() => {
        success({
          coords: {
            latitude: 30.01,
            longitude: 31.71,
            accuracy: 3200,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
        setTimeout(() => {
          success({
            coords: {
              latitude: 30.025,
              longitude: 31.725,
              accuracy: 28,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          });
        }, 10);
      });
      return 42;
    },
    clearWatch(id: number) {
      clearedId = id;
    },
  };

  const fix = await getAccurateCurrentPosition({
    geo: mockGeo,
    refineWindowMs: 500,
    timeoutMs: 2000,
  });

  assert.equal(fix.latitude, 30.025);
  assert.equal(fix.longitude, 31.725);
  assert.equal(fix.accuracy, 28);
  assert.equal(fix.isApproximate, false);
  assert.equal(fix.isVeryApproximate, false);
  assert.equal(fix.accuracyLabel, '±28 م');
  assert.equal(clearedId, 42);
  assert.equal(capturedOptions?.enableHighAccuracy, true);
  assert.equal(capturedOptions?.maximumAge, 0);
});

test('getAccurateCurrentPosition resolves single coarse reading after refineWindowMs with approximate flags', async () => {
  let clearedId: number | null = null;

  const mockGeo = {
    watchPosition(success: PositionCallback): number {
      queueMicrotask(() => {
        success({
          coords: {
            latitude: 30.02,
            longitude: 31.72,
            accuracy: 1800,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      });
      return 7;
    },
    clearWatch(id: number) {
      clearedId = id;
    },
  };

  const fix = await getAccurateCurrentPosition({
    geo: mockGeo,
    refineWindowMs: 50,
    timeoutMs: 2000,
  });

  assert.equal(fix.latitude, 30.02);
  assert.equal(fix.longitude, 31.72);
  assert.equal(fix.accuracy, 1800);
  assert.equal(fix.isApproximate, true);
  assert.equal(fix.isVeryApproximate, true);
  assert.equal(fix.accuracyLabel, '±1.8 كم');
  assert.equal(clearedId, 7);
});

test('getAccurateCurrentPosition rejects immediately on PERMISSION_DENIED', async () => {
  let clearedId: number | null = null;

  const mockGeo = {
    watchPosition(_success: PositionCallback, error?: PositionErrorCallback | null): number {
      queueMicrotask(() => {
        error?.({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      });
      return 99;
    },
    clearWatch(id: number) {
      clearedId = id;
    },
  };

  await assert.rejects(
    () =>
      getAccurateCurrentPosition({
        geo: mockGeo,
        refineWindowMs: 500,
        timeoutMs: 2000,
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message, describeGeolocationError({ code: 1 }));
      return true;
    }
  );
  assert.equal(clearedId, 99);
});
