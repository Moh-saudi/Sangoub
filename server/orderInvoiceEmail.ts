import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdminClient } from './supabaseAdmin.ts';
import { getResendFromAddress, normalizeValidEmail, sendResendEmails } from './resendEmail.ts';
import { buildInvoiceEmail } from './customerEmails.ts';

export const INVOICE_ORDER_COLUMNS =
  'id,customer_id,order_number,created_at,restaurant_name,customer_name,delivery_address,payment_method,subtotal,delivery_fee,discount,coupon_code,tip,additional_tax,total_amount,order_items(product_name,price,extra_price,original_price,quantity)';

/**
 * Emails the invoice of a delivered order to its customer, unless the customer
 * turned invoice emails off in their account settings. Called once per order,
 * when the delivery is first recorded.
 */
export async function sendOrderInvoiceEmail(
  orderId: string,
  client: SupabaseClient = supabaseAdminClient(),
  env: Record<string, unknown> = process.env,
): Promise<'sent' | 'skipped' | 'failed'> {
  const { data: order, error } = await client.from('orders').select(INVOICE_ORDER_COLUMNS).eq('id', orderId).maybeSingle();
  if (error || !order?.customer_id) return error ? 'failed' : 'skipped';
  const { data: profile } = await client
    .from('profiles')
    .select('email,email_invoices')
    .eq('id', order.customer_id)
    .maybeSingle();
  if (profile && profile.email_invoices === false) return 'skipped';
  const { data: account } = await client.auth.admin.getUserById(order.customer_id);
  const email = normalizeValidEmail(account?.user?.email) || normalizeValidEmail(profile?.email);
  if (!email) return 'skipped';
  const origin = String(env.APP_URL || 'https://sangoub.el7lm.com').replace(/\/+$/, '');
  const message = buildInvoiceEmail(order as any, (order as any).order_items || [], origin);
  const result = await sendResendEmails({
    recipients: [email],
    ...message,
    from: getResendFromAddress(String(env.RESEND_FROM_EMAIL || '')),
    apiKey: String(env.RESEND_API_KEY || '').trim(),
  });
  return result.sent ? 'sent' : 'failed';
}
