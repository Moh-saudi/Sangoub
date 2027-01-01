-- Broadcast dispatch for many orders at the same moment.
--
-- 1. A courier can hold offers for several orders and accept one. Until now
--    an offer reserved the courier for three minutes, so a second order found
--    nobody.
-- 2. The server owns the search for a courier (nearby_dispatch_searches and
--    sangoub_dispatch_sweep): it reminds, widens, alerts and stops, with no
--    screen open at the store.
-- 3. Couriers over the cash limit are neither asked nor able to accept.
-- 4. A store's courier delivering for another store is recorded in the
--    courier's account with Sangoub, like any independent courier.
-- 5. Answers are dated, to measure how long orders wait.
--
-- Lock order everywhere: courier, then order. The sweep locks the search and
-- skips orders that are locked, so it never waits for an answer in progress.

alter table public.nearby_dispatch_requests add column if not exists responded_at timestamptz;

create table if not exists public.nearby_dispatch_searches (
  order_id uuid primary key references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  actor_id uuid,
  status text not null default 'searching' check (status in ('searching', 'finished', 'exhausted')),
  step integer not null default 0,
  started_at timestamptz not null default now(),
  next_step_at timestamptz not null default now() + interval '60 seconds',
  ended_at timestamptz
);
create index if not exists nearby_dispatch_searches_due_idx
  on public.nearby_dispatch_searches (next_step_at) where status = 'searching';
create index if not exists nearby_dispatch_searches_store_idx
  on public.nearby_dispatch_searches (store_id);
alter table public.nearby_dispatch_searches enable row level security;
revoke all on public.nearby_dispatch_searches from public, anon, authenticated;
grant all on public.nearby_dispatch_searches to service_role;

-- Couriers holding more of Sangoub's cash than the limit set by the admin.
create or replace function public.sangoub_couriers_over_cash_limit()
returns table (courier_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select l.courier_id
  from public.courier_ledger l
  cross join (select sangoub_private.courier_pricing_number('courierCashLimit', 100000) as cash) cap
  where cap.cash > 0
  group by l.courier_id, cap.cash
  having -sum(l.amount) > cap.cash
$$;
revoke all on function public.sangoub_couriers_over_cash_limit() from public, anon, authenticated;
grant execute on function public.sangoub_couriers_over_cash_limit() to service_role;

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
      when m.broadcast_all then true
      else m.raw_distance is not null and m.raw_distance <= p_radius
    end
  order by
    m.has_fresh_gps desc,
    coalesce(m.raw_distance, p_radius::double precision),
    m.id;
$$;

create or replace function public.sangoub_nearby_dispatch(
  p_action text,
  p_actor_id uuid,
  p_store_id uuid default null,
  p_order_id uuid default null,
  p_courier_id uuid default null,
  p_request_id uuid default null,
  p_accept boolean default null,
  p_available boolean default null,
  p_latitude double precision default null,
  p_longitude double precision default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  settings public.nearby_dispatch_settings%rowtype;
  selected_order public.orders%rowtype;
  request public.nearby_dispatch_requests%rowtype;
  courier public.profiles%rowtype;
  target_courier uuid;
  response jsonb;
  requested_ids jsonb := '[]'::jsonb;
  requested_count integer := 0;
  search public.nearby_dispatch_searches%rowtype;
  include_store boolean := false;
  use_broadcast boolean := false;
begin
  select * into settings from public.nearby_dispatch_settings where id;
  include_store := coalesce(settings.include_store_couriers, false);
  use_broadcast := coalesce(settings.broadcast_all, false);

  if p_action = 'courier-availability' and p_available is false then
    perform 1 from public.profiles where id = p_actor_id for update;
    delete from public.nearby_courier_availability where courier_id = p_actor_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'courier-dispatch-inbox' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'storeName', s.name,
      'orderNumber', o.order_number,
      'expiresAt', r.expires_at
    ) order by r.expires_at), '[]'::jsonb)
    into response
    from public.nearby_dispatch_requests r
    join public.stores s on s.id = r.store_id
    join public.orders o on o.id = r.order_id
    where r.courier_id = p_actor_id
      and r.status = 'pending'
      and r.expires_at > now()
      and public.sangoub_nearby_order_ready(o)
      -- A courier on a trip sees the waiting orders again once it is over.
      and not exists (
        select 1 from public.orders busy
        where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled')
      );
    return jsonb_build_object('enabled', coalesce(settings.enabled, false), 'requests', response);
  end if;

  if not coalesce(settings.enabled, false) then
    if p_action = 'nearby-couriers' then
      return jsonb_build_object(
        'enabled', false,
        'radiusMeters', coalesce(settings.radius_meters, 5000),
        'includeStoreCouriers', include_store,
        'broadcastAll', use_broadcast,
        'couriers', '[]'::jsonb
      );
    end if;
    return jsonb_build_object('error', 'DISPATCH_DISABLED');
  end if;

  if p_action = 'nearby-couriers' then
    select * into selected_order from public.orders where id = p_order_id and store_id = p_store_id;
    if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;
    if not exists (
      select 1 from public.stores
      where id = p_store_id and latitude between -90 and 90 and longitude between -180 and 180
    ) then
      return jsonb_build_object('error', 'STORE_LOCATION_MISSING');
    end if;
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.courier_id,
      'name', c.name,
      'distanceMeters', round(c.distance_meters)
    ) order by c.distance_meters, c.courier_id), '[]'::jsonb)
    into response
    from (
      select * from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters)
      limit 50
    ) c;
    select count(*)::integer into requested_count
    from public.nearby_dispatch_requests r
    where r.order_id = p_order_id and r.status = 'pending' and r.expires_at > now()
      and not exists (
        select 1 from public.orders busy
        where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled')
      );
    select * into search from public.nearby_dispatch_searches where order_id = p_order_id;

    return jsonb_build_object(
      'enabled', true,
      'radiusMeters', settings.radius_meters,
      'includeStoreCouriers', include_store,
      'broadcastAll', use_broadcast,
      'assigned', selected_order.courier_id is not null,
      'pending', selected_order.courier_id is null and requested_count > 0,
      'pendingCount', requested_count,
      'search', case when search.order_id is null then null else jsonb_build_object(
        'status', search.status, 'round', search.step / 3 + 1, 'startedAt', search.started_at) end,
      'couriers', response
    );
  end if;

  if p_action = 'broadcast-nearby-order' then
    select * into selected_order from public.orders where id = p_order_id and store_id = p_store_id for update;
    if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;
    if not public.sangoub_nearby_order_ready(selected_order) then
      return jsonb_build_object('error', 'ORDER_NOT_READY');
    end if;
    if not exists (
      select 1 from public.stores
      where id = p_store_id and latitude between -90 and 90 and longitude between -180 and 180
    ) then
      return jsonb_build_object('error', 'STORE_LOCATION_MISSING');
    end if;

    -- The search belongs to the server from here: sangoub_dispatch_sweep()
    -- asks again every minute. Pressing the button twice, or a second screen
    -- open on the same order, does not ring every phone again.
    select * into search from public.nearby_dispatch_searches where order_id = p_order_id;
    if search.order_id is null or search.status <> 'searching' then
      insert into public.nearby_dispatch_searches as s (order_id, store_id, actor_id)
        values (p_order_id, p_store_id, p_actor_id)
      on conflict (order_id) do update
        set store_id = excluded.store_id, actor_id = excluded.actor_id, status = 'searching',
            step = 0, started_at = now(), next_step_at = now() + interval '60 seconds', ended_at = null;
      select coalesce(jsonb_agg(o.courier_id), '[]'::jsonb) into requested_ids
      from public.sangoub_offer_order(p_order_id, p_store_id, settings.radius_meters, true) o;
    end if;
    select count(*)::integer into requested_count
    from public.nearby_dispatch_requests r
    where r.order_id = p_order_id and r.status = 'pending' and r.expires_at > now()
      and not exists (
        select 1 from public.orders busy
        where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled')
      );

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.courier_id,
      'name', c.name,
      'distanceMeters', round(c.distance_meters)
    ) order by c.distance_meters, c.courier_id), '[]'::jsonb)
    into response
    from (
      select * from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters)
      limit 50
    ) c;

    return jsonb_build_object(
      'ok', true,
      'pending', requested_count > 0,
      'count', requested_count,
      'requestedCourierIds', requested_ids,
      'couriers', response
    );
  end if;

  target_courier := case when p_action = 'request-nearby-courier' then p_courier_id else p_actor_id end;
  select * into courier from public.profiles where id = target_courier for no key update;
  if not found
    or courier.role not in ('courier', 'store_courier')
    or courier.courier_status is distinct from 'active'
    or coalesce(courier.off_duty, false)
    or (
      not include_store
      and (
        courier.store_id is not null
        or exists (select 1 from public.user_roles r where r.user_id = courier.id and r.store_id is not null)
      )
    )
  then
    return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
  end if;

  if p_action = 'courier-availability' then
    if exists (select 1 from public.orders where courier_id = target_courier and status not in ('delivered', 'cancelled')) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    delete from public.nearby_courier_availability where expires_at <= now();
    insert into public.nearby_courier_availability (courier_id, latitude, longitude, expires_at)
      values (target_courier, p_latitude, p_longitude, now() + interval '15 minutes')
    on conflict (courier_id) do update
      set latitude = excluded.latitude,
          longitude = excluded.longitude,
          expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'respond-to-dispatch' then
    select * into request from public.nearby_dispatch_requests where id = p_request_id and courier_id = target_courier;
    if not found then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    p_order_id := request.order_id;
    p_store_id := request.store_id;
  end if;

  select * into selected_order from public.orders where id = p_order_id and store_id = p_store_id for update;
  if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;

  if p_action = 'respond-to-dispatch' then
    -- Read again now that the order is locked: another courier may have
    -- taken it while this answer was waiting.
    select * into request from public.nearby_dispatch_requests where id = p_request_id;
    if not found then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    if request.status = 'accepted' and p_accept and selected_order.courier_id = target_courier then
      return jsonb_build_object('ok', true, 'assigned', true);
    end if;
    if p_accept and (request.status = 'taken_by_other' or selected_order.courier_id is not null) then
      return jsonb_build_object('error', 'ORDER_TAKEN');
    end if;
    if request.status <> 'pending' or request.expires_at <= now() then
      return jsonb_build_object('error', 'REQUEST_EXPIRED');
    end if;
    if not p_accept then
      update public.nearby_dispatch_requests set status = 'declined', responded_at = now() where id = p_request_id;
      return jsonb_build_object('ok', true, 'assigned', false);
    end if;
  end if;

  if not public.sangoub_nearby_order_ready(selected_order) then
    return jsonb_build_object('error', 'ORDER_NOT_READY');
  end if;

  if p_action = 'request-nearby-courier' then
    if not exists (select 1 from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) c where c.courier_id = target_courier) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, status, expires_at)
      values (p_order_id, p_store_id, target_courier, 'pending', now() + interval '60 seconds')
    on conflict (order_id, courier_id) do update
      set id = gen_random_uuid(),
          store_id = excluded.store_id,
          status = 'pending',
          responded_at = null,
          expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true, 'pending', true);
  end if;

  if p_action = 'respond-to-dispatch' and p_accept then
    -- One trip at a time: he may have several offers open and accept two.
    if exists (select 1 from public.orders busy
      where busy.courier_id = target_courier and busy.status not in ('delivered', 'cancelled')) then
      return jsonb_build_object('error', 'COURIER_BUSY');
    end if;
    if courier.store_id is distinct from request.store_id
      and exists (select 1 from public.sangoub_couriers_over_cash_limit() b where b.courier_id = target_courier) then
      return jsonb_build_object('error', 'CASH_LIMIT');
    end if;
    update public.orders
      set courier_id = target_courier,
          courier_name = courier.full_name,
          courier_phone = courier.phone,
          updated_at = now()
      where id = p_order_id;
    update public.nearby_dispatch_requests set status = 'accepted', responded_at = now() where id = p_request_id;
    update public.nearby_dispatch_requests
      set status = 'taken_by_other'
      where order_id = p_order_id and id <> p_request_id and status = 'pending';
    delete from public.nearby_courier_availability where courier_id = target_courier;
    return jsonb_build_object('ok', true, 'assigned', true);
  end if;

  return jsonb_build_object('error', 'ORDER_NOT_READY');
end;
$$;

create or replace function public.sangoub_store_dispatch(
  p_action text,
  p_actor_id uuid,
  p_store_id uuid default null,
  p_order_id uuid default null,
  p_courier_id uuid default null,
  p_request_id uuid default null,
  p_accept boolean default null
)
returns jsonb
language plpgsql
set search_path to ''
as $function$
declare
  settings public.nearby_dispatch_settings%rowtype;
  store public.stores%rowtype;
  selected_order public.orders%rowtype;
  request public.nearby_dispatch_requests%rowtype;
  courier public.profiles%rowtype;
  couriers jsonb;
  pending jsonb;
  is_own boolean;
  asked integer := 0;
  include_store boolean := false;
begin
  select * into settings from public.nearby_dispatch_settings where id;
  include_store := coalesce(settings.include_store_couriers, false);

  -- A store courier's waiting requests (includes other stores when toggle is on).
  if p_action = 'own-inbox' then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'storeName', s.name,
      'orderNumber', o.order_number, 'expiresAt', r.expires_at) order by r.expires_at), '[]'::jsonb)
      into couriers
    from public.nearby_dispatch_requests r
    join public.stores s on s.id = r.store_id
    join public.orders o on o.id = r.order_id
    join public.profiles p on p.id = r.courier_id
    where r.courier_id = p_actor_id
      and (p.store_id = r.store_id or include_store)
      and r.status = 'pending' and r.expires_at > now()
      and public.sangoub_nearby_order_ready(o)
      and not exists (
        select 1 from public.orders busy
        where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled')
      );
    return jsonb_build_object('enabled', true, 'requests', couriers);
  end if;

  -- A store courier accepting or declining a request.
  if p_action = 'own-respond' then
    select * into request from public.nearby_dispatch_requests where id = p_request_id and courier_id = p_actor_id;
    if not found then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    select * into courier from public.profiles where id = p_actor_id for no key update;
    if courier.courier_status is distinct from 'active'
      or (not include_store and courier.store_id is distinct from request.store_id) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    select * into selected_order from public.orders where id = request.order_id for update;
    select * into request from public.nearby_dispatch_requests where id = p_request_id;
    if not found then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    if request.status = 'accepted' and p_accept and selected_order.courier_id = p_actor_id then
      return jsonb_build_object('ok', true, 'assigned', true);
    end if;
    if p_accept and (request.status = 'taken_by_other' or selected_order.courier_id is not null) then
      return jsonb_build_object('error', 'ORDER_TAKEN');
    end if;
    if request.status <> 'pending' or request.expires_at <= now() then
      return jsonb_build_object('error', 'REQUEST_EXPIRED');
    end if;
    if not p_accept then
      update public.nearby_dispatch_requests set status = 'declined', responded_at = now() where id = p_request_id;
      return jsonb_build_object('ok', true, 'assigned', false);
    end if;
    if not public.sangoub_nearby_order_ready(selected_order) then
      return jsonb_build_object('error', 'ORDER_NOT_READY');
    end if;
    -- One trip at a time: he may have several offers open and accept two.
    if exists (select 1 from public.orders busy
      where busy.courier_id = p_actor_id and busy.status not in ('delivered', 'cancelled')) then
      return jsonb_build_object('error', 'COURIER_BUSY');
    end if;
    if courier.store_id is distinct from request.store_id
      and exists (select 1 from public.sangoub_couriers_over_cash_limit() b where b.courier_id = p_actor_id) then
      return jsonb_build_object('error', 'CASH_LIMIT');
    end if;
    update public.orders set courier_id = p_actor_id, courier_name = courier.full_name,
      courier_phone = courier.phone, updated_at = now() where id = request.order_id;
    update public.nearby_dispatch_requests set status = 'accepted', responded_at = now() where id = p_request_id;
    update public.nearby_dispatch_requests
      set status = 'taken_by_other'
      where order_id = request.order_id and id <> p_request_id and status = 'pending';
    return jsonb_build_object('ok', true, 'assigned', true);
  end if;

  select * into store from public.stores where id = p_store_id;
  if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;
  select * into selected_order from public.orders
    where id = p_order_id and (store_id = p_store_id or p_store_id = any(coalesce(store_ids, '{}'::uuid[])));
  if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;

  if p_action = 'state' then
    select r.* into request from public.nearby_dispatch_requests r
      where r.order_id = p_order_id and r.status = 'pending' and r.expires_at > now()
      order by r.expires_at desc limit 1;
    if found and selected_order.courier_id is null then
      select jsonb_build_object('courierId', p.id, 'name', p.full_name, 'expiresAt', request.expires_at,
        'own', p.store_id = p_store_id) into pending
      from public.profiles p where p.id = request.courier_id;
      -- Several couriers asked at once: the cashier's screen names them all
      -- instead of one, and the first to accept takes the order.
      select count(*)::integer into asked from public.nearby_dispatch_requests r
      where r.order_id = p_order_id and r.status = 'pending' and r.expires_at > now()
        and not exists (
        select 1 from public.orders busy
        where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled')
      );
      if asked > 1 then
        pending := pending || jsonb_build_object('name', 'أقرب ' || asked || ' مناديب', 'own', false, 'count', asked);
      end if;
    end if;
    select coalesce(jsonb_agg(c.entry order by c.own desc, c.distance nulls last, c.id), '[]'::jsonb) into couriers
    from (
      select p.id, true as own, d.distance,
        jsonb_build_object('id', p.id, 'name', p.full_name, 'own', true,
          'distanceMeters', round(d.distance), 'latitude', l.latitude, 'longitude', l.longitude) as entry
      from public.profiles p
      left join public.courier_locations l on l.courier_id = p.id and l.updated_at > now() - interval '15 minutes'
      left join lateral (select case when l.latitude is null or store.latitude is null then null else
        6371000 * acos(least(1.0, greatest(-1.0,
          sin(radians(store.latitude)) * sin(radians(l.latitude)) +
          cos(radians(store.latitude)) * cos(radians(l.latitude)) * cos(radians(store.longitude - l.longitude))))) end as distance) d on true
      where p.role in ('courier', 'store_courier') and p.courier_status = 'active' and p.store_id = p_store_id
        and not coalesce(p.off_duty, false)
        and not exists (select 1 from public.orders o where o.courier_id = p.id and o.status not in ('delivered', 'cancelled'))
      union all
      select n.courier_id, false, n.distance_meters,
        jsonb_build_object('id', n.courier_id, 'name', n.name, 'own', false,
          'distanceMeters', round(n.distance_meters), 'latitude', coalesce(a.latitude, pr.latitude), 'longitude', coalesce(a.longitude, pr.longitude))
      from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) n
      left join public.nearby_courier_availability a on a.courier_id = n.courier_id
      left join public.courier_presence pr on pr.courier_id = n.courier_id
      where settings.enabled
      limit 30
    ) c;
    return jsonb_build_object(
      'ready', public.sangoub_nearby_order_ready(selected_order),
      'nearbyEnabled', settings.enabled,
      'radiusMeters', settings.radius_meters,
      'includeStoreCouriers', include_store,
      'broadcastAll', coalesce(settings.broadcast_all, false),
      'store', jsonb_build_object('latitude', store.latitude, 'longitude', store.longitude),
      'assigned', case when selected_order.courier_id is null then null else coalesce(
        (select jsonb_build_object('courierId', p.id, 'name', selected_order.courier_name,
            'phone', selected_order.courier_phone, 'vehicle', p.vehicle_type,
            'orderStatus', selected_order.status,
            'latitude', loc.latitude, 'longitude', loc.longitude, 'locationAt', loc.at,
            'distanceMeters', case when loc.latitude is null or store.latitude is null then null else
              round(6371000 * acos(least(1.0, greatest(-1.0,
                sin(radians(store.latitude)) * sin(radians(loc.latitude)) +
                cos(radians(store.latitude)) * cos(radians(loc.latitude)) *
                cos(radians(store.longitude - loc.longitude)))))) end)
          from public.profiles p
          left join lateral (
            select x.latitude, x.longitude, x.at from (
              select l.latitude, l.longitude, l.updated_at as at, 1 as rank
                from public.courier_locations l
                where l.courier_id = p.id and l.updated_at > now() - interval '15 minutes'
              union all
              select a.latitude, a.longitude, null::timestamptz, 2
                from public.nearby_courier_availability a
                where a.courier_id = p.id and a.expires_at > now()
            ) x order by x.rank, x.at desc nulls last limit 1
          ) loc on true
          where p.id = selected_order.courier_id),
        jsonb_build_object('name', selected_order.courier_name, 'phone', selected_order.courier_phone)) end,
      'pending', pending,
      'couriers', couriers);
  end if;

  if p_action = 'request' then
    select * into courier from public.profiles where id = p_courier_id for no key update;
    if not found or courier.role not in ('courier', 'store_courier') or courier.courier_status is distinct from 'active' then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    is_own := courier.store_id = p_store_id;
    if not is_own then
      return public.sangoub_nearby_dispatch('request-nearby-courier', p_actor_id, p_store_id, p_order_id, p_courier_id);
    end if;
    perform 1 from public.orders where id = p_order_id for update;
    if not public.sangoub_nearby_order_ready(selected_order) then
      return jsonb_build_object('error', 'ORDER_NOT_READY');
    end if;
    if coalesce(courier.off_duty, false)
      or exists (select 1 from public.orders o where o.courier_id = courier.id and o.status not in ('delivered', 'cancelled')) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, status, expires_at)
      values (p_order_id, p_store_id, courier.id, 'pending', now() + interval '60 seconds')
    on conflict (order_id, courier_id) do update
      set id = gen_random_uuid(),
          store_id = excluded.store_id,
          status = 'pending',
          responded_at = null,
          expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true, 'pending', true);
  end if;

  return jsonb_build_object('error', 'ORDER_NOT_READY');
end;
$function$;

-- Offers a ready order to every courier who can take it and has no offer for
-- it still open. Returns the couriers to notify. The caller holds the order.
create or replace function public.sangoub_offer_order(
  p_order_id uuid, p_store_id uuid, p_radius integer, p_include_declined boolean
)
returns table (courier_id uuid)
language sql
set search_path = ''
as $$
  insert into public.nearby_dispatch_requests as q (order_id, store_id, courier_id, status, expires_at)
  select p_order_id, p_store_id, c.courier_id, 'pending', now() + interval '180 seconds'
  from (
    select n.courier_id from public.sangoub_available_nearby_couriers(p_store_id, p_radius) n limit 50
  ) c
  where not exists (
    select 1 from public.nearby_dispatch_requests r
    where r.order_id = p_order_id and r.courier_id = c.courier_id
      and ((r.status = 'pending' and r.expires_at > now())
        or (r.status = 'declined' and not p_include_declined))
  )
  on conflict (order_id, courier_id) do update
    set id = gen_random_uuid(), store_id = excluded.store_id, status = 'pending',
        responded_at = null, push_status = null, expires_at = excluded.expires_at
  returning q.courier_id
$$;
revoke all on function public.sangoub_offer_order(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.sangoub_offer_order(uuid, uuid, integer, boolean) to service_role;

-- Moves every search whose minute is over one step forward, and says whom to
-- notify. One step a minute, three steps a round, three rounds:
--   each step  offer to couriers who became available since
--   1, 4, 7    remind those who have not answered
--   2          tell the store and the administration
--   3, 6       the offers have lapsed: a new round for everyone but those
--              who declined
--   9          stop, and tell the store and the administration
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
    if new_step >= 9 then
      update public.nearby_dispatch_searches set status = 'exhausted', step = new_step, ended_at = now() where order_id = search.order_id;
      alerts := alerts || jsonb_build_object('orderId', search.order_id, 'storeId', search.store_id, 'final', true);
      continue;
    end if;
    update public.nearby_dispatch_searches
      set step = new_step, next_step_at = now() + interval '60 seconds' where order_id = search.order_id;

    select coalesce(array_agg(o.courier_id), '{}') into asked
    from public.sangoub_offer_order(search.order_id, search.store_id, settings.radius_meters, false) o;
    reminded := '{}';
    if new_step % 3 = 1 then
      select coalesce(array_agg(r.courier_id), '{}') into reminded
      from public.nearby_dispatch_requests r
      where r.order_id = search.order_id and r.status = 'pending' and r.expires_at > now()
        and r.courier_id <> all (asked)
        and not exists (select 1 from public.orders busy
          where busy.courier_id = r.courier_id and busy.status not in ('delivered', 'cancelled'));
    end if;
    select pushes || coalesce(jsonb_agg(jsonb_build_object('orderId', search.order_id, 'courierId', c)), '[]'::jsonb)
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
revoke all on function public.sangoub_dispatch_sweep(integer) from public, anon, authenticated;
grant execute on function public.sangoub_dispatch_sweep(integer) to service_role;

revoke all on function public.sangoub_available_nearby_couriers(uuid, integer) from public, anon, authenticated;
grant execute on function public.sangoub_available_nearby_couriers(uuid, integer) to service_role;
revoke all on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) from public, anon, authenticated;
grant execute on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) to service_role;
revoke all on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) to service_role;

-- A store's own courier settles with that store for its orders. For another
-- store's order he works for Sangoub: the trip and its commission are
-- recorded like an independent courier's.
create or replace function sangoub_private.record_courier_trip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rate numeric := coalesce(sangoub_private.courier_pricing_number('courierCommissionPercent', 50), 0);
  fee numeric := round(greatest(coalesce(new.delivery_fee, 0), 0), 2);
  tip numeric := round(greatest(coalesce(new.tip, 0), 0), 2);
  commission numeric;
  cash numeric;
begin
  if new.status <> 'delivered' or old.status = 'delivered' or new.courier_id is null then
    return new;
  end if;
  if exists (
    select 1 from public.profiles p
    where p.id = new.courier_id and p.store_id is not null
      and (new.store_id is null or p.store_id = new.store_id or p.store_id = any (coalesce(new.store_ids, '{}'::uuid[])))
  ) then
    return new;
  end if;
  commission := round(fee * rate / 100, 2);
  cash := case when new.payment_method = 'cash' then round(greatest(coalesce(new.total_amount, 0), 0), 2) else 0 end;
  insert into public.courier_ledger
    (courier_id, kind, order_id, delivery_fee, commission, commission_rate, tip, cash_collected, amount)
  values
    (new.courier_id, 'trip', new.id, fee, commission, rate, tip, cash, fee - commission + tip - cash)
  on conflict (order_id) where kind = 'trip' do nothing;
  return new;
end;
$$;
revoke all on function sangoub_private.record_courier_trip() from public, anon, authenticated;
