import test from 'node:test';
import assert from 'node:assert/strict';
import { courierApprovalError } from './accounts.ts';

const today = '2026-12-10';

test('active snake_case Supabase courier profile passes approval without courier_verification row', () => {
  const result = courierApprovalError(
    { courierStatus: 'active' },
    {
      full_name: 'محمد أحمد',
      email: 'courier@example.com',
      phone: '01012345678',
      courier_status: 'active',
      vehicle_type: 'motorcycle',
    },
    today
  );
  assert.equal(result, null);
});

test('active snake_case courier with auto or null vehicle_type passes approval', () => {
  for (const vehicleType of ['auto', null, '']) {
    const result = courierApprovalError(
      { courierStatus: 'active' },
      {
        full_name: 'محمد أحمد',
        email: 'courier@example.com',
        phone: '01012345678',
        courier_status: 'active',
        vehicle_type: vehicleType,
      },
      today
    );
    assert.equal(result, null);
  }
});

test('pending or suspended snake_case courier profile returns approval error', () => {
  for (const status of ['pending', 'suspended']) {
    const result = courierApprovalError(
      { courierStatus: status },
      {
        full_name: 'محمد أحمد',
        email: 'courier@example.com',
        phone: '01012345678',
        courier_status: status,
        vehicle_type: 'motorcycle',
      },
      today
    );
    assert.ok(result && result.includes('قيد الفحص أو موقوف'));
  }
});

test('courier with failed drug test or criminal record returns approval error', () => {
  const failedDrug = courierApprovalError(
    { courierStatus: 'active' },
    {
      full_name: 'محمد أحمد',
      email: 'courier@example.com',
      phone: '01012345678',
      courier_status: 'active',
      vehicle_type: 'motorcycle',
      drug_test_status: 'failed',
    },
    today
  );
  assert.ok(failedDrug);

  const failedCriminal = courierApprovalError(
    { courierStatus: 'active' },
    {
      full_name: 'محمد أحمد',
      email: 'courier@example.com',
      phone: '01012345678',
      courier_status: 'active',
      vehicle_type: 'motorcycle',
      criminal_record_status: 'failed',
    },
    today
  );
  assert.ok(failedCriminal);
});

test('active legacy courier with empty phone, blank test status, and legacy plate passes approval', () => {
  const result = courierApprovalError(
    { courierStatus: 'active' },
    {
      full_name: 'محمد أحمد',
      email: 'courier@example.com',
      phone: '',
      courier_status: 'active',
      vehicle_type: 'motorcycle',
      vehicle_plate: 'بدون',
      drug_test_status: '',
      criminal_record_status: '',
    },
    today
  );
  assert.equal(result, null);
});

test('active courier with expired license returns approval error', () => {
  const result = courierApprovalError(
    { courierStatus: 'active' },
    {
      full_name: 'محمد أحمد',
      email: 'courier@example.com',
      phone: '01012345678',
      courier_status: 'active',
      vehicle_type: 'motorcycle',
      license_expiry_date: '2026-10-01',
    },
    today
  );
  assert.ok(result && result.includes('رخصة القيادة'));
});
