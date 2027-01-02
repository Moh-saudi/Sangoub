import assert from 'node:assert/strict';
import test from 'node:test';
import { groupOffers, offerMessage, pushStatuses, splitByKind } from './dispatchNotices.ts';
import { runDispatchSweep } from './dispatchSweep.ts';
import { phonesByLastUse } from './customerNotificationDelivery.ts';
import { missedMessage, timeToTellMissed } from './courierMissed.ts';

test('each courier gets one message however many orders are waiting', () => {
  const offers = ['o1', 'o2', 'o3'].flatMap(orderId => ['a', 'b', 'c'].map(courierId => ({ orderId, courierId })));
  const groups = groupOffers([...offers, { orderId: 'o4', courierId: 'd' }], new Set(['a', 'b']));
  assert.deepEqual(groups, [
    { courierIds: ['a', 'b'], orderIds: ['o1', 'o2', 'o3'], ring: true },
    { courierIds: ['c'], orderIds: ['o1', 'o2', 'o3'], ring: false },
    { courierIds: ['d'], orderIds: ['o4'], ring: false },
  ]);
});

test('the message names the order, or counts them', () => {
  assert.match(offerMessage([{ number: '77', storeName: 'كشري' }]).title, /#77/);
  const many = offerMessage(['أ', 'ب', 'ج', 'د'].map((storeName, index) => ({ number: String(index), storeName })));
  assert.match(many.title, /4$/);
  assert.match(many.body, /ومتاجر أخرى/);
});

test('push status tells a missing phone from a failed message', () => {
  assert.deepEqual([...pushStatuses(['a', 'b', 'c'], { deviceUserIds: ['a', 'b'], reachedUserIds: ['a'] })],
    [['sent', ['a']], ['failed', ['b']], ['no_device', ['c']]]);
  assert.deepEqual([...pushStatuses(['a'], null)], [['failed', ['a']]]);
});

test('a run follows the searches due within its minute, then leaves the rest', async () => {
  const replies = [
    { pushes: [{ orderId: 'o', courierId: 'a' }], alerts: [], nextInMs: 20_000 },
    { pushes: [], alerts: [{ orderId: 'o', storeId: 's', final: false }], nextInMs: 50_000 },
    ...Array.from({ length: 4 }, () => ({ pushes: [], alerts: [], nextInMs: null })),
  ];
  let clock = 0;
  const log: string[] = [];
  const client: any = { rpc: async () => ({ data: replies.shift(), error: null }) };
  await runDispatchSweep(client, {
    now: () => clock,
    sleep: async ms => { clock += ms; log.push(`sleep ${ms}`); },
    offer: async offers => { log.push(`offer ${offers.length}`); },
    alert: async () => { log.push('alert'); throw new Error('push down'); },
  });
  // Looks again every ten seconds, so a search started meanwhile is not late.
  assert.deepEqual(log, ['offer 1', 'sleep 10000', 'offer 0', 'alert', 'sleep 10000', 'offer 0', 'sleep 10000', 'offer 0', 'sleep 10000', 'offer 0', 'sleep 10000', 'offer 0']);
});

test('a courier with a new order among the waiting ones gets one message', () => {
  const { fresh, again, soft } = splitByKind([
    { orderId: '1', courierId: 'a', kind: 'new' }, { orderId: '2', courierId: 'a', kind: 'soft' },
    { orderId: '2', courierId: 'b', kind: 'soft' }, { orderId: '3', courierId: 'c', kind: 'again' },
    { orderId: '2', courierId: 'c', kind: 'soft' }, { orderId: '4', courierId: 'd' },
  ]);
  assert.deepEqual([fresh, again, soft].map(list => list.map(offer => offer.courierId + offer.orderId)), [['a1', 'a2'], ['c3', 'c2', 'd4'], ['b2']]);
});

test('the phone last opened is called first, and a browser last', () => {
  const phone = (id: string, platform: string, last_seen_at: string | null, user_id = 'u') => ({ id, platform, last_seen_at, user_id });
  const order = phonesByLastUse([
    phone('web', 'web', '2027-01-02T10:00:00Z'), phone('old', 'ios', '2027-01-01T10:00:00Z'),
    phone('new', 'android', '2027-01-02T09:00:00Z'), phone('never', 'ios', null), phone('other', 'web', null, 'v'),
  ]);
  assert.deepEqual(order.map(phones => phones.map(item => item.id)), [['new', 'old', 'never', 'web'], ['other']]);
});

test('the missed orders message names a number and a share, once in the afternoon of Cairo', () => {
  assert.match(missedMessage(3, 51.2).body, /^وصلت 3 طلبات وأنت غير متصل، بأرباح توصيل 51 ج.م\./);
  assert.match(missedMessage(1, 0).body, /^وصل طلب واحد وأنت غير متصل\. /);
  assert.equal(timeToTellMissed(new Date('2027-01-02T15:15:00Z')), true);
  assert.equal(timeToTellMissed(new Date('2027-01-02T15:16:00Z')), false);
  assert.equal(timeToTellMissed(new Date('2027-07-02T14:15:00Z')), true, 'summer time');
  assert.equal(timeToTellMissed(new Date('2027-07-02T15:15:00Z')), false);
});
