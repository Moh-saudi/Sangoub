import { createClient } from '@supabase/supabase-js';
import { randomInt } from 'node:crypto';
import { checkoutQuoteHash } from '../checkoutQuote.ts';
import { productCandidateIds } from '../productIdentity.ts';
import { supabaseIdentity } from '../supabaseIdentity.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { changeOrderPayment, ensureOrderPayment, isOrderPaymentMethod } from '../orderPayments.ts';
import { buildOrder, OrderValidationError } from '../orderBuilder.ts';
import { readServiceZonesConfig } from '../../src/utils/serviceZones.ts';
import { mobileCors } from '../mobileCors.ts';
import { GeideaGateway, ChatAmanGateway } from '../integrations.ts';
import { CASH_PAYMENT_LIMIT_ERROR, CASH_PAYMENT_LIMIT_MESSAGE } from '../../src/utils/paymentPolicy.ts';
import { sendCustomerOrderStage, sendPushToUsers } from './notifications.ts';
import { customerOrderRating, saveCustomerOrderRating, CustomerRatingError } from '../customerOrderRating.ts';
import { decodeTransferReceipt, instapayPaymentLink, isTransferPayment, putTransferReceipt, readTransferReceipt, walletPaymentNumber } from '../transferPayments.ts';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://tvnsqatkaqyubeznhnmu.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_9ORqYV9HK0AbacKtYSRZiA_K7hcJ4yI';
// Postgres UUID columns also contain legacy IDs without RFC version/variant bits.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_ORDER_SELECT = '*,order_items(*,product:products!order_items_product_id_fkey(image_url)),stores!orders_store_id_fkey(name,logo,logo_url,latitude,longitude)';

const appOrderStatus = (status: string) => status === 'assigned' ? 'ready'
  : status === 'picked_up' ? 'with_courier'
  : status === 'pending' || status === 'accepted' ? 'received' : status;

async function savedCheckout<T extends { id: string; paymentMethod: string }>(order: T, actor: { uid: string; email?: string }, geideaEnabled: boolean, returnToApp: boolean) {
  const payment = order.paymentMethod === 'geidea'
    ? geideaEnabled
      ? await ensureOrderPayment(order.id, actor.email || '', actor.uid, returnToApp)
      : { error: 'الدفع الإلكتروني غير متاح حاليًا.' }
    : null;
  return {
    order,
    requiresPaymentRedirect: Boolean(payment?.redirectUrl),
    redirectUrl: payment?.redirectUrl || null,
    sessionId: payment?.sessionId || null,
    paymentError: payment?.error || null,
  };
}

function mapSupabaseOrder(order: any) {
  return {
    id: order.id,
    profileId: order.customer_id,
    profileName: order.customer_name || '',
    phone: order.customer_phone || '',
    courierId: order.courier_id || '',
    courierName: order.courier_name || '',
    courierPhone: order.courier_phone || '',
    storeId: order.store_id,
    storeIds: order.store_ids || [order.store_id],
    storeName: order.stores?.name || order.restaurant_name || 'متجر سنجوب',
    orderNumber: order.order_number || order.id,
    orderStatus: appOrderStatus(order.status),
    status: appOrderStatus(order.status),
    estimatedDelivery: order.estimated_delivery || '',
    subtotal: Number(order.subtotal) || 0,
    deliveryFee: Number(order.delivery_fee) || 0,
    discount: Number(order.discount) || 0,
    couponCode: order.coupon_code || undefined,
    storeSnapshots: Array.isArray(order.store_snapshots) ? order.store_snapshots : undefined,
    tip: Number(order.tip) || 0,
    taxTotal: Number(order.tax_total) || 0,
    includedTax: Number(order.included_tax) || 0,
    additionalTax: Number(order.additional_tax) || 0,
    total: Number(order.total_amount) || 0,
    deliveryAddress: order.delivery_address || order.delivery_ministry || '',
    ministry: order.delivery_ministry || '',
    floorNumber: order.delivery_floor || '',
    roomNumber: order.delivery_room || '',
    coordinates: order.coordinates || (Number.isFinite(order.delivery_lat) && Number.isFinite(order.delivery_lng)
      ? { latitude: order.delivery_lat, longitude: order.delivery_lng } : undefined),
    paymentMethod: order.payment_method || 'cash',
    paymentStatus: order.payment_status || 'pending',
    hasPaymentReceipt: typeof order.receipt_url === 'string' && order.receipt_url.trim().length > 0,
    courierChecklist: order.courier_checklist || null,
    notes: order.notes || '',
    customerRating: customerOrderRating(order.notes),
    storeLogoUrl: order.stores?.logo_url || order.stores?.logo || '',
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    deliveredAt: order.delivered_at,
    storeCoordinates: order.stores?.latitude != null && order.stores?.longitude != null
      ? { latitude: Number(order.stores.latitude), longitude: Number(order.stores.longitude) }
      : undefined,
    items: (order.order_items || []).map((item: any) => ({
      id: item.id,
      product: { id: item.product_id, storeId: item.store_id || order.store_id, name: item.product_name, price: Number(item.price) || 0, originalPrice: Number(item.original_price) > 0 ? Number(item.original_price) : undefined, imageUrl: item.image_url || item.product?.image_url || '' },
      quantity: Number(item.quantity) || 1,
      selectedOptions: item.selected_options || {},
      extraPrice: Number(item.extra_price) || 0,
      notes: item.notes || '',
    })),
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (mobileCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!bearer) return res.status(401).json({ error: 'يرجى تسجيل الدخول.' });

  try {
    const identity = await supabaseIdentity(bearer);
    if (!identity) return res.status(401).json({ error: 'جلسة الدخول غير صالحة. سجّل الدخول مجددًا.' });
    const actor = identity.actor;
    if (!actor.email_verified && !actor.phone_number) return res.status(403).json({ error: 'أكد بريدك الإلكتروني أو هاتفك أولًا.' });
    const input = req.body || {};
    const returnToApp = input.returnToApp === true;
    const userSupabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { headers: { Authorization: `Bearer ${bearer}` } } });

    if (input.action === 'profile-update') {
      const source = input.data;
      const limits: Record<string, number> = { fullName: 120, phone: 30, ministry: 120, floorNumber: 60, roomNumber: 80, avatarUrl: 2000 };
      if (!source || typeof source !== 'object' || Array.isArray(source) || Object.keys(source).some(key => !Object.hasOwn(limits, key) && key !== 'coordinates'))
        return res.status(400).json({ error: 'حقول ملف غير مسموحة.' });
      const profilePatch: Record<string, unknown> = {};
      const columns: Record<string, string> = { fullName: 'full_name', phone: 'phone', ministry: 'ministry', floorNumber: 'floor_number', roomNumber: 'room_number', avatarUrl: 'avatar_url' };
      for (const [key, column] of Object.entries(columns)) {
        const value = source[key];
        if (value === undefined) continue;
        if (typeof value !== 'string' || value.length > limits[key]) return res.status(400).json({ error: 'بيانات ملف غير صالحة.' });
        if (key === 'avatarUrl' && value && (!value.startsWith('https://') || value.startsWith('data:'))) return res.status(400).json({ error: 'احفظ الصورة أولًا.' });
        profilePatch[column] = value.trim();
      }
      if (source.coordinates !== undefined) {
        const point = source.coordinates;
        if (!point || !Number.isFinite(point.latitude) || !Number.isFinite(point.longitude) || Math.abs(point.latitude) > 90 || Math.abs(point.longitude) > 180)
          return res.status(400).json({ error: 'إحداثيات غير صالحة.' });
      }
      const { data, error } = await userSupabase.from('profiles').update(profilePatch).eq('id', actor.uid).select('id').maybeSingle();
      if (error) return res.status(503).json({ error: 'تعذر تحديث الملف الشخصي.' });
      if (!data) return res.status(409).json({ error: 'ملف الحساب غير موجود.' });
      if (source.coordinates) {
        const { data: profile } = await userSupabase.from('profiles').select('ministry,floor_number,room_number').eq('id', actor.uid).maybeSingle();
        const { error: addressError } = await userSupabase.rpc('save_customer_address', {
          p_make_default: true,
          p_address: { title: 'عنواني', fullAddress: profilePatch.ministry || profile?.ministry || 'عنوان التوصيل', details: [profilePatch.floor_number || profile?.floor_number, profilePatch.room_number || profile?.room_number].filter(Boolean).join(' - '), coordinates: source.coordinates },
        });
        if (addressError) return res.status(503).json({ error: 'تم تحديث الملف، لكن تعذر حفظ الإحداثيات في دفتر العناوين.' });
      }
      return res.status(200).json({ ok: true });
    }

    if (input.action === 'profile-address') {
      const source = input.address;
      if (!source || typeof source !== 'object' || Array.isArray(source)) return res.status(400).json({ error: 'عنوان غير صالح.' });
      const address: Record<string, any> = {};
      for (const field of ['title','city','district','street','fullAddress','details','notes']) {
        const value = source[field] ?? '';
        if (typeof value !== 'string' || value.length > 500) return res.status(400).json({ error: 'بيانات عنوان غير صالحة.' });
        address[field] = value.trim();
      }
      if (!address.fullAddress) return res.status(400).json({ error: 'اكتب العنوان الكامل.' });
      if (source.coordinates) {
        const latitude = source.coordinates.latitude ?? source.coordinates.lat;
        const longitude = source.coordinates.longitude ?? source.coordinates.lng;
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return res.status(400).json({ error: 'إحداثيات عنوان غير صالحة.' });
        address.coordinates = { latitude, longitude };
      }
      const { data, error } = await userSupabase.rpc('save_customer_address', { p_address: address, p_make_default: input.makeDefault === true });
      if (error) return res.status(503).json({ error: 'تعذر حفظ العنوان.' });
      if (input.makeDefault === true) {
        const { error: profileError } = await userSupabase.from('profiles').update({ ministry: address.fullAddress.slice(0, 120), floor_number: address.details.slice(0, 60), room_number: address.notes.slice(0, 80) }).eq('id', actor.uid);
        if (profileError) return res.status(503).json({ error: 'حُفظ العنوان، لكن تعذر تحديث العنوان الافتراضي في الملف.' });
      }
      return res.status(200).json({ ok: true, address: data });
    }
    if (input.action === 'rate-order') {
      try {
        const saved = await saveCustomerOrderRating(userSupabase, actor.uid, input.orderId, input.rating);
        return res.status(200).json(saved);
      } catch (error) {
        if (error instanceof CustomerRatingError) return res.status(error.status).json({ error: error.message });
        return res.status(503).json({ error: 'تعذر حفظ التقييم حاليًا.' });
      }
    }
    if (['transfer-details', 'transfer-receipt', 'view-transfer-receipt'].includes(input.action)) {
      const view = input.action === 'view-transfer-receipt';
      if (typeof input.orderId !== 'string' || !UUID.test(input.orderId) || (!view && !isTransferPayment(input.paymentMethod))) {
        return res.status(400).json({ error: 'بيانات التحويل غير صالحة.' });
      }
      const { data: order, error } = await userSupabase.from('orders')
        .select('id,store_id,store_ids,status,payment_method,payment_status,payment_confirmed_at,total_amount,receipt_url')
        .eq('id', input.orderId).eq('customer_id', actor.uid).maybeSingle();
      if (error) return res.status(503).json({ error: 'تعذر تحميل بيانات التحويل. حاول مجددًا.' });
      if (!order) return res.status(404).json({ error: 'الطلب غير موجود.' });
      if (view) {
        const receipt = isTransferPayment(order.payment_method)
          ? await readTransferReceipt(req.receiptBucket, order.id, order.receipt_url)
          : null;
        if (!receipt) return res.status(404).json({ error: 'إيصال التحويل غير متاح.' });
        return res.status(200).json({ receipt });
      }
      if (order.payment_method !== input.paymentMethod || !['pending', 'failed'].includes(order.payment_status) ||
        order.payment_confirmed_at || ['cancelled', 'delivered'].includes(order.status) || !(Number(order.total_amount) > 0)) {
        return res.status(409).json({ error: 'تغيّرت حالة الطلب. حدّث الطلب أولًا.' });
      }
      if (input.action === 'transfer-receipt') {
        const image = decodeTransferReceipt(input.receipt);
        if (!image) {
          return res.status(400).json({ error: 'اختر صورة إيصال بصيغة JPG أو PNG أو WebP بحجم ميغابايت أو أقل.' });
        }
        if (order.receipt_url?.trim()) return res.status(409).json({ error: 'إيصال التحويل قيد المراجعة بالفعل.' });
        const bucket = req.receiptBucket;
        if (!bucket) return res.status(503).json({ error: 'تعذر رفع الإيصال. حاول مجددًا.' });
        const reference = await putTransferReceipt(bucket, order.id, image);
        const { data, error: saveError } = await supabaseAdminClient().rpc('submit_sangoub_transfer_receipt_r2', {
          p_order_id: input.orderId, p_customer_id: actor.uid,
          p_payment_method: input.paymentMethod, p_receipt: reference,
        });
        if (data === 'saved') return res.status(200).json({ orderId: input.orderId, receiptReceived: true });
        // If the database response was lost, the object may already be referenced.
        if (saveError || !['invalid', 'ineligible', 'not_found', 'already_received'].includes(data)) {
          return res.status(503).json({ error: 'تعذر تأكيد رفع الإيصال. حدّث الطلب وحاول مجددًا.' });
        }
        await bucket.delete(reference).catch(() => console.warn('Could not clean up unused transfer receipt'));
        if (data === 'not_found') return res.status(404).json({ error: 'الطلب غير موجود.' });
        if (data === 'already_received') return res.status(409).json({ error: 'إيصال التحويل قيد المراجعة بالفعل.' });
        return res.status(409).json({ error: 'تغيّرت حالة الطلب. حدّث الطلب أولًا.' });
      }

      // Read central platform transfer accounts from Main Admin Dashboard first.
      const { data: contentRow } = await supabaseAdminClient()
        .from('app_content').select('content').eq('id', true).maybeSingle();
      const platform = contentRow?.content?.platformTransferPayment;
      let link = input.paymentMethod === 'instapay' ? instapayPaymentLink(platform?.instapayLink) : null;
      const platformHandle = input.paymentMethod === 'instapay' && typeof platform?.instapayHandle === 'string'
        ? platform.instapayHandle.trim() : '';
      let instapayHandle = platformHandle && platformHandle.length <= 120 ? platformHandle : null;
      let walletNumber = input.paymentMethod === 'vodafone_cash' ? walletPaymentNumber(platform?.walletPhone) : null;

      // Optional fallback to per-store settings if the platform field is empty.
      const missingRequested = input.paymentMethod === 'instapay' ? (!link && !instapayHandle) : !walletNumber;
      if (missingRequested && order.store_id && !order.store_ids?.some((id: string) => id !== order.store_id)) {
        const { data: settings } = await supabaseAdminClient()
          .from('store_transfer_payment_settings').select('instapay_link,instapay_handle,wallet_phone')
          .eq('store_id', order.store_id).maybeSingle();
        if (input.paymentMethod === 'instapay') {
          link = link || instapayPaymentLink(settings?.instapay_link);
          const rawHandle = typeof settings?.instapay_handle === 'string' ? settings.instapay_handle.trim() : '';
          instapayHandle = instapayHandle || (rawHandle && rawHandle.length <= 120 ? rawHandle : null);
        } else {
          walletNumber = walletNumber || walletPaymentNumber(settings?.wallet_phone);
        }
      }
      return res.status(200).json({ orderId: order.id, paymentMethod: input.paymentMethod, link, instapayHandle, walletNumber });
    }

    if (input.action === 'change-payment-method') {
      const previousMethod = input.previousMethod ?? (input.paymentMethod === 'cash' ? 'geidea' : null);
      if (typeof input.orderId !== 'string' || !UUID.test(input.orderId) ||
          !isOrderPaymentMethod(input.paymentMethod) || !isOrderPaymentMethod(previousMethod))
        return res.status(400).json({ error: 'بيانات تغيير الدفع غير صالحة.' });
      if (input.paymentMethod === 'geidea' && (req.geideaEnabled === false || !GeideaGateway.isConfigured()))
        return res.status(503).json({ error: 'الدفع بالبطاقة غير متاح حاليًا.' });
      try {
        const result = await changeOrderPayment(input.orderId, actor.uid, previousMethod, input.paymentMethod);
        switch (result?.state) {
          case 'switched':
            return res.status(200).json({ orderId: input.orderId, paymentMethod: input.paymentMethod, paymentStatus: result.payment_status });
          case 'not_found':
            return res.status(404).json({ error: 'الطلب غير متاح لتغيير طريقة الدفع.' });
          case 'cash_unavailable':
            return res.status(409).json({ error: 'الدفع نقدًا غير متاح لهذا الطلب.' });
          case 'session_active':
          case 'payment_pending':
            return res.status(409).json({
              code: 'CARD_PAYMENT_PENDING',
              error: 'جارٍ التحقق من نتيجة الدفع السابق. حاول مجددًا بعد قليل.',
            });
          case 'transfer_under_review':
            return res.status(409).json({ error: 'التحويل قيد المراجعة. تواصل مع الدعم لتغيير طريقة الدفع.' });
          default:
            return res.status(409).json({ error: 'تغيّرت حالة الطلب. حدّث الطلب وحاول مجددًا.' });
        }
      } catch {
        return res.status(503).json({ error: 'تعذر التحقق من الدفع الآن. حاول مجددًا.' });
      }
    }
    if (input.action === 'payment-session') {
      if (req.geideaEnabled === false) return res.status(503).json({ error: 'الدفع الإلكتروني غير متاح حاليًا.' });
      if (typeof input.orderId !== 'string' || !UUID.test(input.orderId)) return res.status(400).json({ error: 'مرجع الطلب غير صالح.' });
      try {
        const payment = await ensureOrderPayment(input.orderId, actor.email || '', actor.uid, returnToApp);
        if (payment.error) return res.status(409).json({ error: payment.error });
        return res.status(200).json(payment);
      } catch { return res.status(503).json({ error: 'تعذر متابعة جلسة الدفع.' }); }
    }

    if (input.action === 'order-status') {
      if (typeof input.orderId !== 'string' || !UUID.test(input.orderId)) return res.status(400).json({ error: 'مرجع الطلب غير صالح.' });
      const { data: order, error } = await userSupabase.from('orders').select(CUSTOMER_ORDER_SELECT).eq('id', input.orderId).eq('customer_id', actor.uid).maybeSingle();
      if (error) return res.status(503).json({ error: 'تعذر تحميل الطلب.' });
      if (!order || order.customer_id !== actor.uid) return res.status(404).json({ error: 'الطلب غير موجود.' });
      const mapped = mapSupabaseOrder(order);
      let tracking = null;
      if (mapped.orderStatus === 'with_courier' && mapped.courierId) {
        const { data: location, error: locationError } = await userSupabase.from('courier_locations').select('latitude,longitude,is_online,updated_at').eq('courier_id', mapped.courierId).maybeSingle();
        if (!locationError && location) tracking = { coordinates: { latitude: location.latitude, longitude: location.longitude }, active: location.is_online, updatedAt: location.updated_at };
      }
      return res.status(200).json({ order: mapped, tracking });
    }

    if (input.action === 'customer-orders') {
      const { data, error } = await userSupabase.from('orders').select(CUSTOMER_ORDER_SELECT).eq('customer_id', actor.uid).order('created_at', { ascending: false }).limit(100);
      if (error) return res.status(503).json({ error: 'تعذر تحميل سجل الطلبات.' });
      return res.status(200).json({ orders: (data || []).map(mapSupabaseOrder) });
    }

    if (input.action !== undefined && input.action !== 'quote') return res.status(400).json({ error: 'عملية الطلب غير معروفة.' });
    if (typeof input.id !== 'string' || !/^ord-[a-f0-9-]{36}$/.test(input.id) || !Array.isArray(input.items) || !input.items.length || input.items.length > 50)
      return res.status(400).json({ error: 'بيانات الطلب غير صالحة.' });
    if (input.items.some((item: any) => typeof item?.product?.id !== 'string' || !/^[\w-]{1,128}$/.test(item.product.id)) || (input.couponCode && !/^[\w-]{1,40}$/.test(input.couponCode)))
      return res.status(400).json({ error: 'معرّف صنف أو خصم غير صالح.' });

    const serverRequestId = `api-${input.id}`;
    if (input.action !== 'quote') {
      const { data: existing, error } = await userSupabase.from('orders')
        .select(CUSTOMER_ORDER_SELECT).eq('customer_id', actor.uid)
        .eq('client_request_id', serverRequestId).maybeSingle();
      if (error) return res.status(503).json({ error: 'تعذر التحقق من حالة الطلب المحفوظ.' });
      if (existing?.customer_id === actor.uid) {
        return res.status(200).json(await savedCheckout(mapSupabaseOrder(existing), actor, req.geideaEnabled !== false, returnToApp));
      }
    }

    const candidateIds = [...new Set<string>(input.items.flatMap((item: any) => productCandidateIds(item.product.id)))].filter(id => UUID.test(id));
    if (!candidateIds.length) return res.status(400).json({ error: 'لا توجد أصناف صالحة في الطلب.' });
    // Read with the server's access: stores whose catalog loads page by page
    // (catalog_on_demand) keep their products out of the customer's direct reads.
    const { data: productRows, error: productsError } = await supabaseAdminClient().from('products').select('*').in('id', candidateIds);
    if (productsError) return res.status(503).json({ error: 'تعذر قراءة الكتالوج.' });
    const products = new Map<string, any>((productRows || []).map((row: any) => [row.id, {
      id: row.id, storeId: row.store_id, name: row.name, nameEn: row.name_en || '', description: row.description || '',
      price: Number(row.price), originalPrice: row.original_price == null ? undefined : Number(row.original_price),
      category: row.category || 'عام', inStock: row.is_available !== false, archived: Boolean(row.archived),
      imageUrl: row.image_url || '', optionGroups: row.options || [],
    }]));

    const storeIds = [...new Set<string>((productRows || []).map((row: any) => row.store_id).filter((id: unknown): id is string => typeof id === 'string' && UUID.test(id)))];
    const { data: storeRows, error: storesError } = await userSupabase.from('stores').select('*').in('id', storeIds);
    if (storesError) return res.status(503).json({ error: 'تعذر قراءة المتاجر.' });
    const stores = new Map<string, any>((storeRows || []).map((row: any) => [row.id, {
      id: row.id, name: row.name, nameEn: row.name_en || '', type: row.type || '', category: row.category,
      status: row.status || 'closed', minOrder: Number(row.min_order) || 0, deliveryFee: Number(row.delivery_fee) || 0,
      locationInDistrict: row.location_in_district || '', commissionRate: Number(row.commission_rate) || 0, taxRate: Number(row.tax_rate) || 0,
      taxRegistrationNumber: row.tax_registration_number || row.tax_number || '',
      pricesIncludeTax: row.prices_include_tax !== false,
      logoUrl: row.logo_url || row.logo || '',
      latitude: Number.isFinite(row.latitude) ? row.latitude : undefined,
      longitude: Number.isFinite(row.longitude) ? row.longitude : undefined,
    }]));
    // Zone pricing is optional: without a readable coverage row the stores' own fees apply.
    const { data: coverageRow } = await userSupabase.from('delivery_service_coverage').select('config').eq('id', true).maybeSingle();
    const coverage = readServiceZonesConfig(coverageRow?.config);

    let coupon: any;
    if (input.couponCode) {
      const { data, error } = await supabaseAdminClient().from('coupons').select('*').eq('code', input.couponCode).maybeSingle();
      if (error) return res.status(503).json({ error: 'تعذر التحقق من كود الخصم.' });
      if (data && (!data.active || (data.starts_at && new Date(data.starts_at).getTime() > Date.now()) || (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) || (data.max_uses != null && Number(data.used_count) >= Number(data.max_uses))))
        return res.status(409).json({ error: 'كود الخصم غير نشط أو انتهت صلاحيته.' });
      coupon = data ? { code: data.code, discountType: data.discount_type, value: Number(data.value), minOrder: Number(data.min_order), active: data.active } : undefined;
    }

    const order = buildOrder(input, actor.uid, products, stores, coupon, coverage);
    if (order.paymentMethod === 'geidea' && (req.geideaEnabled === false || !GeideaGateway.isConfigured())) {
      return res.status(503).json({ error: 'الدفع الإلكتروني غير متاح حاليًا.' });
    }
    if (input.action === 'quote') return res.status(200).json({ quote: order, quoteHash: checkoutQuoteHash(order) });
    if (input.quoteHash && input.quoteHash !== checkoutQuoteHash(order)) return res.status(409).json({ error: 'تغير السعر أو رسوم التوصيل. راجع الإجمالي مرة أخرى قبل التأكيد.' });

    const admin = supabaseAdminClient();
    const otp = randomInt(1000, 10000).toString();
    const { data: saved, error: saveError } = await admin.rpc('create_sangoub_order', {
      p_customer_id: actor.uid, p_request_id: serverRequestId, p_order: order, p_items: order.items, p_otp: otp,
    });
    if (saveError) {
      if (saveError.message?.includes('ORDER_RATE_LIMIT')) return res.status(429).json({ error: 'تجاوزت عدد الطلبات اليومي. تواصل مع الدعم.' });
      if (saveError.message?.includes('COUPON_UNAVAILABLE')) return res.status(409).json({ error: 'كود الخصم لم يعد متاحًا. أعد مراجعة السلة.' });
      console.error('Supabase order create failed:', saveError.code || 'database-error');
      return res.status(503).json({ error: 'تعذر حفظ الطلب.' });
    }
    const row = saved?.order;
    if (!row?.id) return res.status(503).json({ error: 'لم يتأكد حفظ الطلب. أعد المحاولة.' });
    if (!saved.created) {
      // Another submission saved this request while we were checking the cart.
      const { data: existing, error } = await userSupabase.from('orders')
        .select(CUSTOMER_ORDER_SELECT).eq('customer_id', actor.uid)
        .eq('id', row.id).maybeSingle();
      if (error || existing?.customer_id !== actor.uid) {
        return res.status(503).json({ error: 'تعذر التحقق من حالة الطلب المحفوظ.' });
      }
      return res.status(200).json(await savedCheckout(mapSupabaseOrder(existing), actor, req.geideaEnabled !== false, returnToApp));
    }
    const publicOrder = {
      ...order,
      subtotal: Number(row.subtotal), deliveryFee: Number(row.delivery_fee),
      discount: Number(row.discount) || 0, tip: Number(row.tip) || 0,
      includedTax: Number(row.included_tax) || 0, additionalTax: Number(row.additional_tax) || 0,
      taxTotal: Number(row.tax_total) || 0, total: Number(row.total_amount),
      id: row.id, orderNumber: row.order_number || order.orderNumber, paymentMethod: row.payment_method,
      orderStatus: appOrderStatus(row.status), paymentStatus: row.payment_status, createdAt: row.created_at,
    };
    const customerNotice = sendCustomerOrderStage(row.id, 'received')
      .catch(err => console.warn('Customer order notification failed:', err));
    if (req.waitUntil) req.waitUntil(customerNotice);
    else await customerNotice;

    const staffNotice = (async () => {
      try {
        // The inbox rows come from the orders insert trigger
        // (trg_notify_store_new_order); this only pushes them to devices.
        // The lookups run one after the other: parallel subrequests next to
        // the customer push can be cut by the Worker connection limit.
        const { data: storeProfiles, error: profileError } = await admin.from('profiles')
          .select('id').eq('role', 'restaurant').in('store_id', order.storeIds);
        if (profileError) throw profileError;
        const { data: staff, error } = await admin.from('user_roles')
          .select('user_id,roles!inner(name_en)')
          .in('store_id', order.storeIds)
          .in('roles.name_en', ['Store Owner', 'Store Manager', 'Kitchen & Prep Staff']);
        if (error) throw error;
        const staffUids = [...new Set([
          ...(storeProfiles || []).map(profile => profile.id),
          ...(staff || []).map(member => member.user_id),
        ])];
        await sendPushToUsers(staffUids, {
          title: `طلب جديد #${publicOrder.orderNumber}`,
          body: 'وصلك طلب جديد. افتح شاشة الطلبات للمراجعة.',
          type: 'operational',
          targetScreen: 'merchant-orders',
          targetId: row.id,
          data: { orderId: row.id },
        }, { inboxAlreadyRecorded: true });
      } catch (e) {
        console.warn('Store staff notification failed:', e);
      }
    })();
    req.waitUntil?.(staffNotice);

    if (order.phone) {
      const confirmation = ChatAmanGateway.sendOrderConfirmation({
        phone: order.phone, customerName: order.profileName, orderNumber: publicOrder.orderNumber,
        totalAmount: order.total, currency: 'ج.م',
        deliveryAddress: `${order.ministry}${order.floorNumber ? ` - دور ${order.floorNumber}` : ''}${order.roomNumber ? ` - شقة/مكتب ${order.roomNumber}` : ''}`.trim(),
      }).catch(error => console.warn('Order confirmation delivery failed:', error?.message || 'provider-error'));
      req.waitUntil?.(confirmation);
    }
    return res.status(200).json(await savedCheckout(publicOrder, actor, req.geideaEnabled !== false, returnToApp));
  } catch (error: any) {
    if (error instanceof OrderValidationError) return res.status(422).json({ error: error.message });
    if (error?.message === CASH_PAYMENT_LIMIT_ERROR) return res.status(409).json({ error: CASH_PAYMENT_LIMIT_MESSAGE });
    if (error?.message === 'QUOTE_CHANGED') return res.status(409).json({ error: 'تغير السعر أو رسوم التوصيل. راجع الإجمالي مرة أخرى قبل التأكيد.' });
    if (error?.message === 'ORDER_RATE_LIMIT') return res.status(429).json({ error: 'تجاوزت عدد الطلبات اليومي. تواصل مع الدعم.' });
    if (error?.message === 'COUPON_UNAVAILABLE') return res.status(409).json({ error: 'كود الخصم لم يعد متاحًا. أعد مراجعة السلة.' });
    console.error('Orders API failed:', error?.code || 'request-error');
    return res.status(503).json({ error: 'تعذر تنفيذ الطلب حاليًا.' });
  }
}
