import assert from 'node:assert/strict';
import test from 'node:test';
import { groupOffers, offerMessage, pushStatuses } from './dispatchNotices.ts';
import { runDispatchSweep } from './dispatchSweep.ts';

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
  assert.match(many.body, /ومحلات تانية/);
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
  assert.deepEqual(log, ['offer 1', 'sleep 20000', 'offer 0', 'alert']);
});
