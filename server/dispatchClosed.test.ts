import assert from 'node:assert/strict';
import test from 'node:test';
import { closedOfferMessage, closedOffers, type OfferRow } from './dispatchClosed.ts';
import { tripPay, withTripPay } from './courierAccounts.ts';
import { appClosesOffers, customerNotificationDelivery, withCollapseId } from './customerNotificationDelivery.ts';

const row = (id: string, order: string, courier: string, status = 'pending', taken: string | null = null): OfferRow =>
  ({ id, order_id: order, courier_id: courier, status, orders: { courier_id: taken, status: 'ready' } });

test('a phone goes on ringing only while another order still waits for it', () => {
  const offers = closedOffers([
    row('1', 'o1', 'a', 'taken_by_other', 'w'),
    row('2', 'o1', 'b', 'taken_by_other', 'w'), row('3', 'o2', 'b'),
    // Given to someone by the administration: the request itself stays pending.
    row('4', 'o1', 'c', 'taken_by_other', 'w'), row('5', 'o3', 'c', 'pending', 'w'),
    row('6', 'o2', 'd'),
  ], 'o1');
  assert.deepEqual(offers, [
    { courierId: 'a', requestIds: ['1'], orderIds: ['o1'], stillOffered: false },
    { courierId: 'b', requestIds: ['2'], orderIds: ['o1'], stillOffered: true },
    { courierId: 'c', requestIds: ['4', '5'], orderIds: ['o1', 'o3'], stillOffered: false },
  ]);
});

test('an order given by the administration closes requests that are still pending', () => {
  assert.equal(closedOffers([row('1', 'o1', 'a')], 'o1')[0].stillOffered, false);
});

test('each phone gets a message it can act on, and never a sound', () => {
  const offer = { courierId: 'a', requestIds: ['r1'], orderIds: ['o1'], stillOffered: false };
  const order = { id: 'o1', number: '77' };
  const device = (platform: string) => ({ user_id: 'a', token: 't', platform, muted: false });
  const android: any = closedOfferMessage(device('android'), offer, order, 'taken', true);
  assert.equal(android.notification, undefined, 'the app itself stops the ringing');
  assert.equal(android.android.priority, 'high');
  assert.equal(android.data.title, 'الطلب #77 قبله مندوب آخر');
  assert.deepEqual([android.data.requestIds, android.data.orderIds, android.data.keepRinging], ['r1', 'o1', undefined]);
  assert.equal(closedOfferMessage(device('android'), offer, order, 'taken', false), null, 'an older app is left alone');
  const busy: any = closedOfferMessage(device('android'), { ...offer, stillOffered: true }, order, 'taken', true);
  assert.deepEqual([busy.data.keepRinging, busy.android.priority], ['1', 'normal']);

  const iphone: any = closedOfferMessage(device('ios'), offer, order, 'cancelled', false);
  assert.equal(iphone.notification.title, 'الطلب #77 أُلغي');
  assert.equal(iphone.apns.payload.aps.sound, undefined);
  const first: any = withCollapseId(customerNotificationDelivery('operational', 'courier-tasks'), 'offer-o1');
  assert.equal(iphone.apns.headers['apns-collapse-id'], first.apns.headers['apns-collapse-id'], 'it replaces the offer');
  assert.equal(closedOfferMessage(device('web'), offer, order, 'taken', true), null);
});

test('only an app that understands it is told', () => {
  assert.deepEqual(['1.0.14+47', '1.0.15+48', null].map(appClosesOffers), [false, true, false]);
});

test('the pay shown in the offer is what the account will record', async () => {
  const order = { delivery_fee: 40, tip: 5, store_id: 's1', store_ids: null };
  assert.deepEqual(tripPay(order, 15), { net: 39, fee: 40, commission: 6, tip: 5 });
  assert.equal(tripPay(order, 15, 's1'), null, 'a store settles with its own courier');
  assert.equal(tripPay(order, 15, 's2')?.net, 39, 'but not on another store order');

  const config = { strictMode: false, outsideMessage: '', zones: [], pricing: { nearMeters: 1500, farMeters: 10000, extraStopRatio: 0.4, courierCommissionPercent: 15 } };
  const one = (data: unknown, error: unknown = null) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) });
  const client = (error: unknown, own: number | null = null, ownError: unknown = null): any => ({ from: (table: string) => ({
    nearby_dispatch_requests: { select: () => ({ in: async () => ({ data: [{ id: 'r1', orders: order }], error }) }) },
    delivery_service_coverage: one({ config }),
    courier_commissions: one(own === null ? null : { percent: own }, ownError),
  } as any)[table] });
  const requests = [{ id: 'r1' }, { id: 'r2' }];
  assert.deepEqual(await withTripPay(client(null), requests, 'c1'), [{ id: 'r1', pay: { net: 39, fee: 34, commission: 0, tip: 5 } }, { id: 'r2' }],
    'the general percentage is taken off and never sent');
  assert.equal((await withTripPay(client(null, 10), requests, 'c1'))[0].pay?.net, 41, 'the courier has a percentage of their own');
  assert.equal((await withTripPay(client(null, 0), requests, 'c1'))[0].pay?.net, 45, 'which may be zero');
  assert.deepEqual(await withTripPay(client(null, null, { message: 'down' }), requests, 'c1'), requests, 'a wrong amount is never shown');
  assert.deepEqual(await withTripPay(client({ message: 'down' }), requests, 'c1'), requests, 'the offer is shown without it');
});
