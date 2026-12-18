/**
 * Auth emails link to https://sangoub.el7lm.com/auth/confirm instead of the
 * Supabase domain, so every link in the email matches the sending domain.
 * This route forwards the click to Supabase's verify endpoint with the same
 * token, type and destination; Supabase still checks the token and the
 * allowed redirect URLs exactly as before.
 */
const TYPES = new Set(['signup', 'invite', 'recovery', 'magiclink', 'email_change', 'email']);
const TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

export function allowedAuthRedirect(value: string | null, siteOrigin: string): string | null {
  if (!value) return null;
  if (value.startsWith('com.el7lm.sangoub://')) return value;
  try {
    const url = new URL(value);
    return url.origin === siteOrigin ? url.toString() : null;
  } catch {
    return null;
  }
}

export function authConfirmRedirect(requestUrl: URL, supabaseUrl: string, siteOrigin: string): Response {
  const tokenHash = requestUrl.searchParams.get('token_hash') || '';
  const type = requestUrl.searchParams.get('type') || '';
  const headers = {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  if (!TOKEN.test(tokenHash) || !TYPES.has(type)) {
    return Response.redirect(siteOrigin + '/', 302);
  }
  const target = new URL('/auth/v1/verify', supabaseUrl);
  target.searchParams.set('token', tokenHash);
  target.searchParams.set('type', type);
  const redirectTo = allowedAuthRedirect(requestUrl.searchParams.get('redirect_to'), siteOrigin);
  if (redirectTo) target.searchParams.set('redirect_to', redirectTo);
  return new Response(null, { status: 302, headers: { ...headers, Location: target.toString() } });
}
