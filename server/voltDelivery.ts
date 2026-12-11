import { findMatchingServiceZone, readServiceZonesConfig } from '../src/utils/serviceZones.ts';
import { AdminError } from './adminRequest.ts';
import { GeideaGateway } from './integrations.ts';
import { ensureOrderPayment } from './orderPayments.ts';
import { requireOperationalAccess, type OperationIdentity } from './operations.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';

export const voltActions = new Set([
  'volt-request', 'volt-retry', 'volt-customer', 'volt-accept', 'volt-cancel', 'volt-pay',
  'volt-courier', 'volt-quote', 'volt-decline', 'volt-picked-up', 'volt-delivered', 'volt-admin',
  'volt-nearby-preview',
]);

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371e3;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeVehicleType(raw: unknown): 'motorcycle' | 'car' | 'bicycle' {
  const s = String(raw || '').toLowerCase();
  if (s === 'car' || s.includes('سيار')) return 'car';
  if (s === 'bicycle' || s.includes('عجل') || s.includes('دراج')) return 'bicycle';
  return 'motorcycle';
}

const errors: Record<string, [number, string]> = {
  PROFILE_REQUIRED: [409, 'أكمل بيانات حسابك أولًا.'],
  NOT_FOUND: [404, 'طلب فولت غير متاح لهذا الحساب.'],
  NO_COURIER: [409, 'لا يوجد مندوب متاح قرب نقطة الاستلام حاليًا.'],
  EXPIRED: [409, 'انتهت صلاحية العرض. اطلب عرضًا جديدًا.'],
  OPEN_REQUEST: [409, 'لديك طلب فولت مفتوح بالفعل.'],
  DISABLED: [409, 'خدمة مناديب سنجوب متوقفة حاليًا.'],
  NOT_AVAILABLE: [409, 'تغيرت حالة الطلب. حدّث الصفحة وحاول مجددًا.'],
  PAYMENT_STARTED: [409, 'بدأت جلسة الدفع. راجع حالة السداد أو تواصل مع الدعم قبل الإلغاء.'],
};

const selectRequest = `id, pickup, destination, description, state, amount, expires_at, courier_id, order_id,
  courier:profiles!volt_delivery_requests_courier_id_fkey(full_name), order:orders!volt_delivery_requests_order_id_fkey(id,status,payment_status,order_number)`;

function validatePoint(value: any) {
  if (!Number.isFinite(value?.latitude) || Math.abs(value.latitude) > 90 ||
      !Number.isFinite(value?.longitude) || Math.abs(value.longitude) > 180 ||
      typeof value.address !== 'string' || !value.address.trim() || value.address.length > 300) {
    throw new AdminError(400, 'حدّد العنوان والنقطة على الخريطة.');
  }
  return { latitude: value.latitude, longitude: value.longitude, address: value.address.trim() };
}

function project(row: any, role: string) {
  const paymentStatus = row.order?.payment_status;
  const expired = row.expires_at <= new Date().toISOString();
  const state = row.state === 'booked'
    ? row.order?.status === 'cancelled' ? 'cancelled' : paymentStatus === 'paid' ? row.order.status : 'awaiting_payment'
    : expired && ['requested', 'quoted', 'cart'].includes(row.state) ? 'expired' : row.state;
  const visiblePoints = role !== 'courier' || paymentStatus === 'paid';
  return {
    id: row.id, state, amount: row.amount == null ? null : Number(row.amount), description: row.description,
    pickup: visiblePoints ? row.pickup : { address: row.pickup.address },
    destination: visiblePoints ? row.destination : { address: row.destination.address },
    courierName: row.courier?.full_name ?? null,
    courierId: role !== 'courier' && paymentStatus === 'paid' && ['ready', 'with_courier'].includes(row.order?.status) ? row.courier_id : null,
    orderId: row.order_id, orderNumber: row.order?.order_number ?? null,
    expiresAt: row.expires_at,
  };
}

/** Available Sangoub couriers within [radiusMeters] of a point, nearest first. */
async function findNearbyCouriers(latitude: number, longitude: number, radiusMeters: number) {
  const nowIso = new Date().toISOString();
  const client = supabaseAdminClient();

  const [settingsRes, availRes, profilesRes, storeRolesRes, activeOrdersRes, activeVoltRes] = await Promise.all([
    client.from('nearby_dispatch_settings').select('enabled, radius_meters').eq('id', true).maybeSingle(),
    client.from('nearby_courier_availability').select('courier_id, latitude, longitude, expires_at').gt('expires_at', nowIso),
    client.from('profiles').select('id, vehicle_type').eq('role', 'courier').eq('courier_status', 'active').is('store_id', null),
    client.from('user_roles').select('user_id').not('store_id', 'is', null),
    client.from('orders').select('courier_id').not('courier_id', 'is', null).not('status', 'in', '("delivered","cancelled")'),
    client.from('volt_delivery_requests').select('courier_id, state, expires_at').not('courier_id', 'is', null),
  ]);

  const dispatchEnabled = settingsRes.data?.enabled !== false;
  const dispatchRadiusMeters = Number(settingsRes.data?.radius_meters) || 500;
  const eligibleProfiles = new Map<string, string>(
    (profilesRes.data || []).map((p: any) => [String(p.id), String(p.vehicle_type || 'motorcycle')])
  );
  const blockedIds = new Set<string>();
  for (const r of storeRolesRes.data || []) if (r.user_id) blockedIds.add(String(r.user_id));
  for (const o of activeOrdersRes.data || []) if (o.courier_id) blockedIds.add(String(o.courier_id));
  for (const v of activeVoltRes.data || []) {
    if (!v.courier_id) continue;
    const isReserved =
      (['requested', 'quoted', 'cart'].includes(v.state) && v.expires_at > nowIso) ||
      v.state === 'booked';
    if (isReserved) blockedIds.add(String(v.courier_id));
  }

  const candidates: Array<{
    latitude: number;
    longitude: number;
    vehicleType: 'motorcycle' | 'car' | 'bicycle';
    distanceMeters: number;
    etaMinutes: number;
  }> = [];

  for (const row of availRes.data || []) {
    const cid = String(row.courier_id || '');
    if (!cid || !eligibleProfiles.has(cid) || blockedIds.has(cid)) continue;
    const lat = Number(row.latitude);
    const lng = Number(row.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const distanceMeters = Math.round(haversineMeters(latitude, longitude, lat, lng));
    if (distanceMeters > radiusMeters) continue;
    const etaMinutes = Math.max(2, Math.ceil((distanceMeters * 1.3) / ((30 * 1000) / 3600) / 60));
    candidates.push({
      latitude: lat,
      longitude: lng,
      vehicleType: normalizeVehicleType(eligibleProfiles.get(cid)),
      distanceMeters,
      etaMinutes,
    });
  }

  candidates.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return { candidates, dispatchEnabled, dispatchRadiusMeters };
}

const guestSummaryCalls = new Map<string, number>();

/**
 * What a signed-out visitor may see before asking for a courier: how many
 * couriers are near a point and roughly how soon the nearest arrives. No
 * positions, the count is capped and the time is rounded up to 5 minutes,
 * so a visitor cannot locate a courier by probing.
 */
export async function voltNearbySummary(input: any, callerKey: string) {
  const latitude = Number(input?.latitude);
  const longitude = Number(input?.longitude);
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new AdminError(400, 'أدخل إحداثيات صالحة لعرض المناديب القريبين.');
  }
  const now = Date.now();
  if (now - (guestSummaryCalls.get(callerKey) ?? 0) < 5000) {
    throw new AdminError(429, 'انتظر قليلًا قبل التحديث.');
  }
  guestSummaryCalls.set(callerKey, now);
  if (guestSummaryCalls.size > 5000) {
    for (const [key, at] of guestSummaryCalls) if (now - at > 60000) guestSummaryCalls.delete(key);
  }
  const { candidates, dispatchEnabled } = await findNearbyCouriers(latitude, longitude, 5000);
  const nearest = candidates[0];
  return {
    count: Math.min(candidates.length, 9),
    nearestEtaMinutes: nearest ? Math.max(5, Math.ceil(nearest.etaMinutes / 5) * 5) : null,
    dispatchEnabled,
  };
}

export async function voltDelivery(input: any, context: OperationIdentity, geideaEnabled: boolean) {
  const { actor, profile, role, staff } = context;
  const action = input.action;

  if (action === 'volt-nearby-preview') {
    const latitude = Number(input?.latitude);
    const longitude = Number(input?.longitude);
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      throw new AdminError(400, 'أدخل إحداثيات صالحة لعرض المناديب القريبين.');
    }
    const rawRadius = Number(input?.radiusMeters);
    const radiusMeters = Number.isFinite(rawRadius) ? Math.max(500, Math.min(10000, Math.round(rawRadius))) : 5000;
    const { candidates, dispatchEnabled, dispatchRadiusMeters } = await findNearbyCouriers(latitude, longitude, radiusMeters);
    const couriers = candidates.slice(0, 15).map((item, idx) => ({
      id: `c-${idx + 1}`,
      ...item,
    }));

    return { couriers, dispatchEnabled, dispatchRadiusMeters };
  }

  if (!context.verified) throw new AdminError(403, 'أكد بريدك الإلكتروني أو هاتفك أولًا.');
  const isCourierAction = ['volt-courier', 'volt-quote', 'volt-decline', 'volt-picked-up', 'volt-delivered'].includes(action);
  const requiredRole = isCourierAction ? 'courier' : action === 'volt-admin' ? 'admin' : 'employee';
  if (role !== requiredRole) throw new AdminError(403, 'حسابك غير مصرح له بهذه العملية.');
  if (isCourierAction) {
    requireOperationalAccess(context);
    if (staff?.storeId || profile?.store_id || profile?.courier_status !== 'active') {
      if (action === 'volt-courier') return { requests: [] };
      throw new AdminError(403, 'العملية لمناديب سنجوب المعتمدين غير التابعين لمتجر.');
    }
  }

  const client = supabaseAdminClient();
  if (['volt-customer', 'volt-courier', 'volt-admin'].includes(action)) {
    let query = client.from('volt_delivery_requests').select(selectRequest).order('updated_at', { ascending: false });
    if (role === 'employee') query = query.eq('customer_id', actor.uid);
    if (role === 'courier') query = query.eq('courier_id', actor.uid).in('state', ['requested', 'quoted', 'cart', 'booked']);
    const { data, error } = await query.limit(role === 'admin' ? 30 : 20);
    if (error) throw new AdminError(503, 'تعذر تحميل طلبات فولت.');
    const requests = (data ?? []).map(row => project(row, role));
    return { requests: role === 'courier' ? requests.filter(row => ['requested', 'quoted', 'cart', 'awaiting_payment', 'ready', 'with_courier'].includes(row.state)) : requests };
  }

  const requestId = input.requestId;
  if (typeof requestId !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requestId)) {
    throw new AdminError(400, 'مرجع طلب فولت غير صالح.');
  }
  const operation = action === 'volt-pay' ? 'book' : action.slice(5);
  const args: Record<string, unknown> = { p_action: operation, p_actor: actor.uid, p_request: requestId };
  if (action === 'volt-request' || action === 'volt-retry') {
    let source = input;
    if (action === 'volt-retry') {
      const { data, error } = await client.from('volt_delivery_requests').select('pickup,destination,description')
        .eq('id', requestId).eq('customer_id', actor.uid).maybeSingle();
      if (error) throw new AdminError(503, 'تعذر تحميل عناوين الرحلة.');
      if (!data) throw new AdminError(404, 'طلب فولت غير متاح لهذا الحساب.');
      source = data;
    }
    const pickup = validatePoint(source.pickup);
    const destination = validatePoint(source.destination);
    const description = typeof source.description === 'string' ? source.description.trim() : '';
    if (description.length < 3 || description.length > 300) throw new AdminError(400, 'اكتب وصفًا مختصرًا للغرض المطلوب توصيله.');
    if (pickup.latitude === destination.latitude && pickup.longitude === destination.longitude) {
      throw new AdminError(400, 'اختر نقطتين مختلفتين للاستلام والتسليم.');
    }
    const { data, error } = await client.from('delivery_service_coverage').select('config').eq('id', true).single();
    const zones = readServiceZonesConfig(data?.config);
    if (error || !zones) throw new AdminError(503, 'تعذر التحقق من مناطق خدمة سنجوب.');
    if (![pickup, destination].every(point => findMatchingServiceZone(point.latitude, point.longitude, zones).matchedZone)) {
      throw new AdminError(400, 'نقطتا الاستلام والتسليم يجب أن تكونا داخل مناطق التغطية.');
    }
    Object.assign(args, { p_pickup: pickup, p_destination: destination, p_description: description });
  }
  if (action === 'volt-quote') {
    if (typeof input.amount !== 'number' || !Number.isFinite(input.amount) || input.amount < 1 ||
        input.amount > 10000 || Math.abs(input.amount * 100 - Math.round(input.amount * 100)) > 1e-7) {
      throw new AdminError(400, 'أدخل سعرًا صالحًا بالجنيه المصري.');
    }
    args.p_amount = input.amount;
  }
  if (action === 'volt-pay') {
    if (!geideaEnabled || !GeideaGateway.isConfigured()) throw new AdminError(503, 'الدفع بالبطاقة غير متاح الآن.');
    args.p_customer_name = profile?.full_name || actor.name || 'عميل سنجوب';
    args.p_customer_phone = profile?.phone || actor.phone_number || '';
  }
  const { data, error } = await client.rpc('sangoub_volt_action', args);
  if (error || !data) throw new AdminError(503, 'تعذر حفظ طلب فولت حاليًا.');
  if (data.error) {
    const [status, message] = errors[data.error] ?? errors.NOT_AVAILABLE;
    throw new AdminError(status, message);
  }
  if (action === 'volt-pay') {
    // The Flutter app asks Geidea to return through the app deep link.
    const payment = await ensureOrderPayment(data.orderId, actor.email || '', actor.uid, input.returnToApp === true);
    return { orderId: data.orderId, ...payment };
  }
  return { ok: true };
}
