import type { Message } from 'firebase-admin/messaging';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { firebaseMessagingService } from './firebaseAdmin.ts';
import { appClosesOffers, offerCollapseId, phonesByLastUse } from './customerNotificationDelivery.ts';

type Client = ReturnType<typeof supabaseAdminClient>;

export type CloseReason = 'taken' | 'cancelled';

export interface OfferRow {
  id: string;
  order_id: string;
  courier_id: string;
  status: string;
  orders: { courier_id: string | null; status: string } | null;
}

export interface ClosedOffer {
  courierId: string;
  /** This courier's requests that can no longer be accepted. */
  requestIds: string[];
  orderIds: string[];
  /** Another order still waits for this courier, so the phone goes on ringing. */
  stillOffered: boolean;
}

/** What each courier asked about [orderId] has left, from all their live requests. */
export function closedOffers(rows: OfferRow[], orderId: string): ClosedOffer[] {
  const byCourier = new Map<string, OfferRow[]>();
  for (const row of rows) byCourier.set(row.courier_id, [...(byCourier.get(row.courier_id) ?? []), row]);
  const closed: ClosedOffer[] = [];
  for (const [courierId, all] of byCourier) {
    if (!all.some(row => row.order_id === orderId)) continue;
    const open = (row: OfferRow) => row.order_id !== orderId && row.status === 'pending'
      && row.orders?.status === 'ready' && !row.orders.courier_id;
    const gone = all.filter(row => !open(row));
    closed.push({
      courierId,
      requestIds: gone.map(row => row.id),
      orderIds: gone.map(row => row.order_id),
      stillOffered: gone.length < all.length,
    });
  }
  return closed;
}

export function closedOfferText(number: string, reason: CloseReason): { title: string; body: string } {
  return reason === 'cancelled'
    ? { title: `الطلب #${number} أُلغي`, body: 'لا يلزمك أي إجراء. سنخبرك بأول طلب جديد قريب منك.' }
    : { title: `الطلب #${number} قبله مندوب آخر`, body: 'سنخبرك بأول طلب جديد قريب منك.' };
}

interface Device { user_id: string; token: string; platform: string; muted: boolean | null; last_seen_at?: string | null }

/**
 * The silent message that ends an offer on one phone, or null when that
 * phone has nothing to end. Android gets data: the app stops its own ringing.
 * On an iPhone the system shows it in place of the offer, without a sound.
 */
export function closedOfferMessage(
  device: Device, offer: ClosedOffer, order: { id: string; number: string }, reason: CloseReason, canClose: boolean,
): Message | null {
  const { title, body } = closedOfferText(order.number, reason);
  const data = {
    type: 'operational', screen: 'courier-tasks', nearbyRequest: 'true', userId: device.user_id,
    dispatchClosed: reason,
    requestIds: offer.requestIds.slice(0, 20).join(','),
    orderIds: offer.orderIds.slice(0, 20).join(','),
    ...(offer.stillOffered ? { keepRinging: '1' } : {}),
    title, body,
  };
  if (device.platform === 'android') {
    if (!canClose) return null;
    // With another order waiting only an open app has something to do, and
    // Android slows down urgent messages that show nothing.
    return { token: device.token, data, android: { priority: offer.stillOffered ? 'normal' : 'high', ttl: 60_000 } };
  }
  if (device.platform === 'ios') {
    return {
      token: device.token, data, notification: { title, body },
      apns: {
        headers: {
          'apns-priority': '10', 'apns-push-type': 'alert', 'apns-collapse-id': offerCollapseId(order.id),
          'apns-expiration': String(Math.floor(Date.now() / 1000) + 180),
        },
        payload: { aps: { 'interruption-level': 'passive' } },
      },
    };
  }
  return null;
}

/** Ends the offer on the phones of the other couriers who were asked about this order. */
export async function notifyOfferClosed(client: Client, orderId: string, reason: CloseReason, winnerId?: string): Promise<void> {
  const now = new Date().toISOString();
  const live = ['pending', 'taken_by_other'];
  const { data: asked, error } = await client.from('nearby_dispatch_requests')
    .select('courier_id').eq('order_id', orderId).in('status', live).gt('expires_at', now);
  if (error) throw error;
  const couriers = [...new Set((asked || []).map((row: any) => row.courier_id as string))].filter(id => id !== winnerId);
  if (!couriers.length) return;

  const [requests, order, presence, devices] = await Promise.all([
    client.from('nearby_dispatch_requests').select('id,order_id,courier_id,status,orders(courier_id,status)')
      .in('courier_id', couriers).in('status', live).gt('expires_at', now),
    client.from('orders').select('order_number').eq('id', orderId).maybeSingle(),
    client.from('courier_presence').select('courier_id,app_version').in('courier_id', couriers),
    client.from('notification_devices').select('user_id,token,platform,muted,last_seen_at').eq('enabled', true).in('user_id', couriers),
  ]);
  const failed = requests.error || order.error || devices.error;
  if (failed) throw failed;

  const offers = new Map(closedOffers((requests.data || []) as unknown as OfferRow[], orderId).map(offer => [offer.courierId, offer]));
  const versions = new Map((presence.data || []).map((row: any) => [row.courier_id as string, row.app_version]));
  const named = { id: orderId, number: String(order.data?.order_number || orderId.slice(0, 8)) };
  // The offer went to the phone last used, so its end does too.
  const messages = phonesByLastUse((devices.data || []) as Device[]).flatMap(([device]) => {
    const offer = offers.get(device.user_id);
    const message = offer && closedOfferMessage(device, offer, named, reason, appClosesOffers(versions.get(device.user_id)));
    return message ? [message] : [];
  });
  for (let start = 0; start < messages.length; start += 500) {
    const result = await firebaseMessagingService().sendEach(messages.slice(start, start + 500));
    if (result.failureCount) console.warn('Offer closing pushes failed:', result.failureCount);
  }
}
