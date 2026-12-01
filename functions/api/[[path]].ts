export function onRequest({ request }: { request: Request }) {
  return new Response(
    request.method === 'HEAD'
      ? null
      : JSON.stringify({ error: 'مسار API غير موجود.' }),
    {
      status: 404,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    },
  );
}
