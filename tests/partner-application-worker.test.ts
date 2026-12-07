import assert from 'node:assert/strict';
import test from 'node:test';

test('the Cloudflare partner route accepts both storefront formats and preserves the request ID', async (t) => {
  const origin = 'https://store.example.test';
  const url = origin + '/api/partner-application';
  const database = 'https://database.example.test';
  const calls: Array<{ p_id: string; p_payload: Record<string, string>; p_phone_hash: string }> = [];
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_URL = database;
  process.env.SUPABASE_SECRET_KEY = 'unit-private-key';
  t.after(() => {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previousKey;
  });
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.url, database + '/rest/v1/rpc/create_sangoub_partner_application');
    const data = await request.json();
    calls.push(data);
    return Response.json({ ok: true, id: data.p_id });
  });
  const worker = (await import('../worker.mobile-checkout.ts')).default;
  const env = { CATALOG_IMAGES: { get: async () => null } };
  const handle = (request: Request) => worker.fetch(request, env, { waitUntil() {} });
  const send = (body: unknown, from = origin) => handle(new Request(url, {
    method: 'POST',
    headers: { Origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  assert.equal((await send({})).status, 400);
  assert.equal((await send({}, 'https://elsewhere.example.test')).status, 403);
  assert.equal((await handle(new Request(url))).status, 405);
  assert.equal(calls.length, 0);

  const data = {
    id: 'partner-1795820000000',
    businessName: 'Test store',
    contactName: 'Test contact',
    phone: '01000000000',
    partnerType: 'supermarket',
    notes: '',
  };
  assert.equal((await send({ ...data, branchesCount: '101' })).status, 400);
  const web = await send(data);
  assert.equal(web.status, 200);
  assert.deepEqual(await web.json(), { ok: true, id: data.id });
  assert.equal(calls[0].p_payload.branchesCount, '1');
  assert.equal(calls[0].p_payload.notes, '');
  const id = 'partner-10000000-0000-4000-8000-000000000001';
  assert.equal((await send({ ...data, id, phone: '+201000000000' })).status, 200);
  assert.equal(calls[1].p_id, id);
  assert.equal(calls[1].p_phone_hash, calls[0].p_phone_hash);
});
