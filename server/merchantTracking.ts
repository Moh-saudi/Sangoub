import { photoUrl } from './courierPhotos.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { AdminError, validId } from './adminRequest.ts';
import type { OperationIdentity } from './operations.ts';
import { haversineDistanceMeters } from '../src/utils/serviceZones.ts';

import { supabaseAdminClient } from './supabaseAdmin.ts';
import { AdminError, validId } from './adminRequest.ts';
import type { OperationIdentity } from './operations.ts';
import { haversineDistanceMeters } from '../src/utils/serviceZones.ts';
import {
  classifyPresence,
  isCourierVisibleOnLiveMap,
  summarizeCourierDispatchStats,
  type CourierDispatchStats,
  type CourierPushReachability,
  type PresenceRow,
  type PresenceState,
} from './courierPresence.ts';

function isValidCoord(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    lat !== null &&
    lat !== undefined &&
    lng !== null &&
    lng !== undefined &&
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180 &&
    (nLat !== 0 || nLng !== 0)
  );
}

export type MerchantOverviewCourier = {
  id: string;
  name: string;
  phone: string;
  avatarUrl: string | null;
  vehicleType: string;
  vehiclePlate: string;
  isStoreCourier: boolean;
  activeOrderId: string | null;
  activeOrderNumber: string | null;
  activeOrderStatus: string | null;
  latitude: number | null;
  longitude: number | null;
  locationUpdatedAt: string | null;
  presence: PresenceState;
  isLive: boolean;
  distanceToStoreMeters: number | null;
  pushReachability?: CourierPushReachability;
  dispatchStats?: CourierDispatchStats;
};

export function buildMerchantTrackingOverview(params: {
  store: any | null;
  orders: any[];
  profiles: any[];
  locations: any[];
  availabilities: any[];
  presences: any[];
  devices?: any[];
  dispatchRequests?: any[];
  storeId: string;
  nowMs?: number;
}) {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const storeLat = params.store && isValidCoord(params.store.latitude, params.store.longitude) ? Number(params.store.latitude) : null;
  const storeLng = params.store && isValidCoord(params.store.latitude, params.store.longitude) ? Number(params.store.longitude) : null;

  const activeOrderByCourier = new Map<string, { id: string; orderNumber: string; status: string }>();
  for (const o of params.orders || []) {
    const orderStores = [o?.store_id, ...(Array.isArray(o?.store_ids) ? o.store_ids : [])].filter(Boolean).map(String);
    if (!orderStores.includes(params.storeId)) continue;
    const cid = o?.courier_id ? String(o.courier_id) : '';
    if (!cid) continue;
    if (!activeOrderByCourier.has(cid)) {
      activeOrderByCourier.set(cid, {
        id: String(o.id),
        orderNumber: String(o.order_number || o.id).slice(0, 24),
        status: String(o.status || ''),
      });
    }
  }

  const locationById = new Map<string, any>((params.locations || []).map((l: any) => [String(l.courier_id), l]));
  const availById = new Map<string, any>(
    (params.availabilities || [])
      .filter((a: any) => !a.expires_at || String(a.expires_at) > nowIso)
      .map((a: any) => [String(a.courier_id), a]),
  );
  const presenceById = new Map<string, PresenceRow>((params.presences || []).map((r: any) => [String(r.courier_id), r as PresenceRow]));

  const couriers: MerchantOverviewCourier[] = [];
  for (const p of params.profiles || []) {
    const id = String(p?.id || '');
    if (!id) continue;
    const activeOrder = activeOrderByCourier.get(id) || null;
    const isStoreCourier = String(p?.store_id || '') === params.storeId;
    if (!activeOrder && !(isStoreCourier && isCourierVisibleOnLiveMap(p?.courier_status, false))) {
      continue;
    }

    const loc = locationById.get(id);
    const avail = availById.get(id);
    const presence = presenceById.get(id);
    const offDuty = p?.off_duty === true;
    const presenceInfo = classifyPresence(presence, nowMs, {
      isStoreCourierOnDuty: isStoreCourier && !offDuty,
    });

    const candidates: Array<{ lat: number; lng: number; updatedAt: string | null; ts: number; live: boolean }> = [];
    if (loc && isValidCoord(loc.latitude, loc.longitude)) {
      const ts = loc.updated_at ? new Date(loc.updated_at).getTime() : 0;
      candidates.push({
        lat: Number(loc.latitude),
        lng: Number(loc.longitude),
        updatedAt: loc.updated_at || null,
        ts,
        live: loc.is_online === true && ts > 0 && nowMs - ts <= 15 * 60 * 1000,
      });
    }
    if (avail && isValidCoord(avail.latitude, avail.longitude)) {
      const ts = avail.expires_at ? new Date(avail.expires_at).getTime() - 15 * 60 * 1000 : nowMs;
      candidates.push({
        lat: Number(avail.latitude),
        lng: Number(avail.longitude),
        updatedAt: avail.expires_at || nowIso,
        ts,
        live: true,
      });
    }
    if (presence && isValidCoord(presence.latitude, presence.longitude)) {
      const ts = presence.location_at ? new Date(presence.location_at).getTime() : 0;
      candidates.push({
        lat: Number(presence.latitude),
        lng: Number(presence.longitude),
        updatedAt: presence.location_at || null,
        ts,
        live: presenceInfo.state === 'moving' || presenceInfo.state === 'stopped',
      });
    }

    candidates.sort((a, b) => b.ts - a.ts);
    const best = candidates[0] || null;
    const isLive = Boolean(
      best?.live || presenceInfo.state === 'moving' || presenceInfo.state === 'stopped',
    );
    const distanceToStoreMeters =
      best && storeLat !== null && storeLng !== null
        ? Math.round(haversineDistanceMeters(best.lat, best.lng, storeLat, storeLng))
        : null;

    couriers.push({
      id,
      name: String(p?.full_name || '').trim() || 'مندوب سنجوب',
      phone: String(p?.phone || '').trim(),
      avatarUrl: p?.avatar_url || null,
      vehicleType: String(p?.vehicle_type || 'motorcycle'),
      vehiclePlate: String(p?.vehicle_plate || ''),
      isStoreCourier,
      activeOrderId: activeOrder?.id || null,
      activeOrderNumber: activeOrder?.orderNumber || null,
      activeOrderStatus: activeOrder?.status || null,
      latitude: best ? best.lat : null,
      longitude: best ? best.lng : null,
      locationUpdatedAt: best?.updatedAt || null,
      presence: presenceInfo.state,
      isLive,
      distanceToStoreMeters,
    });
  }

  const dispatchSummary = summarizeCourierDispatchStats({
    courierIds: couriers.map((c) => c.id),
    devices: params.devices || [],
    requests: params.dispatchRequests || [],
    nowMs,
  });
  for (const c of couriers) {
    const info = dispatchSummary.get(c.id);
    if (info) {
      c.pushReachability = info.pushReachability;
      c.dispatchStats = info.dispatchStats;
    }
  }

  couriers.sort((a, b) => {
    if (Boolean(a.activeOrderId) !== Boolean(b.activeOrderId)) {
      return a.activeOrderId ? -1 : 1;
    }
    if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
    return a.name.localeCompare(b.name, 'ar');
  });

  return {
    store: params.store
      ? {
          id: String(params.store.id),
          name: String(params.store.name || ''),
          latitude: storeLat,
          longitude: storeLng,
        }
      : null,
    couriers,
    updatedAt: nowIso,
  };
}

export async function merchantTrackingOverview(input: any, context: OperationIdentity, clientOverride?: any) {
  if (!context.verified || (context.role !== 'restaurant' && context.role !== 'admin')) {
    throw new AdminError(403, 'هذه المتابعة لحساب المتجر المعتمد فقط.');
  }

  let targetStoreId = '';
  if (context.role === 'restaurant') {
    const allowedStoreIds: string[] = Array.isArray(context.staff?.storeIds) && context.staff.storeIds.length > 0
      ? context.staff.storeIds
      : (context.staff?.storeId ? [context.staff.storeId] : []);
    if (allowedStoreIds.length === 0) {
      throw new AdminError(403, 'هذه المتابعة لحساب المتجر المعتمد فقط.');
    }
    if (input?.storeId) {
      validId(input.storeId);
      if (!allowedStoreIds.includes(input.storeId)) {
        throw new AdminError(403, 'هذه المتابعة لحساب المتجر المعتمد فقط.');
      }
      targetStoreId = input.storeId;
    } else {
      targetStoreId = allowedStoreIds[0];
    }
  } else {
    validId(input?.storeId);
    targetStoreId = input.storeId;
  }

  const client = clientOverride || (context as any).supabaseClient || supabaseAdminClient();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const [storeRes, ordersRes, profilesRes, locationsRes, availRes, presenceRes, devicesRes, dispatchReqRes] = await Promise.all([
    client.from('stores').select('id,name,latitude,longitude').eq('id', targetStoreId).maybeSingle(),
    client.from('orders').select('id,order_number,status,courier_id,store_id,store_ids').in('status', ['ready', 'assigned', 'picked_up', 'with_courier']),
    client.from('profiles').select('id,full_name,phone,avatar_url,role,store_id,courier_status,vehicle_type,vehicle_plate,off_duty').in('role', ['courier', 'store_courier']),
    client.from('courier_locations').select('courier_id,latitude,longitude,is_online,updated_at'),
    client.from('nearby_courier_availability').select('courier_id,latitude,longitude,expires_at').gt('expires_at', nowIso),
    client.from('courier_presence').select('*'),
    client.from('notification_devices').select('user_id,enabled,muted').eq('enabled', true),
    client.from('nearby_dispatch_requests').select('courier_id,status,expires_at,push_status').limit(2000),
  ]);
  let dispatchRequests: any[] = [];
  if (!dispatchReqRes.error && Array.isArray(dispatchReqRes.data)) {
    dispatchRequests = dispatchReqRes.data;
  } else if (dispatchReqRes.error) {
    const fallbackReq = await client.from('nearby_dispatch_requests').select('courier_id,status,expires_at').limit(2000);
    if (!fallbackReq.error && Array.isArray(fallbackReq.data)) dispatchRequests = fallbackReq.data;
  }

  if (storeRes.error || ordersRes.error || profilesRes.error) {
    throw new AdminError(503, 'تعذر تحميل بيانات التتبع الحية للمتجر.');
  }

  return buildMerchantTrackingOverview({
    store: storeRes.data || null,
    orders: ordersRes.data || [],
    profiles: profilesRes.data || [],
    locations: locationsRes.error ? [] : locationsRes.data || [],
    availabilities: availRes.error ? [] : availRes.data || [],
    presences: presenceRes.error ? [] : presenceRes.data || [],
    devices: devicesRes.error ? [] : devicesRes.data || [],
    dispatchRequests,
    storeId: targetStoreId,
    nowMs,
  });
}

export async function merchantTracking(input: any, context: OperationIdentity, clientOverride?: any) {
  validId(input.orderId);
  const allowedStoreIds: string[] = Array.isArray(context.staff?.storeIds) && context.staff.storeIds.length > 0
    ? context.staff.storeIds
    : (context.staff?.storeId ? [context.staff.storeId] : []);
  if (!context.verified || context.role !== 'restaurant' || allowedStoreIds.length === 0)
    throw new AdminError(403, 'هذه المتابعة لحساب المتجر المعتمد فقط.');
  const client = clientOverride || (context as any).supabaseClient || supabaseAdminClient();
  const { data: order, error } = await client.from('orders')
    .select('id,status,courier_id,store_id,store_ids')
    .eq('id', input.orderId).maybeSingle();
  if (error) throw new AdminError(503, 'تعذر قراءة الطلب.');
  const orderStores: string[] = [order?.store_id, ...(Array.isArray(order?.store_ids) ? order.store_ids : [])].filter(Boolean);
  if (!order || !allowedStoreIds.some(sid => orderStores.includes(sid)))
    throw new AdminError(404, 'الطلب غير متاح لهذا المتجر.');
  const orderStatus = order.status === 'assigned' || order.status === 'picked_up' ? 'with_courier'
    : order.status === 'pending' || order.status === 'accepted' ? 'received' : order.status;
  // A courier who accepted is followed on the way to the store (the order is
  // still "ready" until the cashier takes their code) and after the pickup.
  const comingToStore = order.status === 'ready';
  if (!order.courier_id || !(comingToStore || orderStatus === 'with_courier')) return { orderStatus, tracking: null };
  const { data: location, error: locationError } = await client.from('courier_locations')
    .select('latitude,longitude,is_online,updated_at').eq('courier_id', order.courier_id).maybeSingle();
  if (locationError) throw new AdminError(503, 'تعذر تحميل موقع المندوب.');
  const coordinates = location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
    && Math.abs(location.latitude) <= 90 && Math.abs(location.longitude) <= 180
    ? { latitude: location.latitude, longitude: location.longitude } : null;
  if (!coordinates) return { orderStatus, tracking: null };
  const storeId = allowedStoreIds.find(id => orderStores.includes(id));
  const [{ data: store }, { data: courier }] = await Promise.all([
    client.from('stores').select('latitude,longitude').eq('id', storeId).maybeSingle(),
    client.from('profiles').select('avatar_url').eq('id', order.courier_id).maybeSingle(),
  ]);
  const avatarUrl = photoUrl(courier?.avatar_url);
  const storePoint = store && Number.isFinite(Number(store.latitude)) && Number.isFinite(Number(store.longitude))
    && (Number(store.latitude) || Number(store.longitude))
    ? { latitude: Number(store.latitude), longitude: Number(store.longitude) } : null;
  return {
    orderStatus,
    tracking: {
      coordinates, active: location!.is_online === true, updatedAt: location!.updated_at,
      comingToStore,
      ...(avatarUrl ? { avatarUrl } : {}),
      ...(storePoint ? { store: storePoint, storeDistanceMeters: Math.round(haversineDistanceMeters(
        coordinates.latitude, coordinates.longitude, storePoint.latitude, storePoint.longitude)) } : {}),
    },
  };
}
