import { printStates } from './storePrint.ts';
import { courierApprovalError } from '../src/validation/accounts.ts';
import { courierAccount } from './courierAccounts.ts';
import { courierPhotos } from './courierPhotos.ts';
import { AdminError, validId } from './adminRequest.ts';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { canPrepareOrder, requireOperationalAccess, resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';
import { isTransferPayment } from './transferPayments.ts';
import { handoverCode, handoverCodeMatches } from './handoverCode.ts';
import { withoutTip } from '../src/utils/tipPrivacy.ts';

export const portalOrderActions = ['portal-active','portal-history','courier-pickup','courier-depart','courier-earnings','courier-account'];
const terminalStatuses = ['delivered','cancelled'];
const appStatus = (status: string) => status === 'assigned' ? 'ready'
  : status === 'picked_up' ? 'with_courier'
  : status === 'pending' || status === 'accepted' ? 'received' : status;

function itemView(item: any, productImgMap?: Map<string, string>) {
  const pId = item?.product?.id || item?.product_id;
  const img = (pId && productImgMap?.get(pId)) || item?.product?.imageUrl || item?.imageUrl || item?.image_url;
  if (item?.product) return {
    id: item.id, quantity: Number(item.quantity) || 1, selectedOptions: item.selectedOptions || {},
    extraPrice: Number(item.extraPrice) || 0, notes: item.notes || '', product: {
      id: item.product.id, storeId: item.product.storeId, name: item.product.name, price: Number(item.product.price) || 0,
      imageUrl: img,
    },
  };
  return {
    id: item.id,
    quantity: Number(item.quantity) || 1,
    selectedOptions: item.selected_options || {},
    extraPrice: Number(item.extra_price) || 0,
    notes: item.notes || '',
    product: { id: item.product_id, storeId: item.store_id, name: item.product_name, price: Number(item.price) || 0, imageUrl: img },
  };
}

const pick = (value: any, keys: string[]) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
/**
 * What the customer pays, for the receipt the store prints: the whole order
 * when it is from this store alone, otherwise this store's saved share. The
 * store's own figures (total, subtotal) stay its items only. The tip is
 * between the customer and the courier, so the store's bill leaves it out.
 */
export function customerBill(row: any, storeId: string) {
  const money = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100;
  const storeIds: string[] = Array.isArray(row?.store_ids) && row.store_ids.length ? row.store_ids : [row?.store_id].filter(Boolean);
  const snapshots: any[] = Array.isArray(row?.store_snapshots) ? row.store_snapshots : [];
  const share = snapshots.find(snap => snap?.id === storeId);
  const couponCode = typeof row?.coupon_code === 'string' && row.coupon_code.trim() ? row.coupon_code.trim() : undefined;
  if (storeIds.length > 1) {
    if (!share) return undefined;
    return {
      deliveryFee: money(share.deliveryFee), serviceFee: money(share.serviceFee), discount: money(share.discount),
      total: money(share.total), couponCode,
    };
  }
  const total = money(row?.total_amount);
  const deliveryFee = money(row?.delivery_fee);
  const discount = money(row?.discount);
  const tip = money(row?.tip);
  const serviceFee = share && share.serviceFee !== undefined
    ? money(share.serviceFee)
    : Math.max(0, money(total - (money(row?.subtotal) - discount + deliveryFee + tip + money(row?.additional_tax))));
  return { deliveryFee, serviceFee, discount, total: Math.max(0, money(total - tip)), couponCode };
}

export function merchantOrderView(id: string, order: any, storeId: string) {
  const items = (order.items || []).filter((item: any) => item.product?.storeId === storeId).map((item: any) => ({
    ...pick(item, ['id','quantity','selectedOptions','extraPrice','notes']),
    product: pick(item.product, ['id','storeId','storeName','name','price','imageUrl','imageType','category']),
  }));
  const subtotal = items.reduce((sum: number, item: any) => sum + (Number(item.product.price) + Number(item.extraPrice || 0)) * Number(item.quantity), 0);
  return {
    id, ...pick(order, ['orderNumber','orderStatus','fulfillmentVersion','createdAt','updatedAt','readyAt','deliveredAt','paymentMethod']), items,
    storeIds: [storeId], kitchenStatus: { [storeId]: order.kitchenStatus?.[storeId] || 'received' }, subtotal, total: subtotal,
    discount: 0, deliveryFee: 0, tip: 0, paymentReady: canPrepareOrder(order),
    paymentStatus: order.paymentStatus || 'pending', courierName: order.courierName || '', courierPhone: order.courierPhone || '',
  };
}

export async function portalOrders(input: any, context: OperationIdentity) {
  requireOperationalAccess(context);
  const { actor, role, profile, staff } = context;
  if (!['restaurant','courier','admin'].includes(role)) throw new AdminError(403, 'بوابة التشغيل لفريق المتجر والمندوب فقط.');
  const storeId = role === 'courier' ? undefined : resolveAuthorizedStoreId(context, input.storeId);

  if (input.action === 'courier-account') {
    if (role !== 'courier') throw new AdminError(403, 'هذه الصفحة لحساب المندوب.');
    if (profile?.store_id || staff?.storeId) throw new AdminError(403, 'حسابك مع المتجر اللي بتشتغل معاه، مش مع سنجوب.');
    return courierAccount(supabaseAdminClient(), actor.uid);
  }

  if (input.action === 'courier-earnings') {
    if (role !== 'courier') throw new AdminError(403, 'هذه الصفحة لحساب المندوب.');
    return courierEarnings(actor.uid);
  }

  if (input.action === 'portal-active' || input.action === 'portal-history') {
    const history = input.action === 'portal-history';
    if (input.cursor !== undefined && (typeof input.cursor !== 'string' || !/^[0-9a-f-]{36}$/i.test(input.cursor))) throw new AdminError(400, 'مؤشر الصفحة غير صالح.');
    const client = supabaseAdminClient();
    let query = client.from('orders').select('*,order_items(*),stores!orders_store_id_fkey(name,location_in_district)');
    if (role === 'courier') query = query.eq('courier_id', actor.uid);
    else query = query.or(`store_id.eq.${storeId},store_ids.cs.{${storeId}}`);
    query = history ? query.in('status', terminalStatuses) : query.not('status','in','(delivered,cancelled)');
    if (input.cursor) {
      const { data: cursorOrder } = await client.from('orders').select('created_at').eq('id', input.cursor).maybeSingle();
      if (!cursorOrder) throw new AdminError(400, 'مؤشر الصفحة غير صالح.');
      query = query.lt('created_at', cursorOrder.created_at);
    }
    const pageSize = history ? 20 : 50;
    const { data: rows, error } = await query.order('created_at', { ascending: false }).limit(pageSize + 1);
    if (error) throw new AdminError(503, 'تعذر تحميل المهام.');
    const orders = (rows || []).slice(0, pageSize);
    const ids = orders.map((order: any) => order.id);
    const fulfillmentsByOrder = new Map<string, any[]>();
    if (ids.length && (role === 'restaurant' || role === 'admin') && !history) {
      const { data, error: ticketsError } = await client.from('order_fulfillments').select('*').in('order_id', ids).eq('store_id', storeId);
      if (!ticketsError) {
        for (const ticket of data || []) fulfillmentsByOrder.set(ticket.order_id, [ticket]);
      }
    }
    const allStoreIds = [...new Set<string>(orders.flatMap((order: any) => order.store_ids || [order.store_id]).filter((id: string) => /^[0-9a-f-]{36}$/i.test(id)))];
    const storeById = new Map<string, any>();
    if (role === 'courier' && !history && allStoreIds.length) {
      const { data, error: storesError } = await client.from('stores').select('id,name,location_in_district,latitude,longitude,logo_url,logo').in('id', allStoreIds);
      if (storesError) throw new AdminError(503, 'تعذر تحميل نقاط الاستلام.');
      for (const store of data || []) storeById.set(store.id, store);
      const { data: tickets, error: ticketsError } = await client.from('order_fulfillments').select('*').in('order_id', ids);
      if (ticketsError) throw new AdminError(503, 'تعذر تحميل تذاكر نقاط الاستلام.');
      for (const ticket of tickets || []) fulfillmentsByOrder.set(ticket.order_id, [...(fulfillmentsByOrder.get(ticket.order_id) || []), ticket]);
    }

    const allProductIds = [...new Set<string>(orders.flatMap((order: any) => (order.order_items || []).map((i: any) => i.product_id)).filter(Boolean))];
    const productImgMap = new Map<string, string>();
    if (allProductIds.length) {
      const { data: prods } = await client.from('products').select('id,image_url').in('id', allProductIds);
      for (const p of prods || []) {
        if (p.id && p.image_url) productImgMap.set(p.id, p.image_url);
      }
    }

    const photos = role !== 'courier' && !history
      ? await courierPhotos(client, orders.map((order: any) => order.courier_id)) : new Map<string, string>();

    // How each ticket printed; left out when it cannot be read.
    const prints = role !== 'courier' && !history ? await printStates(client, storeId!, ids) : null;
    const items = orders.flatMap((order: any) => {
      const status = appStatus(order.status);
      const common = { id: order.id, orderNumber: order.order_number || order.id, orderStatus: status, createdAt: order.created_at, updatedAt: order.updated_at, paymentMethod: order.payment_method, paymentStatus: order.payment_status };
      if (history) return [{ ...common, ...(role === 'courier' ? {
        total: Number(order.total_amount) || 0,
        deliveryFee: Number(order.delivery_fee) || 0,
        deliveredAt: order.delivered_at,
        // Orders that go through the store's ticket record the pickup as departed_at.
        pickedUpAt: order.picked_up_at || order.departed_at || null,
        readyAt: order.ready_at || null,
        tip: Number(order.tip) || 0,
        storeName: order.stores?.name || '',
      } : {}) }];
      if (role === 'restaurant' || role === 'admin') {
        const ticket = fulfillmentsByOrder.get(order.id)?.[0];
        if (!ticket) {
          const orderItems = (order.order_items || []).map((item: any) => itemView(item, productImgMap));
          return [{
            ...common,
            storeId: order.store_id || storeId!,
            storeIds: order.store_ids || [order.store_id || storeId!],
            profileName: order.customer_name || 'عميل سنجوب',
            phone: order.customer_phone || '',
            deliveryAddress: order.delivery_address || order.address || '',
            notes: order.notes || '',
            items: orderItems,
            subtotal: Number(order.subtotal ?? withoutTip(order).total_amount ?? 0),
            total: Number(withoutTip(order).total_amount ?? 0),
            courierId: order.courier_id || undefined,
            courierName: order.courier_name || '',
            courierPhone: order.courier_phone || '',
            courierAvatarUrl: photos.get(order.courier_id) || '',
            customerBill: customerBill(order, storeId!), ...(prints ? { prints: prints.get(order.id) || [] } : {}),
          }];
        }
        return [{
          ...common,
          ...merchantOrderView(order.id, {
            ...common, fulfillmentVersion: 2, kitchenStatus: { [storeId!]: ticket.status },
            items: (ticket.items || []).map((item: any) => itemView(item, productImgMap)),
            paymentConfirmedAt: order.payment_confirmed_at, courierName: order.courier_name, courierPhone: order.courier_phone,
          }, storeId!),
          profileName: order.customer_name || 'عميل سنجوب',
          phone: order.customer_phone || '',
          deliveryAddress: order.delivery_address || order.address || '',
          notes: order.notes || '',
          courierId: order.courier_id || undefined,
          courierAvatarUrl: photos.get(order.courier_id) || '',
          issueOpen: ticket.issue_open === true, issue: ticket.issue || '', issueAnswer: ticket.resolution || '',
          customerBill: customerBill(order, storeId!), ...(prints ? { prints: prints.get(order.id) || [] } : {}),
        }];
      }
      const storeIds: string[] = order.store_ids || [order.store_id];
      const stops = (fulfillmentsByOrder.get(order.id) || []).map(ticket => ({
        storeId: ticket.store_id, storeName: storeById.get(ticket.store_id)?.name || 'المتجر', status: ticket.status, issueOpen: ticket.issue_open,
        items: (ticket.items || []).map((i: any) => itemView(i, productImgMap)),
      }));
      return [{
        ...common, courierId: order.courier_id, fulfillmentVersion: 2, profileId: order.customer_id, profileName: order.customer_name || '',
        phone: order.customer_phone || '', ministry: order.delivery_ministry || '', floorNumber: order.delivery_floor || '', roomNumber: order.delivery_room || '',
        coordinates: order.coordinates || (order.delivery_lat && order.delivery_lng ? { latitude: order.delivery_lat, longitude: order.delivery_lng } : undefined),
        items: (order.order_items || []).map((i: any) => itemView(i, productImgMap)), storeIds, total: Number(order.total_amount) || 0,
        tip: Math.max(0, Number(order.tip) || 0),
        amountToCollect: order.payment_method === 'cash' ? Number(order.total_amount) || 0 : 0,
        needsTransferConfirmation: isTransferPayment(order.payment_method) && ['pending', 'failed'].includes(order.payment_status),
        pickupPoints: storeIds.map(id => {
          const store = storeById.get(id);
          const latitude = Number(store?.latitude);
          const longitude = Number(store?.longitude);
          return {
            storeId: id, name: store?.name || 'المتجر', address: store?.location_in_district || 'راجع عنوان الاستلام مع الإدارة',
            logoUrl: store?.logo_url || store?.logo || null,
            ...(Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude || longitude) ? { coordinates: { latitude, longitude } } : {}),
          };
        }),
        stops, received: Array.isArray(order.picked_up_store_ids) && storeIds.every(id => order.picked_up_store_ids.includes(id)),
      }];
    });
    return { items, nextCursor: (rows || []).length > pageSize ? orders.at(-1)?.id || null : null, truncated: !history && (rows || []).length > pageSize };
  }

  if (role !== 'courier') throw new AdminError(403, 'العملية للمندوب فقط.');
  validId(input.orderId);
  if (!/^[0-9a-f-]{36}$/i.test(input.orderId)) throw new AdminError(400, 'معرّف الطلب غير صالح.');
  const approvalError = courierApprovalError({ courierStatus: context.profile?.courier_status }, context.profile);
  if (approvalError) throw new AdminError(403, approvalError);
  const client = supabaseAdminClient();
  if (input.action === 'courier-pickup') {
    if (input.confirmed !== true) throw new AdminError(400, 'أكد مراجعة الأصناف والكميات.');
    validId(input.storeId);
    if (!/^[0-9a-f-]{36}$/i.test(input.storeId)) throw new AdminError(400, 'معرّف المتجر غير صالح.');
    const providedCode = input.handoverCode ?? input.code;
    if (!handoverCodeMatches(handoverCode(input.orderId, input.storeId, actor.uid), providedCode)) {
      throw new AdminError(400, 'يجب تأكيد التسليم بالكود الرباعي من التاجر أو الكاشير أولًا قبل الانتقال للتوصيل.');
    }
    const { data, error } = await client.rpc('pickup_sangoub_order_store', { p_order_id: input.orderId, p_store_id: input.storeId, p_courier_id: actor.uid });
    if (error) throw new AdminError(503, 'تعذر تأكيد الاستلام.');
    if (data?.status !== 200) throw new AdminError(Number(data?.status) || 409, data?.error === 'STORE_NOT_READY' ? 'المتجر لم يؤكد جاهزية الأصناف.' : 'تعذر تأكيد استلام نقطة التوصيل.');
    return { ok: true };
  }
  if (input.action === 'courier-depart') {
    const { data, error } = await client.rpc('depart_sangoub_order', { p_order_id: input.orderId, p_courier_id: actor.uid });
    if (error) throw new AdminError(503, 'تعذر بدء التوصيل.');
    if (data?.status !== 200) throw new AdminError(Number(data?.status) || 409, 'أكد استلام الطلب من جميع المتاجر قبل بدء التوصيل.');
    return { ok: true };
  }
  throw new AdminError(400, 'عملية بوابة غير معروفة.');
}

const cairoDay = (value: string | Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));

type EarningsBucket = { count: number; cash: number; fees: number; tips: number; averageMinutes: number | null; net: number | null };

const cents = (value: number) => Math.round(value * 100) / 100;

export const tripNet = (row: { delivery_fee: unknown; commission: unknown; tip: unknown }) =>
  cents(Number(row.delivery_fee) - Number(row.commission) + Number(row.tip));

/** Null when trips were delivered and none is on the account, as for a store's own courier. */
export function netOf(trips: Array<{ net: number | null }>): number | null {
  const known = trips.filter(trip => trip.net !== null);
  return trips.length && !known.length ? null : cents(known.reduce((sum, trip) => sum + trip.net!, 0));
}

/** What the courier keeps from each trip, as recorded on their account. Null when it cannot be read. */
async function tripNets(client: ReturnType<typeof supabaseAdminClient>, courierId: string, since: string): Promise<Map<string, number> | null> {
  const { data, error } = await client.from('courier_ledger').select('order_id,delivery_fee,commission,tip')
    .eq('courier_id', courierId).eq('kind', 'trip').gte('created_at', since).limit(1000);
  if (error) {
    console.warn('Trip earnings not loaded:', error.message);
    return null;
  }
  return new Map((data || []).map((row: any) => [row.order_id as string,
    tripNet(row)]));
}

/** Delivered orders of the last 30 Cairo days, summed by day from the orders table. */
export async function courierEarnings(courierId: string) {
  const client = supabaseAdminClient();
  const since = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString();
  const { data, error } = await client
    .from('orders')
    .select('id,order_number,total_amount,delivery_fee,tip,payment_method,delivered_at,picked_up_at,departed_at,stores!orders_store_id_fkey(name)')
    .eq('courier_id', courierId)
    .eq('status', 'delivered')
    .gte('delivered_at', since)
    .order('delivered_at', { ascending: false })
    .limit(500);
  if (error) throw new AdminError(503, 'تعذر تحميل الأرباح.');
  const nets = await tripNets(client, courierId, since);
  const today = cairoDay(new Date());
  const yesterday = cairoDay(new Date(Date.now() - 24 * 3600 * 1000));
  const weekStart = cairoDay(new Date(Date.now() - 6 * 24 * 3600 * 1000));
  const monthStart = cairoDay(new Date(Date.now() - 29 * 24 * 3600 * 1000));
  const trips = (data || []).map((order: any) => {
    const cash = order.payment_method === 'cash' ? Number(order.total_amount) || 0 : 0;
    const pickedUpAt = order.picked_up_at || order.departed_at;
    const minutes = pickedUpAt && order.delivered_at
      ? Math.round((new Date(order.delivered_at).getTime() - new Date(pickedUpAt).getTime()) / 60000)
      : null;
    return {
      id: order.id,
      orderNumber: order.order_number || order.id,
      storeName: (Array.isArray(order.stores) ? order.stores[0]?.name : order.stores?.name) || '',
      deliveredAt: order.delivered_at,
      day: cairoDay(order.delivered_at),
      total: Number(order.total_amount) || 0,
      cash,
      fee: Number(order.delivery_fee) || 0,
      tip: Number(order.tip) || 0,
      paymentMethod: order.payment_method || '',
      minutes: minutes !== null && minutes >= 0 && minutes < 600 ? minutes : null,
      net: nets?.get(order.id) ?? null,
    };
  });
  const bucket = (from: string, to: string): EarningsBucket => {
    const rows = trips.filter((trip) => trip.day >= from && trip.day <= to);
    const timed = rows.filter((trip) => trip.minutes !== null);
    return {
      count: rows.length,
      cash: rows.reduce((sum, trip) => sum + trip.cash, 0),
      fees: rows.reduce((sum, trip) => sum + trip.fee, 0),
      tips: rows.reduce((sum, trip) => sum + trip.tip, 0),
      averageMinutes: timed.length ? Math.round(timed.reduce((sum, trip) => sum + (trip.minutes || 0), 0) / timed.length) : null,
      // Unknown when the account could not be read or holds none of the trips.
      net: nets ? netOf(rows) : null,
    };
  };
  return {
    today: bucket(today, today),
    yesterday: bucket(yesterday, yesterday),
    week: bucket(weekStart, today),
    month: bucket(monthStart, today),
    days: { today, yesterday, weekStart, monthStart },
    trips: trips.filter((trip) => trip.day >= monthStart),
  };
}
