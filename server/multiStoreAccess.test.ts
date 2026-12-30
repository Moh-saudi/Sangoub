import assert from 'node:assert/strict';
import test from 'node:test';
import { supabaseIdentity } from './supabaseIdentity.ts';
import { resolveAuthorizedStoreId, type OperationIdentity } from './operations.ts';
import { merchantTracking } from './merchantTracking.ts';
import { merchantAction } from './merchantActions.ts';
import { merchantReadModel } from './merchantReadModels.ts';
import adminUsersHandler from './handlers/admin-users.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const STORE_A = '10000000-0000-4000-8000-00000000000a';
const STORE_B = '10000000-0000-4000-8000-00000000000b';
const STORE_C = '10000000-0000-4000-8000-00000000000c';
const ADMIN_UID = '00000000-0000-4000-8000-000000000001';
const MANAGER_UID = '00000000-0000-4000-8000-000000000010';
const CASHIER_UID = '00000000-0000-4000-8000-000000000020';
const OTHER_STAFF_UID = '00000000-0000-4000-8000-000000000030';
const OTHER_MANAGER_UID = '00000000-0000-4000-8000-000000000040';
const NEW_USER_UID = '00000000-0000-4000-8000-000000000050';

function createRes() {
  let statusCode = 200;
  let body: any = null;
  const res = {
    setHeader() { return res; },
    status(code: number) { statusCode = code; return res; },
    json(payload: any) { body = payload; return res; },
    end() { return res; },
  };
  return { res, getStatus: () => statusCode, getBody: () => body };
}

test('supabaseIdentity resolves multiple store_ids for a multi-store manager', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.pathname === '/auth/v1/user') {
      return json({
        id: MANAGER_UID,
        email: 'manager@branches.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'مدير الفروع' },
      });
    }
    if (url.pathname === '/rest/v1/profiles') {
      return json([{ id: MANAGER_UID, role: 'restaurant', store_id: STORE_A, staff_duty: 'manager', full_name: 'مدير الفروع' }]);
    }
    if (url.pathname === '/rest/v1/user_roles') {
      return json([
        { store_id: STORE_A, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
        { store_id: STORE_B, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
      ]);
    }
    throw new Error(`Unexpected path: ${url.pathname}`);
  });

  const identity = await supabaseIdentity('header.eyJpYXQiOjF9.sig');
  assert.ok(identity);
  assert.equal(identity.actor.role, 'restaurant');
  assert.equal(identity.actor.store_id, STORE_A);
  assert.deepEqual(identity.actor.store_ids, [STORE_A, STORE_B]);
});

test('resolveAuthorizedStoreId allows assigned branches and blocks unassigned store', () => {
  const managerCtx: OperationIdentity = {
    actor: {
      uid: MANAGER_UID,
      email: 'm@test.com',
      email_verified: true,
      phone_number: '',
      auth_time: 1,
      auth_method: 'password',
      name: 'Manager',
      role: 'restaurant',
      store_id: STORE_A,
      store_ids: [STORE_A, STORE_B],
    },
    role: 'restaurant',
    staff: { role: 'restaurant', storeId: STORE_A, storeIds: [STORE_A, STORE_B], duty: 'manager' },
    profile: { id: MANAGER_UID },
    verified: true,
  };

  assert.equal(resolveAuthorizedStoreId(managerCtx), STORE_A);
  assert.equal(resolveAuthorizedStoreId(managerCtx, STORE_A), STORE_A);
  assert.equal(resolveAuthorizedStoreId(managerCtx, STORE_B), STORE_B);
  assert.throws(
    () => resolveAuthorizedStoreId(managerCtx, STORE_C),
    (err: any) => err.status === 403,
  );
});

test('cashier is blocked from editing store status/products and reading store-payments', async () => {
  const cashierCtx: OperationIdentity = {
    actor: {
      uid: CASHIER_UID,
      email: 'c@test.com',
      email_verified: true,
      phone_number: '',
      auth_time: 1,
      auth_method: 'password',
      name: 'Cashier',
      role: 'restaurant',
      store_id: STORE_A,
      store_ids: [STORE_A],
    },
    role: 'restaurant',
    staff: { role: 'restaurant', storeId: STORE_A, storeIds: [STORE_A], duty: 'cashier' },
    profile: { id: CASHIER_UID, staff_duty: 'cashier' },
    verified: true,
  };

  await assert.rejects(
    () => merchantAction({ action: 'set-store-status', storeId: STORE_A, status: 'closed' }, cashierCtx),
    (err: any) => err.status === 403,
  );
  await assert.rejects(
    () => merchantAction({ action: 'create-merchant-product', storeId: STORE_A, name: 'صنف', price: 10 }, cashierCtx),
    (err: any) => err.status === 403,
  );
  await assert.rejects(
    () => merchantReadModel({ action: 'store-payments', storeId: STORE_A }, cashierCtx),
    (err: any) => err.status === 403,
  );
});

test('merchantTracking allows multi-store manager on second branch and denies third', async () => {
  const managerCtx: OperationIdentity = {
    actor: {
      uid: MANAGER_UID,
      email: 'm@test.com',
      email_verified: true,
      phone_number: '',
      auth_time: 1,
      auth_method: 'password',
      name: 'Manager',
      role: 'restaurant',
      store_id: STORE_A,
      store_ids: [STORE_A, STORE_B],
    },
    role: 'restaurant',
    staff: { role: 'restaurant', storeId: STORE_A, storeIds: [STORE_A, STORE_B], duty: 'manager' },
    profile: { id: MANAGER_UID },
    verified: true,
  };

  const makeMockClient = (orderStoreId: string) => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            table === 'orders'
              ? { data: { id: 'ord-1', status: 'preparing', courier_id: null, store_id: orderStoreId, store_ids: [orderStoreId] }, error: null }
              : { data: null, error: null },
        }),
      }),
    }),
  });

  const okRes = await merchantTracking({ orderId: 'ord-1' }, managerCtx, makeMockClient(STORE_B));
  assert.equal(okRes.orderStatus, 'preparing');

  await assert.rejects(
    () => merchantTracking({ orderId: 'ord-1' }, managerCtx, makeMockClient(STORE_C)),
    (err: any) => err.status === 404,
  );
});

test('admin-users creates multi-store manager with multiple user_roles rows', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const insertedRoleRows: Array<any> = [];
  let savedProfile: any = null;

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reqUrl = new URL(input instanceof Request ? input.url : input.toString());
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const rawBody = init?.body ? String(init.body) : '';
    const parsedBody = rawBody ? JSON.parse(rawBody) : null;

    if (reqUrl.pathname === '/auth/v1/user') {
      return json({
        id: ADMIN_UID,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (reqUrl.pathname === '/auth/v1/admin/users' && method === 'POST') {
      return json({ id: NEW_USER_UID, email: parsedBody.email });
    }
    if (reqUrl.pathname === '/rest/v1/profiles') {
      if (method === 'POST' || method === 'PATCH') {
        savedProfile = parsedBody;
        return json([savedProfile]);
      }
      return json([{ id: ADMIN_UID, role: 'admin', full_name: 'Admin' }]);
    }
    if (reqUrl.pathname === '/rest/v1/roles') {
      return json([
        { id: 1, name_en: 'Super Admin', name_ar: 'مدير المنظومة' },
        { id: 2, name_en: 'Store Manager', name_ar: 'مدير المتجر' },
        { id: 3, name_en: 'Kitchen & Prep Staff', name_ar: 'طاقم المطبخ والتحضير' },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/user_roles') {
      if (method === 'GET' && reqUrl.searchParams.get('user_id') === `eq.${ADMIN_UID}`) {
        return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
      }
      if (method === 'GET') {
        return json([]);
      }
      if (method === 'POST') {
        const row = { id: `ur-${insertedRoleRows.length + 1}`, ...parsedBody };
        insertedRoleRows.push(row);
        return json(row);
      }
    }
    throw new Error(`Unexpected request: ${method} ${reqUrl.pathname}`);
  });

  const { res, getStatus, getBody } = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'create',
        role: 'restaurant',
        duty: 'manager',
        fullName: 'مدير مطاعم كشريستا',
        email: 'owner@kosharysta.test',
        phone: '01012345678',
        password: 'Password123',
        storeId: STORE_A,
        storeIds: [STORE_A, STORE_B],
      },
    },
    res,
  );

  assert.equal(getStatus(), 200);
  assert.deepEqual(getBody().storeIds, [STORE_A, STORE_B]);
  assert.equal(savedProfile.staff_duty, 'manager');
  assert.equal(savedProfile.store_id, STORE_A);
  assert.deepEqual(insertedRoleRows.map((r) => r.store_id), [STORE_A, STORE_B]);
  assert.ok(insertedRoleRows.every((r) => r.role_id === 2));
});

test('multi-store manager can create cashier in own branch (mapped away from manager role) and is blocked from forbidden actions', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const insertedRoleRows: Array<any> = [];
  let savedProfile: any = null;

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reqUrl = new URL(input instanceof Request ? input.url : input.toString());
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const rawBody = init?.body ? String(init.body) : '';
    const parsedBody = rawBody ? JSON.parse(rawBody) : null;

    if (reqUrl.pathname === '/auth/v1/user') {
      return json({
        id: MANAGER_UID,
        email: 'manager@branches.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'مدير الفروع' },
      });
    }
    if (reqUrl.pathname === '/auth/v1/admin/users' && method === 'POST') {
      return json({ id: NEW_USER_UID, email: parsedBody.email });
    }
    if (reqUrl.pathname === '/auth/v1/admin/users' && method === 'GET') {
      return json({
        users: [
          { id: MANAGER_UID, email: 'manager@branches.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: CASHIER_UID, email: 'cashier@a.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: OTHER_STAFF_UID, email: 'cashier@c.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
          { id: OTHER_MANAGER_UID, email: 'other@a.test', email_confirmed_at: '2026-12-01T10:00:00Z' },
        ],
      });
    }
    if (reqUrl.pathname === '/rest/v1/profiles') {
      if (method === 'POST' || method === 'PATCH') {
        savedProfile = parsedBody;
        return json([savedProfile]);
      }
      if (reqUrl.searchParams.get('id') === `eq.${MANAGER_UID}`) {
        return json([{ id: MANAGER_UID, role: 'restaurant', store_id: STORE_A, staff_duty: 'manager', full_name: 'مدير الفروع' }]);
      }
      return json([
        { id: MANAGER_UID, role: 'restaurant', store_id: STORE_A, staff_duty: 'manager', full_name: 'مدير الفروع' },
        { id: CASHIER_UID, role: 'restaurant', store_id: STORE_B, staff_duty: 'cashier', full_name: 'كاشير فرع B' },
        { id: OTHER_STAFF_UID, role: 'restaurant', store_id: STORE_C, staff_duty: 'cashier', full_name: 'كاشير فرع C' },
        { id: OTHER_MANAGER_UID, role: 'restaurant', store_id: STORE_A, staff_duty: 'manager', full_name: 'مدير آخر' },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/roles') {
      return json([
        { id: 2, name_en: 'Store Manager', name_ar: 'مدير المتجر' },
        { id: 3, name_en: 'Kitchen & Prep Staff', name_ar: 'طاقم المطبخ والتحضير' },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/user_roles') {
      if (method === 'GET' && reqUrl.searchParams.get('user_id') === `eq.${MANAGER_UID}`) {
        return json([
          { store_id: STORE_A, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
          { store_id: STORE_B, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
        ]);
      }
      if (method === 'GET' && reqUrl.searchParams.get('user_id') === `eq.${NEW_USER_UID}`) {
        return json([]);
      }
      if (method === 'GET') {
        return json([
          { user_id: MANAGER_UID, store_id: STORE_A, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
          { user_id: MANAGER_UID, store_id: STORE_B, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
          { user_id: CASHIER_UID, store_id: STORE_B, roles: { name_en: 'Kitchen & Prep Staff', name_ar: 'طاقم المطبخ والتحضير' } },
          { user_id: OTHER_STAFF_UID, store_id: STORE_C, roles: { name_en: 'Kitchen & Prep Staff', name_ar: 'طاقم المطبخ والتحضير' } },
          { user_id: OTHER_MANAGER_UID, store_id: STORE_A, roles: { name_en: 'Store Manager', name_ar: 'مدير المتجر' } },
        ]);
      }
      if (method === 'POST') {
        const row = { id: `ur-${insertedRoleRows.length + 1}`, ...parsedBody };
        insertedRoleRows.push(row);
        return json(row);
      }
    }
    if (reqUrl.pathname === '/rest/v1/courier_verification') return json([]);
    if (reqUrl.pathname === '/rest/v1/stores') return json([]);
    if (reqUrl.pathname === '/rest/v1/email_unsubscribes') return json([]);
    if (reqUrl.pathname === '/rest/v1/notification_devices') return json([]);
    throw new Error(`Unexpected request: ${method} ${reqUrl.pathname}`);
  });

  // 1) Allowed: create cashier in branch B (gets role_id=3 Kitchen & Prep Staff, NOT role_id=2 Store Manager!)
  const okCreate = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'create',
        role: 'restaurant',
        duty: 'cashier',
        fullName: 'أحمد كاشير',
        email: 'ahmed@cashier.test',
        phone: '01099998888',
        password: 'Password123',
        storeId: STORE_B,
        storeIds: [STORE_B],
      },
    },
    okCreate.res,
  );
  assert.equal(okCreate.getStatus(), 200);
  assert.equal(savedProfile.staff_duty, 'cashier');
  assert.equal(insertedRoleRows[0].role_id, 3);
  assert.equal(insertedRoleRows[0].store_id, STORE_B);

  // 2) Forbidden: create cashier in unassigned branch C
  const badBranch = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'create',
        role: 'restaurant',
        duty: 'cashier',
        fullName: 'موظف غريب',
        email: 'x@c.test',
        phone: '01077776666',
        password: 'Password123',
        storeId: STORE_C,
      },
    },
    badBranch.res,
  );
  assert.equal(badBranch.getStatus(), 403);

  // 3) Forbidden: create manager role from merchant portal
  const badRole = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'create',
        role: 'restaurant',
        duty: 'manager',
        fullName: 'مدير ثاني',
        email: 'm2@a.test',
        phone: '01066665555',
        password: 'Password123',
        storeId: STORE_A,
      },
    },
    badRole.res,
  );
  assert.equal(badRole.getStatus(), 403);

  // 4) List returns ONLY users overlapping STORE_A/STORE_B (excludes STORE_C user)
  const listRes = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: { action: 'list' },
    },
    listRes.res,
  );
  assert.equal(listRes.getStatus(), 200);
  const listedIds = (listRes.getBody().users || []).map((u: any) => u.uid);
  assert.ok(listedIds.includes(CASHIER_UID));
  assert.ok(!listedIds.includes(OTHER_STAFF_UID));
  const listedCashier = (listRes.getBody().users || []).find((u: any) => u.uid === CASHIER_UID);
  assert.equal(listedCashier.duty, 'cashier');
});

test('admin-users updates preparer (kitchen_staff) to manager (store_owner) and to cashier cleanly', async (t) => {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const TARGET_UID = '00000000-0000-4000-8000-000000000060';
  let currentAssignments: Array<{ id: string; role_id: string; store_id: string | null }> = [
    { id: 'ur-existing', role_id: 'kitchen_staff', store_id: STORE_A },
  ];
  let savedProfile: any = null;
  const insertedRoleRows: Array<any> = [];
  const deletedUrls: string[] = [];

  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const reqUrl = new URL(input instanceof Request ? input.url : input.toString());
    const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const rawBody = init?.body ? String(init.body) : '';
    const parsedBody = rawBody ? JSON.parse(rawBody) : null;

    if (reqUrl.pathname === '/auth/v1/user') {
      return json({
        id: ADMIN_UID,
        email: 'admin@sangoub.test',
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Admin' },
      });
    }
    if (reqUrl.pathname === `/auth/v1/admin/users/${TARGET_UID}` && method === 'PUT') {
      return json({ id: TARGET_UID, email: parsedBody.email });
    }
    if (reqUrl.pathname === '/rest/v1/profiles') {
      if (method === 'POST' || method === 'PATCH') {
        savedProfile = parsedBody;
        return json([savedProfile]);
      }
      return json([{ id: ADMIN_UID, role: 'admin', full_name: 'Admin' }]);
    }
    if (reqUrl.pathname === '/rest/v1/roles') {
      return json([
        { id: 'super_admin', name_en: 'Super Admin', name_ar: 'مدير المنظومة' },
        { id: 'store_owner', name_en: 'Store Owner', name_ar: 'مالك المتجر' },
        { id: 'store_manager', name_en: 'Store Manager', name_ar: 'مدير المتجر' },
        { id: 'kitchen_staff', name_en: 'Kitchen & Prep Staff', name_ar: 'طاقم المطبخ والتحضير' },
      ]);
    }
    if (reqUrl.pathname === '/rest/v1/user_roles') {
      if (method === 'GET' && reqUrl.searchParams.get('user_id') === `eq.${ADMIN_UID}`) {
        return json([{ store_id: null, roles: { name_en: 'Super Admin', name_ar: 'مدير المنظومة' } }]);
      }
      if (method === 'GET' && reqUrl.searchParams.get('user_id') === `eq.${TARGET_UID}`) {
        return json(currentAssignments);
      }
      if (method === 'POST') {
        const row = { id: `ur-new-${insertedRoleRows.length + 1}`, ...parsedBody };
        insertedRoleRows.push(row);
        currentAssignments = [...currentAssignments, row];
        return json(row);
      }
      if (method === 'DELETE') {
        deletedUrls.push(reqUrl.search);
        const idFilter = reqUrl.searchParams.get('id') || '';
        const match = idFilter.match(/^in\.\((.+)\)$/);
        if (match) {
          const toDelete = match[1].split(',').map((s) => s.trim());
          currentAssignments = currentAssignments.filter((r) => !toDelete.includes(r.id));
        }
        return json([]);
      }
    }
    if (reqUrl.pathname === '/rest/v1/courier_verification' && method === 'DELETE') {
      return json([]);
    }
    throw new Error(`Unexpected request: ${method} ${reqUrl.pathname}${reqUrl.search}`);
  });

  // 1) preparer (kitchen_staff) -> manager (store_owner)
  const toManager = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'update',
        uid: TARGET_UID,
        role: 'restaurant',
        duty: 'manager',
        fullName: 'مستر عمر',
        email: 'amr@san.com',
        phone: '01011112222',
        storeId: STORE_A,
        storeIds: [STORE_A],
      },
    },
    toManager.res,
  );

  assert.equal(toManager.getStatus(), 200);
  assert.equal(savedProfile.staff_duty, 'manager');
  assert.equal(insertedRoleRows.length, 1);
  assert.equal(insertedRoleRows[0].role_id, 'store_owner');
  assert.equal(insertedRoleRows[0].store_id, STORE_A);
  assert.ok(deletedUrls.some((s) => s.includes('ur-existing')));
  assert.deepEqual(
    currentAssignments.map((r) => ({ role_id: r.role_id, store_id: r.store_id })),
    [{ role_id: 'store_owner', store_id: STORE_A }],
  );

  // 2) Reset to preparer (kitchen_staff) -> cashier (keeps kitchen_staff, updates staff_duty='cashier')
  currentAssignments = [{ id: 'ur-prep', role_id: 'kitchen_staff', store_id: STORE_A }];
  insertedRoleRows.length = 0;
  deletedUrls.length = 0;

  const toCashier = createRes();
  await adminUsersHandler(
    {
      method: 'POST',
      headers: { authorization: 'Bearer header.eyJpYXQiOjF9.sig' },
      body: {
        action: 'update',
        uid: TARGET_UID,
        role: 'restaurant',
        duty: 'cashier',
        fullName: 'مستر عمر',
        email: 'amr@san.com',
        phone: '01011112222',
        storeId: STORE_A,
        storeIds: [STORE_A],
      },
    },
    toCashier.res,
  );

  assert.equal(toCashier.getStatus(), 200);
  assert.equal(savedProfile.staff_duty, 'cashier');
  assert.equal(insertedRoleRows.length, 0);
  assert.equal(deletedUrls.length, 0);
});
