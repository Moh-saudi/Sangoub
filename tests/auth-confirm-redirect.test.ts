import assert from 'node:assert/strict';
import test from 'node:test';

test('auth email links on our domain forward to Supabase verify with the same token', async () => {
  const worker = (await import('../worker.ts')).default;
  const env = {
    ASSETS: { fetch: async () => new Response('') },
    CATALOG_IMAGES: { get: async () => null },
    APP_URL: 'https://sangoub.el7lm.com',
    SUPABASE_URL: 'https://project.supabase.co',
  } as any;
  const open = (query: string) =>
    worker.fetch(new Request('https://sangoub.el7lm.com/auth/confirm?' + query), env, { waitUntil() {} });

  const web = await open('token_hash=abc123def456&type=recovery&redirect_to=https://sangoub.el7lm.com');
  assert.equal(web.status, 302);
  assert.equal(web.headers.get('cache-control'), 'no-store');
  const target = new URL(web.headers.get('location')!);
  assert.equal(target.origin + target.pathname, 'https://project.supabase.co/auth/v1/verify');
  assert.equal(target.searchParams.get('token'), 'abc123def456');
  assert.equal(target.searchParams.get('type'), 'recovery');
  assert.equal(target.searchParams.get('redirect_to'), 'https://sangoub.el7lm.com/');

  const app = new URL((await open('token_hash=pkce_abc123def456&type=recovery&redirect_to=com.el7lm.sangoub://auth/callback')).headers.get('location')!);
  assert.equal(app.searchParams.get('redirect_to'), 'com.el7lm.sangoub://auth/callback');

  const elsewhere = new URL((await open('token_hash=abc123def456&type=signup&redirect_to=https://evil.example')).headers.get('location')!);
  assert.equal(elsewhere.searchParams.has('redirect_to'), false);

  const bad = await open('token_hash=x&type=admin');
  assert.equal(bad.status, 302);
  assert.equal(bad.headers.get('location'), 'https://sangoub.el7lm.com/');
});
