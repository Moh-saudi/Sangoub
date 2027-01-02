import { AdminError } from './adminRequest.ts';
import { requireCourierAccount } from './courierAccount.ts';
import { notifyDispatchOffers } from './dispatchNotices.ts';
import { sendPushToUsers } from './handlers/notifications.ts';
import type { OperationIdentity } from './operations.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';

type Client = ReturnType<typeof supabaseAdminClient>;

/**
 * A sign of a courier at work: the waiting orders of their area are offered
 * to them now, not at the search's next step.
 */
export async function courierHere(client: Client, courierId: string, defer?: (task: Promise<unknown>) => void): Promise<void> {
  const task = (async () => {
    const { data, error } = await client.rpc('sangoub_courier_here', { p_courier_id: courierId });
    if (error) throw error;
    const orderIds: string[] = Array.isArray(data) ? data : [];
    if (orderIds.length) await notifyDispatchOffers(client, orderIds.map(orderId => ({ orderId, courierId })));
  })().catch(cause => console.warn('Offering the waiting orders failed:', cause?.message || cause));
  if (defer) defer(task);
  else await task;
}

/** What others delivered in the courier's area while they were away; `seen` starts the count again. */
export async function courierMissed(input: any, context: OperationIdentity) {
  requireCourierAccount(context);
  const client = supabaseAdminClient();
  if (input.seen === true) {
    const { error } = await client.rpc('sangoub_courier_missed_seen', { p_courier_id: context.actor.uid });
    if (error) throw new AdminError(503, 'تعذر حفظ الاطلاع. أعد المحاولة.');
    return { count: 0, net: 0 };
  }
  const { data, error } = await client.rpc('sangoub_courier_missed', { p_courier_id: context.actor.uid });
  if (error) throw new AdminError(503, 'تعذر تحميل الطلبات الفائتة.');
  return { count: Number(data?.count) || 0, net: Number(data?.net) || 0, since: data?.since ?? null };
}

const ordersArrived = (count: number) =>
  count === 1 ? 'وصل طلب واحد'
    : count === 2 ? 'وصل طلبان'
      : count <= 10 ? `وصلت ${count} طلبات` : `وصل ${count} طلبًا`;

export function missedMessage(count: number, net: number): { title: string; body: string } {
  return {
    title: count === 1 ? 'فاتك طلب في منطقتك' : 'فاتتك طلبات في منطقتك',
    body: `${ordersArrived(count)} وأنت غير متصل${net > 0 ? `، بأرباح توصيل ${Math.round(net)} ج.م` : ''}. ابدأ استقبال الطلبات لتصلك الطلبات القادمة.`,
  };
}

/** Five in the afternoon in Cairo, before the evening's orders. */
export const MISSED_HOUR = 17;

export function timeToTellMissed(now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const value = (type: string) => Number(parts.find(part => part.type === type)?.value);
  return value('hour') === MISSED_HOUR && value('minute') % 15 === 0;
}

/** At most one message a day to each courier, and none when nothing was missed: the database keeps the count. */
export async function tellMissed(client: Client, now = new Date()): Promise<void> {
  if (!timeToTellMissed(now)) return;
  const { data, error } = await client.rpc('sangoub_missed_to_tell');
  if (error) throw error;
  for (const { courierId, count, net } of (data || []) as Array<{ courierId: string; count: number; net: number }>) {
    await sendPushToUsers([courierId], {
      ...missedMessage(Number(count), Number(net)),
      // News, not an order to answer: the quiet channel and sound of news.
      type: 'general', targetScreen: 'courier-tasks', data: { missedOrders: 'true' },
    }, { lastPhoneOnly: true }).catch(cause => console.warn('Missed orders push failed:', cause?.message || cause));
  }
}
