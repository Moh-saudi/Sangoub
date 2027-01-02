import { supabaseAdminClient } from './supabaseAdmin.ts';
import { AdminError } from './adminRequest.ts';
import { storeTeamIds } from './dispatchNotices.ts';
import { sendPushToUsers } from './handlers/notifications.ts';

/** A store's ticket as the administration's screen reads it. */
export const ticketView = (row: any) => ({
  orderId: row.order_id, orderNumber: row.orders?.order_number || '', storeId: row.store_id,
  storeName: row.stores?.name || 'المتجر', status: row.status,
  items: (Array.isArray(row.items) ? row.items : []).map((item: any, index: number) => ({
    id: String(item?.id ?? index), quantity: Number(item?.quantity) || 1,
    product: { name: item?.product?.name || item?.product_name || item?.name || 'صنف' },
    selectedOptions: item?.selectedOptions || item?.selected_options || {}, notes: item?.notes || '',
  })),
  issue: row.issue || '', issueOpen: row.issue_open === true, resolution: row.resolution || '',
  preparedByName: row.prepared_by_name || '', pickedUpAt: row.picked_up_at || null,
});

/** The tickets of one order, or every ticket a store is waiting on us for. */
export async function inspectTickets(orderId?: string) {
  const query = supabaseAdminClient().from('order_fulfillments').select('*,stores(name),orders!inner(order_number,status)');
  const { data, error } = await (orderId
    ? query.eq('order_id', orderId)
    : query.eq('issue_open', true).not('orders.status', 'in', '(delivered,cancelled)').order('updated_at').limit(100));
  if (error) throw new AdminError(503, 'تعذر تحميل تذاكر الطلب.');
  return (data || []).map(ticketView);
}

async function namesOf(orderId: string, storeId: string) {
  const client = supabaseAdminClient();
  const [{ data: order }, { data: store }] = await Promise.all([
    client.from('orders').select('order_number').eq('id', orderId).maybeSingle(),
    client.from('stores').select('name').eq('id', storeId).maybeSingle(),
  ]);
  return { number: order?.order_number || orderId.slice(0, 8), store: store?.name || 'المتجر' };
}

/** A store cannot go on with an order: the administration calls the customer. */
export async function notifyIssueReported(orderId: string, storeId: string, reason: string) {
  const { number, store } = await namesOf(orderId, storeId);
  const { data: admins, error } = await supabaseAdminClient().from('profiles').select('id').eq('role', 'admin');
  if (error) throw error;
  await sendPushToUsers((admins || []).map((row: any) => row.id as string), {
    title: `مشكلة في الطلب #${number}`, body: `${store}: ${reason}`,
    type: 'operational', targetScreen: 'home', targetId: orderId, data: { orderId }, urgent: true,
  });
}

/** The administration answered: the store goes on with the order. */
export async function notifyIssueResolved(orderId: string, storeId: string, answer: string) {
  const { number } = await namesOf(orderId, storeId);
  await sendPushToUsers(await storeTeamIds(supabaseAdminClient(), [storeId]), {
    title: `رد الإدارة على الطلب #${number}`, body: answer,
    type: 'operational', targetScreen: 'merchant-orders', targetId: orderId, data: { orderId }, urgent: true,
  });
}

/** Items were taken off: the store goes on, and the customer sees the new total. */
export async function notifyItemsRemoved(
  orderId: string, storeId: string,
  change: { names: string; total: number; orderNumber: string; customerId: string | null },
) {
  await notifyIssueResolved(orderId, storeId, `اتحذف من الطلب: ${change.names}. كمّل الباقي.`);
  if (!change.customerId) return;
  await sendPushToUsers([change.customerId], {
    title: `اتعدّل طلبك #${change.orderNumber}`,
    body: `حُذفت الأصناف غير المتوفرة: ${change.names}. الإجمالي الجديد ${change.total} ج.م.`,
    type: 'operational', targetScreen: 'track', targetId: orderId, data: { orderId },
  });
}
