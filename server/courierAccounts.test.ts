import test from 'node:test';
import assert from 'node:assert/strict';
import { overCashLimit, readCommissionPercent, settlementAmount } from './courierAccounts.ts';
import { readDeliveryPricingSettings } from '../src/utils/serviceZones.ts';

const balance = (cashHeld: number) => ({ courierId: 'c', balance: -cashHeld, trips: 3, cashHeld, lastSettlementAt: null });

test('a courier over the cash limit stops getting requests; no limit means none stop', () => {
  assert.equal(overCashLimit(balance(1600), { commissionPercent: 15, cashLimit: 1500 }), true);
  assert.equal(overCashLimit(balance(1500), { commissionPercent: 15, cashLimit: 1500 }), false);
  assert.equal(overCashLimit(balance(9000), { commissionPercent: 15, cashLimit: 0 }), false);
  assert.equal(overCashLimit(undefined, { commissionPercent: 15, cashLimit: 1500 }), false);
});

test('cash paid in by the courier raises the balance; a payout to the courier lowers it', () => {
  assert.deepEqual(settlementAmount({ amount: '103.75', direction: 'from-courier', method: 'vodafone_cash', note: ' ref 12 ' }),
    { amount: 103.75, method: 'vodafone_cash', note: 'ref 12' });
  assert.equal(settlementAmount({ amount: 21.25, direction: 'to-courier', method: 'instapay' }).amount, -21.25);
  assert.throws(() => settlementAmount({ amount: 0, direction: 'from-courier', method: 'cash' }));
  assert.throws(() => settlementAmount({ amount: 10, direction: 'sideways', method: 'cash' }));
  assert.throws(() => settlementAmount({ amount: 10, direction: 'to-courier', method: 'gold' }));
});

test('a courier percentage is between 0 and 50, and empty means the general one', () => {
  assert.equal(readCommissionPercent(12.5), 12.5);
  assert.equal(readCommissionPercent(0), 0);
  assert.equal(readCommissionPercent(null), null);
  for (const bad of [-1, 51, NaN, '10', '', undefined]) assert.throws(() => readCommissionPercent(bad));
});

test('the commission and cash limit are kept with the delivery settings, and bad values refused', () => {
  const base = { nearMeters: 1500, farMeters: 10000, extraStopRatio: 0.4 };
  assert.deepEqual(readDeliveryPricingSettings({ ...base, courierCommissionPercent: 15, courierCashLimit: 1500 }),
    { ...base, courierCommissionPercent: 15, courierCashLimit: 1500 });
  assert.deepEqual(readDeliveryPricingSettings(base), base);
  assert.equal(readDeliveryPricingSettings({ ...base, courierCommissionPercent: 80 }), undefined);
  assert.equal(readDeliveryPricingSettings({ ...base, courierCashLimit: -1 }), undefined);
});
