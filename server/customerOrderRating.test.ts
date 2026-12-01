import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { customerOrderRating, saveCustomerOrderRating, CustomerRatingError } from './customerOrderRating.ts';

const orderId = '00000001-0000-4000-8000-000000000001';
const ownerId = '00000002-0000-4000-8000-000000000002';
function backend(patch: { status?: string; notes?: string | null; missing?: boolean; conflict?: boolean; blocked?: boolean; failure?: boolean } = {}) {
  let notes = patch.notes ?? null;
  const writes: Array<Record<string, unknown>> = [];
  let reads = 0;
  const client = createClient('https://rating-test.supabase.test', 'test-publishable', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      assert.equal(url.pathname, '/rest/v1/orders');
      assert.equal(url.searchParams.get('id'), `eq.${orderId}`);
      assert.equal(url.searchParams.get('customer_id'), `eq.${ownerId}`);
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
      if (init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body));
        writes.push(payload);
        assert.deepEqual(Object.keys(payload), ['notes']);
        assert.equal(url.searchParams.get('status'), `eq.${patch.status || 'delivered'}`);
        assert.equal(url.searchParams.get('notes'), notes === null ? 'is.null' : `eq.${notes}`);
        if (patch.failure) return json({ message: 'permission denied', code: '42501' }, 403);
        if (patch.blocked || (patch.conflict && writes.length === 1)) {
          notes = 'تعليمات توصيل أضيفت أثناء الحفظ';
          return json([]);
        }
        notes = payload.notes;
        return json({ id: orderId, notes });
      }
      reads++;
      return json(patch.missing ? [] : [{ id: orderId, status: patch.status || 'delivered', notes }]);
    } },
  });
  return { client, writes, get reads() { return reads; } };
}

test('saves an acknowledged owner rating without losing instructions or changing totals', async () => {
  const db = backend({ notes: 'اتصل عند الوصول [RATING:2]' });
  const result = await saveCustomerOrderRating(db.client, ownerId, orderId, 5);
  assert.deepEqual(result, { orderId, rating: 5 });
  assert.deepEqual(db.writes, [{ notes: 'اتصل عند الوصول [RATING:5]' }]);
});

test('invalid identifiers and ratings do not issue a database query', async () => {
  const db = backend();
  for (const rating of [0, 6, 2.5, NaN, '5', null]) {
    await assert.rejects(saveCustomerOrderRating(db.client, ownerId, orderId, rating), (e: unknown) => e instanceof CustomerRatingError && e.status === 400);
  }
  await assert.rejects(saveCustomerOrderRating(db.client, ownerId, 'bad-id', 5));
  assert.equal(db.reads, 0);
  assert.equal(db.writes.length, 0);
});

test('unowned and undelivered orders cannot be rated', async () => {
  const absent = backend({ missing: true });
  await assert.rejects(saveCustomerOrderRating(absent.client, ownerId, orderId, 4), (e: unknown) => e instanceof CustomerRatingError && e.status === 404);
  assert.equal(absent.writes.length, 0);
  for (const status of ['received', 'preparing', 'with_courier', 'cancelled']) {
    const db = backend({ status });
    await assert.rejects(saveCustomerOrderRating(db.client, ownerId, orderId, 4), (e: unknown) => e instanceof CustomerRatingError && e.status === 409);
    assert.equal(db.writes.length, 0);
  }
});

test('a concurrent notes edit is preserved on a bounded retry', async () => {
  const db = backend({ notes: 'الملاحظات الأصلية', conflict: true });
  assert.equal((await saveCustomerOrderRating(db.client, ownerId, orderId, 4)).rating, 4);
  assert.equal(db.reads, 2);
  assert.deepEqual(db.writes[1], { notes: 'تعليمات توصيل أضيفت أثناء الحفظ [RATING:4]' });
});

test('failed or unconfirmed writes never report a saved rating', async () => {
  for (const options of [{ blocked: true }, { failure: true }]) {
    const db = backend(options);
    await assert.rejects(saveCustomerOrderRating(db.client, ownerId, orderId, 4), CustomerRatingError);
    assert.ok(db.writes.length <= 2);
  }
});

test('only valid persisted rating tags are read', () => {
  assert.equal(customerOrderRating('تعليمات [RATING:4]'), 4);
  for (const value of [undefined, '', '[RATING:9]', '[RATING:0]', '[RATING:3.5]']) assert.equal(customerOrderRating(value), null);
});
