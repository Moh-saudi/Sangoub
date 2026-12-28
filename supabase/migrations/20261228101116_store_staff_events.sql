-- Work log of a store's staff: who accepted an order, who marked it ready,
-- who asked for a courier and who handed it to the courier. Written and read
-- by the server only; rows are never edited.
create table if not exists public.store_staff_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid not null,
  action text not null check (action in ('accepted', 'ready', 'courier_requested', 'handed_over')),
  courier_id uuid,
  created_at timestamptz not null default now()
);

-- One accept, one ready and one handover per order and store; a courier may
-- be asked more than once.
create unique index if not exists store_staff_events_once
  on public.store_staff_events (order_id, store_id, action)
  where action <> 'courier_requested';
create index if not exists store_staff_events_store_time
  on public.store_staff_events (store_id, created_at desc);
create index if not exists store_staff_events_actor_time
  on public.store_staff_events (actor_id, created_at desc);

alter table public.store_staff_events enable row level security;
revoke all on public.store_staff_events from anon, authenticated;
grant select, insert on public.store_staff_events to service_role;
