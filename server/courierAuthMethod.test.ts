import assert from 'node:assert/strict';
import test from 'node:test';
import { requireOperationalAccess, type OperationIdentity } from './operations.ts';

const courier = (auth_method: string): OperationIdentity => ({
  actor: { uid: 'c1', email: 'c@x.test', email_verified: true, phone_number: '', auth_time: 1, auth_method, name: '', role: 'courier' },
  role: 'courier', staff: { role: 'courier', courierStatus: 'active' }, profile: { courier_status: 'active' }, verified: true,
});

test('a courier signed in with Google or Apple gets no courier access', () => {
  assert.throws(() => requireOperationalAccess(courier('oauth')), /البريد وكلمة السر/);
});

test('a courier signed in with the email and password made by the administration keeps access', () => {
  assert.doesNotThrow(() => requireOperationalAccess(courier('password')));
});
