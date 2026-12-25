import assert from 'node:assert/strict';
import test from 'node:test';
import { describePushFailures, pushFailureRecord } from './pushFailures.ts';

test('a failed iPhone is named with the reason to fix', () => {
  const text = describePushFailures([{ platform: 'ios', code: 'messaging/third-party-auth-error' }]);
  assert.match(text, /^آيفون: .*APNs.*\(third-party-auth-error\)$/);
});

test('equal failures are counted once and unknown codes are kept', () => {
  assert.match(describePushFailures([
    { platform: 'android', code: 'messaging/new-code' }, { platform: 'android', code: 'messaging/new-code' },
  ]), /^أندرويد: سبب غير معروف \(new-code\) × 2$/);
  assert.equal(describePushFailures([]), '');
});

test('the campaign record keeps Firebase words but never a device token', () => {
  const token = `${'a'.repeat(22)}:${'B'.repeat(119)}`;
  const record = pushFailureRecord([{ platform: 'ios', code: 'messaging/invalid-argument', detail: `Bad token ${token}` }]);
  assert.equal(record, 'ios invalid-argument: Bad token [token]');
  assert.equal(pushFailureRecord([]), null);
});
