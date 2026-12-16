import { supabase } from "./supabase";
import { sendOrderStageNotice } from "./orderStageNotice";
import { apiUrl, serverOrderWorkflow } from "./apiUrl";
import { authenticatedApi } from "./authenticatedApi";

export async function orderDelivery(body: { action: "code" | "deliver"; orderId: string; otpCode?: string; collectedAmount?: number; transferReference?: string }) {
  // The customer's receipt code only ever comes from the server: a code
  // worked out in the browser would not match the one the courier must enter.
  if (body.action === "code" || serverOrderWorkflow || body.transferReference !== undefined)
    return authenticatedApi('/api/order-delivery', body);
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  const user = session?.user;

  const isStaticWeb = typeof window !== 'undefined' && 
    (window.location.hostname.includes('el7lm.com') || window.location.hostname.includes('pages.dev') || window.location.hostname.includes('workers.dev'));

  // 1. Try backend server if available (skip on static CDN web deployment where /api/* returns 405 Method Not Allowed)
  if (token && !isStaticWeb) {
    try {
      const response = await fetch(apiUrl("/api/order-delivery"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body)
      });
      if (response.ok) {
        const data = await response.json();
        return data;
      }
    } catch {
      // Backend not running on static deployment, fallback to direct Supabase below
    }
  }

  // 2. Direct Supabase Fallback
  if (body.action === "deliver") {
    // Fetch order details for notification and verification
    const { data: ord, error: orderError } = await supabase
      .from('orders')
      .select('id, store_id, order_number, courier_name, total_amount, fulfillment_version')
      .eq('id', body.orderId)
      .maybeSingle();
    if (orderError || !ord) throw orderError || new Error('تعذر العثور على الطلب.');
    if (ord.fulfillment_version === 2)
      return authenticatedApi('/api/order-delivery', body);

    const deliveredAt = new Date().toISOString();
    const collected = typeof body.collectedAmount === 'number' ? body.collectedAmount : Number(ord?.total_amount) || 0;

    // Update order status in Supabase (Clean schema - guaranteed columns only)
    const { data: updated, error: updErr } = await supabase
      .from('orders')
      .update({
        status: 'delivered',
        payment_status: 'paid',
        updated_at: deliveredAt
      })
      .eq('id', body.orderId).select('id').maybeSingle();

    if (updErr || !updated) throw updErr || new Error('تعذر تأكيد تسليم الطلب.');
    sendOrderStageNotice(body.orderId);

    // Try optional metadata update non-blockingly (without non-existent collected_amount column)
    try {
      await supabase
        .from('orders')
        .update({
          delivered_at: deliveredAt,
          courier_checklist: { collectedPayment: true, collectedAmount: collected, deliveredAt }
        })
        .eq('id', body.orderId);
    } catch {}

    const orderNum = ord?.order_number || String(body.orderId).slice(0, 8);
    const courierName = ord?.courier_name || user?.user_metadata?.full_name || 'كابتن سنجوب';

    // Notify Merchant / Store Owner
    if (ord?.store_id) {
      try {
        const { data: merchants } = await supabase
          .from('profiles')
          .select('id')
          .or(`store_id.eq.${ord.store_id},role.eq.merchant`);

        if (merchants && merchants.length > 0) {
          const notifs = merchants.slice(0, 5).map(m => ({
            user_id: m.id,
            title: 'اكتمل تسليم الطلب للعميل ✅',
            body: `أكّد ${courierName} تسليم الطلب رقم #${orderNum} للعميل بنجاح وتم إغلاق الفاتورة.`,
            type: 'order',
            data: { orderId: body.orderId, status: 'delivered' }
          }));
          await supabase.from('notifications').insert(notifs);
        }
      } catch (err) {
        console.warn('[orderDelivery] Merchant notification insert warning:', err);
      }
    }

    return { ok: true, status: 'delivered' };
  }

  throw new Error("إجراء تسليم غير صالح.");
}
