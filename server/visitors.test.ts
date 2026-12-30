import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import visitorsHandler, { cairoVisitorDay } from './handlers/visitors.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const ADMIN_UID = '00000000-0000-4000-8000-000000000001';
const STORE_A = '10000000-0000-4000-8000-00000000000a';
const STORE_B = '10000000-0000-4000-8000-00000000000b';

function createRes() {
  let statusCode = 200;
  let body: any = null;
  const res = {
    setHeader() {
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: any) {
      body = payload;
      return res;
    },
    end() {
      return res;
    },
  };
  return { res, getStatus: () => statusCode, getBody: () => body };
}

test('GET /api/visitors requires admin auth and returns 14-day platform summary', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const today = cairoVisitorDay();
  const yesterday = cairoVisitorDay(new Date(Date.parse(`${today}T12:00:00Z`) - 86400000));

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const reqUrl = new URL(input instanceof Request ? input.url : input.toString());
    if (reqUrl.pathname === '/auth/v1/user') {
      return json({
        id: ADMIN_UID,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (reqUrl.pathname === '/rest/v1/user_roles') {
      return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
    }
    if (reqUrl.pathname === '/rest/v1/site_visitor_totals') {
      return json({
        id: true,
        visitors: 250,
        started_at: '2026-11-09T21:02:23Z',
        analytics_started_at: '2026-11-09T21:02:23Z',
      });
    }
    if (reqUrl.pathname === '/rest/v1/site_visitor_days') {
      return json([
        {
          day: today,
          visitors: 10,
          sources: { facebook: 4, direct: 3, other: 4 },
          events: { platform_ios: 3, platform_android: 4, platform_web: 3, source_tiktok: 2, source_qr: 1 },
        },
        {
          day: yesterday,
          visitors: 5,
          sources: { whatsapp: 2, direct: 3 },
          events: { platform_ios: 1 },
        },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/orders') {
      return json([
        { id: 'o1', created_at: `${today}T10:00:00Z`, status: 'delivered', total: 120, customer_id: 'c1', store_id: STORE_A, store_ids: [STORE_A] },
        { id: 'o2', created_at: `${yesterday}T10:00:00Z`, status: 'preparing', total: 80, customer_id: 'c1', store_id: STORE_A, store_ids: [STORE_A] },
        { id: 'o3', created_at: `${yesterday}T11:00:00Z`, status: 'cancelled', total: 50, customer_id: 'c2', store_id: STORE_B, store_ids: [STORE_B] },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/profiles') {
      if (reqUrl.searchParams.get('id') === `eq.${ADMIN_UID}`) {
        return json([{ id: ADMIN_UID, role: 'admin', full_name: 'Admin' }]);
      }
      return new Response('', {
        status: 200,
        headers: { 'content-range': reqUrl.searchParams.get('created_at') ? '0-0/4' : '0-0/42' },
      });
    }
    if (reqUrl.pathname === '/rest/v1/notification_devices') {
      const nowIso = new Date().toISOString();
      const oldIso = new Date(Date.now() - 20 * 86400000).toISOString();
      return json([
        { platform: 'android', enabled: true, last_seen_at: nowIso },
        { platform: 'ios', enabled: true, last_seen_at: nowIso },
        { platform: 'web', enabled: true, last_seen_at: oldIso },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/launch_popup_stats') {
      return json([
        { views: 100, taps: 15 },
        { views: 50, taps: 5 },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/volt_delivery_requests') {
      return new Response('', { status: 200, headers: { 'content-range': '0-0/3' } });
    }
    if (reqUrl.pathname === '/rest/v1/stores') {
      return json([
        { id: STORE_A, name: 'الشبراوي' },
        { id: STORE_B, name: 'بن اليمني' },
      ]);
    }
    throw new Error(`Unexpected fetch: ${reqUrl.pathname}${reqUrl.search}`);
  });

  // Unauthenticated rejected
  const unauth = createRes();
  await visitorsHandler({ method: 'GET', query: { days: '14' }, headers: {} }, unauth.res);
  assert.equal(unauth.getStatus(), 401);

  // Admin authorized
  const ok = createRes();
  await visitorsHandler(
    {
      method: 'GET',
      query: { days: '14' },
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
    },
    ok.res,
  );
  assert.equal(ok.getStatus(), 200);
  const body = ok.getBody();
  assert.equal(body.days.length, 14);
  assert.equal(body.total, 250);
  assert.equal(body.today, 10);
  assert.equal(body.platform.rangeDays, 14);
  assert.equal(body.platform.ordersInRange, 3);
  assert.equal(body.platform.ordersToday, 1);
  assert.equal(body.platform.deliveredOrdersInRange, 1);
  assert.equal(body.platform.cancelledOrdersInRange, 1);
  assert.equal(body.platform.revenueInRange, 200);
  assert.equal(body.platform.uniqueOrderingCustomers, 2);
  assert.equal(body.platform.newCustomersInRange, 4);
  assert.equal(body.platform.totalCustomers, 42);
  assert.equal(body.platform.voltRequestsInRange, 3);
  assert.deepEqual(body.platform.devices, {
    android: 1,
    ios: 1,
    web: 1,
    totalEnabled: 3,
    activeLast7Days: 2,
  });
  assert.deepEqual(body.platform.visitsByPlatform, { web: 3, android: 4, ios: 4 });
  assert.deepEqual(body.platform.popupStats, { views: 150, taps: 20 });
  assert.equal(body.platform.topStores[0].storeName, 'الشبراوي');
  assert.equal(body.platform.topStores[0].orders, 2);
  assert.equal(body.platform.extendedSources.tiktok, 2);
  assert.equal(body.platform.extendedSources.qr, 1);
  assert.equal(body.platform.extendedSources.other, 1);
});

test('POST /api/visitors validates origin / native header and tracks platform & granular source deduplicated', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const rpcCalls: Array<any> = [];
  let visitorEventsState: string[] = [];
  let dayEventsState: Record<string, number> = {};

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reqUrl = new URL(input instanceof Request ? input.url : input.toString());
    const method = (init?.method || 'GET').toUpperCase();
    const parsed = init?.body ? JSON.parse(String(init.body)) : null;

    if (reqUrl.pathname === '/rest/v1/rpc/record_sangoub_site_visit') {
      rpcCalls.push(parsed);
      return json(null);
    }
    if (reqUrl.pathname === '/rest/v1/site_visitors') {
      if (method === 'GET') return json({ last_day: cairoVisitorDay(), events: visitorEventsState });
      if (method === 'PATCH') {
        visitorEventsState = parsed.events;
        return json([parsed]);
      }
    }
    if (reqUrl.pathname === '/rest/v1/site_visitor_days') {
      if (method === 'GET') return json({ events: dayEventsState });
      if (method === 'PATCH') {
        dayEventsState = parsed.events;
        return json([parsed]);
      }
    }
    throw new Error(`Unexpected fetch: ${method} ${reqUrl.pathname}`);
  });

  const id = crypto.randomUUID();

  // Reject cross-site browser request
  const crossSite = createRes();
  await visitorsHandler(
    {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        host: 'sangoub.el7lm.com',
        'content-type': 'application/json',
      },
      body: { visitorId: id, source: 'facebook', platform: 'web' },
    },
    crossSite.res,
  );
  assert.equal(crossSite.getStatus(), 403);

  // Reject missing origin without native app header
  const noOrigin = createRes();
  await visitorsHandler(
    {
      method: 'POST',
      headers: { host: 'sangoub.el7lm.com', 'content-type': 'application/json' },
      body: { visitorId: id, source: 'direct', platform: 'ios' },
    },
    noOrigin.res,
  );
  assert.equal(noOrigin.getStatus(), 403);

  // Accept native iOS app with tiktok UTM source (mapped to 'other' for RPC + tracked granularly)
  const nativeOk = createRes();
  await visitorsHandler(
    {
      method: 'POST',
      headers: {
        host: 'sangoub.el7lm.com',
        'content-type': 'application/json',
        'x-sangoub-app': 'ios',
        'user-agent': 'Dart/3.12 (dart:io)',
      },
      body: { visitorId: id, source: 'tiktok', platform: 'ios' },
    },
    nativeOk.res,
  );
  assert.equal(nativeOk.getStatus(), 200);
  assert.equal(rpcCalls[0].p_source, 'other');
  assert.deepEqual(dayEventsState, { platform_ios: 1, source_tiktok: 1 });

  // Repeat call same day must NOT double-increment platform_ios or source_tiktok
  const repeat = createRes();
  await visitorsHandler(
    {
      method: 'POST',
      headers: {
        host: 'sangoub.el7lm.com',
        'content-type': 'application/json',
        'x-sangoub-app': 'ios',
        'user-agent': 'Dart/3.12 (dart:io)',
      },
      body: { visitorId: id, source: 'tiktok', platform: 'ios' },
    },
    repeat.res,
  );
  assert.equal(repeat.getStatus(), 200);
  assert.deepEqual(dayEventsState, { platform_ios: 1, source_tiktok: 1 });

  // QR/print source maps to 'other' for RPC and increments source_qr once per visitor/day
  const qrFirst = createRes();
  await visitorsHandler(
    {
      method: 'POST',
      headers: {
        host: 'sangoub.el7lm.com',
        'content-type': 'application/json',
        'x-sangoub-app': 'ios',
        'user-agent': 'Dart/3.12 (dart:io)',
      },
      body: { visitorId: id, source: 'qr', platform: 'ios' },
    },
    qrFirst.res,
  );
  assert.equal(qrFirst.getStatus(), 200);
  assert.equal(rpcCalls[rpcCalls.length - 1].p_source, 'other');
  assert.deepEqual(dayEventsState, { platform_ios: 1, source_tiktok: 1, source_qr: 1 });

  const qrRepeat = createRes();
  await visitorsHandler(
    {
      method: 'POST',
      headers: {
        host: 'sangoub.el7lm.com',
        'content-type': 'application/json',
        'x-sangoub-app': 'ios',
        'user-agent': 'Dart/3.12 (dart:io)',
      },
      body: { visitorId: id, source: 'qr', platform: 'ios' },
    },
    qrRepeat.res,
  );
  assert.equal(qrRepeat.getStatus(), 200);
  assert.deepEqual(dayEventsState, { platform_ios: 1, source_tiktok: 1, source_qr: 1 });
});
