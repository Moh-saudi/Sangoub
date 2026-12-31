import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { canSendCustomerPush, customerNotificationDelivery, recipientNotificationData, ringingMessage, ringsUntilAnswered, appRingsUntilAnswered } from './customerNotificationDelivery.ts';

test('iOS gets service pushes and announcements while offers remain in the inbox', () => {
  assert.equal(canSendCustomerPush('promo', 'ios'), false);
  assert.equal(canSendCustomerPush('general', 'ios'), true);
  for (const type of ['general', 'promo']) {
    assert.equal(canSendCustomerPush(type, 'android'), true);
    assert.equal(canSendCustomerPush(type, 'web'), true);
  }
  assert.equal(canSendCustomerPush('operational', 'ios'), true);
  assert.equal(canSendCustomerPush('alert', 'ios'), true);
});

test('native payload selects the installed order/promotion channel and bundled chime', () => {
  for (const type of ['operational', 'alert', 'promo', 'general']) {
    const payload = customerNotificationDelivery(type);
    const promotional = type === 'promo' || type === 'general';
    assert.equal(payload.android.priority, promotional ? 'normal' : 'high');
    assert.equal(payload.android.notification?.channelId, promotional ? 'sangoub_offers_v1' : 'sangoub_orders_v1');
    assert.equal(payload.android.notification?.visibility, 'private');
    assert.equal(payload.android.notification?.sound, 'sangoub_chime');
    assert.equal(payload.apns.headers?.['apns-priority'], promotional ? '5' : '10');
    assert.equal(payload.apns.headers?.['apns-push-type'], 'alert');
    assert.equal(payload.apns.payload?.aps.sound, 'sangoub_chime.wav');
  }
});

test('courier work rings on the courier channel with its own call', () => {
  const payload = customerNotificationDelivery('operational', 'courier-tasks');
  assert.equal(payload.android.priority, 'high');
  assert.equal(payload.android.notification?.channelId, 'sangoub_courier_v1');
  assert.equal(payload.android.notification?.sound, 'sangoub_courier_call');
  assert.equal(payload.apns.headers?.['apns-priority'], '10');
  assert.equal(payload.apns.headers?.['apns-push-type'], 'alert');
  assert.equal(payload.apns.payload?.aps.sound, 'sangoub_courier_call.wav');
  assert.equal(customerNotificationDelivery('promo', 'courier-tasks').android.notification?.channelId, 'sangoub_offers_v1');
  assert.equal(customerNotificationDelivery('operational', 'orders').android.notification?.channelId, 'sangoub_orders_v1');
  const android = readFileSync(new URL('../mobile_app/android/app/src/main/res/raw/sangoub_courier_call.wav', import.meta.url));
  const foreground = readFileSync(new URL('../mobile_app/assets/sounds/sangoub_courier_call.wav', import.meta.url));
  const ios = readFileSync(new URL('../mobile_app/ios/Runner/sangoub_courier_call.wav', import.meta.url));
  assert.deepEqual(android, foreground);
  assert.deepEqual(android, ios);
  assert.equal(android.toString('ascii', 0, 4), 'RIFF');
  assert.match(readFileSync(new URL('../mobile_app/ios/Runner.xcodeproj/project.pbxproj', import.meta.url), 'utf8'), /sangoub_courier_call.wav in Resources/);
});

test('a muted phone still gets the notification, without a sound', () => {
  for (const screen of ['courier-tasks', 'orders']) {
    const payload = customerNotificationDelivery('operational', screen, true);
    assert.equal(payload.android.priority, 'high');
    assert.equal(payload.android.notification?.channelId, 'sangoub_silent_v1');
    assert.equal(payload.android.notification?.sound, undefined);
    assert.equal(payload.apns.payload?.aps.sound, undefined);
  }
});

test('recipient identity is set by the device owner and does not mutate the campaign data', () => {
  const shared = { screen: 'orders', targetId: 'order-1', userId: 'untrusted-overwrite' };
  assert.equal(recipientNotificationData(shared, 'account-a').userId, 'account-a');
  assert.equal(recipientNotificationData(shared, 'account-b').userId, 'account-b');
  assert.equal(shared.userId, 'untrusted-overwrite');
});

test('Android and iOS contain the identical short PCM chime and its Xcode resource entry', () => {
  const android = readFileSync(new URL('../mobile_app/android/app/src/main/res/raw/sangoub_chime.wav', import.meta.url));
  const ios = readFileSync(new URL('../mobile_app/ios/Runner/sangoub_chime.wav', import.meta.url));
  const foreground = readFileSync(new URL('../mobile_app/assets/sounds/sangoub_chime.wav', import.meta.url));
  assert.deepEqual(android, ios);
  assert.deepEqual(android, foreground);
  assert.equal(android.toString('ascii', 0, 4), 'RIFF');
  assert.equal(android.readUInt16LE(20), 1);
  assert.equal(android.readUInt32LE(24), 44100);
  assert.equal(android.readUInt16LE(34), 16);
  const seconds = android.readUInt32LE(40) / android.readUInt32LE(28);
  assert.ok(Math.abs(seconds - 1.2) < 0.001);
  assert.match(readFileSync(new URL('../mobile_app/ios/Runner.xcodeproj/project.pbxproj', import.meta.url), 'utf8'), /sangoub_chime.wav in Resources/);
});

test('an urgent courier request rings an unmuted Android phone until answered', () => {
  const base = { ring: true, targetScreen: 'courier-tasks', platform: 'android', muted: false };
  assert.equal(ringsUntilAnswered(base), true);
  assert.equal(ringsUntilAnswered({ ...base, muted: true }), false);
  assert.equal(ringsUntilAnswered({ ...base, platform: 'ios' }), false);
  assert.equal(ringsUntilAnswered({ ...base, platform: 'web' }), false);
  assert.equal(ringsUntilAnswered({ ...base, ring: false }), false);
  assert.equal(ringsUntilAnswered({ ...base, targetScreen: 'orders' }), false);

  const message = ringingMessage('طلب قريب', 'افتح التطبيق', { orderId: 'o1', userId: 'u1' });
  assert.deepEqual(message.data, { orderId: 'o1', userId: 'u1', ring: '1', ringSeconds: '60', title: 'طلب قريب', body: 'افتح التطبيق' });
  assert.equal(message.android.priority, 'high');
  assert.equal('notification' in message.android, false);
});

test('only app builds that can show the ring get it', () => {
  assert.equal(appRingsUntilAnswered('1.0.14+47'), true);
  assert.equal(appRingsUntilAnswered('1.0.14+46'), false);
  assert.equal(appRingsUntilAnswered('1.0.15+50'), true);
  assert.equal(appRingsUntilAnswered('1.0.13+43'), false);
  assert.equal(appRingsUntilAnswered('1.0.13+32'), false);
  assert.equal(appRingsUntilAnswered(null), false);
  assert.equal(appRingsUntilAnswered('1.0.14'), false);
});
