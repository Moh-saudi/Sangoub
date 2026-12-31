import assert from 'node:assert/strict';
import test from 'node:test';
import { personSearch, readyOrderCouriers, splitAudiences } from './notificationAudience.ts';

test('a courier or store account that also holds the customer role gets no customer messages', () => {
  const { clients, couriers, stores } = splitAudiences(
    [
      { id: 'client', role: 'employee' }, { id: 'courier', role: 'courier' },
      { id: 'merchant', role: 'restaurant' }, { id: 'promoted', role: 'employee' }, { id: 'admin', role: 'admin' },
    ],
    [
      { user_id: 'client', role_id: 'customer' }, { user_id: 'courier', role_id: 'customer' },
      { user_id: 'merchant', role_id: 'customer' }, { user_id: 'admin', role_id: 'customer' },
      { user_id: 'promoted', role_id: 'store_courier' },
    ],
  );
  assert.deepEqual([...clients], ['client']);
  assert.deepEqual([...couriers].sort(), ['courier', 'promoted']);
  assert.deepEqual([...stores], ['merchant']);
});

test('a ready order reaches its own stores couriers and the platform couriers only', () => {
  const couriers = [
    { id: 'same', store_id: 's1' }, { id: 'second-store', store_id: 's2' }, { id: 'other', store_id: 's3' },
    { id: 'platform', store_id: null }, { id: 'other-by-role', store_id: null },
  ];
  const assignments = [
    { user_id: 'other-by-role', role_id: 'store_courier', store_id: 's3' },
    { user_id: 'platform', role_id: 'courier', store_id: null },
    { user_id: 'same', role_id: 'customer', store_id: null },
  ];
  assert.deepEqual(readyOrderCouriers(['s1', 's2'], couriers, assignments).sort(), ['platform', 'same', 'second-store']);
  assert.deepEqual(readyOrderCouriers([], couriers, assignments), ['platform']);
  assert.deepEqual(readyOrderCouriers(['s1'], couriers, assignments, true).sort(), ['other', 'other-by-role', 'platform', 'same', 'second-store']);
});

test('people are found by phone in any form and by name in any spelling', () => {
  for (const phone of ['01012345678', '+20 101 234 5678', '00201012345678', '٠١٠١٢٣٤٥٦٧٨'])
    assert.deepEqual(personSearch(phone), { name: null, phone: '%1012345678%' });
  assert.deepEqual(personSearch('أحمد'), { name: '%_حمد%', phone: null });
  assert.deepEqual(personSearch('a%b_'), { name: '%a\\%b\\_%', phone: null });
  assert.equal(personSearch('م'), null);
  assert.equal(personSearch('01'), null);
  assert.equal(personSearch(undefined), null);
});
