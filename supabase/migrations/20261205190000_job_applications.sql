-- Ensure job_applications table exists for /careers -> /admin/jobs workflow
create table if not exists public.job_applications (
  id text primary key,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'contacted', 'approved', 'rejected')),
  phone_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_job_applications_created_at on public.job_applications (created_at desc);
create index if not exists idx_job_applications_status on public.job_applications (status);

alter table public.job_applications enable row level security;

grant usage on schema public to anon, authenticated;
grant insert on public.job_applications to anon, authenticated;
grant select, update on public.job_applications to authenticated;

drop policy if exists "job_applications_public_insert" on public.job_applications;
create policy "job_applications_public_insert"
  on public.job_applications
  for insert
  to anon, authenticated
  with check (status = 'pending');

drop policy if exists "job_applications_admin_select" on public.job_applications;
create policy "job_applications_admin_select"
  on public.job_applications
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

drop policy if exists "job_applications_admin_update" on public.job_applications;
create policy "job_applications_admin_update"
  on public.job_applications
  for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );
