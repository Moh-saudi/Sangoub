const hostedCheckoutUrl = 'https://www.merchant.geidea.net/hpp/checkout/?';

export function onRequest({ request }: { request: Request }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  const nonce = crypto.randomUUID();
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': [
      "default-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      `script-src 'nonce-${nonce}'`,
    ].join('; '),
  };
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>دفع آمن | سنجوب</title>
</head>
<body>
  <p id="payment-status" role="status" hidden>جلسة الدفع غير متاحة. ارجع إلى سنجوب وحاول مجددًا.</p>
  <script nonce="${nonce}">
    const session = location.hash.slice(1);
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session)) {
      location.replace('${hostedCheckoutUrl}' + session);
    } else {
      history.replaceState(null, '', location.pathname);
      document.getElementById('payment-status').hidden = false;
    }
  </script>
</body>
</html>`;
  return new Response(request.method === 'HEAD' ? null : html, { headers });
}
