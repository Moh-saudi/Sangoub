const orderIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const appId = 'com.el7lm.sangoub';

export function onRequest({ request }: { request: Request }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  const parameters = new URL(request.url).searchParams;
  const appOrderIds = parameters.getAll('sangoubOrderId');
  const legacyOrderIds = parameters.getAll('orderId');
  // Geidea appends its own orderId and session fields to the original return URL.
  const legacyReturn = legacyOrderIds.length === 1 || (legacyOrderIds.length === 2 &&
    parameters.has('responseCode') && parameters.has('sessionId'));
  const orderId = appOrderIds.length === 1 ? appOrderIds[0]
    : appOrderIds.length === 0 && legacyReturn ? legacyOrderIds[0] : '';
  const valid = orderIdPattern.test(orderId);
  const android = /Android/i.test(request.headers.get('User-Agent') || '');
  const appPath = `payment/return?orderId=${orderId.toLowerCase()}`;
  const appUrl = android
    ? `intent://${appPath}#Intent;scheme=${appId};package=${appId};end`
    : `${appId}://${appPath}`;
  // The iPhone in-app browser ignores a script that opens an app without a tap,
  // but follows a redirect. Only the app requests this return URL.
  if (valid && appOrderIds.length === 1 && /iPhone|iPad|iPod/i.test(request.headers.get('User-Agent') || '')) {
    return new Response(null, {
      status: 302,
      headers: { Location: appUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  }
  const nonce = crypto.randomUUID();
  const heading = valid ? 'متابعة الطلب في سنجوب' : 'رابط الطلب غير صالح';
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${heading}</title>
  <style nonce="${nonce}">
    body { margin: 0; padding: 2rem 1rem; background: #f8fafc; color: #111827; font: 1rem system-ui, sans-serif; }
    main { max-width: 26rem; margin: auto; padding: 1.5rem; border: 1px solid #e2e8f0; border-radius: 1rem; background: white; }
    h1 { margin: 0 0 1.25rem; font-size: 1.25rem; }
    a { color: #842e00; display: inline-flex; align-items: center; min-height: 44px; }
    .open { margin-inline-end: 1rem; padding-inline: 1rem; border-radius: .65rem; background: #b54100; color: white; text-decoration: none; }
  </style>
</head>
<body><main>
  <h1>${heading}</h1>
  ${valid ? `<a class="open" id="open-app" href="${appUrl}">فتح التطبيق</a>
  <a href="/checkout/success?orderId=${orderId}">متابعة على الويب</a>
  <script nonce="${nonce}">
    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      window.location.assign(document.getElementById('open-app').href);
    }
  </script>` : '<a href="/">العودة إلى سنجوب</a>'}
</main></body></html>`;

  return new Response(request.method === 'HEAD' ? null : html, {
    status: valid ? 200 : 400,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'`,
    },
  });
}
