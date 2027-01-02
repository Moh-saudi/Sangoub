import { courierApprovalError } from '../../src/validation/accounts.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { portalOrderActions, portalOrders } from '../portalOrders.ts';
import { merchantTracking, merchantTrackingOverview } from '../merchantTracking.ts';
import { advanceStoreTicket } from '../storeTicket.ts';
import { inspectTickets, notifyIssueReported, notifyIssueResolved, notifyItemsRemoved } from '../storeIssues.ts';
import { removeMissingItems } from '../missingItems.ts';
import { storePrint, storePrintActions } from '../storePrint.ts';
import { recordStaffEvent, staffLog, staffLogActions } from '../staffLog.ts';
import { broadcastOrderToNearbyCouriers, nearbyDispatch, nearbyDispatchActions, readDispatchSettings, storeDispatch, storeDispatchActions } from '../nearbyDispatch.ts';
import { handover, handoverActions } from '../handoverCode.ts';
import { classifyPresence, isCourierVisibleOnLiveMap, readLocationStatus, readPresencePoint, recordCourierPresence, summarizeCourierDispatchStats, summarizeDispatchSearches, type PresenceRow } from '../courierPresence.ts';
import { courierAccount } from '../courierAccount.ts';
import { courierHere, courierMissed } from '../courierMissed.ts';
import { voltActions, voltDelivery, voltNearbySummary } from '../voltDelivery.ts';
import { createHash } from 'node:crypto';
import { merchantActions, merchantAction } from '../merchantActions.ts';
import { AdminError, adminError, validId } from '../adminRequest.ts';
import { readyOrderCouriers } from '../notificationAudience.ts';
import { mobileCors } from '../mobileCors.ts';
import { operationIdentity, requireOperationalAccess, resolveAuthorizedStoreId, rolloutReady } from '../operations.ts';
import { sendCustomerOrderStage, sendPushToUsers } from './notifications.ts';

/** The customer notification stage for an order status, if it has one. */
export function orderNotificationStage(status: string): 'preparing' | 'ready' | 'with_courier' | 'delivered' | 'cancelled' | null {
 switch (status) {
  case 'preparing': case 'ready': case 'delivered': return status;
  case 'picked_up': case 'with_courier': return 'with_courier';
  case 'cancelled': case 'canceled': return 'cancelled';
  default: return null;
 }
}

async function notifyCouriersOrderReady(orderId: string, actorId?: string) {
 const client = supabaseAdminClient();
 const { data: order } = await client.from('orders').select('restaurant_name,store_id,store_ids').eq('id', orderId).maybeSingle();
 if (!order) return;
 const dispatchSettings = await readDispatchSettings(client).catch(() => ({
  enabled: true, radiusMeters: 5000, includeStoreCouriers: false, broadcastAll: false,
 }));
 if (dispatchSettings.enabled && dispatchSettings.broadcastAll && actorId && order.store_id) {
  const broadcastResult = await broadcastOrderToNearbyCouriers(client, orderId, order.store_id, actorId)
   .catch(error => {
    console.warn('Broadcast nearby dispatch failed:', error);
    return null;
   });
  // Every courier who can take the order has been asked, and the server keeps
  // searching. The rest are on a trip, too far or over the cash limit.
  if (broadcastResult?.ok) return;
 }
 const { data: couriers, error } = await client.from('profiles').select('id,store_id').in('role', ['courier', 'store_courier']).eq('courier_status', 'active').eq('off_duty', false);
 if (error) throw error;
 if (!couriers?.length) return;
 const { data: assignments, error: rolesError } = await client.from('user_roles').select('user_id,role_id,store_id')
  .in('user_id', couriers.map(courier => courier.id));
 if (rolesError) throw rolesError;
 const storeIds = [order.store_id, ...(Array.isArray(order.store_ids) ? order.store_ids : [])].filter(Boolean);
 const courierIds = readyOrderCouriers(storeIds, couriers, assignments || [], dispatchSettings.includeStoreCouriers);
 if (!courierIds.length) return;
 await sendPushToUsers(courierIds, {
  title: 'طلب جديد جاهز للتوصيل',
  body: `طلب جاهز للاستلام من ${order?.restaurant_name || 'المتجر'}.`,
  type: 'operational', targetScreen: 'courier-tasks', targetId: orderId,
  data: { orderId },
 }, { lastPhoneOnly: true });
}

/** Tells the courier an order was handed to them; once per order and courier, and not when they accepted it themselves. */
async function notifyAssignedCourier(orderId: string, courierId: string) {
 const client = supabaseAdminClient();
 const { data: earlier } = await client.from('notifications').select('id')
  .eq('user_id', courierId).eq('target_screen', 'courier-tasks').contains('data', { orderId })
  // An offer of this order is not the news that it is now theirs.
  .is('data->>nearbyRequest', null).limit(1);
 if (earlier?.length) return;
 const { data: accepted } = await client.from('nearby_dispatch_requests').select('id')
  .eq('order_id', orderId).eq('courier_id', courierId).eq('status', 'accepted').limit(1);
 if (accepted?.length) return;
 const { data: order } = await client.from('orders').select('order_number,restaurant_name').eq('id', orderId).maybeSingle();
 await sendPushToUsers([courierId], {
  title: `مهمة توصيل جديدة #${order?.order_number || orderId.slice(0, 8)}`,
  body: `أُسند إليك طلب للاستلام من ${order?.restaurant_name || 'المتجر'}.`,
  type: 'operational', targetScreen: 'courier-tasks', targetId: orderId,
  data: { orderId },
 });
}

export default async function handler(req: any, res: any) {
 res.setHeader('Cache-Control','no-store');
 if (mobileCors(req,res)) return;
 if (req.method !== 'POST') return res.status(405).json({error:'Method not allowed'});
 try {
  const input = req.body || {};
  // Signed-out visitors may see how many couriers are near a point, never
  // where they are; everything else below needs a signed-in account.
  if (input.action === 'volt-nearby-summary') {
   const address = String(req.headers?.['cf-connecting-ip'] || req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
   const caller = createHash('sha256').update(address).digest('hex');
   return res.status(200).json(await voltNearbySummary(input, caller));
  }
  const context = await operationIdentity(req);
  const {actor,role,staff} = context;
  if (voltActions.has(input.action)) {
   return res.status(200).json(await voltDelivery(input, context, req.geideaEnabled !== false));
  }
  if (nearbyDispatchActions.includes(input.action)) {
   return res.status(200).json(await nearbyDispatch(input, context, req.waitUntil));
  }
  if (storeDispatchActions.includes(input.action)) {
   return res.status(200).json(await storeDispatch(input, context));
  }
  if (storePrintActions.includes(input.action)) {
   requireOperationalAccess(context);
   return res.status(200).json(await storePrint(input, context));
  }
  if (staffLogActions.includes(input.action)) {
   requireOperationalAccess(context);
   return res.status(200).json(await staffLog(input, context));
  }
  if (handoverActions.includes(input.action)) {
   return res.status(200).json(await handover(input, context));
  }
  if (input.action === 'profile') {
   let store: any = null;
   let stores: any[] = [];
   const allowedStoreIds: string[] = role === 'restaurant'
    ? (Array.isArray(staff?.storeIds) && staff.storeIds.length > 0 ? staff.storeIds : (staff?.storeId ? [staff.storeId] : []))
    : [];
   if (role === 'restaurant' && allowedStoreIds.length > 0) {
    const {data,error} = await supabaseAdminClient().from('stores').select('id,name,category,status,logo_url,logo_key,logo').in('id',allowedStoreIds);
    if (error) throw new AdminError(503,'تعذر قراءة المتجر.');
    const fetched = Array.isArray(data) ? data : [];
    const orderMap = new Map(fetched.map((row: any) => [row.id, row]));
    stores = allowedStoreIds.map((id: string) => orderMap.get(id)).filter(Boolean);
    store = stores[0] || fetched[0] || null;
   }
   return res.status(200).json({uid:actor.uid,role,duty:role==='restaurant'?staff?.duty||'manager':null,storeId:staff?.storeId||null,storeIds:allowedStoreIds,
    store:store?{id:store.id,name:store.name,logoUrl:store.logo_url||store.logo_key||store.logo||null,category:store.category,status:store.status,preparationType:store.category==='supermarket'?'picking':'kitchen'}:null,
    stores:stores.map((s: any)=>({id:s.id,name:s.name,category:s.category,status:s.status,preparationType:s.category==='supermarket'?'picking':'kitchen'})),
    courierStatus:role==='courier'?staff?.courierStatus||null:null,courierApprovalError:role==='courier'?courierApprovalError(staff,context.profile):null,
    displayName:context.profile?.full_name||actor.name||'',needsVerification:!context.verified,
    destination:role==='admin'?'admin_web':role==='restaurant'?'store_preparation':role==='courier'?'courier_tasks':'customer_home',
    capabilities:['operations_v2'],rolloutReady:rolloutReady(),requiresStoreAssignment:role==='restaurant'&&!store});
  }
  if (input.action === 'notify-order-stage') {
   // The dashboards change order status directly in Supabase; this sends the
   // phone notification for the order's current stage. Each stage is sent at
   // most once, so repeated calls are harmless.
   requireOperationalAccess(context);
   if (!/^[0-9a-f-]{36}$/i.test(input.orderId||'')) throw new AdminError(400,'معرّف الطلب غير صالح.');
   const {data:order,error} = await supabaseAdminClient().from('orders')
    .select('id,status,store_id,store_ids,courier_id').eq('id',input.orderId).maybeSingle();
   if (error) throw new AdminError(503,'تعذر قراءة الطلب.');
   if (!order) throw new AdminError(404,'الطلب غير موجود.');
   const stores: string[] = [order.store_id, ...(Array.isArray(order.store_ids) ? order.store_ids : [])].filter(Boolean);
   const allowedStoreIds: string[] = Array.isArray(staff?.storeIds) && staff.storeIds.length > 0
    ? staff.storeIds
    : (staff?.storeId ? [staff.storeId] : []);
   const allowed = role === 'admin'
    || (role === 'restaurant' && allowedStoreIds.some((sid: string) => stores.includes(sid)))
    || (role === 'courier' && order.courier_id === actor.uid);
   if (!allowed) throw new AdminError(403,'هذا الطلب ليس ضمن طلباتك.');
   if (order.courier_id && order.courier_id !== actor.uid) {
    await notifyAssignedCourier(order.id, order.courier_id).catch(error => console.warn('Assigned courier notification failed:', error));
   }
   const stage = orderNotificationStage(order.status);
   if (!stage) return res.status(200).json({ok:true,sent:false});
   const sent = await sendCustomerOrderStage(order.id, stage);
   if (sent && stage === 'ready' && !order.courier_id) {
    await notifyCouriersOrderReady(order.id, actor.uid).catch(error => console.warn('Ready order courier notification failed:', error));
   }
   return res.status(200).json({ok:true,sent:Boolean(sent),stage});
  }
  if (input.action === 'admin-couriers-live') {
   requireOperationalAccess(context);
   if (role !== 'admin') throw new AdminError(403, 'خريطة المناديب للإدارة فقط.');
   const client = supabaseAdminClient();
   const nowMs = Date.now();
   const nowIso = new Date(nowMs).toISOString();
   const [profilesRes, rolesRes, locationsRes, availabilityRes, presenceRes, dispatchSettingsRes, activeOrdersRes, devicesRes, dispatchReqRes, searchesRes, openOffersRes] = await Promise.all([
    client.from('profiles').select('id,full_name,phone,avatar_url,role,store_id,courier_status,vehicle_type,vehicle_plate,off_duty'),
    client.from('user_roles').select('user_id,store_id,roles(name_en,name_ar)'),
    client.from('courier_locations').select('courier_id,latitude,longitude,is_online,updated_at'),
    client.from('nearby_courier_availability').select('courier_id,latitude,longitude,expires_at').gt('expires_at', nowIso),
    client.from('courier_presence').select('*'),
    client.from('nearby_dispatch_settings').select('radius_meters,enabled').eq('id', true).maybeSingle(),
    client.from('orders').select('courier_id').in('status', ['assigned', 'picked_up', 'with_courier']).not('courier_id', 'is', null),
    client.from('notification_devices').select('user_id,enabled,muted').eq('enabled', true),
    client.from('nearby_dispatch_requests').select('courier_id,status,expires_at,push_status').order('created_at', { ascending: false }).limit(2000),
    client.from('nearby_dispatch_searches').select('order_id,status,step,started_at').in('status', ['searching', 'exhausted']).order('started_at', { ascending: false }).limit(200),
    client.from('nearby_dispatch_requests').select('order_id').eq('status', 'pending').gt('expires_at', nowIso).limit(5000),
   ]);
   let dispatchRequests: any[] = [];
   if (!dispatchReqRes.error && Array.isArray(dispatchReqRes.data)) {
    dispatchRequests = dispatchReqRes.data;
   } else if (dispatchReqRes.error) {
    const fallbackReq = await client.from('nearby_dispatch_requests').select('courier_id,status,expires_at').limit(2000);
    if (!fallbackReq.error && Array.isArray(fallbackReq.data)) dispatchRequests = fallbackReq.data;
   }
   const activeOrderCourierIds = new Set<string>(
    (activeOrdersRes.error ? [] : activeOrdersRes.data || []).map((o: any) => String(o.courier_id || '')).filter(Boolean),
   );
   // Missing before the presence table exists; the map then works as before.
   const presenceById = new Map<string, PresenceRow>(
    (presenceRes.error ? [] : presenceRes.data || []).map((row: any) => [String(row.courier_id), row as PresenceRow]),
   );
   if (profilesRes.error || rolesRes.error) {
    throw new AdminError(503, 'تعذر تحميل بيانات المناديب.');
   }

   const profileById = new Map<string, any>((profilesRes.data || []).map((p: any) => [String(p.id), p]));
   const courierRoleMap = new Map<string, { storeId: string }>();
   for (const r of rolesRes.data || []) {
    const rel = Array.isArray(r.roles) ? r.roles[0] : r.roles;
    const roleName = String(rel?.name_en || rel?.name_ar || '').trim().toLowerCase();
    if (['fleet courier', 'store in-house courier', 'courier', 'store_courier', 'مندوب توصيل', 'مندوب أسطول', 'مندوب سنجوب', 'مندوب متجر'].includes(roleName)) {
     const uid = String(r.user_id || '');
     if (uid && !courierRoleMap.has(uid)) {
      courierRoleMap.set(uid, { storeId: String(r.store_id || '') });
     }
    }
   }

   const locationById = new Map<string, any>((locationsRes.data || []).map((l: any) => [String(l.courier_id), l]));
   const availabilityById = new Map<string, any>((availabilityRes.data || []).map((a: any) => [String(a.courier_id), a]));

   const courierIds = new Set<string>([...courierRoleMap.keys()]);
   for (const p of profilesRes.data || []) {
    if (['courier', 'store_courier'].includes(String(p.role || '').trim().toLowerCase()) && p.id) courierIds.add(String(p.id));
   }

   const isValidCoord = (lat: unknown, lng: unknown) =>
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng)) &&
    Math.abs(Number(lat)) <= 90 &&
    Math.abs(Number(lng)) <= 180;

   const visibleCourierIds = Array.from(courierIds).filter((id) => {
    const p = profileById.get(id);
    return isCourierVisibleOnLiveMap(p?.courier_status, activeOrderCourierIds.has(id));
   });
   const dispatchSummaryById = summarizeCourierDispatchStats({
    courierIds: visibleCourierIds,
    devices: devicesRes.error ? [] : devicesRes.data || [],
    requests: dispatchRequests,
    nowMs,
   });

   const couriers = visibleCourierIds.map((id) => {
    const p = profileById.get(id) || {};
    const rMeta = courierRoleMap.get(id);
    const loc = locationById.get(id);
    const avail = availabilityById.get(id);

    const hasValidAvail = Boolean(avail && isValidCoord(avail.latitude, avail.longitude) && avail.expires_at > nowIso);
    const hasValidLoc = Boolean(loc && isValidCoord(loc.latitude, loc.longitude));
    const locUpdatedMs = loc?.updated_at ? new Date(loc.updated_at).getTime() : 0;
    const isTrackingLive = Boolean(hasValidLoc && loc?.is_online === true && nowMs - locUpdatedMs <= 15 * 60 * 1000);
    const isAvailableNearby = hasValidAvail;

    let latitude: number | null = null;
    let longitude: number | null = null;
    let locationSource: 'available' | 'live' | 'last_known' | null = null;
    let locationUpdatedAt: string | null = null;

    if (isTrackingLive && hasValidAvail) {
     const availTime = avail?.expires_at ? new Date(avail.expires_at).getTime() - 2 * 60 * 1000 : 0;
     if (locUpdatedMs >= availTime) {
      latitude = Number(loc.latitude);
      longitude = Number(loc.longitude);
      locationSource = 'live';
      locationUpdatedAt = loc.updated_at || null;
     } else {
      latitude = Number(avail.latitude);
      longitude = Number(avail.longitude);
      locationSource = 'available';
      locationUpdatedAt = avail.expires_at || null;
     }
    } else if (isTrackingLive) {
     latitude = Number(loc.latitude);
     longitude = Number(loc.longitude);
     locationSource = 'live';
     locationUpdatedAt = loc.updated_at || null;
    } else if (hasValidAvail) {
     latitude = Number(avail.latitude);
     longitude = Number(avail.longitude);
     locationSource = 'available';
     locationUpdatedAt = avail.expires_at || null;
    } else if (hasValidLoc) {
     latitude = Number(loc.latitude);
     longitude = Number(loc.longitude);
     locationSource = 'last_known';
     locationUpdatedAt = loc.updated_at || null;
    }

    const storeId = String(rMeta?.storeId || p.store_id || '');
    const offDuty = p.off_duty === true;
    const isStoreCourierOnDuty = Boolean(storeId) && !offDuty;
    const presence = presenceById.get(id);
    const presenceState = classifyPresence(presence, nowMs, { isStoreCourierOnDuty });
    const presenceHasPoint = Boolean(presence && isValidCoord(presence.latitude, presence.longitude) && presence.location_at);
    if (presenceHasPoint && (!locationUpdatedAt || new Date(presence!.location_at!).getTime() > new Date(locationUpdatedAt).getTime() - 1000)) {
     latitude = Number(presence!.latitude);
     longitude = Number(presence!.longitude);
     locationUpdatedAt = presence!.location_at;
     locationSource = presenceState.state === 'moving' || presenceState.state === 'stopped' ? 'live' : 'last_known';
    }

    return {
     id,
     name: String(p.full_name || '').trim() || 'مندوب سنجوب',
     phone: String(p.phone || '').trim(),
     avatarUrl: p.avatar_url || null,
     storeId,
     offDuty,
     courierStatus: String(p.courier_status || 'pending'),
     vehicleType: String(p.vehicle_type || 'motorcycle'),
     vehiclePlate: String(p.vehicle_plate || ''),
     latitude,
     longitude,
     locationSource,
     locationUpdatedAt,
     isAvailableNearby,
     isTrackingLive,
     isOnline: isAvailableNearby || isTrackingLive || (isStoreCourierOnDuty && (presenceState.state === 'moving' || presenceState.state === 'stopped')),
     presence: presenceState.state,
     receiving: presence?.receiving ?? null,
     receivingChangedAt: presence?.receiving_changed_at ?? null,
     stoppedSince: presenceState.stoppedSince,
     lastSeenAt: presence?.last_seen_at ?? null,
     speedKmh: presence?.speed != null && presenceState.state === 'moving' ? Math.round(Number(presence.speed) * 3.6) : null,
     accuracyMeters: presence?.accuracy != null ? Math.round(Number(presence.accuracy)) : null,
     appVersion: presence?.app_version ?? null,
     locationStatus: presence?.location_status ?? null,
     pushReachability: dispatchSummaryById.get(id)?.pushReachability ?? 'no_device',
     dispatchStats: dispatchSummaryById.get(id)?.dispatchStats ?? {
      total: 0, reached: 0, notReached: 0, accepted: 0, declined: 0, takenByOther: 0, expired: 0, pending: 0,
     },
    };
   });

   const dispatchRadiusMeters = !dispatchSettingsRes.error && Number(dispatchSettingsRes.data?.radius_meters) > 0
    ? Number(dispatchSettingsRes.data.radius_meters)
    : 5000;

   const dispatchSearches = summarizeDispatchSearches(
    searchesRes.error ? [] : searchesRes.data || [], openOffersRes.error ? [] : openOffersRes.data || []);

   return res.status(200).json({ couriers, updatedAt: nowIso, dispatchRadiusMeters, dispatchSearches });
  }
  if (input.action === 'courier-account' || input.action === 'courier-duty') {
   return res.status(200).json(await courierAccount(input, context));
  }
  if (input.action === 'courier-missed') {
   return res.status(200).json(await courierMissed(input, context));
  }
  if (input.action === 'courier-presence') {
   requireOperationalAccess(context);
   if (role !== 'courier') throw new AdminError(403,'هذه العملية متاحة لحساب المندوب فقط.');
   // A heartbeat while the app runs: it never turns receiving on, and carries
   // a location only while the courier is receiving orders.
   const client = supabaseAdminClient();
   const { data: profile } = await client.from('profiles').select('store_id,off_duty').eq('id', actor.uid).maybeSingle();
   const isOffDuty = profile?.off_duty === true;
   const isStoreOnDuty = Boolean(profile?.store_id) && !isOffDuty;
   const receiving = isOffDuty
    ? false
    : isStoreOnDuty
     ? true
     : input.receiving === true
      ? undefined
      : false;
   const point = !isOffDuty && (input.receiving === true || isStoreOnDuty)
    ? readPresencePoint(input.coordinates)
    : null;
   await recordCourierPresence(client, actor.uid, {
    receiving,
    point,
    appVersion: typeof input.appVersion === 'string' ? input.appVersion : null,
    locationStatus: readLocationStatus(input.locationStatus),
   });
   await courierHere(client, actor.uid, req.waitUntil);
   return res.status(200).json({ok:true});
  }
  if (input.action === 'courier-location') {
   requireOperationalAccess(context);
   if (role !== 'courier') throw new AdminError(403,'تحديث الموقع متاح لحساب المندوب فقط.');
   validId(input.orderId);
   const point = input.coordinates;
   if (!point || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || Math.abs(point.latitude)>90 || Math.abs(point.longitude)>180 || typeof input.active!=='boolean') throw new AdminError(400,'بيانات الموقع غير صالحة.');
   const client = supabaseAdminClient();
   const {data:order,error:orderError} = await client.from('orders').select('id,courier_id,status').eq('id',input.orderId).maybeSingle();
   if (orderError) throw new AdminError(503,'تعذر التحقق من إسناد الطلب.');
   if (!order) throw new AdminError(404,'الطلب غير موجود.');
   if (order.courier_id!==actor.uid) throw new AdminError(403,'هذا الطلب غير مسند إلى حسابك.');
   if (input.active && !['accepted','preparing','ready','assigned','picked_up','with_courier'].includes(order.status)) throw new AdminError(409,'لا يمكن تتبع هذا الطلب في حالته الحالية.');
   const {error} = await client.from('courier_locations').upsert({courier_id:actor.uid,latitude:point.latitude,longitude:point.longitude,is_online:input.active,updated_at:new Date().toISOString()},{onConflict:'courier_id'});
   if (error) throw new AdminError(503,'تعذر حفظ موقع المندوب.');
   await recordCourierPresence(client, actor.uid, { point: readPresencePoint(point) });
   await courierHere(client, actor.uid, req.waitUntil);
   return res.status(200).json({ok:true});
  }
  if (input.action==='store-stage') {
   requireOperationalAccess(context);
   if (role!=='restaurant') throw new AdminError(403,'هذه العملية متاحة للتاجر المرتبط بالمتجر.');
   const targetStoreId = resolveAuthorizedStoreId(context, input.storeId);
   validId(input.orderId);
   if (!['preparing','ready'].includes(input.next)) throw new AdminError(400,'مرحلة التجهيز غير صالحة.');
   const result = await advanceStoreTicket(input.orderId, targetStoreId, actor.uid, input.next);
   if (result.orderStatus === 'preparing' || result.orderStatus === 'ready') {
    const customerNotice = sendCustomerOrderStage(input.orderId, result.orderStatus)
     .catch(error => console.warn('Store stage customer notification failed:', error));
    if (req.waitUntil) req.waitUntil(customerNotice);
    else await customerNotice;
   }
   if (result.ticket && input.next==='ready' && result.orderStatus==='ready') {
    const notifyCouriers = notifyCouriersOrderReady(input.orderId, actor.uid)
     .catch(error => console.warn('Ready order courier notification failed:', error));
    if (req.waitUntil) req.waitUntil(notifyCouriers);
    else await notifyCouriers;
   }
   return res.status(200).json(result);
  }
  if (input.action==='merchant-tracking') return res.status(200).json(await merchantTracking(input,context));
  if (input.action==='merchant-tracking-overview') return res.status(200).json(await merchantTrackingOverview(input,context));
  if (portalOrderActions.includes(input.action) || input.action === 'pickup' || input.action === 'depart') {
   const action = input.action === 'pickup' ? 'courier-pickup'
     : input.action === 'depart' ? 'courier-depart' : input.action;
   const result = await portalOrders({...input, action}, context);
   if (action === 'courier-depart') {
    const notice = sendCustomerOrderStage(input.orderId, 'with_courier')
      .catch(error => console.warn('Courier departure notification failed:', error));
    if (req.waitUntil) req.waitUntil(notice);
    else await notice;
   }
   return res.status(200).json(result);
  }
  if (merchantActions.includes(input.action)) {
   const result = await merchantAction(input, context);
   if (input.action === 'legacy-prepare' &&
       (result.orderStatus === 'preparing' || result.orderStatus === 'ready')) {
    const notice = sendCustomerOrderStage(input.id, result.orderStatus)
      .catch(error => console.warn('Fulfillment transition push failed:', error));
    if (req.waitUntil) req.waitUntil(notice);
    else await notice;
    if (result.orderStatus === 'ready') {
     const notifyCouriers = notifyCouriersOrderReady(input.id, actor.uid)
      .catch(error => console.warn('Ready order courier notification failed:', error));
     if (req.waitUntil) req.waitUntil(notifyCouriers);
     else await notifyCouriers;
    }
   }
   return res.status(200).json(result);
  }
  if (input.action==='cancel') {
   if (!context.verified) throw new AdminError(403,'أكد بريدك الإلكتروني أو هاتفك أولًا.');
   if (!/^[0-9a-f-]{36}$/i.test(input.orderId||'')) throw new AdminError(400,'معرّف الطلب غير صالح.');
   const {data,error} = await supabaseAdminClient().rpc('cancel_sangoub_order',{p_order_id:input.orderId,p_customer_id:actor.uid});
   if (error) {
    if (error.message?.includes('ORDER_NOT_FOUND')) throw new AdminError(404,'الطلب غير موجود.');
    if (error.code==='23514') throw new AdminError(409,'بدأ تحضير الطلب أو تم دفعه إلكترونيًا؛ تواصل مع الدعم لمراجعته.');
    throw new AdminError(503,'تعذر إلغاء الطلب.');
   }

   const cancellationNotice = sendCustomerOrderStage(input.orderId, 'cancelled')
     .catch(error => console.warn('Cancellation notification failed:', error));
   if (req.waitUntil) req.waitUntil(cancellationNotice);
   else await cancellationNotice;

   return res.status(200).json(data||{ok:true});
  }
  if (input.action==='list') return res.status(200).json(await portalOrders({...input,action:'portal-active'},context));
  if (input.action==='inspect') {
   requireOperationalAccess(context);
   if (role!=='admin') throw new AdminError(403,'المتابعة الشاملة للإدارة فقط.');
   if (input.orderId!==undefined && !/^[0-9a-f-]{36}$/i.test(input.orderId||'')) throw new AdminError(400,'معرّف الطلب غير صالح.');
   return res.status(200).json({tickets:await inspectTickets(input.orderId)});
  }
  if (input.action==='remove-missing-items') {
   requireOperationalAccess(context);
   if (role!=='admin') throw new AdminError(403,'تعديل الطلب للإدارة فقط.');
   validId(input.orderId);
   validId(input.storeId);
   const change = await removeMissingItems(input, actor.uid);
   if (input.preview !== true) {
    const notice = notifyItemsRemoved(input.orderId, input.storeId, change)
      .catch(error => console.warn('Removed items notification failed:', error));
    if (req.waitUntil) req.waitUntil(notice);
    else await notice;
   }
   return res.status(200).json({ok:true,oldTotal:change.oldTotal,total:change.total,names:change.names});
  }
  if (['prepare','report-issue','resolve-issue'].includes(input.action)) {
   requireOperationalAccess(context);
   if (!/^[0-9a-f-]{36}$/i.test(input.orderId||'') || !/^[0-9a-f-]{36}$/i.test(input.storeId||'')) throw new AdminError(400,'مرجع الطلب أو المتجر غير صالح.');
   if (input.action==='prepare' && !['preparing','ready'].includes(input.next)) throw new AdminError(400,'حالة التحضير غير صالحة.');
   if (input.action!=='prepare' && (typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500)) throw new AdminError(400,'اكتب وصف المشكلة أو نتيجة المراجعة.');
   const {data,error} = await supabaseAdminClient().rpc('update_sangoub_fulfillment',{
    p_order_id:input.orderId,p_store_id:input.storeId,p_actor_id:actor.uid,p_action:input.action,p_next:input.next||null,
    p_checked_item_ids:Array.isArray(input.checkedItemIds)?input.checkedItemIds:[],p_reason:input.reason?.trim()||null,
   });
   if (error) {
    if (error.message?.includes('ORDER_NOT_FOUND')||error.message?.includes('FULFILLMENT_NOT_FOUND')) throw new AdminError(404,'الطلب أو تذكرة المتجر غير موجودة.');
    if (error.code==='42501') throw new AdminError(403,'حسابك غير مصرح له بإدارة تذكرة هذا المتجر.');
    if (error.code==='40001'||error.code==='23514') throw new AdminError(409,'تغيرت حالة الطلب أو لم يعد متاحًا لهذه العملية.');
    if (error.code==='22023') throw new AdminError(400,'راجع الأصناف المؤكدة أو بيانات الملاحظة.');
    throw new AdminError(503,'تعذر تحديث تذكرة الطلب.');
   }

   if (input.action === 'prepare') {
    await recordStaffEvent({ storeId: input.storeId, orderId: input.orderId, actorId: actor.uid, action: input.next === 'ready' ? 'ready' : 'accepted' });
    const notice = sendCustomerOrderStage(input.orderId, input.next)
      .catch(error => console.warn('Fulfillment transition push failed:', error));
    if (req.waitUntil) req.waitUntil(notice);
    else await notice;
    if (input.next === 'ready' && data?.orderStatus === 'ready') {
     const notifyCouriers = notifyCouriersOrderReady(input.orderId, actor.uid)
      .catch(error => console.warn('Ready order courier notification failed:', error));
     if (req.waitUntil) req.waitUntil(notifyCouriers);
     else await notifyCouriers;
    }
   } else {
    const notify = input.action === 'report-issue' ? notifyIssueReported : notifyIssueResolved;
    const notice = notify(input.orderId, input.storeId, input.reason.trim())
      .catch(error => console.warn('Order issue notification failed:', error));
    if (req.waitUntil) req.waitUntil(notice);
    else await notice;
   }

   return res.status(200).json(data||{ok:true});
  }
  throw new AdminError(400,'عملية تشغيل غير معروفة.');
 } catch (error) { return adminError(res,error); }
}
