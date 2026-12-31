-- Broadcast nearby dispatch to all eligible couriers within 5 km (first-come, first-served)
-- and admin toggle to include dedicated store couriers in platform-wide orders & notifications.

alter table public.nearby_dispatch_settings
  drop constraint if exists nearby_dispatch_settings_radius_meters_check;

alter table public.nearby_dispatch_settings
  add constraint nearby_dispatch_settings_radius_meters_check
  check (radius_meters between 200 and 5000);

alter table public.nearby_dispatch_settings
  alter column radius_meters set default 5000;

alter table public.nearby_dispatch_settings
  add column if not exists include_store_couriers boolean not null default true;

alter table public.nearby_dispatch_settings
  add column if not exists broadcast_all boolean not null default true;

update public.nearby_dispatch_settings
set
  radius_meters = greatest(radius_meters, 5000),
  include_store_couriers = true,
  broadcast_all = true
where id;

-- Allow simultaneous pending invitations for multiple couriers on the same order.
alter table public.nearby_dispatch_requests
  drop constraint if exists nearby_dispatch_requests_pkey;

alter table public.nearby_dispatch_requests
  add constraint nearby_dispatch_requests_pkey primary key (id);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'nearby_dispatch_requests_order_courier_key'
  ) then
    alter table public.nearby_dispatch_requests
      add constraint nearby_dispatch_requests_order_courier_key unique (order_id, courier_id);
  end if;
end $$;

create index if not exists nearby_dispatch_pending_order_idx
  on public.nearby_dispatch_requests (order_id, expires_at)
  where status = 'pending';

create or replace function public.sangoub_available_nearby_couriers(p_store_id uuid, p_radius integer)
returns table (courier_id uuid, name text, distance_meters double precision)
language sql stable set search_path = '' as $$
  with cfg as (
    select coalesce(include_store_couriers, false) as include_store_couriers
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
      s.longitude as store_lng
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
        (
          not cfg.include_store_couriers
          and p.store_id is null
          and not exists (
            select 1 from public.user_roles r
            where r.user_id = p.id and r.store_id is not null
          )
          and a.courier_id is not null
        )
        or (
          cfg.include_store_couriers
          and (
            (p.store_id is null and (
              a.courier_id is not null
              or (coalesce(pr.receiving, false) and pr.last_seen_at > now() - interval '6 minutes')
            ))
            or (p.store_id is not null and (
              a.courier_id is not null
              or pr.last_seen_at > now() - interval '15 minutes'
            ))
          )
        )
      )
  ),
  measured as (
    select
      c.id,
      c.full_name,
      6371000 * acos(least(1.0, greatest(-1.0,
        sin(radians(c.store_lat)) * sin(radians(c.lat)) +
        cos(radians(c.store_lat)) * cos(radians(c.lat)) * cos(radians(c.store_lng - c.lng))
      ))) as distance
    from candidates c
    where c.lat between -90 and 90
      and c.lng between -180 and 180
  )
  select m.id, m.full_name, m.distance
  from measured m
  where m.distance <= p_radius
  order by m.distance, m.id;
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
      and public.sangoub_nearby_order_ready(o);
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
    where r.order_id = p_order_id and r.status = 'pending' and r.expires_at > now();

    return jsonb_build_object(
      'enabled', true,
      'radiusMeters', settings.radius_meters,
      'includeStoreCouriers', include_store,
      'broadcastAll', use_broadcast,
      'assigned', selected_order.courier_id is not null,
      'pending', selected_order.courier_id is null and requested_count > 0,
      'pendingCount', requested_count,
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

    with eligible as (
      select c.courier_id, c.name, c.distance_meters
      from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) c
      where not exists (
        select 1 from public.nearby_dispatch_requests r
        where r.courier_id = c.courier_id
          and r.status = 'pending'
          and r.expires_at > now()
          and r.order_id <> p_order_id
      )
      limit 50
    ),
    upserted as (
      insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, status, expires_at)
      select p_order_id, p_store_id, e.courier_id, 'pending', now() + interval '60 seconds'
      from eligible e
      on conflict (order_id, courier_id) do update
        set id = gen_random_uuid(),
            store_id = excluded.store_id,
            status = 'pending',
            expires_at = excluded.expires_at
      returning courier_id
    )
    select
      coalesce(jsonb_agg(u.courier_id), '[]'::jsonb),
      count(*)::integer
    into requested_ids, requested_count
    from upserted u;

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
  select * into courier from public.profiles where id = target_courier for update;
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
    if request.status = 'accepted' and p_accept and selected_order.courier_id = target_courier then
      return jsonb_build_object('ok', true, 'assigned', true);
    end if;
    if request.status <> 'pending' or request.expires_at <= now() then
      return jsonb_build_object('error', 'REQUEST_EXPIRED');
    end if;
    if not p_accept then
      update public.nearby_dispatch_requests set status = 'declined' where id = p_request_id;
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
    if exists (
      select 1 from public.nearby_dispatch_requests r
      where r.courier_id = target_courier and r.status = 'pending' and r.expires_at > now() and r.order_id <> p_order_id
    ) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, status, expires_at)
      values (p_order_id, p_store_id, target_courier, 'pending', now() + interval '60 seconds')
    on conflict (order_id, courier_id) do update
      set id = gen_random_uuid(),
          store_id = excluded.store_id,
          status = 'pending',
          expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true, 'pending', true);
  end if;

  if p_action = 'respond-to-dispatch' and p_accept then
    update public.orders
      set courier_id = target_courier,
          courier_name = courier.full_name,
          courier_phone = courier.phone,
          updated_at = now()
      where id = p_order_id;
    update public.nearby_dispatch_requests set status = 'accepted' where id = p_request_id;
    update public.nearby_dispatch_requests
      set status = 'declined'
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
      and public.sangoub_nearby_order_ready(o);
    return jsonb_build_object('enabled', true, 'requests', couriers);
  end if;

  -- A store courier accepting or declining a request.
  if p_action = 'own-respond' then
    select * into request from public.nearby_dispatch_requests where id = p_request_id and courier_id = p_actor_id;
    if not found then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    select * into courier from public.profiles where id = p_actor_id for update;
    if courier.courier_status is distinct from 'active'
      or (not include_store and courier.store_id is distinct from request.store_id) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    select * into selected_order from public.orders where id = request.order_id for update;
    if request.status = 'accepted' and p_accept and selected_order.courier_id = p_actor_id then
      return jsonb_build_object('ok', true, 'assigned', true);
    end if;
    if request.status <> 'pending' or request.expires_at <= now() then
      return jsonb_build_object('error', 'REQUEST_EXPIRED');
    end if;
    if not p_accept then
      update public.nearby_dispatch_requests set status = 'declined' where id = p_request_id;
      return jsonb_build_object('ok', true, 'assigned', false);
    end if;
    if not public.sangoub_nearby_order_ready(selected_order) then
      return jsonb_build_object('error', 'ORDER_NOT_READY');
    end if;
    update public.orders set courier_id = p_actor_id, courier_name = courier.full_name,
      courier_phone = courier.phone, updated_at = now() where id = request.order_id;
    update public.nearby_dispatch_requests set status = 'accepted' where id = p_request_id;
    update public.nearby_dispatch_requests
      set status = 'declined'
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
        and not exists (select 1 from public.nearby_dispatch_requests r
          where r.courier_id = n.courier_id and r.status = 'pending' and r.expires_at > now() and r.order_id <> p_order_id)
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
    select * into courier from public.profiles where id = p_courier_id for update;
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
      or exists (select 1 from public.orders o where o.courier_id = courier.id and o.status not in ('delivered', 'cancelled'))
      or exists (select 1 from public.nearby_dispatch_requests r
        where r.courier_id = courier.id and r.status = 'pending' and r.expires_at > now() and r.order_id <> p_order_id) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, status, expires_at)
      values (p_order_id, p_store_id, courier.id, 'pending', now() + interval '60 seconds')
    on conflict (order_id, courier_id) do update
      set id = gen_random_uuid(),
          store_id = excluded.store_id,
          status = 'pending',
          expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true, 'pending', true);
  end if;

  return jsonb_build_object('error', 'ORDER_NOT_READY');
end;
$function$;

revoke all on function public.sangoub_available_nearby_couriers(uuid, integer) from public, anon, authenticated;
revoke all on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) from public, anon, authenticated;
revoke all on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sangoub_available_nearby_couriers(uuid, integer) to service_role;
grant execute on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) to service_role;
grant execute on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) to service_role;
