import assert from 'node:assert/strict';
import test from 'node:test';
import { courierAccountView, requireCourierAccount } from './courierAccount.ts';
import type { OperationIdentity } from './operations.ts';

const identity = (role: string, auth_method = 'password', verified = true): OperationIdentity => ({
  actor: { uid: 'c1', email: 'c@x.test', email_verified: verified, phone_number: '', auth_time: 1, auth_method, name: '', role },
  role, staff: { role, courierStatus: 'pending' }, profile: { courier_status: 'pending' }, verified,
} as OperationIdentity);

test('the courier sees every recorded field and an empty text for each missing one', () => {
  const view = courierAccountView({ nationalId: '29501011234567', drugTestStatus: 'passed', licenseExpiryDate: null, off_duty: true, wallet_balance: 5 }, 'كافيه');
  assert.equal(view.nationalId, '29501011234567');
  assert.equal(view.drugTestStatus, 'passed');
  assert.equal(view.licenseExpiryDate, '');
  assert.equal(view.criminalRecordStatus, '');
  assert.equal(view.offDuty, true);
  assert.equal(view.storeName, 'كافيه');
  assert.equal('wallet_balance' in view, false);
  assert.equal(courierAccountView(null, '').offDuty, false);
});

test('only a courier password sign-in opens the record, also before approval', () => {
  assert.doesNotThrow(() => requireCourierAccount(identity('courier')));
  assert.throws(() => requireCourierAccount(identity('employee')), /المندوب/);
  assert.throws(() => requireCourierAccount(identity('courier', 'oauth')), /كلمة السر/);
  assert.throws(() => requireCourierAccount(identity('courier', 'password', false)));
});
