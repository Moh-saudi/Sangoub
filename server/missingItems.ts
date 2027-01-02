import { supabaseAdminClient } from './supabaseAdmin.ts';
import { AdminError } from './adminRequest.ts';
import { orderTaxSnapshots } from './orderTax.ts';
import { calculateServiceFee } from '../src/utils/orderCalculations.ts';

const round = (value: number) => Math.round(value * 100) / 100;
const num = (value: unknown) => Number(value) || 0;
const itemKey = (item: any, index: number) => String(item?.id ?? index);
const lineTotal = (item: any) => (num(item?.product?.price) + num(item?.extraPrice)) * num(item?.quantity);
const paidMessage = 'العميل دفع أو بعت إيصال، فالحذف محتاج رد فلوس. رجّع الفرق للعميل الأول، وبعدها سجّل الرد.';

/**
 * The bill of an order after some of a store's items are taken off: the same
 * rules as checkout. Delivery and tip stay; a percentage coupon follows the
 * items, a fixed one stays; the service fee never goes up.
 */
export function billWithout(order: any, storeId: string, removed: number, percentCoupon: boolean) {
  const snapshots: any[] = Array.isArray(order.store_snapshots) ? order.store_snapshots : [];
  const oldSubtotal = num(order.subtotal), oldDiscount = num(order.discount);
  const oldService = round(snapshots.reduce((sum, snap) => sum + num(snap.serviceFee), 0));
  const totalOf = (subtotal: number, discount: number, service: number, tax: number) =>
    round(subtotal + num(order.delivery_fee) + service - discount + num(order.tip) + tax);
  // An order whose saved bill does not add up is left to a person.
  if (!snapshots.some(snap => snap.id === storeId) ||
      Math.abs(totalOf(oldSubtotal, oldDiscount, oldService, num(order.additional_tax)) - num(order.total_amount)) > 0.01)
    throw new AdminError(409, 'حساب الطلب ده محتاج مراجعة يدوي، ومش هينفع يتعدّل تلقائيًا.');
  const gross = snapshots.map(snap => ({ snap, value: round(num(snap.subtotal) - (snap.id === storeId ? removed : 0)) }));
  const subtotal = round(gross.reduce((sum, { value }) => sum + value, 0));
  const discount = percentCoupon && oldSubtotal > 0
    ? round(oldDiscount * subtotal / oldSubtotal) : Math.min(oldDiscount, subtotal);
  const taxes = orderTaxSnapshots(
    gross.map(({ snap, value }) => ({ id: snap.id, product: { storeId: snap.id, price: value }, quantity: 1, extraPrice: 0 }) as any),
    new Map(snapshots.map(snap => [snap.id, snap])), discount);
  const serviceFee = Math.min(oldService, calculateServiceFee(subtotal));
  let allocated = 0;
  const storeSnapshots = taxes.storeSnapshots.map((snap: any, index, all) => {
    const share = index === all.length - 1 ? round(serviceFee - allocated) : round(subtotal ? serviceFee * snap.subtotal / subtotal : 0);
    allocated = round(allocated + share);
    return { ...snap, serviceFee: share, total: round(snap.total + share) };
  });
  return {
    subtotal, discount, serviceFee, storeSnapshots,
    taxTotal: taxes.taxTotal, includedTax: taxes.includedTax, additionalTax: taxes.additionalTax,
    total: totalOf(subtotal, discount, serviceFee, taxes.additionalTax),
  };
}

/** Works out the new bill and, unless it is only a preview, saves it. */
export async function removeMissingItems(input: any, actorId: string) {
  const ids: string[] = Array.isArray(input.itemIds) ? [...new Set<string>(input.itemIds.map(String))] : [];
  if (!ids.length || ids.length > 50) throw new AdminError(400, 'اختر الأصناف المطلوب حذفها.');
  const client = supabaseAdminClient();
  const [{ data: order, error }, { data: ticket, error: ticketError }] = await Promise.all([
    client.from('orders').select('*').eq('id', input.orderId).maybeSingle(),
    client.from('order_fulfillments').select('items,issue_open,status').eq('order_id', input.orderId).eq('store_id', input.storeId).maybeSingle(),
  ]);
  if (error || ticketError) throw new AdminError(503, 'تعذر قراءة الطلب.');
  if (!order || !ticket) throw new AdminError(404, 'الطلب أو تذكرة المتجر غير موجودة.');
  if (!ticket.issue_open) throw new AdminError(409, 'البلاغ ده اترد عليه خلاص.');
  if (!['cash', 'instapay', 'vodafone_cash'].includes(order.payment_method) || order.payment_status === 'paid' ||
      order.payment_confirmed_at || order.receipt_url) throw new AdminError(409, paidMessage);
  const items: any[] = Array.isArray(ticket.items) ? ticket.items : [];
  const removed = items.filter((item, index) => ids.includes(itemKey(item, index)));
  if (removed.length !== ids.length) throw new AdminError(409, 'أصناف الطلب اتغيرت. حدّث الصفحة.');
  if (removed.length === items.length) throw new AdminError(409, 'كل أصناف المتجر مش موجودة. الغي الطلب بدل الحذف.');
  let percentCoupon = false;
  if (num(order.discount) > 0) {
    const { data: coupon, error: couponError } = order.coupon_code
      ? await client.from('coupons').select('discount_type').eq('code', order.coupon_code).maybeSingle()
      : { data: null, error: null };
    if (couponError) throw new AdminError(503, 'تعذر قراءة كود الخصم.');
    percentCoupon = coupon?.discount_type === 'percent';
  }
  const bill = billWithout(order, input.storeId, round(removed.reduce((sum, item) => sum + lineTotal(item), 0)), percentCoupon);
  const names = removed.map(item => `${num(item.quantity)} ${item.product?.name || 'صنف'}`).join('، ');
  const result = { oldTotal: num(order.total_amount), total: bill.total, names, customerId: order.customer_id as string | null, orderNumber: order.order_number as string };
  if (input.preview === true) return result;
  if (round(num(input.expectedTotal)) !== bill.total) throw new AdminError(409, 'الإجمالي اتغير. راجع الطلب تاني.');
  const { error: saveError } = await client.rpc('remove_sangoub_missing_items', {
    p_order_id: input.orderId, p_store_id: input.storeId, p_actor_id: actorId, p_item_ids: ids,
    p_expected_total: order.total_amount, p_bill: bill,
    p_answer: `اتحذف من الطلب: ${names}`.slice(0, 480) + '. كمّل الباقي.',
  });
  if (saveError) {
    if (saveError.code === '42501') throw new AdminError(403, 'تعديل الطلب لمدير النظام بس.');
    if (saveError.message?.includes('ORDER_PAID')) throw new AdminError(409, paidMessage);
    if (saveError.code === '40001' || saveError.code === '23514') throw new AdminError(409, 'الطلب اتغير أو خرج من المتجر. حدّث الصفحة.');
    console.warn('Missing items not removed:', saveError.message);
    throw new AdminError(503, 'تعذر تعديل الطلب، وما اتغيرش فيه حاجة.');
  }
  return result;
}
