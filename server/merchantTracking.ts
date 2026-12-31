import { supabaseAdminClient } from './supabaseAdmin.ts';
import { AdminError, validId } from './adminRequest.ts';
import type { OperationIdentity } from './operations.ts';
import { haversineDistanceMeters } from '../src/utils/serviceZones.ts';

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
  const { data: store } = await client.from('stores').select('latitude,longitude').eq('id', storeId).maybeSingle();
  const storePoint = store && Number.isFinite(Number(store.latitude)) && Number.isFinite(Number(store.longitude))
    && (Number(store.latitude) || Number(store.longitude))
    ? { latitude: Number(store.latitude), longitude: Number(store.longitude) } : null;
  return {
    orderStatus,
    tracking: {
      coordinates, active: location!.is_online === true, updatedAt: location!.updated_at,
      comingToStore,
      ...(storePoint ? { store: storePoint, storeDistanceMeters: Math.round(haversineDistanceMeters(
        coordinates.latitude, coordinates.longitude, storePoint.latitude, storePoint.longitude)) } : {}),
    },
  };
}
