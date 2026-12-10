import assert from 'node:assert/strict';
import test from 'node:test';
import handler from './handlers/admin-users.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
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

test('admin-users list preserves courier, merchant, and store owner roles despite legacy customer user_roles rows', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const adminId = '00000000-0000-4000-8000-000000000001';
  const courierId = '00000000-0000-4000-8000-000000000002';
  const merchantId = '00000000-0000-4000-8000-000000000003';
  const ownerId = '00000000-0000-4000-8000-000000000004';
  const customerId = '00000000-0000-4000-8000-000000000005';
  const ownedStoreId = '10000000-0000-4000-8000-000000000099';

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/auth/v1/user') {
      return json({
        id: adminId,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (url.pathname === '/auth/v1/admin/users') {
      return json({
        users: [
          { id: adminId, email: 'admin@sangoub.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: courierId, email: 'courier@sangoub.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: merchantId, email: 'merchant@sangoub.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: ownerId, email: 'owner@sangoub.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: customerId, email: 'customer@sangoub.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
        ],
      });
    }
    if (url.pathname === '/rest/v1/profiles') {
      if (url.searchParams.get('id') === `eq.${adminId}`) {
        return json([{ id: adminId, role: 'admin', full_name: 'Admin' }]);
      }
      return json([
        { id: adminId, role: 'admin', full_name: 'Admin' },
        { id: courierId, role: 'courier', courier_status: 'active', store_id: ownedStoreId, full_name: 'كابتن التوصيل' },
        { id: merchantId, role: 'restaurant', store_id: ownedStoreId, full_name: 'تاجر سنجوب' },
        { id: ownerId, role: 'employee', full_name: 'مالك متجر' },
        { id: customerId, role: 'employee', full_name: 'عميل عادي' },
      ]);
    }
    if (url.pathname === '/rest/v1/user_roles') {
      if (url.searchParams.get('user_id') === `eq.${adminId}`) {
        return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
      }
      return json([
        { user_id: adminId, store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } },
        { user_id: courierId, store_id: null, roles: { name_en: 'Customer', name_ar: 'عميل' } },
        { user_id: merchantId, store_id: null, roles: { name_en: 'Customer', name_ar: 'عميل' } },
        { user_id: customerId, store_id: null, roles: { name_en: 'Customer', name_ar: 'عميل' } },
      ]);
    }
    if (url.pathname === '/rest/v1/courier_verification') {
      return json([]);
    }
    if (url.pathname === '/rest/v1/stores') {
      return json([{ id: ownedStoreId, owner_id: ownerId }]);
    }
    throw new Error(`Unexpected path in test: ${url.pathname}`);
  });

  const { res, getStatus, getBody } = createRes();
  await handler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'list' },
    },
    res,
  );

  assert.equal(getStatus(), 200);
  const byId = new Map<string, any>((getBody().users || []).map((u: any) => [u.uid, u]));
  assert.equal(byId.get(courierId)?.role, 'courier');
  assert.equal(byId.get(merchantId)?.role, 'restaurant');
  assert.equal(byId.get(ownerId)?.role, 'restaurant');
  assert.equal(byId.get(ownerId)?.storeId, ownedStoreId);
  assert.equal(byId.get(customerId)?.role, 'employee');
});

test('admin-users set-password updates Auth user password via admin API and validates length', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const adminId = '00000000-0000-4000-8000-000000000001';
  const targetId = '00000000-0000-4000-8000-000000000002';
  const updatedBodies: Array<{ method: string; path: string; body: any }> = [];

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/auth/v1/user') {
      return json({
        id: adminId,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (url.pathname === '/rest/v1/profiles') {
      return json([{ id: adminId, role: 'admin', full_name: 'Admin' }]);
    }
    if (url.pathname === '/rest/v1/user_roles') {
      return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
    }
    if (url.pathname === `/auth/v1/admin/users/${targetId}`) {
      const rawBody =
        typeof init?.body === 'string'
          ? init.body
          : input instanceof Request
            ? await input.clone().text()
            : '';
      updatedBodies.push({
        method: init?.method || (input instanceof Request ? input.method : 'GET'),
        path: url.pathname,
        body: rawBody ? JSON.parse(rawBody) : null,
      });
      return json({ id: targetId, email: 'courier@sangoub.test' });
    }
    throw new Error(`Unexpected path in set-password test: ${url.pathname}`);
  });

  const shortRes = createRes();
  await handler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'set-password', uid: targetId, password: '123' },
    },
    shortRes.res,
  );
  assert.equal(shortRes.getStatus(), 400);
  assert.equal(updatedBodies.length, 0);

  const okRes = createRes();
  await handler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'set-password', uid: targetId, password: 'San@998877' },
    },
    okRes.res,
  );
  assert.equal(okRes.getStatus(), 200);
  assert.equal(updatedBodies.length, 1);
  assert.equal(updatedBodies[0].method, 'PUT');
  assert.equal(updatedBodies[0].body?.password, 'San@998877');
  assert.equal(updatedBodies[0].body?.email_confirm, true);
});

test('admin-users update for courier coalesces blank verification fields and replaces legacy customer role', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const adminId = '00000000-0000-4000-8000-000000000001';
  const courierId = '00000000-0000-4000-8000-000000000002';
  let capturedVerification: any = null;
  let capturedInsertedRole: any = null;
  let deletedOldRole = false;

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
    if (url.pathname === '/rest/v1/profiles') {
      if (method === 'POST') return json([parsedBody]);
      return json([{ id: adminId, role: 'admin', full_name: 'Admin' }]);
    }
    if (url.pathname === '/rest/v1/roles') {
      return json([
        { id: 1, name_en: 'Fleet Courier', name_ar: 'مندوب أسطول' },
        { id: 2, name_en: 'Store In-House Courier', name_ar: 'مندوب متجر' },
        { id: 3, name_en: 'Customer', name_ar: 'عميل' },
      ]);
    }
    if (url.pathname === `/auth/v1/admin/users/${courierId}`) {
      return json({ id: courierId, email: 'pilot1@sangoub.test' });
    }
    if (url.pathname === '/rest/v1/courier_verification') {
      capturedVerification = parsedBody;
      return json([parsedBody]);
    }
    if (url.pathname === '/rest/v1/user_roles') {
      if (method === 'GET') {
        if (url.searchParams.get('user_id') === `eq.${adminId}`) {
          return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
        }
        return json([{ id: 'ur-old', role_id: 3 }]);
      }
      if (method === 'POST') {
        capturedInsertedRole = parsedBody;
        return json({ id: 'ur-new' });
      }
      if (method === 'DELETE') {
        deletedOldRole = true;
        return json([]);
      }
    }
    throw new Error(`Unexpected path in courier update test: ${method} ${url.pathname}`);
  });

  const { res, getStatus, getBody } = createRes();
  await handler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'update',
        uid: courierId,
        email: 'pilot1@sangoub.test',
        fullName: 'الطيار1',
        phone: '01017799580',
        role: 'courier',
        storeId: '',
        courierStatus: 'active',
        vehicleType: 'motorcycle',
        drugTestStatus: 'pending',
        criminalRecordStatus: 'pending',
        nationalId: '',
      },
    },
    res,
  );

  assert.equal(getStatus(), 200);
  assert.equal(getBody()?.ok, true);
  assert.equal(capturedVerification?.national_id, '');
  assert.equal(capturedVerification?.emergency_phone, '');
  assert.equal(capturedVerification?.current_address, '');
  assert.equal(capturedVerification?.id_card_address, '');
  assert.equal(capturedInsertedRole?.role_id, 1);
  assert.equal(capturedInsertedRole?.store_id, null);
  assert.equal(deletedOldRole, true);
});
