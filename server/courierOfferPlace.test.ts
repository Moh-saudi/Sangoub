import assert from 'node:assert/strict';
import test from 'node:test';
import { offerPlace, withOfferPlace } from './courierOfferPlace.ts';

const row = {
  id: 'r1',
  stores: { logo: 'old.png', logo_url: 'logo.png', latitude: 30.010618, longitude: 31.739902 },
  orders: { delivery_lat: 30.0196, delivery_lng: 31.739902, coordinates: null },
};
const client = (answer: unknown) => ({ from: () => ({ select: () => ({ in: async () => answer }) }) }) as any;

test('an offer tells the store\'s picture, its place and the length of the trip', () => {
  const place = offerPlace(row, 5000);
  assert.equal(place.storeLogo, 'logo.png');
  assert.equal(place.radiusMeters, 5000);
  assert.ok(Math.abs(place.tripMeters! - 1000) < 10);
  assert.equal(offerPlace({ ...row, orders: { coordinates: { latitude: 30.0196, longitude: 31.739902 } } }, 5000).tripMeters, place.tripMeters);
});

test('missing places are not taken for the middle of the sea', () => {
  const place = offerPlace({ id: 'r1', stores: { latitude: null, longitude: null }, orders: null }, null);
  assert.deepEqual(place, { storeLogo: null, storeLatitude: null, storeLongitude: null, tripMeters: null, radiusMeters: null });
});

test('the customer\'s place is not sent, and a failed read keeps the offer', async () => {
  const [offer] = await withOfferPlace(client({ data: [row], error: null }), [{ id: 'r1', storeName: 'محل' }], 5000);
  assert.equal(offer.storeName, 'محل');
  assert.ok(!JSON.stringify(offer).includes('30.0196'));
  assert.deepEqual(await withOfferPlace(client({ data: null, error: { message: 'x' } }), [{ id: 'r1' }], 5000), [{ id: 'r1' }]);
});
