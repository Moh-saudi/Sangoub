import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { AdminError, validId } from './adminRequest.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { recordStaffEvent } from './staffLog.ts';
import { requireOperationalAccess, resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';

/**
 * Handover codes: the courier's app shows a 4-digit code for each store of an
 * order; the store's cashier types it, and the server records the pickup for
 * that courier. The code is derived from the order, the store and the courier
 * with a server secret, so nothing is stored and a code is useless for any
 * other order, store or courier.
 */
export const handoverActions = ['courier-handover-code', 'store-handover'];

function handoverSecret(): string {
  const serverKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!serverKey) throw new AdminError(503, 'كود التسليم غير متاح حاليًا.');
  return 'sangoub-handover:' + serverKey;
}

export function handoverCode(orderId: string, storeId: string, courierId: string, secret = handoverSecret()): string {
  const digest = createHmac('sha256', secret).update(`${orderId}:${storeId}:${courierId}`).digest();
  return String(digest.readUInt32BE(0) % 10000).padStart(4, '0');
}

export function handoverCodeMatches(expected: string, given: unknown): boolean {
  const typed = typeof given === 'string' ? given.trim() : '';
  if (!/^\d{4}$/.test(typed)) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(typed));
}

async function orderForStore(orderId: string, storeId: string) {
  const { data, error } = await supabaseAdminClient().from('orders')
    .select('id,status,courier_id,store_id,store_ids').eq('id', orderId).maybeSingle();
  if (error) throw new AdminError(503, 'تعذر قراءة الطلب.');
  const storeIds: string[] = data?.store_ids?.length ? data.store_ids : data?.store_id ? [data.store_id] : [];
  if (!data || !storeIds.includes(storeId)) throw new AdminError(404, 'الطلب غير متاح لهذا المتجر.');
  return data;
}

export async function handover(input: any, context: OperationIdentity) {
  requireOperationalAccess(context);
  validId(input.orderId);
  if (input.action === 'courier-handover-code') {
    if (context.role !== 'courier') throw new AdminError(403, 'كود التسليم يظهر لمندوب الطلب فقط.');
    validId(input.storeId);
    const order = await orderForStore(input.orderId, input.storeId);
    if (order.courier_id !== context.actor.uid) throw new AdminError(403, 'هذا الطلب غير مسند إلى حسابك.');
    return { code: handoverCode(order.id, input.storeId, context.actor.uid) };
  }

  if (!['restaurant', 'admin'].includes(context.role)) {
    throw new AdminError(403, 'تأكيد التسليم متاح لفريق المتجر أو الإدارة.');
  }
  const storeId = context.role === 'admin'
    ? (validId(input.storeId), String(input.storeId))
    : resolveAuthorizedStoreId(context, input.storeId);
  const order = await orderForStore(input.orderId, storeId);
  if (!order.courier_id) throw new AdminError(409, 'لم يقبل أي مندوب هذا الطلب بعد.');
  if (!handoverCodeMatches(handoverCode(order.id, storeId, order.courier_id), input.code)) {
    throw new AdminError(400, 'الكود غير صحيح. اطلب من المندوب الكود الظاهر في تطبيقه.');
  }
  const { data, error } = await supabaseAdminClient().rpc('pickup_sangoub_order_store', {
    p_order_id: order.id, p_store_id: storeId, p_courier_id: order.courier_id,
  });
  if (error) throw new AdminError(503, 'تعذر تسجيل التسليم.');
  if (data?.status !== 200) {
    throw new AdminError(Number(data?.status) || 409, data?.error === 'STORE_NOT_READY'
      ? 'اضغط «الطلب جاهز» قبل التسليم.' : 'تعذر تسجيل تسليم الطلب للمندوب.');
  }
  await recordStaffEvent({ storeId, orderId: order.id, actorId: context.actor.uid, action: 'handed_over', courierId: order.courier_id });
  return { ok: true };
}
