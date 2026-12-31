-- Include closed-app active couriers in broadcast dispatch (broadcast_all = true)
-- and extend the broadcast acceptance window to 180 seconds (3 minutes) so
-- couriers with closed apps can tap the notification and accept (first-come, first-served).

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
      select p_order_id, p_store_id, e.courier_id, 'pending', now() + interval '180 seconds'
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

revoke all on function public.sangoub_available_nearby_couriers(uuid, integer) from public, anon, authenticated;
revoke all on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) from public, anon, authenticated;
grant execute on function public.sangoub_available_nearby_couriers(uuid, integer) to service_role;
grant execute on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) to service_role;
