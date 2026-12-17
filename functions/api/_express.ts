import { GeideaGateway } from '../../server/integrations.ts';
import type { TransferReceiptBucket } from '../../server/transferPayments.ts';

type ExpressHandler = (request: any, response: any) => unknown | Promise<unknown>;

export type PagesRequestContext = {
  request: Request;
  env?: {
    SANGOUB_GEIDEA_ENABLED?: string;
    PAYMENT_RECEIPTS?: TransferReceiptBucket;
    RESEND_API_KEY?: string;
    RESEND_FROM_EMAIL?: string;
    [key: string]: unknown;
  };
  waitUntil?: (task: Promise<unknown>) => void;
};

export function pagesCheckoutCapabilities(context: PagesRequestContext) {
  return {
    geideaEnabled: context.env?.SANGOUB_GEIDEA_ENABLED !== 'false' &&
      GeideaGateway.isConfigured(),
  };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
  'Access-Control-Max-Age': '86400',
};

export async function dispatchExpress(
  context: PagesRequestContext,
  handler: ExpressHandler,
  allowedMethods: string[],
) {
  const request = context.request;
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!allowedMethods.includes(request.method))
    return jsonResponse(405, { error: 'Method not allowed' });

  let body: unknown;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        body = await request.json();
      } catch {
        return jsonResponse(400, { error: 'بيانات الطلب غير صالحة.' });
      }
    }
  }

  const url = new URL(request.url);
  const headers = new Headers(CORS_HEADERS);
  let status = 200;
  let payload: BodyInit | null = null;
  let responseStarted = false;
  const response = {
    get headersSent() { return responseStarted; },
    setHeader(name: string, value: string) {
      headers.set(name, value);
      return response;
    },
    status(value: number) {
      status = value;
      return response;
    },
    json(value: unknown) {
      headers.set('Content-Type', 'application/json; charset=utf-8');
      payload = JSON.stringify(value);
      responseStarted = true;
      return response;
    },
    send(value: string | Uint8Array) {
      payload = value as BodyInit;
      responseStarted = true;
      return response;
    },
    end(value?: string) {
      if (value !== undefined) payload = value;
      responseStarted = true;
      return response;
    },
  };
  const expressRequest = {
    ...pagesCheckoutCapabilities(context),
    env: context.env,
    receiptBucket: context.env?.PAYMENT_RECEIPTS,
    waitUntil: context.waitUntil?.bind(context),
    method: request.method,
    url: request.url,
    originalUrl: request.url,
    path: url.pathname,
    headers: Object.fromEntries(request.headers.entries()),
    body,
    query: Object.fromEntries(url.searchParams.entries()),
    params: {},
    get(name: string) { return request.headers.get(name) ?? undefined; },
  };

  try {
    await handler(expressRequest, response);
  } catch (error) {
    console.error('Cloudflare API handler failed:', error instanceof Error ? error.name : 'unknown-error');
    if (!responseStarted) {
      status = 503;
      headers.set('Content-Type', 'application/json; charset=utf-8');
      payload = JSON.stringify({ error: 'الخدمة غير متاحة حاليًا.' });
    }
  }

  headers.set('Cache-Control', headers.get('Cache-Control') || 'no-store');
  return new Response(payload, { status, headers });
}

function jsonResponse(status: number, value: unknown) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
