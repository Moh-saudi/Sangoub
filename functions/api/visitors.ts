import visitorsHandler from '../../server/handlers/visitors.ts';
import type { PagesRequestContext } from './_express.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sangoub-App',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
};

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

export async function onRequest(context: PagesRequestContext) {
  const { request } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const url = new URL(request.url);
  const query = Object.fromEntries(url.searchParams.entries());
  let body: unknown;

  if (request.method === 'POST') {
    try {
      body = await request.json();
    } catch {
      body = undefined;
    }
  }

  let status = 200;
  let payload: unknown = { error: 'تعذر معالجة طلب الإحصائيات.' };
  const headers: Record<string, string> = {};
  const response = {
    setHeader(name: string, value: string) {
      headers[name] = value;
      return response;
    },
    status(value: number) {
      status = value;
      return response;
    },
    json(value: unknown) {
      payload = value;
      return response;
    },
    end() {
      return response;
    },
  };

  try {
    await visitorsHandler(
      {
        method: request.method,
        url: request.url,
        query,
        headers: {
          authorization: request.headers.get('authorization') || undefined,
          origin: request.headers.get('origin') || undefined,
          host: url.host,
          'content-type': request.headers.get('content-type') || undefined,
          'user-agent': request.headers.get('user-agent') || undefined,
          'sec-fetch-site': request.headers.get('sec-fetch-site') || undefined,
          'x-sangoub-app': request.headers.get('x-sangoub-app') || undefined,
        },
        body,
      },
      response,
    );
  } catch (error) {
    console.error('Cloudflare visitors adapter failed:', error instanceof Error ? error.name : 'unknown-error');
    return json(503, { error: 'تعذر معالجة إحصائيات الزوار حاليًا.' });
  }

  return json(status, payload, headers);
}
