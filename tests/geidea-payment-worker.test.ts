import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { onRequest as geideaCheckout } from '../functions/api/geidea/checkout.ts';
import { onRequest as paymentReturn } from '../functions/api/geidea/return.ts';
import { withSecurityHeaders } from '../src/security-headers.ts';

test('storefront security headers preserve the stricter payment page policies', async () => {
  const base = 'https://checkout.example.test';
  for (const [handler, path] of [
    [geideaCheckout, '/api/geidea/checkout'],
    [paymentReturn, '/api/geidea/return?sangoubOrderId=ab000000-0000-4000-8000-000000000004'],
  ] as const) {
    const response = withSecurityHeaders(handler({ request: new Request(base + path) }));
    const nonce = (await response.text()).match(/<script nonce="([^"]+)"/)?.[1];
    assert.ok(nonce);
    const policy = response.headers.get('content-security-policy');
    assert.ok(policy?.includes(`script-src 'nonce-${nonce}'`));
    assert.ok(policy.includes("frame-ancestors 'none'"));
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  }
  const storefront = withSecurityHeaders(new Response('storefront'));
  assert.ok(storefront.headers.get('content-security-policy')?.includes("default-src 'self'"));
});

test('legacy checkout opens the hosted payment directly without a loading page', async () => {
  const path = '/api/geidea/checkout';
  const url = `https://checkout.example.test${path}`;
  const results = await geideaCheckout({ request: new Request(url) });
  assert.equal(results.status, 200);
  assert.equal(results.headers.get('cache-control'), 'no-store');
  const html = await results.text();
  assert.match(html, /<title>دفع آمن \| سنجوب<\/title>/);
  assert.doesNotMatch(html, /جارٍ فتح|جيديا|<iframe/);
  const script = html.match(/<script nonce="([^"]+)">([\s\S]+?)<\/script>/);
  assert.ok(script);
  assert.ok(results.headers.get('content-security-policy')?.includes(`'nonce-${script[1]}'`));
  assert.equal((await geideaCheckout({ request: new Request(url, {method: 'POST'}) })).status, 405);

  const session = 'ab000000-0000-4000-8000-000000000004';
  for (const fragment of [`#${session}`, `#${session}&other=1`]) {
    let redirected: string | undefined;
    const status = { hidden: true };
    runInNewContext(script[2], {
      document: { getElementById: () => status },
      location: { hash: fragment, pathname: path, replace: (url: string) => { redirected = url; } },
      history: { replaceState: (_: unknown, __: string, url: string) => assert.equal(url, path) },
    });
    if (fragment === `#${session}`) {
      assert.equal(redirected, `https://www.merchant.geidea.net/hpp/checkout/?${session}`);
      assert.equal(status.hidden, true);
    } else {
      assert.equal(redirected, undefined);
      assert.equal(status.hidden, false);
    }
  }
});

test('payment return links open tracking and ignore payment status parameters', async () => {
  const order = 'ab000000-0000-4000-8000-000000000004';
  const path = 'https://checkout.example.test/api/geidea/return';
  const url = `${path}?sangoubOrderId=${order}&orderId=provider-order&status=paid`;
  const android = await paymentReturn({ request: new Request(url, { headers: { 'User-Agent': 'Android' } }) });
  assert.equal(android.status, 200);
  assert.equal(android.headers.get('cache-control'), 'no-store');
  const html = await android.text();
  assert.ok(html.includes(`intent://payment/return?orderId=${order}#Intent;scheme=com.el7lm.sangoub;package=com.el7lm.sangoub;end`));
  assert.match(html, /فتح التطبيق/);
  assert.doesNotMatch(html, /status=paid/);
  const ios = await paymentReturn({ request: new Request(url, { headers: { 'User-Agent': 'iPhone' } }) });
  assert.equal(ios.status, 302);
  assert.equal(ios.headers.get('location'), `com.el7lm.sangoub://payment/return?orderId=${order}`);
  const legacy = await paymentReturn({ request: new Request(`${path}?orderId=${order}&orderId=provider-order&responseCode=xxx&sessionId=test`) });
  assert.ok((await legacy.text()).includes(`com.el7lm.sangoub://payment/return?orderId=${order}`));
  const invalid = await paymentReturn({ request: new Request(url + '&sangoubOrderId=invalid') });
  assert.equal(invalid.status, 400);
  assert.doesNotMatch(await invalid.text(), /href="intent:|href="com.el7lm.sangoub:/);
});

test('Worker creates and safely renews Geidea sessions for the same order', async (t) => {
  const origin = 'https://checkout.example.test';
  const supabase = 'https://database.example.test';
  const customer = 'ab000000-0000-4000-8000-000000000001';
  const anotherCustomer = 'ab000000-0000-4000-8000-000000000002';
  const orderId = 'ab000000-0000-4000-8000-000000000003';
  const sessionId = 'ab000000-0000-4000-8000-000000000004';
  const providerId = 'ab000000-0000-4000-8000-000000000005';
  const renewedSessionId = 'ab000000-0000-4000-8000-000000000006';
  const renewedProviderId = 'ab000000-0000-4000-8000-000000000007';
  const amount = 72.9;
  const publicKey = 'local-test-merchant';
  const password = 'local-test-password';
  const callbackUrl = `${origin}/api/geidea/callback`;

  const environment = {
    APP_URL: 'https://storefront.example.test',
    GEIDEA_CALLBACK_URL: callbackUrl,
    GEIDEA_RETURN_URL: 'https://storefront.example.test/checkout/success?source=app',
    GEIDEA_ENVIRONMENT: 'test',
    GEIDEA_TEST_MERCHANT_PUBLIC_KEY: publicKey,
    GEIDEA_TEST_API_PASSWORD: password,
    SUPABASE_URL: supabase,
    SUPABASE_SECRET_KEY: 'local-service-key',
    VITE_SUPABASE_URL: supabase,
    VITE_SUPABASE_ANON_KEY: 'local-public-key',
  };
  for (const [name, value] of Object.entries(environment)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }

  const { default: worker } = await import('../worker.mobile-checkout.ts');
  const receiptObjects = new Map<string, Uint8Array>();
  let failReceiptStorage = false;
  const env = {
    SANGOUB_GEIDEA_ENABLED: 'true',
    CATALOG_IMAGES: { get: async () => null },
    PAYMENT_RECEIPTS: {
      async put(key: string, bytes: Uint8Array, options: { httpMetadata: { contentType: string; cacheControl: string } }) {
        if (failReceiptStorage) throw new Error('Fixture storage unavailable');
        assert.deepEqual(options.httpMetadata, { contentType: 'image/png', cacheControl: 'private, no-store' });
        receiptObjects.set(key, Uint8Array.from(bytes));
      },
      async get(key: string) {
        const bytes = receiptObjects.get(key);
        return bytes ? { size: bytes.length, arrayBuffer: async () => bytes.buffer as ArrayBuffer } : null;
      },
      async delete(key: string) { receiptObjects.delete(key); },
    },
  };
  const execution = { waitUntil: () => {} };
  assert.equal((await worker.fetch(new Request(origin), env, execution)).status, 404);
  const notificationRoute = await worker.fetch(new Request(`${origin}/api/notifications`, {
    method: 'POST',
    body: JSON.stringify({ action: 'inbox' }),
    headers: { 'Content-Type': 'application/json' },
  }), env, execution);
  assert.equal(notificationRoute.status, 401);
  assert.match(notificationRoute.headers.get('content-type') || '', /application\/json/);
  for (const path of [
    '/api/operations', '/api/order-delivery', '/api/customer-account', '/api/osm/route', '/api/user-avatar',
  ]) {
    const protectedRoute = await worker.fetch(new Request(`${origin}${path}`, {
      method: 'POST',
      body: '{}',
      headers: { 'Content-Type': 'application/json' },
    }), env, execution);
    assert.equal(protectedRoute.status, 401, path);
    assert.match(protectedRoute.headers.get('content-type') || '', /application\/json/, path);
  }
  const map = await worker.fetch(new Request(`${origin}/api/osm/search`, { method: 'OPTIONS' }), env, execution);
  assert.equal(map.status, 204);
  const appContent = await worker.fetch(new Request(`${origin}/api/app-content?view=checkout`), env, execution);
  assert.equal(appContent.status, 200);
  assert.equal((await appContent.json()).currency, 'EGP');
  const missingImage = await worker.fetch(new Request(`${origin}/api/catalog-images?key=avatars/test.png`), env, execution);
  assert.equal(missingImage.status, 404);
  assert.match(missingImage.headers.get('content-type') || '', /application\/json/);
  const checkout = await worker.fetch(new Request(`${origin}/api/geidea/checkout`), env, execution);
  assert.equal(checkout.status, 200);
  assert.match(await checkout.text(), /www\.merchant\.geidea\.net\/hpp\/checkout\//);

  const storeId = '6e083311-71cf-4972-a525-bbda57500200';
  const transferLink = 'https://ipn.eg/S/test-store/instapay/';
  const order = { id: orderId, customer_id: customer, store_id: storeId, store_ids: [storeId], payment_method: 'geidea', payment_status: 'pending', total_amount: amount, status: 'received', receipt_url: null as string | null };
  let receiptSubmissions = 0;
  let sessionCreated = 0;
  let confirmations = 0;
  let reference: string | undefined;
  let retiredReference: string | undefined;
  let verifiedAmount = amount + 1;
  let detailedStatus = 'Paid';
  let activeSession = true;
  let lookupUnavailable = false;
  let lookupIncomplete = false;
  let providerOrders: object[] = [];
  let lookupCount = 0;
  let checkedSessionAt: string | null = null;
  let payment: { order_id: string; reference_id: string; sessionId: string } | undefined;
  const previousSessionAt = '2026-11-26T07:00:00.123456+00:00';

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin === 'https://api.merchant.geidea.net') {
      assert.equal(request.headers.get('authorization'), `Basic ${Buffer.from(`${publicKey}:${password}`).toString('base64')}`);
      if (url.pathname === '/payment-intent/api/v2/direct/session') {
        sessionCreated++;
        const body = await request.json();
        reference = body.merchantReferenceId;
        assert.ok(reference);
        assert.equal(body.amount, amount);
        assert.equal(body.currency, 'EGP');
        assert.equal(body.callbackUrl, callbackUrl);
        assert.equal(body.returnUrl, sessionCreated === 1
          ? `https://storefront.example.test/checkout/success?source=app&orderId=${orderId}`
          : `https://storefront.example.test/api/geidea/return?sangoubOrderId=${orderId}`);
        assert.equal(
          body.signature,
          createHmac('sha256', password).update(`${publicKey}${amount.toFixed(2)}EGP${reference}${body.timestamp}`).digest('base64'),
        );
        return Response.json({ responseCode: '000', session: { id: sessionCreated === 1 ? sessionId : renewedSessionId } });
      }
      if (url.pathname === '/pgw/api/v1/direct/order') {
        assert.equal(url.searchParams.get('MerchantReferenceId'), reference);
        lookupCount++;
        if (lookupUnavailable) return new Response(null, { status: 503 });
        return Response.json({ responseCode: '000', orders: providerOrders,
          totalCount: providerOrders.length + Number(lookupIncomplete) });
      }
      const requestedProvider = url.pathname.split('/').at(-1);
      assert.ok(requestedProvider === providerId || requestedProvider === renewedProviderId);
      return Response.json({
        order: { orderId: requestedProvider, merchantReferenceId: requestedProvider === providerId ? retiredReference ?? reference : reference,
          currency: 'EGP', status: 'Success', detailedStatus, amount: verifiedAmount },
      });
    }

    assert.equal(url.origin, supabase);
    switch (url.pathname) {
      case '/auth/v1/user':
        return Response.json({
          id: request.headers.get('authorization') === 'Bearer owner-token' ? customer : anotherCustomer,
          email: 'customer@example.test',
          email_confirmed_at: '2026-11-26T07:00:00Z',
        });
      case '/rest/v1/profiles':
      case '/rest/v1/user_roles':
        return Response.json([]);
      case '/rest/v1/rpc/claim_sangoub_payment_session': {
        const body = await request.json();
        assert.equal(body.p_order_id, orderId);
        if (body.p_customer_id !== customer) return Response.json({ state: 'invalid' });
        if (order.payment_status === 'paid') return Response.json({ state: 'paid' });
        if (!payment) return Response.json({ state: 'new', amount });
        if (activeSession) return Response.json({ state: 'ready', sessionId: payment.sessionId });
        if (body.p_checked_session_at == null) {
          return Response.json({ state: 'verify', referenceId: reference, providerId: null, sessionUpdatedAt: previousSessionAt });
        }
        assert.equal(body.p_checked_session_at, previousSessionAt);
        assert.equal(body.p_checked_reference_id, reference);
        return Response.json({ state: 'new', amount });
      }
      case '/rest/v1/rpc/finish_sangoub_payment_session': {
        const body = await request.json();
        assert.equal(body.p_order_id, orderId);
        assert.equal(body.p_state, 'ready');
        assert.equal(body.p_reference_id, reference);
        assert.equal(body.p_session_id, sessionCreated === 1 ? sessionId : renewedSessionId);
        payment = { order_id: orderId, reference_id: body.p_reference_id, sessionId: body.p_session_id };
        activeSession = true;
        return Response.json(true);
      }
      case '/rest/v1/rpc/change_sangoub_order_payment_v2': {
        const body = await request.json();
        assert.equal(body.p_order_id, orderId);
        assert.equal(body.p_cash_limit, 100000);
        if (body.p_customer_id !== customer) return Response.json({ state: 'not_found' });
        if (order.payment_status === 'paid') return Response.json({ state: 'ineligible' });
        if (body.p_previous_method !== 'geidea') {
          return Response.json({ state: 'switched', payment_status: body.p_payment_method === 'cash' ? 'cash_on_delivery' : 'pending' });
        }
        if (body.p_checked_session_at == null)
          return Response.json({
            state: 'verify', referenceId: reference, providerId: null,
            sessionUpdatedAt: previousSessionAt, requiresCancellation: activeSession,
          });
        assert.equal(body.p_checked_session_at, previousSessionAt);
        assert.equal(body.p_checked_cancelled_reference, activeSession ? reference : null);
        checkedSessionAt = body.p_checked_session_at;
        return Response.json({ state: 'switched', payment_status: body.p_payment_method === 'cash' ? 'cash_on_delivery' : 'pending' });
      }
      case '/rest/v1/order_payments':
        return Response.json(payment ? [payment] : []);
      case '/rest/v1/orders':
        assert.equal(url.searchParams.get('id'), `eq.${orderId}`);
        if (url.searchParams.has('client_request_id')) {
          assert.equal(url.searchParams.get('client_request_id'), 'like.api-ord-%');
          return Response.json(url.searchParams.get('customer_id') === `eq.${customer}` ? [{ id: orderId }] : []);
        }
        if (url.searchParams.has('customer_id') && url.searchParams.get('customer_id') !== `eq.${customer}`) {
          return Response.json([]);
        }
        return Response.json([order]);
      case '/rest/v1/store_transfer_payment_settings':
        assert.equal(url.searchParams.get('store_id'), `eq.${storeId}`);
        return Response.json([{ instapay_link: transferLink }]);
      case '/rest/v1/rpc/submit_sangoub_transfer_receipt_r2': {
        const body = await request.json();
        if (body.p_customer_id !== customer) return Response.json('not_found');
        assert.equal(body.p_order_id, orderId);
        assert.equal(body.p_payment_method, 'instapay');
        assert.match(body.p_receipt, new RegExp(`^receipts/${orderId}/[a-f0-9-]{36}[.]png$`));
        assert.ok(receiptObjects.has(body.p_receipt));
        order.receipt_url = body.p_receipt;
        receiptSubmissions++;
        return Response.json('saved');
      }
      case '/rest/v1/rpc/confirm_sangoub_payment':
        assert.deepEqual(await request.json(), {
          p_order_id: orderId, p_provider_id: renewedProviderId, p_reference_id: reference, p_amount: amount,
        });
        confirmations++;
        order.payment_status = 'paid';
        return Response.json(true);
      default:
        assert.fail(`Unexpected fixture request: ${url.pathname}`);
    }
  });

  const post = (path: string, body: object, token?: string) => worker.fetch(new Request(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }), env, execution);

  assert.equal((await post('/api/geidea/session', { orderId }, 'another-token')).status, 409);
  assert.equal(sessionCreated, 0);

  const session = await post('/api/geidea/session', { orderId, amount: 1 }, 'owner-token');
  assert.equal(session.status, 200);
  assert.equal((await session.json()).sessionId, sessionId);
  const retry = await post('/api/orders', { orderId, action: 'payment-session' }, 'owner-token');
  assert.equal((await retry.json()).sessionId, sessionId);
  assert.equal(sessionCreated, 1);

  const callback = { orderId: providerId, merchantReferenceId: reference };
  assert.equal((await post('/api/geidea/callback', callback)).status, 409);
  assert.equal(confirmations, 0);
  const pending = await post('/api/orders', { orderId, action: 'order-status' }, 'owner-token');
  assert.equal((await pending.json()).order.paymentStatus, 'pending');

  const change = { orderId, action: 'change-payment-method', paymentMethod: 'cash' };
  assert.equal((await post('/api/orders', change)).status, 401);
  assert.equal((await post('/api/orders', change, 'another-token')).status, 404);
  assert.equal(lookupCount, 0);
  lookupIncomplete = true;
  assert.equal((await post('/api/orders', change, 'owner-token')).status, 503);
  lookupIncomplete = false;
  const failedAttempt = { merchantReferenceId: reference, status: 'Failed', detailedStatus: 'OrderFailed',
    totalAuthorizedAmount: 0, totalCapturedAmount: 0 };
  // Leaving the page without a card, or after a declined one, frees the order.
  for (const attempts of [[], [failedAttempt]]) {
    providerOrders = attempts;
    assert.equal((await post('/api/orders', change, 'owner-token')).status, 200);
    checkedSessionAt = null;
  }
  const cancelled = { ...failedAttempt, status: 'Cancelled', detailedStatus: 'OrderCancelled' };
  providerOrders = [cancelled, { ...cancelled, status: 'Success', detailedStatus: 'Paid', totalCapturedAmount: amount }];
  assert.equal((await post('/api/orders', change, 'owner-token')).status, 409);
  providerOrders = [{ ...failedAttempt, status: 'InProgress' }];
  const inProgress = await post('/api/orders', change, 'owner-token');
  assert.equal(inProgress.status, 409);
  assert.equal((await inProgress.json()).code, 'CARD_PAYMENT_PENDING');
  assert.equal(checkedSessionAt, null);
  providerOrders = [cancelled];
  const changedAfterCancellation = await post('/api/orders', {
    ...change, previousMethod: 'geidea', paymentMethod: 'instapay',
  }, 'owner-token');
  assert.equal(changedAfterCancellation.status, 200);
  assert.deepEqual(await changedAfterCancellation.json(), { orderId, paymentMethod: 'instapay', paymentStatus: 'pending' });
  assert.equal(lookupCount, 6);
  checkedSessionAt = null;
  activeSession = false;
  providerOrders = [{ merchantReferenceId: reference, status: 'InProgress', totalAuthorizedAmount: 0, totalCapturedAmount: 0 }];
  assert.equal((await post('/api/orders', change, 'owner-token')).status, 409);
  assert.equal(checkedSessionAt, null);
  providerOrders = [{ merchantReferenceId: reference, status: 'Success', detailedStatus: 'Paid', totalAuthorizedAmount: 0, totalCapturedAmount: amount }];
  assert.equal((await post('/api/orders', change, 'owner-token')).status, 409);
  providerOrders = [{ merchantReferenceId: reference, status: 'Failed', detailedStatus: 'OrderFailed', totalAuthorizedAmount: 0, totalCapturedAmount: 0 }];
  const changed = await post('/api/orders', change, 'owner-token');
  assert.equal(changed.status, 200);
  assert.deepEqual(await changed.json(), { orderId, paymentMethod: 'cash', paymentStatus: 'cash_on_delivery' });
  assert.equal(lookupCount, 9);
  for (const choice of ['instapay', 'vodafone_cash', 'geidea']) {
    const updated = await post('/api/orders', { ...change, previousMethod: 'cash', paymentMethod: choice }, 'owner-token');
    assert.equal(updated.status, 200);
    assert.deepEqual(await updated.json(), { orderId, paymentMethod: choice, paymentStatus: 'pending' });
  }
  assert.equal((await post('/api/orders', { ...change, previousMethod: 'cash', paymentMethod: 'unknown' }, 'owner-token')).status, 400);

  lookupUnavailable = true;
  assert.equal((await post('/api/geidea/session', { orderId }, 'owner-token')).status, 409);
  lookupUnavailable = false;
  lookupIncomplete = true;
  assert.equal((await post('/api/geidea/session', { orderId }, 'owner-token')).status, 409);
  lookupIncomplete = false;
  for (const attempt of [
    { status: 'InProgress', totalAuthorizedAmount: 0, totalCapturedAmount: 0 },
    { status: 'Success', detailedStatus: 'Paid', totalAuthorizedAmount: 0, totalCapturedAmount: amount },
  ]) {
    providerOrders = [{ merchantReferenceId: reference, ...attempt }];
    assert.equal((await post('/api/geidea/session', { orderId }, 'owner-token')).status, 409);
  }
  assert.equal(sessionCreated, 1);
  retiredReference = reference;
  providerOrders = [];
  const renewed = await post('/api/geidea/session', { orderId, returnToApp: true }, 'owner-token');
  assert.equal(renewed.status, 200);
  assert.equal((await renewed.json()).sessionId, renewedSessionId);
  assert.notEqual(reference, retiredReference);
  assert.equal((await (await post('/api/geidea/session', { orderId }, 'owner-token')).json()).sessionId, renewedSessionId);
  assert.equal(sessionCreated, 2);

  verifiedAmount = amount;
  assert.equal((await post('/api/geidea/callback', callback)).status, 409);
  const renewedCallback = { orderId: renewedProviderId, merchantReferenceId: reference };
  detailedStatus = 'Authorized';
  assert.equal((await post('/api/geidea/callback', renewedCallback)).status, 409);
  assert.equal(confirmations, 0);
  detailedStatus = 'Paid';
  assert.equal((await post('/api/geidea/callback', renewedCallback)).status, 200);
  assert.equal(confirmations, 1);
  const paid = await post('/api/orders', { orderId, action: 'order-status' }, 'owner-token');
  assert.equal((await paid.json()).order.paymentStatus, 'paid');
  assert.equal((await post('/api/orders', change, 'owner-token')).status, 409);
  const paidRetry = await post('/api/geidea/session', { orderId }, 'owner-token');
  assert.deepEqual(await paidRetry.json(), { alreadyPaid: true });
  assert.equal(sessionCreated, 2);

  order.payment_method = 'instapay';
  order.payment_status = 'pending';
  const detailsInput = { orderId, action: 'transfer-details', paymentMethod: 'instapay' };
  assert.equal((await post('/api/orders', detailsInput, 'another-token')).status, 404);
  const transfer = await post('/api/orders', detailsInput, 'owner-token');
  assert.equal(transfer.status, 200);
  assert.deepEqual(await transfer.json(), { orderId, paymentMethod: 'instapay', link: transferLink, walletNumber: null });
  const receiptInput = { ...detailsInput, action: 'transfer-receipt',
    receipt: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==' };
  assert.equal((await post('/api/orders', { ...receiptInput, receipt: 'https://invalid.test/image.png' }, 'owner-token')).status, 400);
  assert.equal((await post('/api/orders', receiptInput, 'another-token')).status, 404);
  assert.equal(receiptSubmissions, 0);
  assert.equal(receiptObjects.size, 0);
  failReceiptStorage = true;
  assert.equal((await post('/api/orders', receiptInput, 'owner-token')).status, 503);
  assert.equal(receiptSubmissions, 0);
  failReceiptStorage = false;
  const submitted = await post('/api/orders', receiptInput, 'owner-token');
  assert.equal(submitted.status, 200);
  assert.deepEqual(await submitted.json(), { orderId, receiptReceived: true });
  assert.equal(receiptSubmissions, 1);
  const view = { orderId, action: 'view-transfer-receipt' };
  assert.equal((await post('/api/orders', view, 'another-token')).status, 404);
  assert.equal((await post('/api/admin-data', view, 'owner-token')).status, 403);
  const downloaded = await post('/api/orders', view, 'owner-token');
  assert.equal(downloaded.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await downloaded.json(), { receipt: receiptInput.receipt });
  assert.equal((await post('/api/orders', receiptInput, 'owner-token')).status, 409);
  assert.equal(receiptObjects.size, 1);
  order.receipt_url = receiptInput.receipt;
  assert.deepEqual(await (await post('/api/orders', view, 'owner-token')).json(), { receipt: receiptInput.receipt });
});
