import assert from 'node:assert/strict';
import test from 'node:test';
import type { OperationIdentity } from '../server/operations.ts';
import { portalOrders } from '../server/portalOrders.ts';

const storeId = 'ab000000-0000-4000-8000-000000000001';
const otherStore = 'ab000000-0000-4000-8000-000000000002';
const courierId = 'ab000000-0000-4000-8000-000000000003';
const orderId = 'ab000000-0000-4000-8000-000000000004';
const order = {
  id: orderId, status: 'ready', store_id: storeId, store_ids: [storeId, otherStore],
  courier_id: courierId, customer_id: 'private-customer',
  payment_method: 'instapay', payment_status: 'pending',
  customer_name: 'اسم العميل', customer_phone: '01000000000',
  coordinates: {latitude: 30.01, longitude: 31.7}, total_amount: 100,
  picked_up_store_ids: [],
};
const ticket = {
  order_id: orderId, store_id: storeId, status: 'ready',
  items: [
    { id: 'one', quantity: 1, product: { id: 'p1', storeId, name: 'صنف الفرع', price: 40, internalCost: 1 } },
    { id: 'two', quantity: 1, product: { id: 'p2', storeId: otherStore, name: 'private-product', price: 60 } },
  ],
};

const context = (role: 'restaurant' | 'courier'): OperationIdentity => ({
  actor: {
    uid: role === 'courier' ? courierId : 'merchant', role, auth_time: 0,
    email: 'fixture@example.test', email_verified: true, phone_number: '', name: '',
  },
  role, verified: true, profile: null, staff: role === 'restaurant' ? { storeId } : null,
});

test('Supabase portals scope their reads and limit fields by role and delivery stage', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });
  let orderReads = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, request?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    assert.equal(request?.method || 'GET', 'GET');
    if (url.pathname === '/rest/v1/orders') {
      orderReads++;
      if (orderReads === 1) {
        assert.equal(url.searchParams.get('or'), `(store_id.eq.${storeId},store_ids.cs.{${storeId}})`);
        return Response.json([order]);
      }
      assert.equal(url.searchParams.get('courier_id'), `eq.${courierId}`);
      if (orderReads === 2) {
        assert.equal(url.searchParams.get('status'), 'not.in.(delivered,cancelled)');
        return Response.json([order]);
      }
      assert.equal(url.searchParams.get('status'), 'in.(delivered,cancelled)');
      return Response.json([{...order, status: 'delivered', payment_status: 'paid'}]);
    }
    if (url.pathname === '/rest/v1/order_fulfillments') {
      if (orderReads === 1) assert.equal(url.searchParams.get('store_id'), `eq.${storeId}`);
      return Response.json([ticket]);
    }
    if (url.pathname === '/rest/v1/stores') return Response.json([{id: storeId, name: 'فرع الاختبار'}]);
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  });

  const merchant = await portalOrders({action: 'portal-active', storeId: otherStore}, context('restaurant'));
  const merchantOrder = merchant.items?.[0];
  assert.ok(merchantOrder && 'storeIds' in merchantOrder);
  assert.equal(merchant.items?.length, 1);
  assert.deepEqual(merchantOrder.storeIds, [storeId]);
  assert.equal(merchantOrder.total, 40);
  assert.ok('paymentReady' in merchantOrder && merchantOrder.paymentReady);
  assert.equal(merchantOrder.paymentStatus, 'pending');
  for (const field of ['private-product', 'private-customer', '01000000000', 'internalCost']) {
    assert.equal(JSON.stringify(merchant).includes(field), false, field);
  }

  const active = await portalOrders({action: 'portal-active', courierId: 'other-courier'}, context('courier'));
  const activeOrder = active.items?.[0];
  assert.ok(activeOrder && 'received' in activeOrder && 'amountToCollect' in activeOrder && 'coordinates' in activeOrder);
  assert.equal(activeOrder.orderStatus, 'ready');
  assert.equal(activeOrder.received, false);
  assert.equal(activeOrder.amountToCollect, 0);
  assert.ok('needsTransferConfirmation' in activeOrder && activeOrder.needsTransferConfirmation);
  assert.deepEqual(activeOrder.coordinates, order.coordinates);

  const history = await portalOrders({action: 'portal-history'}, context('courier'));
  const delivered = history.items?.[0];
  assert.ok(delivered);
  assert.equal(delivered.orderStatus, 'delivered');
  assert.equal('phone' in delivered, false);
  assert.equal('items' in delivered, false);
});
