import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteZoneDelivery, storeDeliveryEstimate } from './deliveryPricing.ts';
import { readServiceZonesConfig, type ServiceZonesConfig } from './serviceZones.ts';

const customer = { latitude: 30.1235, longitude: 31.732 };
const metersNorth = (meters: number) => ({ latitude: customer.latitude + meters / 111195, longitude: customer.longitude });

const config: ServiceZonesConfig = {
  strictMode: true,
  outsideMessage: 'خارج النطاق',
  zones: [
    {
      id: 'zahra-1', name: 'زهرة العاصمة - المرحلة الأولى', city: 'زهرة العاصمة', type: 'circle',
      center: [customer.latitude, customer.longitude], radiusMeters: 2200, active: true,
      deliveryFee: { min: 15, max: 20 },
    },
    {
      id: 'unpriced', name: 'منطقة بلا تسعير', city: 'بدر', type: 'circle',
      center: [30.2, 31.8], radiusMeters: 2000, active: true,
    },
  ],
};

test('DeliveryPricing: a store next door pays the zone minimum', () => {
  const quote = quoteZoneDelivery(config, [metersNorth(80)], customer);
  assert.equal(quote?.fee, 15);
  assert.equal(quote?.zoneName, 'زهرة العاصمة - المرحلة الأولى');
  assert.equal(quote?.extraStops, 0);
});

test('DeliveryPricing: a distant store pays the zone maximum, never more', () => {
  const quote = quoteZoneDelivery(config, [{ latitude: 30.1629, longitude: 31.6256 }], customer);
  assert.equal(quote?.fee, 20);
});

test('DeliveryPricing: the fee rises with road distance between the bounds', () => {
  // 4 km straight line, 5.2 km by road: (5200 - 1500) / 8500 of the way from 15 to 20.
  const quote = quoteZoneDelivery(config, [metersNorth(4000)], customer);
  assert.equal(quote?.fee, 18);
  assert.equal(quote?.routeMeters, 5200);
});

test('DeliveryPricing: a store without a saved location pays the middle of the range', () => {
  const quote = quoteZoneDelivery(config, [null], customer);
  assert.equal(quote?.fee, 18);
  assert.equal(quote?.routeMeters, null);
});

test('DeliveryPricing: each extra pickup adds a share of the zone minimum', () => {
  const quote = quoteZoneDelivery(config, [metersNorth(80), metersNorth(150)], customer);
  assert.equal(quote?.baseFee, 15);
  assert.equal(quote?.extraStopFee, 6);
  assert.equal(quote?.fee, 21);
});

test('DeliveryPricing: the admin can change the distance bounds and the stop share', () => {
  const quote = quoteZoneDelivery(
    { ...config, pricing: { nearMeters: 0, farMeters: 1000, extraStopRatio: 1 } },
    [metersNorth(80), metersNorth(2000)],
    customer,
  );
  assert.equal(quote?.baseFee, 20);
  assert.equal(quote?.extraStopFee, 15);
});

test('DeliveryPricing: no quote outside priced zones, so the old fees stay in force', () => {
  assert.equal(quoteZoneDelivery(config, [metersNorth(80)], { latitude: 30.2, longitude: 31.8 }), null);
  assert.equal(quoteZoneDelivery(config, [metersNorth(80)], { latitude: 30.0444, longitude: 31.2357 }), null);
  assert.equal(quoteZoneDelivery(config, [metersNorth(80)], undefined), null);
  assert.equal(quoteZoneDelivery(null, [metersNorth(80)], customer), null);
  assert.equal(quoteZoneDelivery(config, [], customer), null);
});

test('ServiceZones: saved coverage keeps valid prices and rejects broken ones', () => {
  const saved = readServiceZonesConfig({ ...config, pricing: { nearMeters: 1000, farMeters: 9000, extraStopRatio: 0.5 } });
  assert.deepEqual(saved?.zones[0].deliveryFee, { min: 15, max: 20 });
  assert.equal(saved?.zones[1].deliveryFee, undefined);
  assert.deepEqual(saved?.pricing, { nearMeters: 1000, farMeters: 9000, extraStopRatio: 0.5 });

  const reversed = { ...config, zones: [{ ...config.zones[0], deliveryFee: { min: 30, max: 20 } }] };
  assert.equal(readServiceZonesConfig(reversed), null);
  assert.equal(readServiceZonesConfig({ ...config, pricing: { nearMeters: 5000, farMeters: 100, extraStopRatio: 0.4 } }), null);
});

test('DeliveryPricing: store cards show the zone fee, ask for an area, or keep the store fee', () => {
  const near = metersNorth(80);
  assert.deepEqual(
    storeDeliveryEstimate(config, { ...near, deliveryFee: 10 }, customer),
    { kind: 'zone', fee: 15, zoneName: 'زهرة العاصمة - المرحلة الأولى' },
  );
  assert.deepEqual(storeDeliveryEstimate(config, { deliveryFee: 10 }, null), { kind: 'needs-area' });
  assert.deepEqual(storeDeliveryEstimate(config, { deliveryFee: 10 }, { latitude: 30.2, longitude: 31.8 }), { kind: 'store', fee: 10 });
  const unpriced = { ...config, zones: config.zones.map(({ deliveryFee: _fee, ...zone }) => zone) };
  assert.deepEqual(storeDeliveryEstimate(unpriced, { deliveryFee: 0 }, null), { kind: 'store', fee: 0 });
  assert.equal(storeDeliveryEstimate(unpriced, {}, null), null);
});

test('DeliveryPricing: Uber-style pricePerKm inside zone, fixed zone, and outside zone when strictMode is false', () => {
  const govConfig = {
    strictMode: false,
    outsideMessage: 'خارج النطاق',
    pricing: { nearMeters: 1500, farMeters: 10000, extraStopRatio: 0.4, pricePerKm: 6 },
    zones: [
      {
        id: 'gov-district', name: 'الحي الحكومي', city: 'العاصمة الإدارية', type: 'circle' as const,
        center: [customer.latitude, customer.longitude] as [number, number], radiusMeters: 2800, active: true,
        deliveryFee: { min: 25, max: 200 },
      },
      {
        id: 'fixed-zone', name: 'منطقة ثابتة', city: 'بدر', type: 'circle' as const,
        center: [30.25, 31.715] as [number, number], radiusMeters: 1000, active: true,
        deliveryFee: { min: 35, max: 35 },
      },
    ],
  };
  assert.equal(readServiceZonesConfig(govConfig)?.pricing?.pricePerKm, 6);

  // Short trip (<= nearMeters) pays minimum 25
  assert.equal(quoteZoneDelivery(govConfig, [metersNorth(500)], customer)?.fee, 25);
  // 5000 m road (~3846 m straight): 25 + (3.5 * 6) = 46
  const fiveKm = quoteZoneDelivery(govConfig, [metersNorth(5000 / 1.3)], customer);
  assert.equal(fiveKm?.fee, 46);
  // Very long trip inside zone caps at max (200)
  const capped = quoteZoneDelivery(govConfig, [metersNorth(40000)], customer);
  assert.equal(capped?.fee, 200);
  // Fixed zone stays at 35
  const fixedCenter = { latitude: 30.25, longitude: 31.715 };
  assert.equal(quoteZoneDelivery(govConfig, [metersNorth(3000)], fixedCenter)?.fee, 35);
  // Outside all zones when strictMode=false uses nearestZone + pricePerKm
  const outside = quoteZoneDelivery(govConfig, [customer], { latitude: 30.08, longitude: 31.732 });
  assert.ok(outside);
  assert.ok(outside!.fee > 25);
});
