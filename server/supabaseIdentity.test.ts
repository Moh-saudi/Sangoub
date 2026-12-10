import assert from 'node:assert/strict';
import test from 'node:test';
import { supabaseIdentity } from './supabaseIdentity.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function setupIdentityTest(
  t: test.TestContext,
  options: {
    userId: string;
    profile: Record<string, any> | null;
    assignments?: Array<Record<string, any>>;
    verification?: Record<string, any> | null;
  },
) {
  const priorSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = 'local-service-key';
  t.after(() => {
    if (priorSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = priorSecret;
  });

  const observed: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    observed.push(url.pathname);
    if (url.pathname === '/auth/v1/user') {
      return json({
        id: options.userId,
        email: `${options.userId}@sangoub.test`,
        email_confirmed_at: '2026-12-01T10:00:00Z',
        user_metadata: { full_name: 'Test User' },
      });
    }
    if (url.pathname === '/rest/v1/profiles') {
      return json(options.profile ? [options.profile] : []);
    }
    if (url.pathname === '/rest/v1/user_roles') {
      return json(options.assignments ?? []);
    }
    if (url.pathname === '/rest/v1/courier_verification') {
      return json(options.verification ?? null);
    }
    throw new Error(`Unexpected REST path: ${url.pathname}`);
  });

  return observed;
}

test('free-fleet courier profile resolves courier role without user_roles row', async (t) => {
  const observed = setupIdentityTest(t, {
    userId: 'courier-fleet-1',
    profile: {
      id: 'courier-fleet-1',
      role: 'courier',
      courier_status: 'active',
      store_id: null,
    },
    assignments: [],
    verification: {
      national_id: '29901010101010',
      drug_test_status: 'passed',
      criminal_record_status: 'passed',
    },
  });

  const identity = await supabaseIdentity('header.eyJpYXQiOjF9.sig');
  assert.ok(identity);
  assert.equal(identity.actor.role, 'courier');
  assert.equal(identity.actor.store_id, undefined);
  assert.equal(identity.profile?.drugTestStatus, 'passed');
  assert.ok(observed.includes('/rest/v1/courier_verification'));
});

test('store-bound courier profile without user_roles row preserves store_id exclusion', async (t) => {
  const observed = setupIdentityTest(t, {
    userId: 'courier-store-1',
    profile: {
      id: 'courier-store-1',
      role: 'courier',
      courier_status: 'active',
      store_id: 'store-uuid-1',
    },
    assignments: [],
  });

  const identity = await supabaseIdentity('header.eyJpYXQiOjF9.sig');
  assert.ok(identity);
  assert.equal(identity.actor.role, 'courier');
  assert.equal(identity.actor.store_id, 'store-uuid-1');
  assert.ok(observed.includes('/rest/v1/courier_verification'));
});

test('profile role=admin without user_roles row never escalates beyond employee', async (t) => {
  const observed = setupIdentityTest(t, {
    userId: 'fake-admin-1',
    profile: {
      id: 'fake-admin-1',
      role: 'admin',
      store_id: null,
    },
    assignments: [],
  });

  const identity = await supabaseIdentity('header.eyJpYXQiOjF9.sig');
  assert.ok(identity);
  assert.equal(identity.actor.role, 'employee');
  assert.equal(observed.includes('/rest/v1/courier_verification'), false);
});

test('customer profile with empty user_roles stays employee without verification fetch', async (t) => {
  const observed = setupIdentityTest(t, {
    userId: 'customer-1',
    profile: {
      id: 'customer-1',
      role: 'employee',
      store_id: null,
    },
    assignments: [],
  });

  const identity = await supabaseIdentity('header.eyJpYXQiOjF9.sig');
  assert.ok(identity);
  assert.equal(identity.actor.role, 'employee');
  assert.equal(observed.includes('/rest/v1/courier_verification'), false);
});
