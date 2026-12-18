import assert from 'node:assert/strict';
import test from 'node:test';
import { resetEmailStatusChecks } from '../server/handlers/auth-email-status.ts';

test('the email status route answers registered or not, and limits how often one caller asks', async (t) => {
  const origin = 'https://store.example.test';
  const url = origin + '/api/auth/email-status';
  const database = 'https://database.example.test';
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_URL = database;
  process.env.SUPABASE_SECRET_KEY = 'unit-private-key';
  resetEmailStatusChecks();
  t.after(() => {
    resetEmailStatusChecks();
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previousKey;
  });
  const lookups: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const target = new URL(request.url);
    assert.equal(target.origin + target.pathname, database + '/rest/v1/profiles');
    const filter = target.searchParams.get('email') || '';
    lookups.push(filter);
    return Response.json(filter === 'ilike.known@example.com' ? [{ id: 'user-1' }] : []);
  });
  const worker = (await import('../worker.ts')).default;
  let limiterAllows = true;
  const env = {
    ASSETS: { fetch: async () => new Response('') },
    CATALOG_IMAGES: { get: async () => null },
    AUTH_EMAIL_LIMITER: { limit: async () => ({ success: limiterAllows }) },
  } as any;
  const send = (body: unknown, ip: string, from = origin) => worker.fetch(new Request(url, {
    method: 'POST',
    headers: { Origin: from, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  }), env, { waitUntil() {} });

  assert.equal((await send({ email: 'known@example.com' }, '10.0.0.1', 'https://elsewhere.example.test')).status, 403);
  assert.equal((await send({ email: 'not-an-email' }, '10.0.0.1')).status, 400);
  assert.equal(lookups.length, 0);

  const known = await send({ email: ' Known@Example.com ' }, '10.0.0.1');
  assert.equal(known.status, 200);
  assert.deepEqual(await known.json(), { registered: true });
  const unknown = await send({ email: 'nobody@example.com' }, '10.0.0.1');
  assert.deepEqual(await unknown.json(), { registered: false });

  const wildcard = await send({ email: 'a_b%c@example.com' }, '10.0.0.2');
  assert.deepEqual(await wildcard.json(), { registered: false });
  assert.equal(lookups.at(-1), 'ilike.a\\_b\\%c@example.com');

  for (let i = 0; i < 3; i += 1) assert.equal((await send({ email: 'nobody@example.com' }, '10.0.0.1')).status, 200);
  const limited = await send({ email: 'nobody@example.com' }, '10.0.0.1');
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).error, /10 دقائق/);
  assert.equal((await send({ email: 'nobody@example.com' }, '10.0.0.3')).status, 200);

  limiterAllows = false;
  assert.equal((await send({ email: 'nobody@example.com' }, '10.0.0.4')).status, 429);
});
