interface StoredImage {
  body: ReadableStream<Uint8Array>;
  httpMetadata?: { contentType?: string };
  size: number;
  etag: string;
}

interface CatalogImageBucket {
  get(key: string): Promise<StoredImage | null>;
}

interface Env {
  CATALOG_IMAGES: CatalogImageBucket;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

function isReadableImageKey(key: string) {
  if (key.length > 512 || key.includes('\\') || /[\u0000-\u001f]/.test(key)) {
    return false;
  }
  const segments = key.split('/');
  return (
    ['catalog', 'avatars', 'meals', 'restaurants'].includes(segments[0]) &&
    segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..') &&
    /\.(jpe?g|png|webp)$/i.test(key)
  );
}

export async function onRequest(context: { request: Request; env: Env }) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method === 'GET' || request.method === 'HEAD') {
    const key = new URL(request.url).searchParams.get('key') || '';
    if (!isReadableImageKey(key)) return json(400, { error: 'مسار الصورة غير صالح.' });

    try {
      const object = await env.CATALOG_IMAGES.get(key);
      if (!object) return json(404, { error: 'الصورة غير موجودة.' });

      const headers = new Headers(CORS_HEADERS);
      headers.set('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream');
      headers.set('Content-Length', String(object.size));
      headers.set('ETag', object.etag);
      headers.set(
        'Cache-Control',
        key.startsWith('avatars/')
          ? 'public, max-age=3600'
          : 'public, max-age=31536000, immutable',
      );
      return new Response(request.method === 'HEAD' ? null : object.body, {
        status: 200,
        headers,
      });
    } catch (error) {
      console.error('Catalog image read failed:', error instanceof Error ? error.name : 'unknown-error');
      return json(503, { error: 'تعذر تحميل الصورة من التخزين.' });
    }
  }

  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'بيانات الطلب غير صالحة.' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(400, { error: 'بيانات الطلب غير صالحة.' });
  }

  let status = 200;
  let payload: unknown = { error: 'تعذر معالجة طلب الصورة.' };
  const responseHeaders: Record<string, string> = {};
  const response = {
    setHeader(name: string, value: string) {
      responseHeaders[name] = value;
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
    const { default: catalogImagesHandler } = await import('../../server/handlers/catalog-images.ts');
    await catalogImagesHandler(
      {
        method: request.method,
        url: request.url,
        headers: {
          authorization: request.headers.get('authorization') || undefined,
          origin: request.headers.get('origin') || undefined,
        },
        body,
      },
      response,
    );
  } catch (error) {
    console.error('Catalog image operation failed:', error instanceof Error ? error.name : 'unknown-error');
    return json(503, { error: 'تعذر تنفيذ عملية الصورة.' });
  }

  return json(status, payload, responseHeaders);
};
