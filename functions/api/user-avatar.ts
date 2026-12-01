const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequest({ request }: { request: Request }) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'بيانات الصورة غير صالحة.' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(400, { error: 'بيانات الصورة غير صالحة.' });
  }

  let status = 200;
  let payload: unknown = { error: 'تعذر تجهيز الصورة.' };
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
    const { default: userAvatarHandler } = await import('../../server/handlers/user-avatar.ts');
    await userAvatarHandler(
      {
        method: request.method,
        headers: {
          authorization: request.headers.get('authorization') || undefined,
          origin: request.headers.get('origin') || undefined,
        },
        body,
      },
      response,
    );
  } catch (error) {
    console.error('User avatar operation failed:', error instanceof Error ? error.name : 'unknown-error');
    return json(503, { error: 'تعذر تجهيز رفع الصورة.' });
  }

  return json(status, payload);
}
