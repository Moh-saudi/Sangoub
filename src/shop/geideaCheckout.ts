let loading: Promise<void> | null = null;

const GEIDEA_CONFIG = {
  merchantPublicKey: import.meta.env?.VITE_GEIDEA_MERCHANT_PUBLIC_KEY || '3448c010-87b1-41e7-9771-cac444268cfb',
  sessionProxyUrl: 'https://www.el7lm.com/api/geidea/create-session',
  callbackUrl: 'https://sangoub.el7lm.com/checkout/success',
  returnUrl: 'https://sangoub.el7lm.com/checkout/success',
};

export interface CreateSessionParams {
  orderId: string;
  amount: number;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
}

export async function createGeideaPaymentSession(params: CreateSessionParams): Promise<{ sessionId: string }> {
  const orderId = String(params.orderId || `ord-${Date.now()}`);
  const amount = Number(params.amount) || 20.0;
  const customerEmail = params.customerEmail || 'customer@sangoub.el7lm.com';
  const customerName = params.customerName || 'عميل سنجوب';

  // 1. Primary: Secure Parent Session Proxy (handles HMAC signing, Basic Auth, CORS & per-request dynamic callback)
  try {
    const cleanRef = `EL7LM${orderId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18).toUpperCase()}`;
    const proxyRes = await fetch(GEIDEA_CONFIG.sessionProxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount,
        currency: 'EGP',
        orderId,
        merchantReferenceId: cleanRef,
        customerEmail,
        customerName,
        customerPhone: params.customerPhone || '01000000000',
        callbackUrl: 'https://www.el7lm.com/api/geidea/callback',
        returnUrl: `${GEIDEA_CONFIG.returnUrl}?orderId=${encodeURIComponent(orderId)}`,
      }),
    });

    if (proxyRes.ok) {
      const data = await proxyRes.json();
      if (data?.sessionId) {
        return { sessionId: data.sessionId };
      }
      if (data?.session?.id) {
        return { sessionId: data.session.id };
      }
    } else {
      const errData = await proxyRes.json().catch(() => null);
      if (errData?.error) {
        console.warn('Geidea session proxy reported error:', errData);
      }
    }
  } catch (proxyErr) {
    console.warn('Geidea session proxy unreachable, trying local endpoint:', proxyErr);
  }

  // 2. Secondary: Local /api/geidea/session endpoint
  try {
    const workerRes = await fetch('/api/geidea/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (workerRes.ok) {
      const data = await workerRes.json();
      if (data?.sessionId) {
        return { sessionId: data.sessionId };
      }
    }
  } catch {}

  throw new Error('تعذر بدء جلسة الدفع بالبطاقة البنكية حالياً. يرجى المحاولة ثانية.');
}

/**
 * 🔍 جلب وتأكيد تفاصيل وحالة العملية عبر خادم التطبيق الآمن (بدون كشف مفاتيح جيديا في المتصفح)
 */
export async function fetchGeideaOrderDetails(orderIdOrReference: string): Promise<any> {
  try {
    const res = await fetch(`/api/geidea/checkout?orderId=${encodeURIComponent(orderIdOrReference)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      return data?.order || data?.orders?.[0] || data;
    }
  } catch (err) {
    console.warn('Geidea fetch order details error:', err);
  }
  return null;
}

declare global {
  interface Window {
    GeideaCheckout?: new (
      success: (result: unknown) => void,
      error: (result: unknown) => void,
      cancel: () => void,
    ) => { startPayment: (id: string) => void };
  }
}

export interface GeideaCheckoutCallbacks {
  onSuccess: (result: unknown) => void;
  onError?: (err: unknown) => void;
  onCancel?: () => void;
}

/** Exact Geidea hosts only: `includes('geidea.net')` also matched
 * look-alike domains such as geidea.net.example.com. */
export function isTrustedPaymentOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  const host = url.hostname;
  return host === 'merchant.geidea.net' || host.endsWith('.merchant.geidea.net') ||
    host === 'geidea.net' || host.endsWith('.geidea.net');
}

export async function openGeideaPayment(
  sessionIdOrUrl: string,
  callbacksOrSuccess?: (() => void) | GeideaCheckoutCallbacks,
): Promise<void> {
  if (!sessionIdOrUrl) {
    throw new Error('معرف جلسة الدفع غير متوفر.');
  }

  // If a direct hosted payment redirect URL is provided, redirect directly
  if (sessionIdOrUrl.startsWith('http://') || sessionIdOrUrl.startsWith('https://')) {
    window.location.assign(sessionIdOrUrl);
    return;
  }

  if (!window.GeideaCheckout) {
    if (!loading) {
      loading = new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://www.merchant.geidea.net/hpp/geideaCheckout.min.js';
        script.async = true;
        const timer = window.setTimeout(() => {
          script.remove();
          reject(new Error('انتهت مهلة تحميل بوابة الدفع. يرجى المحاولة ثانية.'));
        }, 15000);
        script.onload = () => {
          window.clearTimeout(timer);
          window.GeideaCheckout ? resolve() : reject(new Error('تعذر تهيئة بوابة جيديا.'));
        };
        script.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('تعذر الاتصال ببوابة الدفع جيديا.'));
        };
        document.head.appendChild(script);
      }).catch((e) => {
        loading = null;
        throw e;
      });
    }
    await loading;
  }

  let resolved = false;

  const rawSuccess = typeof callbacksOrSuccess === 'function' 
    ? callbacksOrSuccess 
    : callbacksOrSuccess?.onSuccess || (() => {});
  const rawError = typeof callbacksOrSuccess === 'function'
    ? callbacksOrSuccess
    : callbacksOrSuccess?.onError || (() => {});
  const rawCancel = typeof callbacksOrSuccess === 'function'
    ? callbacksOrSuccess
    : callbacksOrSuccess?.onCancel || (() => {});

  const handleSuccess = (res: any) => {
    if (resolved) return;
    resolved = true;
    window.removeEventListener('message', messageHandler);
    rawSuccess(res);
  };

  const handleError = (err: any) => {
    if (resolved) return;
    resolved = true;
    window.removeEventListener('message', messageHandler);
    rawError(err);
  };

  const handleCancel = () => {
    if (resolved) return;
    resolved = true;
    window.removeEventListener('message', messageHandler);
    rawCancel();
  };

  // Direct window postMessage listener that bypasses any internal iframe exceptions in GeideaCheckout script
  const messageHandler = (event: MessageEvent) => {
    try {
      const data = event.data;
      if (!data) return;
      if (!isTrustedPaymentOrigin(event.origin) || typeof data !== 'object') return;

      if (data.callback === 'onSuccess' || data.status === 'Success' || data.detailedStatus === 'Paid') {
        handleSuccess(data);
      } else if (data.callback === 'onError' || data.status === 'Failed') {
        handleError(data);
      } else if (data.callback === 'onCancel') {
        handleCancel();
      }
    } catch {}
  };

  window.addEventListener('message', messageHandler);

  const checkout = new window.GeideaCheckout!(handleSuccess, handleError, handleCancel);
  checkout.startPayment(sessionIdOrUrl);
}
