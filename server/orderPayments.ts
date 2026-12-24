import { supabaseAdminClient } from './supabaseAdmin.ts';
import { ASIMA_CONFIG, GeideaGateway } from './integrations.ts';
import { CASH_PAYMENT_LIMIT_EGP } from '../src/utils/paymentPolicy.ts';

export const orderPaymentMethods = ['cash', 'geidea', 'instapay', 'vodafone_cash'] as const;
export type OrderPaymentMethod = typeof orderPaymentMethods[number];

export function isOrderPaymentMethod(value: unknown): value is OrderPaymentMethod {
  return orderPaymentMethods.some(method => method === value);
}

export async function changeOrderPayment(orderId: string, uid: string, from: OrderPaymentMethod, to: OrderPaymentMethod) {
  const client = supabaseAdminClient();
  async function switchIfEligible(checkedSessionAt: string | null, cancelledReference: string | null = null) {
    const { data, error } = await client.rpc('change_sangoub_order_payment_v2', {
      p_order_id: orderId,
      p_customer_id: uid,
      p_previous_method: from,
      p_payment_method: to,
      p_cash_limit: CASH_PAYMENT_LIMIT_EGP,
      p_checked_session_at: checkedSessionAt,
      p_checked_cancelled_reference: cancelledReference,
    });
    if (error) throw new Error('PAYMENT_METHOD_CHANGE_FAILED');
    return data;
  }

  let result = await switchIfEligible(null);
  if (result?.state === 'verify') {
    const requireCancellation = result.requiresCancellation === true;
    // Leaving the card page before entering a card creates no order at Geidea, so
    // no cancellation is ever reported. A complete lookup with nothing paid and
    // nothing in progress is enough for the customer to choose another method.
    const closed = await GeideaGateway.hasUnpaidClosedAttempts(result.referenceId, result.providerId);
    if (!closed) return { state: 'payment_pending' };
    result = await switchIfEligible(result.sessionUpdatedAt, requireCancellation ? result.referenceId : null);
    if (result?.state === 'verify') return { state: 'payment_pending' };
  }
  return result;
}

function trustedRedirect(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (url.hostname === 'merchant.geidea.net' || url.hostname.endsWith('.merchant.geidea.net')) ? url.href : null;
  } catch { return null; }
}

function publicPaymentUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('GEIDEA_INVALID_CALLBACK_CONFIGURATION');
  }
  return url;
}

export async function ensureOrderPayment(orderId: string, email: string, uid: string, returnToApp = false) {
  if (!GeideaGateway.isConfigured()) return { error: 'الدفع الإلكتروني مؤجل وغير متاح حاليًا.' };
  const callbackUrl = publicPaymentUrl(ASIMA_CONFIG.geidea.callbackUrl);
  const webReturnUrl = publicPaymentUrl(ASIMA_CONFIG.geidea.returnUrl);
  const returnUrl = returnToApp ? new URL('/api/geidea/return', webReturnUrl) : webReturnUrl;
  returnUrl.searchParams.set(returnToApp ? 'sangoubOrderId' : 'orderId', orderId);

  const client = supabaseAdminClient();
  const { data: serverOrder, error: orderError } = await client.from('orders')
    .select('id')
    .eq('id', orderId)
    .eq('customer_id', uid)
    .like('client_request_id', 'api-ord-%')
    .maybeSingle();
  if (orderError) throw new Error('PAYMENT_ORDER_LOOKUP_FAILED');
  if (!serverOrder) return { error: 'استكمل الدفع من المكان الذي أنشأت فيه الطلب.' };

  const claimArgs = { p_order_id: orderId, p_customer_id: uid };
  const { data: initialClaim, error: claimError } = await client.rpc('claim_sangoub_payment_session', claimArgs);
  if (claimError) throw new Error('PAYMENT_CLAIM_FAILED');
  let claim = initialClaim;
  if (claim?.state === 'verify') {
    const closed = await GeideaGateway.hasUnpaidClosedAttempts(claim.referenceId, claim.providerId).catch(() => false);
    if (!closed) {
      return { error: 'لم يُحسم سداد المحاولة السابقة بعد. حدّث حالة الطلب قبل متابعة الدفع.' };
    }
    const verifiedClaim = await client.rpc('claim_sangoub_payment_session', {
      ...claimArgs,
      p_checked_session_at: claim.sessionUpdatedAt,
      p_checked_reference_id: claim.referenceId,
    });
    if (verifiedClaim.error) throw new Error('PAYMENT_RENEWAL_CLAIM_FAILED');
    claim = verifiedClaim.data;
  }
  if (claim?.state === 'paid') return { alreadyPaid: true };
  if (claim?.state === 'ready') return { sessionId: claim.sessionId || null, redirectUrl: claim.redirectUrl || null };
  if (claim?.state === 'creating') return { error: 'جارٍ تجهيز جلسة الدفع. حاول مرة أخرى بعد لحظات.' };
  if (claim?.state !== 'new') return { error: 'تعذر تهيئة جلسة الدفع. احتفظ برقم الطلب وتواصل مع الدعم قبل إنشاء طلب جديد.' };

  const result = await GeideaGateway.createOrderPayment({
    orderId,
    amount: Number(claim.amount),
    currency: 'EGP',
    customerEmail: email,
    customerName: String(claim.customerName || 'عميل سنجوب'),
    returnUrl: returnUrl.href,
    callbackUrl: callbackUrl.href,
  });
  const providerId = typeof result.orderId === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(result.orderId) ? result.orderId : null;
  const redirectUrl = trustedRedirect(result.redirectUrl);
  if (!result.success || (!result.sessionId && !redirectUrl) || !result.referenceId) {
    await client.rpc('finish_sangoub_payment_session', { p_order_id: orderId, p_state: 'uncertain' });
    return { error: 'لم تكتمل تهيئة الدفع. طلبك محفوظ وغير مدفوع؛ تواصل مع الدعم برقم الطلب.' };
  }
  const { data: saved, error: saveError } = await client.rpc('finish_sangoub_payment_session', {
    p_order_id: orderId, p_state: 'ready', p_reference_id: result.referenceId,
    p_provider_id: providerId, p_session_id: result.sessionId || null, p_redirect_url: redirectUrl,
  });
  if (saveError || saved !== true) return { error: 'أنشأ مزود الدفع الجلسة لكن تعذر تسجيلها؛ لا تنشئ طلبًا آخر، تواصل مع الدعم.' };
  return { sessionId: result.sessionId || null, redirectUrl };
}
