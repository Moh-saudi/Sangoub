-- The site's visitor figures are read by the administration only (the server
-- reads them with its own access). Recording a visit is a function and does
-- not need to read these tables, so every installed version keeps counting.
revoke all on public.site_visitor_totals, public.site_visitor_days from anon, authenticated;
grant select on public.site_visitor_totals, public.site_visitor_days to authenticated;

drop policy if exists "Allow select visitor totals" on public.site_visitor_totals;
drop policy if exists "Allow select visitor days" on public.site_visitor_days;
drop policy if exists "Administration reads visitor totals" on public.site_visitor_totals;
create policy "Administration reads visitor totals" on public.site_visitor_totals for select to authenticated
  using ((select sangoub_private.is_system_admin()));
drop policy if exists "Administration reads visitor days" on public.site_visitor_days;
create policy "Administration reads visitor days" on public.site_visitor_days for select to authenticated
  using ((select sangoub_private.is_system_admin()));
