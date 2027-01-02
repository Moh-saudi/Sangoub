import { AdminError } from './adminRequest.ts';
import { advanceStoreTicket } from './storeTicket.ts';
import { recordStaffEvent } from './staffLog.ts';
import { requireOperationalAccess, resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { notifyDispatchOffers } from './dispatchNotices.ts';
import { readPresencePoint, recordCourierPresence } from './courierPresence.ts';
import { assertUnderCashLimit, CASH_LIMIT_MESSAGE, withTripPay } from './courierAccounts.ts';
import { withOfferPlace } from './courierOfferPlace.ts';
import { notifyOfferClosed } from './dispatchClosed.ts';
import { courierHere } from './courierMissed.ts';
import { withCourierPhotos } from './courierPhotos.ts';

const BUSY_COURIER_MESSAGE = 'لدى هذا المندوب نقد مستحق لسنجوب يتجاوز الحد المسموح، ولا تصله طلبات جديدة. اختر مندوبًا آخر.';

export const nearbyDispatchActions = [
  'nearby-dispatch-settings', 'save-nearby-dispatch-settings',
  'nearby-couriers', 'request-nearby-courier', 'broadcast-nearby-order',
  'courier-availability', 'courier-dispatch-inbox', 'respond-to-dispatch',
];

export type DispatchSettings = {
  enabled: boolean;
  radiusMeters: number;
  includeStoreCouriers: boolean;
  broadcastAll: boolean;
};

export async function readDispatchSettings(client: ReturnType<typeof supabaseAdminClient>): Promise<DispatchSettings> {
  const full = await client.from('nearby_dispatch_settings')
    .select('enabled,radius_meters,include_store_couriers,broadcast_all')
    .eq('id', true)
    .maybeSingle();
  if (!full.error && full.data) {
    return {
      enabled: full.data.enabled !== false,
      radiusMeters: Number(full.data.radius_meters) || 5000,
      includeStoreCouriers: full.data.include_store_couriers === true,
      broadcastAll: full.data.broadcast_all === true,
    };
  }
  const legacy = await client.from('nearby_dispatch_settings')
    .select('enabled,radius_meters')
    .eq('id', true)
    .maybeSingle();
  if (legacy.error) throw new AdminError(503, 'تعذر تحميل إعدادات الإسناد.');
  return {
    enabled: legacy.data?.enabled !== false,
    radiusMeters: Number(legacy.data?.radius_meters) || 5000,
    includeStoreCouriers: false,
    broadcastAll: false,
  };
}

export async function broadcastOrderToNearbyCouriers(
  client: ReturnType<typeof supabaseAdminClient>,
  orderId: string,
  storeId: string,
  actorId: string,
) {
  const settings = await readDispatchSettings(client);
  if (!settings.enabled || !settings.broadcastAll) return null;
  const { data, error } = await client.rpc('sangoub_nearby_dispatch', {
    p_action: 'broadcast-nearby-order',
    p_actor_id: actorId,
    p_store_id: storeId,
    p_order_id: orderId,
  });
  if (error || data?.error) return null;
  const requestedIds: string[] = Array.isArray(data?.requestedCourierIds) ? data.requestedCourierIds : [];
  if (requestedIds.length > 0) {
    await notifyDispatchOffers(client, requestedIds.map(courierId => ({ orderId, courierId })))
      .catch(error => console.warn('Broadcast dispatch notification failed:', error));
  }
  return data;
}

const errors: Record<string, [number, string]> = {
  DISPATCH_DISABLED: [409, 'الإسناد للمناديب القريبين متوقف حاليًا.'],
  STORE_LOCATION_MISSING: [409, 'حدّد موقع المتجر في لوحة الإدارة لعرض المناديب القريبين.'],
  ORDER_NOT_READY: [409, 'يجب أن يكون الطلب جاهزًا للتسليم ومتاحًا للإسناد.'],
  ORDER_NOT_FOUND: [404, 'الطلب غير متاح لهذا المتجر.'],
  COURIER_UNAVAILABLE: [409, 'المندوب لم يعد متاحًا أو خرج من نطاق البحث.'],
  REQUEST_PENDING: [409, 'يوجد طلب إسناد بانتظار الرد.'],
  REQUEST_EXPIRED: [409, 'انتهت مهلة طلب الإسناد.'],
  ORDER_TAKEN: [409, 'قبل مندوب آخر هذا الطلب قبلك.'],
  COURIER_BUSY: [409, 'لديك طلب جارٍ. سلّمه أولًا ثم اقبل طلبًا جديدًا.'],
  CASH_LIMIT: [409, CASH_LIMIT_MESSAGE],
  REQUEST_NOT_FOUND: [404, 'طلب الإسناد غير متاح لهذا الحساب.'],
};

function uuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AdminError(400, 'مرجع الإسناد غير صالح.');
  }
  return value;
}

/** Runs work after the answer is sent, where the host allows it. */
export type Defer = (task: Promise<unknown>) => void;

export async function nearbyDispatch(input: any, context: OperationIdentity, defer?: Defer) {
  requireOperationalAccess(context);
  const { role, staff, actor, profile } = context;
  const client = supabaseAdminClient();
  const action = input.action;
  if (action === 'nearby-dispatch-settings' || action === 'save-nearby-dispatch-settings') {
    if (role !== 'admin') throw new AdminError(403, 'إعدادات الإسناد للإدارة فقط.');
    const settings = client.from('nearby_dispatch_settings');
    if (action === 'save-nearby-dispatch-settings') {
      if (!Number.isInteger(input.radiusMeters) || input.radiusMeters < 200 || input.radiusMeters > 5000 || typeof input.enabled !== 'boolean') {
        throw new AdminError(400, 'أدخل نطاقًا بين 200 و5000 متر.');
      }
      const patch: Record<string, unknown> = { radius_meters: input.radiusMeters, enabled: input.enabled };
      if (typeof input.includeStoreCouriers === 'boolean') patch.include_store_couriers = input.includeStoreCouriers;
      if (typeof input.broadcastAll === 'boolean') patch.broadcast_all = input.broadcastAll;
      let { error } = await settings.update(patch).eq('id', true);
      if (error && (error.code === '42703' || String(error.message || '').includes('include_store_couriers') || String(error.message || '').includes('broadcast_all'))) {
        const retry = await settings.update({ radius_meters: input.radiusMeters, enabled: input.enabled }).eq('id', true);
        error = retry.error;
      }
      if (error) throw new AdminError(503, 'تعذر حفظ إعدادات الإسناد.');
    }
    return await readDispatchSettings(client);
  }

  const args: Record<string, unknown> = { p_action: action, p_actor_id: actor.uid };
  if (action === 'nearby-couriers' || action === 'request-nearby-courier' || action === 'broadcast-nearby-order') {
    if (role !== 'restaurant' || !staff?.storeId) throw new AdminError(403, 'هذه العملية متاحة للتاجر المرتبط بالمتجر.');
    args.p_store_id = uuid(staff.storeId);
    args.p_order_id = uuid(input.orderId);
    if (action === 'request-nearby-courier') {
      args.p_courier_id = uuid(input.courierId);
      await assertUnderCashLimit(client, args.p_courier_id as string, BUSY_COURIER_MESSAGE);
    }
    // The merchant board may have marked the order ready without moving the
    // store's ticket; bring the ticket in line before checking readiness.
    const { data: order } = await client.from('orders').select('status,fulfillment_version,courier_id')
      .eq('id', args.p_order_id).eq('store_id', args.p_store_id).maybeSingle();
    if (order?.status === 'ready' && order.fulfillment_version === 2 && !order.courier_id) {
      await advanceStoreTicket(args.p_order_id as string, args.p_store_id as string, actor.uid, 'ready');
    }
  } else {
    if (role !== 'courier') throw new AdminError(403, 'هذه العملية متاحة لحساب المندوب.');
    const storeCourier = Boolean(staff?.storeId || profile?.store_id);
    const dispatchSettings = await readDispatchSettings(client).catch(() => ({
      enabled: false, radiusMeters: 5000, includeStoreCouriers: false, broadcastAll: false,
    }));
    if (storeCourier && !dispatchSettings.includeStoreCouriers && profile?.courier_status === 'active'
        && (action === 'courier-dispatch-inbox' || action === 'respond-to-dispatch')) {
      // A store's own courier answers requests from that store's cashier.
      return storeCourierRequests(client, action, actor.uid, input, profile?.store_id, defer);
    }
    if ((storeCourier && !dispatchSettings.includeStoreCouriers) || profile?.courier_status !== 'active') {
      if (action === 'courier-dispatch-inbox') return { enabled: false, requests: [] };
      throw new AdminError(403, 'الإسناد القريب متاح لمناديب سنجوب المعتمدين غير المرتبطين بمتجر.');
    }
    if (action === 'courier-availability') {
      if (input.available !== true && input.available !== false) throw new AdminError(400, 'حدد حالة التوفر.');
      args.p_available = input.available;
      if (input.available) {
        const { latitude, longitude, accuracy } = input.coordinates ?? {};
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180 || !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 250) {
          throw new AdminError(400, 'حدّد موقعك بدقة لتلقي طلبات قريبة، ثم حاول مرة أخرى.');
        }
        args.p_latitude = latitude;
        args.p_longitude = longitude;
        await assertUnderCashLimit(client, actor.uid);
      }
    } else if (action === 'respond-to-dispatch') {
      if (typeof input.accept !== 'boolean') throw new AdminError(400, 'حدد قبول الطلب أو رفضه.');
      args.p_request_id = uuid(input.requestId);
      args.p_accept = input.accept;
    }
  }

  const { data, error } = await client.rpc('sangoub_nearby_dispatch', args);
  if (error) throw new AdminError(503, 'تعذر الاتصال بخدمة الإسناد القريب.');
  if (data?.error) {
    const [status, message] = errors[data.error] ?? [409, 'الإسناد غير متاح حاليًا.'];
    throw new AdminError(status, message);
  }
  if (action === 'courier-availability') {
    // The fleet map keeps the courier's status and last location even after
    // they stop receiving orders.
    await recordCourierPresence(client, actor.uid, {
      receiving: input.available === true,
      point: input.available === true ? readPresencePoint(input.coordinates) : null,
      appVersion: typeof input.appVersion === 'string' ? input.appVersion : null,
    });
    if (input.available === true) await courierHere(client, actor.uid, defer);
  }
  if (action === 'courier-dispatch-inbox' && Array.isArray(data?.requests)) {
    return withOfferDetails(client, data, actor.uid, profile?.store_id);
  }
  if (action === 'nearby-couriers') return withCourierPhotos(client, data);
  if (action === 'respond-to-dispatch' && data?.assigned) await endOtherOffers(client, args.p_request_id as string, actor.uid, defer);
  if (action === 'broadcast-nearby-order' && Array.isArray(data?.requestedCourierIds) && data.requestedCourierIds.length > 0) {
    const requestedIds: string[] = data.requestedCourierIds;
    const orderId = args.p_order_id as string;
    await notifyDispatchOffers(client, requestedIds.map(courierId => ({ orderId, courierId })))
      .catch(error => console.warn('Broadcast dispatch notification failed:', error));
  }
  if (action === 'request-nearby-courier' && data?.pending) {
    await recordStaffEvent({
      storeId: args.p_store_id as string, orderId: args.p_order_id as string, actorId: actor.uid,
      action: 'courier_requested', courierId: args.p_courier_id as string,
    });
    // The courier has a minute to answer: tell their phone too, so the
    // request is seen with the screen locked or the app in the background.
    await notifyDispatchOffers(client, [{ orderId: args.p_order_id as string, courierId: args.p_courier_id as string }])
      .catch(error => console.warn('Nearby dispatch notification failed:', error));
  }
  return data;
}

/** What a courier weighs before accepting: the pay, the store and how far it is. */
async function withOfferDetails(client: ReturnType<typeof supabaseAdminClient>, data: any, courierId: string, courierStoreId?: string | null) {
  if (!data.requests.length) return data;
  const settings = await readDispatchSettings(client).catch(() => null);
  const paid = await withTripPay(client, data.requests, courierId, courierStoreId);
  return { ...data, requests: await withOfferPlace(client, paid, settings?.radiusMeters ?? null) };
}

/** The order has its courier: the phones of the others stop ringing. */
async function endOtherOffers(client: ReturnType<typeof supabaseAdminClient>, requestId: string, winnerId: string, defer?: Defer) {
  const task = (async () => {
    const { data, error } = await client.from('nearby_dispatch_requests').select('order_id').eq('id', requestId).maybeSingle();
    if (error) throw error;
    if (data) await notifyOfferClosed(client, data.order_id, 'taken', winnerId);
  })().catch(cause => console.warn('Ending the other offers failed:', cause));
  if (defer) defer(task);
  else await task;
}

async function storeCourierRequests(client: ReturnType<typeof supabaseAdminClient>, action: string, courierId: string, input: any, courierStoreId?: string | null, defer?: Defer) {
  const args: Record<string, unknown> = { p_action: action === 'courier-dispatch-inbox' ? 'own-inbox' : 'own-respond', p_actor_id: courierId };
  if (action === 'respond-to-dispatch') {
    if (typeof input.accept !== 'boolean') throw new AdminError(400, 'حدد قبول الطلب أو رفضه.');
    args.p_request_id = uuid(input.requestId);
    args.p_accept = input.accept;
  }
  const { data, error } = await client.rpc('sangoub_store_dispatch', args);
  if (error) throw new AdminError(503, 'تعذر الاتصال بخدمة الإسناد.');
  if (data?.error) {
    const [status, message] = errors[data.error] ?? [409, 'الإسناد غير متاح حاليًا.'];
    throw new AdminError(status, message);
  }
  if (action === 'courier-dispatch-inbox' && Array.isArray(data?.requests)) {
    return withOfferDetails(client, data, courierId, courierStoreId);
  }
  if (action === 'respond-to-dispatch' && data?.assigned) await endOtherOffers(client, args.p_request_id as string, courierId, defer);
  return data;
}

/** The cashier screen: the couriers to choose from, and the request waiting for an answer. */
export const storeDispatchActions = ['store-dispatch-state', 'store-request-courier'];

export async function storeDispatch(input: any, context: OperationIdentity) {
  requireOperationalAccess(context);
  if (context.role !== 'restaurant') throw new AdminError(403, 'هذه العملية متاحة لفريق المتجر.');
  const storeId = uuid(resolveAuthorizedStoreId(context, input.storeId));
  const orderId = uuid(input.orderId);
  const client = supabaseAdminClient();
  const args: Record<string, unknown> = {
    p_action: input.action === 'store-request-courier' ? 'request' : 'state',
    p_actor_id: context.actor.uid, p_store_id: storeId, p_order_id: orderId,
  };
  if (input.action === 'store-request-courier') {
    args.p_courier_id = uuid(input.courierId);
    await assertUnderCashLimit(client, args.p_courier_id as string, BUSY_COURIER_MESSAGE);
  }
  const { data, error } = await client.rpc('sangoub_store_dispatch', args);
  if (error) throw new AdminError(503, 'تعذر الاتصال بخدمة الإسناد.');
  if (data?.error) {
    const [status, message] = errors[data.error] ?? [409, 'الإسناد غير متاح حاليًا.'];
    throw new AdminError(status, message);
  }
  if (input.action === 'store-request-courier' && data?.pending) {
    await recordStaffEvent({ storeId, orderId, actorId: context.actor.uid, action: 'courier_requested', courierId: args.p_courier_id as string });
    await notifyDispatchOffers(client, [{ orderId, courierId: args.p_courier_id as string }])
      .catch(error => console.warn('Store dispatch notification failed:', error));
  }
  return withCourierPhotos(client, data);
}
