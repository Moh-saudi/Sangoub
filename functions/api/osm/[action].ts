import { createOsmService, osmConfig } from '../../../server/osmProxy.ts';

type WorkerEnv = Record<string, string | undefined>;
type PagesContext = {
  request: Request;
  params: { action?: string };
  env: WorkerEnv;
};

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

let service: ReturnType<typeof createOsmService> | undefined;

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}

async function guestKey(request: Request): Promise<string> {
  const address = request.headers.get('cf-connecting-ip') || 'unknown';
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(address),
  );
  const digest = [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `guest:${digest}`;
}

async function identify(request: Request, env: WorkerEnv) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return { error: 'سجل الدخول لاستخدام المسار.', status: 401 };

  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return { error: 'إعداد التحقق من حساب Supabase غير متاح.', status: 503 };
  }

  try {
    const response = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return { error: 'جلسة الدخول غير صالحة، أعد تسجيل الدخول.', status: 401 };
    const user = await response.json() as {
      id?: string;
      email_confirmed_at?: string | null;
      phone_confirmed_at?: string | null;
    };
    if (!user.id) return { error: 'جلسة الدخول غير صالحة، أعد تسجيل الدخول.', status: 401 };
    if (!user.email_confirmed_at && !user.phone_confirmed_at) {
      return { error: 'أكد بريدك الإلكتروني أو هاتفك لاستخدام المسار.', status: 403 };
    }
    return { id: user.id };
  } catch {
    return { error: 'تعذر التحقق من حساب Supabase حاليًا.', status: 503 };
  }
}

export async function onRequest({ request, params, env }: PagesContext) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }
  const action = params.action;
  if (action !== 'search' && action !== 'route') {
    return reply(404, { error: 'خدمة خريطة غير موجودة.' });
  }
  if (request.method !== 'POST') {
    return reply(405, { error: 'تدعم خدمة الخرائط طلبات POST.' });
  }

  let identity: { id?: string; error?: string; status?: number };
  // Search, and a route for a signed-out visitor, run under a hashed-IP key
  // with the same per-caller budget; a signed-in route uses the account.
  const hasToken = /^Bearer .+$/.test(request.headers.get('authorization') || '');
  if (action === 'search' || !hasToken) {
    identity = { id: await guestKey(request) };
  } else {
    identity = await identify(request, env);
  }
  if (identity.error || !identity.id) {
    return reply(identity.status || 401, { error: identity.error || 'جلسة الدخول غير صالحة.' });
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return reply(400, { error: 'طلب خريطة غير صالح.' });
  }

  try {
    service ??= createOsmService(osmConfig(action, { ...env, NODE_ENV: 'production' }));
    const result = await service(action, input, identity.id);
    return new Response(JSON.stringify(result), { status: 200, headers });
  } catch (error) {
    const status = typeof error === 'object' && error !== null && 'status' in error
      ? Number((error as { status: unknown }).status)
      : 503;
    const message = error instanceof Error ? error.message : 'خدمة الخرائط غير متاحة مؤقتًا.';
    return reply(status >= 400 && status <= 599 ? status : 503, { error: message });
  }
}
