-- Dispatch notifications: when they are sent, to whom, and what a courier
-- missed while away.
--
-- 1. Everyone is still asked at once. Who has not answered is reminded after
--    30 seconds (only phones that ring once; the server skips the others),
--    a minute and a half and four minutes, and the store knows after one
--    minute instead of two. The search still ends after nine minutes.
-- 2. A courier who starts receiving is offered the waiting orders at once
--    (sangoub_courier_here), not at the next step.
-- 3. A courier whose position today is outside the search distance is not
--    asked. Without a position from the last 12 hours he still is.
-- 4. courier_attendance keeps when a courier last worked, and from it
--    sangoub_courier_missed counts the orders of his area that others
--    delivered meanwhile, with his share of the delivery fee.

create table if not exists public.courier_attendance (
  courier_id uuid primary key references public.profiles(id) on delete cascade,
  working_at timestamptz not null,
  -- The last time he was away, until he has seen what he missed.
  gap_from timestamptz,
  gap_to timestamptz,
  seen_at timestamptz,
  pushed_at timestamptz
);
alter table public.courier_attendance enable row level security;
revoke all on public.courier_attendance from public, anon, authenticated;
grant all on public.courier_attendance to service_role;

insert into public.courier_attendance (courier_id, working_at)
select courier_id, case when receiving is false then coalesce(receiving_changed_at, last_seen_at) else last_seen_at end
from public.courier_presence where receiving is not null
on conflict (courier_id) do nothing;

create or replace function public.sangoub_available_nearby_couriers(p_store_id uuid, p_radius integer)
returns table (courier_id uuid, name text, distance_meters double precision)
language sql stable set search_path = '' as $$
  with cfg as (
    select
      coalesce(include_store_couriers, false) as include_store_couriers,
      coalesce(broadcast_all, false) as broadcast_all
    from public.nearby_dispatch_settings
    where id
    limit 1
  ),
  candidates as (
    select
      p.id,
      p.full_name,
      coalesce(a.latitude, pr.latitude, l.latitude, hs.latitude) as lat,
      coalesce(a.longitude, pr.longitude, l.longitude, hs.longitude) as lng,
      s.latitude as store_lat,
      s.longitude as store_lng,
      (
        a.courier_id is not null
        or (
          pr.location_at is not null
          and pr.location_at > now() - interval '15 minutes'
          and pr.latitude between -90 and 90
          and pr.longitude between -180 and 180
        )
        or (
          l.courier_id is not null
          and l.latitude between -90 and 90
          and l.longitude between -180 and 180
        )
      ) as has_fresh_gps,
      -- Far away when the app was last open, today: he is not coming back for
      -- this order. An older position says nothing about where he is now.
      (
        pr.location_at > now() - interval '12 hours'
        and pr.latitude between -90 and 90
        and pr.longitude between -180 and 180
      ) as placed_today,
      (a.courier_id is not null) as has_live_avail,
      (coalesce(pr.receiving, false) and pr.last_seen_at > now() - interval '6 minutes') as is_receiving_now,
      (pr.last_seen_at > now() - interval '15 minutes') as seen_recently,
      (
        p.store_id is not null
        or exists (
          select 1 from public.user_roles r
          where r.user_id = p.id and r.store_id is not null
        )
      ) as is_store_courier,
      cfg.broadcast_all
    from public.profiles p
    cross join cfg
    join public.stores s on s.id = p_store_id
    left join public.nearby_courier_availability a
      on a.courier_id = p.id and a.expires_at > now()
    left join public.courier_presence pr
      on pr.courier_id = p.id
    left join public.courier_locations l
      on l.courier_id = p.id and l.updated_at > now() - interval '15 minutes'
    left join public.stores hs
      on hs.id = p.store_id
    where
      s.latitude between -90 and 90
      and s.longitude between -180 and 180
      and p.role in ('courier', 'store_courier')
      and p.courier_status = 'active'
      and coalesce(p.off_duty, false) = false
      and not exists (
        select 1 from public.orders o
        where o.courier_id = p.id
          and o.status not in ('delivered', 'cancelled')
      )
      and (
        p.store_id = p_store_id
        or p.id not in (select b.courier_id from public.sangoub_couriers_over_cash_limit() b)
      )
      and (
        cfg.include_store_couriers
        or (
          p.store_id is null
          and not exists (
            select 1 from public.user_roles r
            where r.user_id = p.id and r.store_id is not null
          )
        )
      )
  ),
  eligible as (
    select *
    from candidates c
    where
      c.broadcast_all
      or (
        not c.is_store_courier
        and (c.has_live_avail or c.is_receiving_now)
      )
      or (
        c.is_store_courier
        and (c.has_live_avail or c.seen_recently)
      )
  ),
  measured as (
    select
      e.id,
      e.full_name,
      e.has_fresh_gps,
      coalesce(e.placed_today, false) as placed_today,
      e.broadcast_all,
      case
        when e.lat between -90 and 90 and e.lng between -180 and 180 then
          6371000 * acos(least(1.0, greatest(-1.0,
            sin(radians(e.store_lat)) * sin(radians(e.lat)) +
            cos(radians(e.store_lat)) * cos(radians(e.lat)) * cos(radians(e.store_lng - e.lng))
          )))
        else null
      end as raw_distance
    from eligible e
  )
  select
    m.id,
    m.full_name,
    coalesce(m.raw_distance, p_radius::double precision) as distance
  from measured m
  where
    case
      when m.has_fresh_gps then m.raw_distance <= p_radius
      when m.broadcast_all then not (m.placed_today and m.raw_distance > p_radius)
      else m.raw_distance is not null and m.raw_distance <= p_radius
    end
  order by
    m.has_fresh_gps desc,
    coalesce(m.raw_distance, p_radius::double precision),
    m.id;
$$;

-- One step per entry of at_second:
--   every step  offer to couriers who can take the order since
--   1, 3, 6     remind those who have not answered
--   2           tell the store and the administration
--   last        stop, and tell the store and the administration
-- Safe to run twice at once: a search is claimed by one run only.
create or replace function public.sangoub_dispatch_sweep(p_limit integer default 50)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  settings public.nearby_dispatch_settings%rowtype;
  search public.nearby_dispatch_searches%rowtype;
  selected_order public.orders%rowtype;
  asked uuid[];
  reminded uuid[];
  new_step integer;
  -- Seconds after the order was offered at which each step is taken.
  at_second constant integer[] := array[30, 60, 90, 150, 210, 240, 300, 360, 420, 480, 540];
  pushes jsonb := '[]'::jsonb;
  alerts jsonb := '[]'::jsonb;
  next_at timestamptz;
begin
  select * into settings from public.nearby_dispatch_settings where id;
  for search in
    select * from public.nearby_dispatch_searches
    where status = 'searching' and next_step_at <= now()
    order by next_step_at limit greatest(1, least(p_limit, 200))
    for update skip locked
  loop
    select * into selected_order from public.orders where id = search.order_id for update skip locked;
    if not found then continue; end if;
    if selected_order.courier_id is not null or selected_order.status <> 'ready'
      or not coalesce(settings.enabled and settings.broadcast_all, false) then
      update public.nearby_dispatch_searches set status = 'finished', ended_at = now() where order_id = search.order_id;
      continue;
    end if;
    if not public.sangoub_nearby_order_ready(selected_order) then
      -- On hold, e.g. a question about a product: wait without using a step.
      update public.nearby_dispatch_searches set next_step_at = now() + interval '60 seconds' where order_id = search.order_id;
      continue;
    end if;

    new_step := search.step + 1;
    if new_step >= array_length(at_second, 1) then
      update public.nearby_dispatch_searches set status = 'exhausted', step = new_step, ended_at = now() where order_id = search.order_id;
      alerts := alerts || jsonb_build_object('orderId', search.order_id, 'storeId', search.store_id, 'final', true);
      continue;
    end if;
    update public.nearby_dispatch_searches
      set step = new_step, next_step_at = now() + make_interval(secs => at_second[new_step + 1] - at_second[new_step])
      where order_id = search.order_id;

    -- An offer stays open as long as the search: who opens the app late still
    -- finds it, and it does not ring as a new one.
    update public.nearby_dispatch_requests set expires_at = now() + interval '180 seconds'
      where order_id = search.order_id and status = 'pending' and expires_at > now();
    select coalesce(array_agg(o.courier_id), '{}') into asked
    from public.sangoub_offer_order(search.order_id, search.store_id, settings.radius_meters, false) o;
    reminded := '{}';
    if new_step in (1, 3, 6) then
      select coalesce(array_agg(r.courier_id), '{}') into reminded
      from public.nearby_dispatch_requests r
      where r.order_id = search.order_id and r.status = 'pending' and r.expires_at > now()
        and r.courier_id <> all (asked)
        and not exists (select 1 from public.orders busy
          where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled'));
    end if;
    select pushes || coalesce(jsonb_agg(jsonb_build_object('orderId', search.order_id, 'courierId', c, 'kind',
        case when c = any (asked) then 'new' when new_step = 1 then 'soft' else 'again' end)), '[]'::jsonb)
      into pushes from unnest(asked || reminded) c;
    if new_step = 2 then
      alerts := alerts || jsonb_build_object('orderId', search.order_id, 'storeId', search.store_id, 'final', false);
    end if;
  end loop;

  select min(next_step_at) into next_at from public.nearby_dispatch_searches where status = 'searching';
  return jsonb_build_object('pushes', pushes, 'alerts', alerts,
    'nextInMs', case when next_at is null then null else greatest(0, round(extract(epoch from next_at - now()) * 1000)) end);
end;
$$;

-- The first step comes after 30 seconds. The function is long and only these
-- two places change; a different text stops the migration.
alter table public.nearby_dispatch_searches alter column next_step_at set default now() + interval '30 seconds';
do $do$
declare
  definition text := pg_get_functiondef(
    'public.sangoub_nearby_dispatch(text,uuid,uuid,uuid,uuid,uuid,boolean,boolean,double precision,double precision)'::regprocedure);
  changed text;
begin
  changed := replace(definition,
    $a$step = 0, started_at = now(), next_step_at = now() + interval '60 seconds'$a$,
    $b$step = 0, started_at = now(), next_step_at = now() + interval '30 seconds'$b$);
  if changed = definition then raise exception 'sangoub_nearby_dispatch: first step not found'; end if;
  definition := changed;
  changed := replace(definition, $a$'round', search.step / 3 + 1$a$,
    $b$'round', case when search.step >= 6 then 4 when search.step >= 3 then 3 when search.step >= 1 then 2 else 1 end$b$);
  if changed = definition then raise exception 'sangoub_nearby_dispatch: round not found'; end if;
  execute changed;
end;
$do$;

-- Called with every sign of a courier at work. Keeps when he last worked, and
-- offers him the waiting orders of his area he has no open offer for. Returns
-- the orders his phone should be told about.
-- An order whose search ended without a courier is offered too, for three
-- hours: nobody else is looking for one.
create or replace function public.sangoub_courier_here(p_courier_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  settings public.nearby_dispatch_settings%rowtype;
  here public.courier_presence%rowtype;
  waiting record;
  busy boolean;
  fresh boolean;
  offered jsonb := '[]'::jsonb;
begin
  perform 1 from public.profiles p
    where p.id = p_courier_id and p.role in ('courier', 'store_courier')
      and p.courier_status = 'active' and not coalesce(p.off_duty, false);
  if not found then return offered; end if;
  select * into here from public.courier_presence where courier_id = p_courier_id;
  busy := exists (select 1 from public.orders o
    where o.courier_id = p_courier_id and o.status not in ('delivered', 'cancelled'));
  if not busy and not coalesce(here.receiving, false) then return offered; end if;

  insert into public.courier_attendance as a (courier_id, working_at) values (p_courier_id, now())
  on conflict (courier_id) do update set
    gap_from = case when a.working_at < now() - interval '30 minutes' then a.working_at else a.gap_from end,
    gap_to = case when a.working_at < now() - interval '30 minutes' then now() else a.gap_to end,
    working_at = now();

  select * into settings from public.nearby_dispatch_settings where id;
  if busy or not coalesce(settings.enabled and settings.broadcast_all, false) then return offered; end if;
  fresh := coalesce(here.location_at > now() - interval '15 minutes', false);

  for waiting in
    select w.order_id, w.store_id, r.status as asked
    from public.nearby_dispatch_searches w
    join public.orders o on o.id = w.order_id
    join public.stores s on s.id = w.store_id
    left join public.nearby_dispatch_requests r on r.order_id = w.order_id and r.courier_id = p_courier_id
    where w.status in ('searching', 'exhausted') and w.started_at > now() - interval '3 hours'
      and public.sangoub_nearby_order_ready(o)
      and (r.order_id is null or (r.status <> 'declined' and not (r.status = 'pending' and r.expires_at > now())))
      -- Cheap first check: this runs for every courier, twice a minute.
      and (not fresh or 6371000 * acos(least(1.0, greatest(-1.0,
        sin(radians(s.latitude)) * sin(radians(here.latitude)) +
        cos(radians(s.latitude)) * cos(radians(here.latitude)) * cos(radians(s.longitude - here.longitude))
      ))) <= settings.radius_meters)
    order by w.started_at limit 50
  loop
    continue when not exists (
      select 1 from public.sangoub_available_nearby_couriers(waiting.store_id, settings.radius_meters) c
      where c.courier_id = p_courier_id);
    -- Locked by an answer or a step in progress: the next sign of him tries again.
    perform 1 from public.orders o
      where o.id = waiting.order_id and public.sangoub_nearby_order_ready(o) for update skip locked;
    continue when not found;
    -- An offer that lapsed comes back as the same one, so it does not ring
    -- again every three minutes.
    insert into public.nearby_dispatch_requests as q (order_id, store_id, courier_id, status, expires_at)
      values (waiting.order_id, waiting.store_id, p_courier_id, 'pending', now() + interval '180 seconds')
    on conflict (order_id, courier_id) do update
      set id = case when q.status = 'pending' then q.id else gen_random_uuid() end,
          store_id = excluded.store_id, status = 'pending', responded_at = null, expires_at = excluded.expires_at;
    if waiting.asked is distinct from 'pending' then offered := offered || to_jsonb(waiting.order_id); end if;
  end loop;
  return offered;
end;
$$;
revoke all on function public.sangoub_courier_here(uuid) from public, anon, authenticated;
grant execute on function public.sangoub_courier_here(uuid) to service_role;

-- Orders offered to all couriers of his area while he was away, that another
-- courier delivered, and his share of their delivery fees. Tips are left out:
-- they belong to the courier who got them. p_after narrows it further.
create or replace function public.sangoub_courier_missed(p_courier_id uuid, p_after timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with away as (
    select
      greatest(case when w.back then a.gap_from else a.working_at end, a.seen_at, p_after, now() - interval '7 days') as since,
      case when w.back then a.gap_to else now() end as until
    from public.courier_attendance a
    -- At work again after being away, and has not seen yet what he missed.
    cross join lateral (select a.gap_from is not null and a.working_at > now() - interval '30 minutes' as back) w
    where a.courier_id = p_courier_id
  ),
  trips as (
    select greatest(coalesce(o.delivery_fee, 0), 0)::numeric as fee
    from away
    join public.profiles p on p.id = p_courier_id
    join public.nearby_dispatch_settings cfg on cfg.id
    join public.courier_presence pr on pr.courier_id = p.id
    join public.nearby_dispatch_searches w on w.started_at > away.since and w.started_at <= away.until
    join public.orders o on o.id = w.order_id
    join public.stores s on s.id = w.store_id
    where away.until - away.since >= interval '30 minutes'
      and o.status = 'delivered' and o.courier_id is not null and o.courier_id <> p_courier_id
      and (cfg.include_store_couriers or p.store_id is null)
      -- A store's own orders are paid by the store.
      and (p.store_id is null or (o.store_id is distinct from p.store_id
        and p.store_id <> all (coalesce(o.store_ids, '{}'::uuid[]))))
      and not exists (select 1 from public.nearby_dispatch_requests r
        where r.order_id = o.id and r.courier_id = p_courier_id and r.status in ('declined', 'accepted'))
      and 6371000 * acos(least(1.0, greatest(-1.0,
        sin(radians(s.latitude)) * sin(radians(pr.latitude)) +
        cos(radians(s.latitude)) * cos(radians(pr.latitude)) * cos(radians(s.longitude - pr.longitude))
      ))) <= cfg.radius_meters
  )
  select jsonb_build_object(
    'count', count(*),
    'net', coalesce(round(sum(t.fee - round(t.fee * coalesce(
      (select c.percent from public.courier_commissions c where c.courier_id = p_courier_id),
      sangoub_private.courier_pricing_number('courierCommissionPercent', 50), 0) / 100, 2)), 2), 0),
    'since', (select since from away),
    'until', (select until from away))
  from trips t;
$$;
revoke all on function public.sangoub_courier_missed(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.sangoub_courier_missed(uuid, timestamptz) to service_role;

-- He saw it: the count starts again from here.
create or replace function public.sangoub_courier_missed_seen(p_courier_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.courier_attendance set seen_at = now(), gap_from = null, gap_to = null where courier_id = p_courier_id;
$$;
revoke all on function public.sangoub_courier_missed_seen(uuid) from public, anon, authenticated;
grant execute on function public.sangoub_courier_missed_seen(uuid) to service_role;

-- Couriers to tell today about what they missed: away for up to two weeks, not
-- told yet today, and only when something new was missed since the last time.
-- Each one returned is marked as told.
create or replace function public.sangoub_missed_to_tell()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  person record;
  missed jsonb;
  result jsonb := '[]'::jsonb;
begin
  for person in
    select a.courier_id, a.pushed_at
    from public.courier_attendance a
    join public.profiles p on p.id = a.courier_id
    where p.role in ('courier', 'store_courier') and p.courier_status = 'active'
      and a.working_at between now() - interval '14 days' and now() - interval '30 minutes'
      and (a.pushed_at is null
        or (a.pushed_at at time zone 'Africa/Cairo')::date < (now() at time zone 'Africa/Cairo')::date)
    order by a.courier_id limit 200
    for update of a skip locked
  loop
    missed := public.sangoub_courier_missed(person.courier_id, person.pushed_at);
    continue when (missed->>'count')::integer = 0;
    update public.courier_attendance set pushed_at = now() where courier_id = person.courier_id;
    result := result || jsonb_build_object('courierId', person.courier_id, 'count', missed->'count', 'net', missed->'net');
  end loop;
  return result;
end;
$$;
revoke all on function public.sangoub_missed_to_tell() from public, anon, authenticated;
grant execute on function public.sangoub_missed_to_tell() to service_role;
