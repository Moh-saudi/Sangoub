// Cloudflare Pages root middleware.
// API behavior belongs to explicit Pages Functions. Do not synthesize order or
// payment success in middleware; every such result must come from the verified
// Supabase-backed handler.
import { withSecurityHeaders } from '../src/security-headers.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PUT, DELETE',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);

  if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
    return withSecurityHeaders(new Response(null, { status: 204, headers: CORS_HEADERS }));
  }

  const response = await context.next();
  return withSecurityHeaders(response);
}
