import type { supabaseAdminClient } from './supabaseAdmin.ts';
import { distanceMeters } from './courierPresence.ts';

type Client = ReturnType<typeof supabaseAdminClient>;

/** Where an offered trip starts and how long it is. The customer's own place stays hidden until the order is accepted. */
export interface OfferPlace {
  storeLogo: string | null;
  storeLatitude: number | null;
  storeLongitude: number | null;
  /** In a straight line from the store to the customer. */
  tripMeters: number | null;
  /** The search distance; a store farther than this is out of the courier's range. */
  radiusMeters: number | null;
}

const point = (latitude: unknown, longitude: unknown) => {
  if (latitude == null || longitude == null) return null;
  const [lat, lng] = [Number(latitude), Number(longitude)];
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
    ? { latitude: lat, longitude: lng } : null;
};

export function offerPlace(row: any, radiusMeters: number | null): OfferPlace {
  const store = point(row?.stores?.latitude, row?.stores?.longitude);
  const order = row?.orders;
  const customer = point(order?.delivery_lat, order?.delivery_lng)
    ?? point(order?.coordinates?.latitude, order?.coordinates?.longitude);
  return {
    storeLogo: row?.stores?.logo_url || row?.stores?.logo || null,
    storeLatitude: store?.latitude ?? null,
    storeLongitude: store?.longitude ?? null,
    tripMeters: store && customer ? Math.round(distanceMeters(store, customer)) : null,
    radiusMeters,
  };
}

/** Adds the store's picture and place to each offer. An offer is still sent when they cannot be read. */
export async function withOfferPlace<T extends { id: string }>(
  client: Client, requests: T[], radiusMeters: number | null,
): Promise<Array<T & Partial<OfferPlace>>> {
  if (!requests.length) return requests;
  try {
    const { data, error } = await client.from('nearby_dispatch_requests')
      .select('id,stores!nearby_dispatch_requests_store_id_fkey(logo,logo_url,latitude,longitude),orders!nearby_dispatch_requests_order_id_fkey(delivery_lat,delivery_lng,coordinates)')
      .in('id', requests.map(request => request.id));
    if (error) throw error;
    const rows = new Map((data || []).map((row: any) => [row.id as string, row]));
    return requests.map(request => rows.has(request.id) ? { ...request, ...offerPlace(rows.get(request.id), radiusMeters) } : request);
  } catch (cause) {
    console.warn('Offer place not loaded:', (cause as Error)?.message);
    return requests;
  }
}
