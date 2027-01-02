import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const ADMIN = '00000000-0000-4000-8000-000000000001', MERCHANT = '00000000-0000-4000-8000-000000000002';

test('visitor figures are read by the administration and the server only, and visits are still counted', async () => {
  const db = new PGlite();
  const sql = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema sangoub_private;
    grant usage on schema public, auth, sangoub_private to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function sangoub_private.is_system_admin() returns boolean language sql stable security definer as
      $$ select coalesce(auth.uid() = '${ADMIN}'::uuid, false) $$;
  `);
  await db.exec(sql('scripts/supabase_analytics_v1.sql'));
  // As it was: open to everybody.
  await db.exec(`
    grant select on public.site_visitor_totals, public.site_visitor_days to anon, authenticated;
    create policy "Allow select visitor totals" on public.site_visitor_totals for select to anon, authenticated using (true);
    create policy "Allow select visitor days" on public.site_visitor_days for select to anon, authenticated using (true);
    grant execute on function public.record_sangoub_site_visit(text, date, text, text) to anon, authenticated;
  `);
  const as = async (role: string, uid: string, query: string) => {
    await db.exec(`set role ${role}; set test.uid = '${uid}'`);
    try { return (await db.query<any>(query)).rows; } finally { await db.exec('reset role; reset test.uid'); }
  };
  const visit = (letter: string) => as('anon', '', `select public.record_sangoub_site_visit('${letter.repeat(64)}', '2027-01-02', 'direct', null)`);
  await visit('a');
  assert.equal((await as('anon', '', 'select * from public.site_visitor_days')).length, 1);

  await db.exec(sql('supabase/migrations/20270111090000_visitor_stats_admin_only.sql'));
  await db.exec(sql('scripts/supabase_fix_analytics_permissions.sql'));
  await visit('b');
  for (const table of ['site_visitor_days', 'site_visitor_totals']) {
    await assert.rejects(as('anon', '', `select * from public.${table}`), (error: any) => error.code === '42501');
    assert.deepEqual(await as('authenticated', MERCHANT, `select * from public.${table}`), []);
    assert.equal(Number((await as('authenticated', ADMIN, `select visitors from public.${table}`))[0].visitors), 2);
    assert.equal(Number((await as('service_role', '', `select visitors from public.${table}`))[0].visitors), 2);
  }
  await db.close();
});
