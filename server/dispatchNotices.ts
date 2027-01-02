import { supabaseAdminClient } from './supabaseAdmin.ts';
import { sendPushToUsers } from './handlers/notifications.ts';
import { appRingsUntilAnswered, offerCollapseId, OFFERS_COLLAPSE_ID } from './customerNotificationDelivery.ts';

type Client = ReturnType<typeof supabaseAdminClient>;

export interface DispatchOffer {
  orderId: string;
  courierId: string;
  /** From the sweep: a first offer, or a reminder. A soft one is only for phones that rang once. */
  kind?: 'new' | 'again' | 'soft';
}

export interface OfferGroup {
  courierIds: string[];
  orderIds: string[];
  ring: boolean;
}

/**
 * One message per courier, whatever the number of orders waiting for them:
 * with dozens of orders in the same minute a phone rings once and the app
 * lists them all. Couriers who get the same message share one send.
 */
export function groupOffers(offers: DispatchOffer[], ringing: ReadonlySet<string>): OfferGroup[] {
  const ordersOf = new Map<string, Set<string>>();
  for (const { orderId, courierId } of offers) {
    const orders = ordersOf.get(courierId) ?? new Set<string>();
    orders.add(orderId);
    ordersOf.set(courierId, orders);
  }
  const groups = new Map<string, OfferGroup>();
  for (const [courierId, orders] of ordersOf) {
    const orderIds = [...orders].sort();
    const ring = ringing.has(courierId);
    const key = `${ring}|${orderIds.join(',')}`;
    const group = groups.get(key);
    if (group) group.courierIds.push(courierId);
    else groups.set(key, { courierIds: [courierId], orderIds, ring });
  }
  return [...groups.values()];
}

export function offerMessage(orders: Array<{ number: string; storeName: string }>): { title: string; body: string } {
  if (orders.length === 1) {
    return {
      title: `طلب توصيل جديد #${orders[0].number}`,
      body: `${orders[0].storeName} يطلبك لتوصيل طلب. افتح التطبيق واقبله قبل أن يقبله مندوب آخر.`,
    };
  }
  const stores = [...new Set(orders.map(order => order.storeName))];
  const names = stores.slice(0, 3).join('، ');
  return {
    title: `طلبات توصيل بانتظارك: ${orders.length}`,
    body: `من ${names}${stores.length > 3 ? ' ومتاجر أخرى' : ''}. افتح التطبيق واختر ما يناسبك.`,
  };
}

/**
 * Sends one step of the search. Each courier gets one message: with a new
 * order among theirs it is a first offer, and names the waiting ones too.
 */
export function splitByKind(offers: DispatchOffer[]): { fresh: DispatchOffer[]; again: DispatchOffer[]; soft: DispatchOffer[] } {
  const couriers = (kind: (offer: DispatchOffer) => boolean) => new Set(offers.filter(kind).map(offer => offer.courierId));
  const fresh = couriers(offer => offer.kind === 'new');
  const again = couriers(offer => offer.kind !== 'new' && offer.kind !== 'soft');
  return {
    fresh: offers.filter(offer => fresh.has(offer.courierId)),
    again: offers.filter(offer => !fresh.has(offer.courierId) && again.has(offer.courierId)),
    soft: offers.filter(offer => !fresh.has(offer.courierId) && !again.has(offer.courierId)),
  };
}

export async function notifySweepOffers(client: Client, offers: DispatchOffer[]): Promise<void> {
  const { fresh, again, soft } = splitByKind(offers);
  await notifyDispatchOffers(client, fresh);
  await notifyDispatchOffers(client, again, { reminder: true });
  await notifyDispatchOffers(client, soft, { soft: true });
}

/** Tells couriers about the orders offered to them, and records who was reached. */
export async function notifyDispatchOffers(client: Client, offers: DispatchOffer[], { reminder = false, soft = false } = {}): Promise<void> {
  if (!offers.length) return;
  const orderIds = [...new Set(offers.map(offer => offer.orderId))];
  const courierIds = [...new Set(offers.map(offer => offer.courierId))];
  const { data: orderRows, error } = await client.from('orders').select('id,order_number,restaurant_name').in('id', orderIds);
  if (error) throw error;
  const { data: presence } = await client.from('courier_presence').select('courier_id,app_version').in('courier_id', courierIds);
  const orders = new Map((orderRows || []).map((row: any) => [row.id as string, {
    number: String(row.order_number || row.id.slice(0, 8)), storeName: row.restaurant_name || 'متجر قريب',
  }]));
  const ringing = new Set<string>((presence || []).filter((row: any) => appRingsUntilAnswered(row.app_version)).map((row: any) => row.courier_id));

  for (const group of groupOffers(offers, ringing)) {
    const details = group.orderIds.map(id => orders.get(id)).filter(order => order !== undefined);
    if (!details.length) continue;
    const single = group.orderIds.length === 1 ? group.orderIds[0] : undefined;
    const result = await sendPushToUsers(group.courierIds, {
      ...offerMessage(details),
      type: 'operational', targetScreen: 'courier-tasks', targetId: single,
      data: { nearbyRequest: 'true', orderIds: group.orderIds.slice(0, 20).join(','), ...(single ? { orderId: single } : {}) },
      collapseId: single ? offerCollapseId(single) : OFFERS_COLLAPSE_ID,
      urgent: true,
      ring: group.ring,
    }, { inboxAlreadyRecorded: reminder || soft, lastPhoneOnly: true, skipRinging: soft }).catch(cause => {
      console.warn('Dispatch push failed:', cause);
      return null;
    });
    await recordPushStatus(client, group, result, soft);
  }
}

export function pushStatuses(courierIds: string[], result: { deviceUserIds?: string[]; reachedUserIds?: string[]; fcmError?: string | null } | null): Map<string, string[]> {
  const registered = new Set(result?.deviceUserIds);
  const reached = new Set(result?.reachedUserIds);
  const statuses = new Map<string, string[]>();
  for (const id of courierIds) {
    const status = reached.has(id) ? 'sent' : !result || registered.has(id) || result.fcmError ? 'failed' : 'no_device';
    statuses.set(status, [...(statuses.get(status) ?? []), id]);
  }
  return statuses;
}

async function recordPushStatus(client: Client, group: OfferGroup, result: any, soft: boolean) {
  for (const [status, ids] of pushStatuses(group.courierIds, result)) {
    // A soft reminder leaves phones out on purpose: that is not a failure.
    if (soft && status !== 'sent') continue;
    const { error } = await client.from('nearby_dispatch_requests').update({ push_status: status })
      .in('order_id', group.orderIds).in('courier_id', ids);
    if (error) console.warn('Dispatch push status not recorded:', error.message);
  }
}

/** The people of these stores who follow orders. */
export async function storeTeamIds(client: Client, storeIds: string[]): Promise<string[]> {
  const { data: profiles, error: profileError } = await client.from('profiles')
    .select('id').eq('role', 'restaurant').in('store_id', storeIds);
  if (profileError) throw profileError;
  const { data: staff, error } = await client.from('user_roles')
    .select('user_id,roles!inner(name_en)')
    .in('store_id', storeIds)
    .in('roles.name_en', ['Store Owner', 'Store Manager', 'Kitchen & Prep Staff']);
  if (error) throw error;
  return [...new Set([
    ...(profiles || []).map((profile: any) => profile.id as string),
    ...(staff || []).map((member: any) => member.user_id as string),
  ])];
}

/** Nobody took the order yet: tell the store and the administration. */
export async function notifyUnansweredOrder(client: Client, alert: { orderId: string; storeId: string; final: boolean }): Promise<void> {
  const { data: order } = await client.from('orders').select('order_number,restaurant_name').eq('id', alert.orderId).maybeSingle();
  const number = order?.order_number || alert.orderId.slice(0, 8);
  const team = await storeTeamIds(client, [alert.storeId]);
  const { data: admins, error } = await client.from('profiles').select('id').eq('role', 'admin');
  if (error) throw error;
  const title = alert.final ? `لم يقبل أي مندوب الطلب #${number}` : `الطلب #${number} بانتظار مندوب`;
  const common = { type: 'operational', targetScreen: 'merchant-orders', targetId: alert.orderId, data: { orderId: alert.orderId }, urgent: true };
  await sendPushToUsers(team, {
    ...common, title,
    body: alert.final
      ? 'توقف البحث التلقائي. اختر مندوبًا بنفسك أو اتصل بسنجوب.'
      : 'ما زال البحث جاريًا. يمكنك اختيار مندوب بنفسك من شاشة الطلب.',
  });
  const teamIds = new Set(team);
  await sendPushToUsers((admins || []).map((row: any) => row.id as string).filter(id => !teamIds.has(id)), {
    ...common, title, targetScreen: 'home',
    body: `${order?.restaurant_name || 'متجر'}: ${alert.final ? 'توقف البحث ويحتاج الطلب إلى تدخل.' : 'مرّت دقيقة ولم يقبله أي مندوب.'}`,
  });
}
