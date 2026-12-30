import { allowedAuthRedirect } from '../authConfirmRedirect.ts';

export type GoogleOAuthEnv = {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
};

type StatePayload = {
  c: string;
  n: string;
  r: string;
  exp: number;
};

const CSRF_COOKIE_NAME = 'sangoub_google_oauth_csrf';
const STATE_TTL_MS = 10 * 60 * 1000;
const DEFAULT_SUPABASE_URL = 'https://tvnsqatkaqyubeznhnmu.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_9ORqYV9HK0AbacKtYSRZiA_K7hcJ4yI';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function readEnv(env: GoogleOAuthEnv, key: keyof GoogleOAuthEnv): string {
  const fromEnv = env?.[key];
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim();
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const fromProcess = proc?.env?.[key];
  return typeof fromProcess === 'string' ? fromProcess.trim() : '';
}

function getConfig(env: GoogleOAuthEnv) {
  const clientId = readEnv(env, 'GOOGLE_CLIENT_ID');
  const clientSecret = readEnv(env, 'GOOGLE_CLIENT_SECRET');
  const supabaseUrl = (readEnv(env, 'SUPABASE_URL') || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const supabasePublishableKey =
    readEnv(env, 'SUPABASE_PUBLISHABLE_KEY') || DEFAULT_SUPABASE_PUBLISHABLE_KEY;
  return {
    clientId,
    clientSecret,
    supabaseUrl,
    supabasePublishableKey,
    configured: Boolean(clientId && clientSecret),
  };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array | null {
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function signState(payload: StatePayload, secret: string): Promise<string> {
  const encodedPayload = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

async function verifyState(state: string, secret: string): Promise<StatePayload | null> {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  const sigBytes = base64UrlToBytes(encodedSig);
  const payloadBytes = base64UrlToBytes(encodedPayload);
  if (!sigBytes || !payloadBytes) return null;

  const key = await importHmacKey(secret);
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(encodedPayload));
  if (!valid) return null;

  try {
    const parsed = JSON.parse(decoder.decode(payloadBytes)) as Partial<StatePayload>;
    if (
      typeof parsed.c !== 'string' ||
      !parsed.c ||
      typeof parsed.n !== 'string' ||
      !parsed.n ||
      typeof parsed.r !== 'string' ||
      !parsed.r ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return { c: parsed.c, n: parsed.n, r: parsed.r, exp: parsed.exp };
  } catch {
    return null;
  }
}

function readCookie(request: Request, name: string): string {
  const header = request.headers.get('cookie') || '';
  if (!header) return '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return '';
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  if (aBytes.length !== bBytes.length || aBytes.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function stripFragment(target: string): string {
  const hashIdx = target.indexOf('#');
  return hashIdx === -1 ? target : target.slice(0, hashIdx);
}

function clearCsrfCookieHeader(): string {
  return `${CSRF_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=0`;
}

function baseRedirectHeaders(location: string, setCookie: string): Headers {
  const headers = new Headers();
  headers.set('Location', location);
  headers.set('Set-Cookie', setCookie);
  headers.set('Cache-Control', 'no-store');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return headers;
}

function errorRedirect(target: string, code: string, description: string): Response {
  const cleanTarget = stripFragment(target);
  const fragment = `error=${encodeURIComponent(code)}&error_description=${encodeURIComponent(description)}`;
  return new Response(null, {
    status: 302,
    headers: baseRedirectHeaders(`${cleanTarget}#${fragment}`, clearCsrfCookieHeader()),
  });
}

export function handleGoogleOAuthStatus(env: GoogleOAuthEnv): Response {
  const { configured } = getConfig(env);
  return new Response(JSON.stringify({ configured }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export async function handleGoogleOAuthStart(
  request: Request,
  env: GoogleOAuthEnv,
  siteOrigin: string,
): Promise<Response> {
  const cfg = getConfig(env);
  if (!cfg.configured) {
    return new Response(JSON.stringify({ error: 'Google OAuth not configured' }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  const origin = siteOrigin.replace(/\/+$/, '');
  const reqUrl = new URL(request.url);
  const safeRedirectTo =
    allowedAuthRedirect(reqUrl.searchParams.get('redirect_to'), origin) || `${origin}/`;

  const csrf = randomHex(32);
  const rawNonce = randomHex(32);
  const hashedNonce = await sha256Hex(rawNonce);
  const state = await signState(
    {
      c: csrf,
      n: rawNonce,
      r: safeRedirectTo,
      exp: Date.now() + STATE_TTL_MS,
    },
    cfg.clientSecret,
  );

  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', cfg.clientId);
  googleAuthUrl.searchParams.set('redirect_uri', `${origin}/api/auth/google/callback`);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('state', state);
  googleAuthUrl.searchParams.set('nonce', hashedNonce);
  googleAuthUrl.searchParams.set('prompt', 'select_account');

  const cookie = `${CSRF_COOKIE_NAME}=${csrf}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/google; Max-Age=600`;
  return new Response(null, {
    status: 302,
    headers: baseRedirectHeaders(googleAuthUrl.toString(), cookie),
  });
}

export async function handleGoogleOAuthCallback(
  request: Request,
  env: GoogleOAuthEnv,
  siteOrigin: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const origin = siteOrigin.replace(/\/+$/, '');
  const fallbackTarget = `${origin}/`;
  const cfg = getConfig(env);

  if (!cfg.configured) {
    return errorRedirect(fallbackTarget, 'server_error', 'Google OAuth not configured');
  }

  const reqUrl = new URL(request.url);
  const stateParam = reqUrl.searchParams.get('state') || '';
  const payload = await verifyState(stateParam, cfg.clientSecret);
  const csrfCookie = readCookie(request, CSRF_COOKIE_NAME);

  if (!payload || !constantTimeEqual(csrfCookie, payload.c)) {
    return errorRedirect(
      fallbackTarget,
      'access_denied',
      'Invalid or expired Google sign-in state',
    );
  }

  const safeRedirect = allowedAuthRedirect(payload.r, origin) || fallbackTarget;
  const googleError = reqUrl.searchParams.get('error');
  if (googleError) {
    const googleErrorDesc =
      reqUrl.searchParams.get('error_description') || 'Google sign-in was cancelled';
    return errorRedirect(safeRedirect, googleError, googleErrorDesc);
  }

  const code = reqUrl.searchParams.get('code') || '';
  if (!code) {
    return errorRedirect(safeRedirect, 'access_denied', 'Missing authorization code');
  }

  let googleData: { id_token?: string; access_token?: string } | null = null;
  try {
    const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: `${origin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }).toString(),
    });
    if (!tokenRes.ok) {
      return errorRedirect(safeRedirect, 'server_error', 'Failed to verify Google account');
    }
    googleData = (await tokenRes.json()) as { id_token?: string; access_token?: string };
  } catch {
    return errorRedirect(safeRedirect, 'server_error', 'Failed to verify Google account');
  }

  if (!googleData?.id_token) {
    return errorRedirect(safeRedirect, 'server_error', 'Failed to verify Google account');
  }

  let supabaseSession: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number | string;
    expires_at?: number | string;
    token_type?: string;
  } | null = null;
  try {
    const body: Record<string, string> = {
      provider: 'google',
      id_token: googleData.id_token,
      nonce: payload.n,
    };
    if (googleData.access_token) {
      body.access_token = googleData.access_token;
    }
    const supaRes = await fetchImpl(`${cfg.supabaseUrl}/auth/v1/token?grant_type=id_token`, {
      method: 'POST',
      headers: {
        apikey: cfg.supabasePublishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!supaRes.ok) {
      return errorRedirect(safeRedirect, 'server_error', 'Failed to establish session');
    }
    supabaseSession = (await supaRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number | string;
      expires_at?: number | string;
      token_type?: string;
    };
  } catch {
    return errorRedirect(safeRedirect, 'server_error', 'Failed to establish session');
  }

  if (
    !supabaseSession?.access_token ||
    !supabaseSession.refresh_token ||
    supabaseSession.expires_in === undefined ||
    supabaseSession.expires_in === null
  ) {
    return errorRedirect(safeRedirect, 'server_error', 'Failed to establish session');
  }

  const fragmentParams = new URLSearchParams();
  fragmentParams.set('access_token', String(supabaseSession.access_token));
  fragmentParams.set('expires_in', String(supabaseSession.expires_in));
  fragmentParams.set('refresh_token', String(supabaseSession.refresh_token));
  fragmentParams.set('token_type', String(supabaseSession.token_type || 'bearer'));
  if (supabaseSession.expires_at !== undefined && supabaseSession.expires_at !== null) {
    fragmentParams.set('expires_at', String(supabaseSession.expires_at));
  }

  const finalTarget = `${stripFragment(safeRedirect)}#${fragmentParams.toString()}`;
  return new Response(null, {
    status: 302,
    headers: baseRedirectHeaders(finalTarget, clearCsrfCookieHeader()),
  });
}
