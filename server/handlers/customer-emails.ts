import type { SupabaseClient } from '@supabase/supabase-js';
import { mobileCors } from '../mobileCors.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { getResendFromAddress, normalizeValidEmail, sendResendEmails } from '../resendEmail.ts';
import { buildInvoiceEmail, buildWelcomeEmail } from '../customerEmails.ts';

/**
 * Emails a signed-in customer asks for:
 * - action "invoice": the invoice of one of their own orders, to their own email.
 * - action "welcome": the welcome email, once, after the first sign-in.
 * Each account may ask a few times per 10 minutes.
 */
const WINDOW_MS = 10 * 60 * 1000;
const LIMITS: Record<string, number> = { invoice: 3, welcome: 2 };
const recent = new Map<string, number[]>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_ROLES = new Set(['employee', 'customer', 'client', 'user', '']);

class EmailRequestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function resetCustomerEmailLimits() {
  recent.clear();
}

function allow(key: string, limit: number, now = Date.now()) {
  const kept = (recent.get(key) || []).filter((time) => time > now - WINDOW_MS);
  if (kept.length >= limit) {
    recent.set(key, kept);
    return false;
  }
  kept.push(now);
  recent.set(key, kept);
  return true;
}

export function createCustomerEmailsHandler(clientProvider: () => SupabaseClient = supabaseAdminClient) {
  return async function handler(req: any, res: any) {
    res.setHeader('Cache-Control', 'no-store');
    if (mobileCors(req, res)) return;
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    try {
      const token = req.headers?.authorization?.match(/^Bearer (.+)$/)?.[1];
      if (!token) throw new EmailRequestError(401, 'سجّل الدخول أولاً.');
      const client = clientProvider();
      const { data: auth, error: authError } = await client.auth.getUser(token);
      if (authError || !auth.user) throw new EmailRequestError(401, 'انتهت الجلسة. سجّل الدخول مرة أخرى.');
      const user = auth.user;
      const email = normalizeValidEmail(user.email);
      if (!email) throw new EmailRequestError(400, 'لا يوجد بريد إلكتروني صالح في حسابك.');

      const action = req.body?.action;
      if (action !== 'invoice' && action !== 'welcome') throw new EmailRequestError(400, 'طلب غير معروف.');
      const limiter = req.env?.AUTH_EMAIL_LIMITER;
      if (limiter && typeof limiter.limit === 'function') {
        const { success } = await limiter.limit({ key: `${action}:${user.id}` });
        if (!success) throw new EmailRequestError(429, 'طلبت هذه الرسالة عدة مرات. انتظر 10 دقائق ثم حاول مرة أخرى.');
      }
      if (!allow(`${action}:${user.id}`, LIMITS[action])) {
        throw new EmailRequestError(429, 'طلبت هذه الرسالة عدة مرات. انتظر 10 دقائق ثم حاول مرة أخرى.');
      }

      const apiKey = String(req.env?.RESEND_API_KEY || process.env.RESEND_API_KEY || '').trim();
      const from = getResendFromAddress(String(req.env?.RESEND_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || ''));
      const origin = String(req.env?.APP_URL || process.env.APP_URL || 'https://sangoub.el7lm.com').replace(/\/+$/, '');

      if (action === 'invoice') {
        const orderId = req.body?.orderId;
        if (typeof orderId !== 'string' || !UUID.test(orderId)) throw new EmailRequestError(400, 'رقم الطلب غير صالح.');
        const { data: order, error } = await client
          .from('orders')
          .select('id,customer_id,order_number,created_at,restaurant_name,customer_name,delivery_address,payment_method,subtotal,delivery_fee,discount,tip,additional_tax,total_amount,order_items(product_name,price,extra_price,quantity)')
          .eq('id', orderId)
          .maybeSingle();
        if (error) throw new EmailRequestError(503, 'تعذر قراءة الطلب الآن. حاول بعد قليل.');
        if (!order || order.customer_id !== user.id) throw new EmailRequestError(404, 'لم نجد هذا الطلب في حسابك.');
        const message = buildInvoiceEmail(order as any, (order as any).order_items || [], origin);
        const result = await sendResendEmails({ recipients: [email], ...message, from, apiKey });
        if (!result.configured) throw new EmailRequestError(503, 'إرسال البريد غير متاح حالياً. حاول لاحقاً.');
        if (!result.sent) throw new EmailRequestError(502, 'تعذر إرسال الفاتورة الآن. حاول بعد قليل.');
        return res.status(200).json({ ok: true, email });
      }

      const { data: profile, error: profileError } = await client
        .from('profiles')
        .select('id,role,full_name,welcome_email_sent_at')
        .eq('id', user.id)
        .maybeSingle();
      if (profileError) throw new EmailRequestError(503, 'تعذر قراءة الحساب الآن.');
      if (!profile || profile.welcome_email_sent_at || !CUSTOMER_ROLES.has(String(profile.role || '').toLowerCase())) {
        return res.status(200).json({ ok: true, sent: false });
      }
      // Claim the welcome first, so two devices signing in together send it once.
      const { data: claimed, error: claimError } = await client
        .from('profiles')
        .update({ welcome_email_sent_at: new Date().toISOString() })
        .eq('id', user.id)
        .is('welcome_email_sent_at', null)
        .select('id');
      if (claimError) throw new EmailRequestError(503, 'تعذر تحديث الحساب الآن.');
      if (!claimed || claimed.length === 0) return res.status(200).json({ ok: true, sent: false });
      const message = buildWelcomeEmail(profile.full_name || user.user_metadata?.full_name, origin);
      const result = await sendResendEmails({ recipients: [email], ...message, from, apiKey });
      if (!result.sent) {
        // Let a later sign-in try again once sending works.
        await client.from('profiles').update({ welcome_email_sent_at: null }).eq('id', user.id);
        return res.status(200).json({ ok: true, sent: false });
      }
      return res.status(200).json({ ok: true, sent: true });
    } catch (error) {
      if (error instanceof EmailRequestError) return res.status(error.status).json({ error: error.message });
      return res.status(503).json({ error: 'الخدمة غير متاحة حالياً. حاول بعد قليل.' });
    }
  };
}

export default createCustomerEmailsHandler();
