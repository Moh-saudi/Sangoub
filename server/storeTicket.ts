import { supabaseAdminClient } from './supabaseAdmin.ts';
import { AdminError } from './adminRequest.ts';
import { recordStaffEvent } from './staffLog.ts';

type Stage = 'preparing' | 'ready';

async function prepare(orderId: string, storeId: string, actorId: string, next: Stage, checked: string[]) {
  const { data, error } = await supabaseAdminClient().rpc('update_sangoub_fulfillment', {
    p_order_id: orderId, p_store_id: storeId, p_actor_id: actorId, p_action: 'prepare',
    p_next: next, p_checked_item_ids: checked, p_reason: null,
  });
  if (error) {
    if (error.code === '42501') throw new AdminError(403, 'حساب المتجر غير مرتبط بصلاحية التجهيز؛ راجع الإدارة.');
    if (error.code === '23514') throw new AdminError(409, 'لا يمكن تجهيز الطلب قبل تأكيد دفع العميل أو مع وجود مشكلة مفتوحة.');
    if (error.code === '40001') throw new AdminError(409, 'تغيرت حالة الطلب أو لم يعد متاحًا للتجهيز.');
    throw new AdminError(503, 'تعذر تحديث تجهيز الطلب.');
  }
  await recordStaffEvent({ storeId, orderId, actorId, action: next === 'ready' ? 'ready' : 'accepted' });
  return data as { orderStatus?: string } | null;
}

/**
 * Moves this store's ticket of a split-fulfillment order to the given stage.
 * The merchant board confirms the whole order at once, so "ready" checks
 * every item of the store's ticket. Orders without tickets are left alone.
 */
export async function advanceStoreTicket(orderId: string, storeId: string, actorId: string, next: Stage) {
  const { data: ticket, error } = await supabaseAdminClient().from('order_fulfillments')
    .select('status,items,issue_open').eq('order_id', orderId).eq('store_id', storeId).maybeSingle();
  if (error) throw new AdminError(503, 'تعذر قراءة تذكرة المتجر.');
  if (!ticket) return { ticket: false as const };
  if (ticket.status === next || (next === 'preparing' && ticket.status === 'ready')) return { ticket: true as const, status: ticket.status };
  if (ticket.status === 'received') await prepare(orderId, storeId, actorId, 'preparing', []);
  if (next === 'preparing') return { ticket: true as const, status: 'preparing' };
  const items: any[] = Array.isArray(ticket.items) ? ticket.items : [];
  const checked = items.map((item, index) => String(item?.id ?? index));
  const result = await prepare(orderId, storeId, actorId, 'ready', checked);
  return { ticket: true as const, status: 'ready', orderStatus: result?.orderStatus };
}
