-- Live courier presence for the admin fleet map: receiving status, last
-- location, speed, when the courier last moved and when the app last reported.
-- Written and read only by the server (service role).
create table public.courier_presence (
  courier_id uuid primary key references public.profiles(id) on delete cascade,
  receiving boolean,
  receiving_changed_at timestamptz,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  accuracy real,
  speed real,
  heading real,
  location_at timestamptz,
  anchor_latitude double precision check (anchor_latitude between -90 and 90),
  anchor_longitude double precision check (anchor_longitude between -180 and 180),
  last_moved_at timestamptz,
  last_seen_at timestamptz not null default now(),
  app_version text
);

alter table public.courier_presence enable row level security;
revoke all on public.courier_presence from public, anon, authenticated;
grant select, insert, update, delete on public.courier_presence to service_role;
