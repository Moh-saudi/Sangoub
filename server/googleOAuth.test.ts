import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  handleGoogleOAuthCallback,
  handleGoogleOAuthStart,
  handleGoogleOAuthStatus,
} from './handlers/google-oauth.ts';

const SITE_ORIGIN = 'https://sangoub.el7lm.com';
const SUPABASE_URL = 'https://tvnsqatkaqyubeznhnmu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_test_key';
const CONFIGURED_ENV = {
  GOOGLE_CLIENT_ID: '123456.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-google-client-secret-value',
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY: SUPABASE_KEY,
};

function extractCsrfCookie(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'expected Set-Cookie header');
  const match = setCookieHeader.match(/sangoub_google_oauth_csrf=([^;]+)/);
  assert.ok(match, 'expected CSRF cookie value');
  return match[1];
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

test('status reports configured false when secrets missing and true when present', async () => {
  const offRes = handleGoogleOAuthStatus({});
  assert.equal(offRes.status, 200);
  assert.deepEqual(await offRes.json(), { configured: false });
  assert.equal(offRes.headers.get('cache-control'), 'no-store');

  const onRes = handleGoogleOAuthStatus(CONFIGURED_ENV);
  assert.equal(onRes.status, 200);
  assert.deepEqual(await onRes.json(), { configured: true });
});

test('start returns 503 when unconfigured', async () => {
  const req = new Request(`${SITE_ORIGIN}/api/auth/google/start`);
  const res = await handleGoogleOAuthStart(req, {}, SITE_ORIGIN);
  assert.equal(res.status, 503);
  const body = (await res.json()) as { error?: string };
  assert.match(body.error || '', /not configured/i);
});

test('start redirects to Google with branded callback, hashed nonce, signed state, and secure CSRF cookie', async () => {
  const req = new Request(
    `${SITE_ORIGIN}/api/auth/google/start?redirect_to=${encodeURIComponent(`${SITE_ORIGIN}/admin`)}`,
  );
  const res = await handleGoogleOAuthStart(req, CONFIGURED_ENV, SITE_ORIGIN);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');

  const setCookie = res.headers.get('set-cookie') || '';
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Secure/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Path=\/api\/auth\/google/i);
  extractCsrfCookie(setCookie);

  const location = new URL(res.headers.get('location') || '');
  assert.equal(location.origin, 'https://accounts.google.com');
  assert.equal(location.pathname, '/o/oauth2/v2/auth');
  assert.equal(location.searchParams.get('client_id'), CONFIGURED_ENV.GOOGLE_CLIENT_ID);
  assert.equal(location.searchParams.get('redirect_uri'), `${SITE_ORIGIN}/api/auth/google/callback`);
  assert.equal(location.searchParams.get('response_type'), 'code');
  assert.equal(location.searchParams.get('scope'), 'openid email profile');
  assert.equal(location.searchParams.get('prompt'), 'select_account');
  assert.match(location.searchParams.get('nonce') || '', /^[0-9a-f]{64}$/);
  assert.ok((location.searchParams.get('state') || '').includes('.'));
});

test('start blocks open redirects and preserves app deep link and same-origin redirects', async () => {
  const evilReq = new Request(
    `${SITE_ORIGIN}/api/auth/google/start?redirect_to=${encodeURIComponent('https://evil.com/phish')}`,
  );
  const evilStart = await handleGoogleOAuthStart(evilReq, CONFIGURED_ENV, SITE_ORIGIN);
  const evilState = new URL(evilStart.headers.get('location') || '').searchParams.get('state') || '';
  const evilCsrf = extractCsrfCookie(evilStart.headers.get('set-cookie'));

  // Cancel callback reveals resolved safeRedirect
  const evilCb = await handleGoogleOAuthCallback(
    new Request(`${SITE_ORIGIN}/api/auth/google/callback?error=access_denied&state=${encodeURIComponent(evilState)}`, {
      headers: { cookie: `sangoub_google_oauth_csrf=${evilCsrf}` },
    }),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  assert.equal(evilCb.status, 302);
  assert.ok((evilCb.headers.get('location') || '').startsWith(`${SITE_ORIGIN}/#error=access_denied`));

  // Mobile deep link preserved
  const appUrl = 'com.el7lm.sangoub://auth/callback';
  const appStart = await handleGoogleOAuthStart(
    new Request(`${SITE_ORIGIN}/api/auth/google/start?redirect_to=${encodeURIComponent(appUrl)}`),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  const appState = new URL(appStart.headers.get('location') || '').searchParams.get('state') || '';
  const appCsrf = extractCsrfCookie(appStart.headers.get('set-cookie'));

  const appCb = await handleGoogleOAuthCallback(
    new Request(`${SITE_ORIGIN}/api/auth/google/callback?error=access_denied&state=${encodeURIComponent(appState)}`, {
      headers: { cookie: `sangoub_google_oauth_csrf=${appCsrf}` },
    }),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  assert.equal(appCb.status, 302);
  assert.ok((appCb.headers.get('location') || '').startsWith(`${appUrl}#error=access_denied`));
});

test('callback rejects missing CSRF cookie, mismatched CSRF cookie, and tampered state', async () => {
  const start = await handleGoogleOAuthStart(
    new Request(`${SITE_ORIGIN}/api/auth/google/start?redirect_to=${encodeURIComponent(`${SITE_ORIGIN}/admin`)}`),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  const state = new URL(start.headers.get('location') || '').searchParams.get('state') || '';
  const csrf = extractCsrfCookie(start.headers.get('set-cookie'));

  const missingCookieRes = await handleGoogleOAuthCallback(
    new Request(`${SITE_ORIGIN}/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  assert.equal(missingCookieRes.status, 302);
  assert.ok((missingCookieRes.headers.get('location') || '').startsWith(`${SITE_ORIGIN}/#error=access_denied`));
  assert.match(missingCookieRes.headers.get('set-cookie') || '', /Max-Age=0/i);

  const wrongCookieRes = await handleGoogleOAuthCallback(
    new Request(`${SITE_ORIGIN}/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`, {
      headers: { cookie: 'sangoub_google_oauth_csrf=wrong-value' },
    }),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  assert.equal(wrongCookieRes.status, 302);
  assert.ok((wrongCookieRes.headers.get('location') || '').startsWith(`${SITE_ORIGIN}/#error=access_denied`));

  const [payloadPart, sigPart] = state.split('.');
  const tamperedState = `${payloadPart}.${sigPart.slice(0, -1)}${sigPart.endsWith('A') ? 'B' : 'A'}`;
  const tamperedRes = await handleGoogleOAuthCallback(
    new Request(`${SITE_ORIGIN}/api/auth/google/callback?code=abc&state=${encodeURIComponent(tamperedState)}`, {
      headers: { cookie: `sangoub_google_oauth_csrf=${csrf}` },
    }),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  assert.equal(tamperedRes.status, 302);
  assert.ok((tamperedRes.headers.get('location') || '').startsWith(`${SITE_ORIGIN}/#error=access_denied`));
});

test('callback exchanges Google code and Supabase id_token with matching SHA-256 nonce and redirects with session fragment', async () => {
  const start = await handleGoogleOAuthStart(
    new Request(`${SITE_ORIGIN}/api/auth/google/start?redirect_to=${encodeURIComponent(`${SITE_ORIGIN}/admin`)}`),
    CONFIGURED_ENV,
    SITE_ORIGIN,
  );
  const googleAuthUrl = new URL(start.headers.get('location') || '');
  const state = googleAuthUrl.searchParams.get('state') || '';
  const googleAuthNonce = googleAuthUrl.searchParams.get('nonce') || '';
  const csrf = extractCsrfCookie(start.headers.get('set-cookie'));

  let capturedGoogleBody = '';
  let capturedSupabaseBody: Record<string, string> | null = null;
  let capturedSupabaseApikey = '';

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://oauth2.googleapis.com/token') {
      capturedGoogleBody = String(init?.body || '');
      return new Response(
        JSON.stringify({ id_token: 'mock-google-id-token', access_token: 'mock-google-access-token' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url === `${SUPABASE_URL}/auth/v1/token?grant_type=id_token`) {
      const headers = new Headers(init?.headers);
      capturedSupabaseApikey = headers.get('apikey') || '';
      capturedSupabaseBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          access_token: 'sb-access-token-123',
          refresh_token: 'sb-refresh-token-456',
          expires_in: 3600,
          expires_at: 1800000000,
          token_type: 'bearer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const cbRes = await handleGoogleOAuthCallback(
    new Request(`${SITE_ORIGIN}/api/auth/google/callback?code=google-auth-code&state=${encodeURIComponent(state)}`, {
      headers: { cookie: `sangoub_google_oauth_csrf=${csrf}` },
    }),
    CONFIGURED_ENV,
    SITE_ORIGIN,
    mockFetch,
  );

  assert.equal(cbRes.status, 302);
  assert.match(cbRes.headers.get('set-cookie') || '', /Max-Age=0/i);
  assert.equal(cbRes.headers.get('cache-control'), 'no-store');
  assert.equal(cbRes.headers.get('referrer-policy'), 'no-referrer');

  const gParams = new URLSearchParams(capturedGoogleBody);
  assert.equal(gParams.get('code'), 'google-auth-code');
  assert.equal(gParams.get('client_id'), CONFIGURED_ENV.GOOGLE_CLIENT_ID);
  assert.equal(gParams.get('client_secret'), CONFIGURED_ENV.GOOGLE_CLIENT_SECRET);
  assert.equal(gParams.get('redirect_uri'), `${SITE_ORIGIN}/api/auth/google/callback`);
  assert.equal(gParams.get('grant_type'), 'authorization_code');

  assert.equal(capturedSupabaseApikey, SUPABASE_KEY);
  assert.ok(capturedSupabaseBody);
  assert.equal(capturedSupabaseBody.provider, 'google');
  assert.equal(capturedSupabaseBody.id_token, 'mock-google-id-token');
  assert.equal(capturedSupabaseBody.access_token, 'mock-google-access-token');
  assert.equal(sha256Hex(capturedSupabaseBody.nonce), googleAuthNonce);

  const finalLoc = cbRes.headers.get('location') || '';
  assert.ok(finalLoc.startsWith(`${SITE_ORIGIN}/admin#`));
  const frag = new URLSearchParams(finalLoc.split('#')[1]);
  assert.equal(frag.get('access_token'), 'sb-access-token-123');
  assert.equal(frag.get('refresh_token'), 'sb-refresh-token-456');
  assert.equal(frag.get('expires_in'), '3600');
  assert.equal(frag.get('expires_at'), '1800000000');
  assert.equal(frag.get('token_type'), 'bearer');
});
