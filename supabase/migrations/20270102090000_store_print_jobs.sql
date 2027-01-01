-- Tickets a store prints: a reprint asked for from the cashier's phone waits
-- here until the store computer running Sangoub Printer takes it, and every
-- result is kept so the phone can say "printed" or what went wrong. Written
-- by the server only.
create table if not exists public.store_print_jobs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  ticket text not null check (ticket in ('kitchen', 'customer')),
  requested_by uuid,
  claimed_at timestamptz,
  printed_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);

create index if not exists store_print_jobs_order
  on public.store_print_jobs (order_id, created_at desc);
create index if not exists store_print_jobs_waiting
  on public.store_print_jobs (store_id, created_at)
  where claimed_at is null;

alter table public.store_print_jobs enable row level security;
revoke all on public.store_print_jobs from anon, authenticated;
grant select, insert, update on public.store_print_jobs to service_role;

-- The store computer hears about a new request at once.
grant select on public.store_print_jobs to authenticated;
drop policy if exists "Store staff read their print jobs" on public.store_print_jobs;
create policy "Store staff read their print jobs" on public.store_print_jobs
  for select to authenticated
  using (sangoub_private.can_read_store_order(store_id, array[store_id]));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'store_print_jobs'
  ) then
    alter publication supabase_realtime add table public.store_print_jobs;
  end if;
end $$;
