import assert from 'node:assert/strict';
import test from 'node:test';
import adminDataHandler from './handlers/admin-data.ts';
import appContentHandler from './handlers/app-content.ts';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

function createRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: any = null;
  const res = {
    setHeader(key: string, value: string) {
      headers[key.toLowerCase()] = value;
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

test('admin-data safe store delete allows empty stores, protects central store, and blocks stores with orders', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const adminId = '00000000-0000-4000-8000-000000000001';
  const emptyStoreId = '20000000-0000-4000-8000-000000000010';
  const busyStoreId = '20000000-0000-4000-8000-000000000020';
  const centralStoreId = 'a0000000-0000-0000-0000-000000000001';

  let deletedStoreId: string | null = null;
  let appContentState: Record<string, any> = { archivedStoreIds: [emptyStoreId] };

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const rawBody =
      typeof init?.body === 'string'
        ? init.body
        : input instanceof Request
          ? await input.clone().text()
          : '';
    const parsedBody = rawBody ? JSON.parse(rawBody) : null;

    if (url.pathname === '/auth/v1/user') {
      return json({
        id: adminId,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (url.pathname === '/rest/v1/user_roles') {
      if (method === 'DELETE') return json([]);
      return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
    }
    if (url.pathname === '/rest/v1/profiles') {
      if (method === 'PATCH') return json([]);
      return json([{ id: adminId, role: 'admin', full_name: 'Admin' }]);
    }
    if (url.pathname === '/rest/v1/stores') {
      const idParam = url.searchParams.get('id');
      if (method === 'GET') {
        if (idParam === `eq.${emptyStoreId}`) return json({ id: emptyStoreId, name: 'متجر تجريبي', status: 'closed' });
        if (idParam === `eq.${busyStoreId}`) return json({ id: busyStoreId, name: 'متجر نشط', status: 'open' });
        return json([]);
      }
      if (method === 'DELETE') {
        deletedStoreId = idParam;
        return json([]);
      }
    }
    if (url.pathname === '/rest/v1/orders') {
      const orParam = url.searchParams.get('or') || '';
      const count = orParam.includes(busyStoreId) ? 3 : 0;
      return json([], 200, { 'content-range': `0-0/${count}` });
    }
    if (
      url.pathname === '/rest/v1/order_fulfillments' ||
      url.pathname === '/rest/v1/merchant_settlements' ||
      url.pathname === '/rest/v1/merchant_settlement_claims'
    ) {
      return json([], 200, { 'content-range': '0-0/0' });
    }
    if (url.pathname === '/rest/v1/products') {
      return json([]);
    }
    if (url.pathname === '/rest/v1/app_content') {
      if (method === 'GET') return json({ content: appContentState });
      if (method === 'POST') {
        appContentState = parsedBody?.content || appContentState;
        return json([parsedBody]);
      }
    }
    if (url.pathname === '/rest/v1/audit_logs') {
      return json([]);
    }
    throw new Error(`Unexpected path in delete test: ${method} ${url.pathname}`);
  });

  // 1. Central store cannot be deleted
  const centralRes = createRes();
  await adminDataHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'delete', collection: 'stores', id: centralStoreId },
    },
    centralRes.res,
  );
  assert.equal(centralRes.getStatus(), 409);

  // 2. Store with orders returns 409 + STORE_HAS_HISTORY and is NOT deleted
  const busyRes = createRes();
  await adminDataHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'delete', collection: 'stores', id: busyStoreId },
    },
    busyRes.res,
  );
  assert.equal(busyRes.getStatus(), 409);
  assert.equal(busyRes.getBody()?.fields?.code, 'STORE_HAS_HISTORY');
  assert.equal(deletedStoreId, null);

  // 3. Empty store deletes cleanly and clears archivedStoreIds
  const emptyRes = createRes();
  await adminDataHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'delete', collection: 'stores', id: emptyStoreId },
    },
    emptyRes.res,
  );
  assert.equal(emptyRes.getStatus(), 200);
  assert.equal(emptyRes.getBody()?.deleted, true);
  assert.equal(deletedStoreId, `eq.${emptyStoreId}`);
  assert.deepEqual(appContentState.archivedStoreIds, []);
});

test('admin-data archive-store closes store, persists archivedStoreIds, and app-content exposes it to Web/Flutter', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const adminId = '00000000-0000-4000-8000-000000000001';
  const targetStoreId = '20000000-0000-4000-8000-000000000030';
  let storeStatus = 'open';
  let appContentState: Record<string, any> = { archivedStoreIds: [] };

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const rawBody =
      typeof init?.body === 'string'
        ? init.body
        : input instanceof Request
          ? await input.clone().text()
          : '';
    const parsedBody = rawBody ? JSON.parse(rawBody) : null;

    if (url.pathname === '/auth/v1/user') {
      return json({
        id: adminId,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (url.pathname === '/rest/v1/user_roles') {
      return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
    }
    if (url.pathname === '/rest/v1/profiles') {
      return json([{ id: adminId, role: 'admin', full_name: 'Admin' }]);
    }
    if (url.pathname === '/rest/v1/stores') {
      if (method === 'GET') {
        return json({ id: targetStoreId, name: 'متجر قديم', status: storeStatus });
      }
      if (method === 'PATCH') {
        if (parsedBody?.status) storeStatus = parsedBody.status;
        return json([{ id: targetStoreId, status: storeStatus }]);
      }
    }
    if (url.pathname === '/rest/v1/app_content') {
      if (method === 'GET') return json({ content: appContentState });
      if (method === 'POST') {
        appContentState = parsedBody?.content || appContentState;
        return json([parsedBody]);
      }
    }
    if (url.pathname === '/rest/v1/audit_logs') {
      return json([]);
    }
    throw new Error(`Unexpected path in archive test: ${method} ${url.pathname}`);
  });

  // Archive store
  const archiveRes = createRes();
  await adminDataHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'archive-store', id: targetStoreId, archived: true },
    },
    archiveRes.res,
  );
  assert.equal(archiveRes.getStatus(), 200);
  assert.equal(storeStatus, 'closed');
  assert.deepEqual(archiveRes.getBody()?.archivedStoreIds, [targetStoreId]);

  // Verify public GET /api/app-content includes archivedStoreIds
  const publicRes = createRes();
  await appContentHandler({ method: 'GET', headers: {}, query: {} }, publicRes.res);
  assert.equal(publicRes.getStatus(), 200);
  assert.deepEqual(publicRes.getBody()?.archivedStoreIds, [targetStoreId]);

  // Restore store
  const restoreRes = createRes();
  await adminDataHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'archive-store', id: targetStoreId, archived: false },
    },
    restoreRes.res,
  );
  assert.equal(restoreRes.getStatus(), 200);
  assert.deepEqual(restoreRes.getBody()?.archivedStoreIds, []);
});
