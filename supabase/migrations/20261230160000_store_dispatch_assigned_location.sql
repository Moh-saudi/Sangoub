-- The cashier keeps the courier picker open after a courier accepts, to
-- follow him to the store: the dispatch state now gives the assigned
-- courier's last position (from the last 15 minutes), his distance to the
-- store, his vehicle and the order status.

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
begin
  select * into settings from public.nearby_dispatch_settings where id;

  -- A store courier's waiting requests.
  if p_action = 'own-inbox' then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'storeName', s.name,
      'orderNumber', o.order_number, 'expiresAt', r.expires_at) order by r.expires_at), '[]'::jsonb)
      into couriers
    from public.nearby_dispatch_requests r
    join public.stores s on s.id = r.store_id
    join public.orders o on o.id = r.order_id
    join public.profiles p on p.id = r.courier_id
    where r.courier_id = p_actor_id and p.store_id = r.store_id
      and r.status = 'pending' and r.expires_at > now()
      and public.sangoub_nearby_order_ready(o);
    return jsonb_build_object('enabled', true, 'requests', couriers);
  end if;

  -- A store courier accepting or declining a request from their own store.
  if p_action = 'own-respond' then
    select * into request from public.nearby_dispatch_requests where id = p_request_id and courier_id = p_actor_id;
    if not found then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    select * into courier from public.profiles where id = p_actor_id for update;
    if courier.store_id is distinct from request.store_id or courier.courier_status is distinct from 'active' then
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
    return jsonb_build_object('ok', true, 'assigned', true);
  end if;

  select * into store from public.stores where id = p_store_id;
  if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;
  select * into selected_order from public.orders
    where id = p_order_id and (store_id = p_store_id or p_store_id = any(coalesce(store_ids, '{}'::uuid[])));
  if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;
  select * into request from public.nearby_dispatch_requests where order_id = p_order_id;

  -- What the cashier sees: the store, the waiting request, and the couriers
  -- it can ask (its own first, then the nearest Sangoub couriers).
  if p_action = 'state' then
    if request.status = 'pending' and request.expires_at > now() and selected_order.courier_id is null then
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
      left join lateral (
        select case when l.latitude is null or store.latitude is null then null else
          6371000 * acos(least(1.0, greatest(-1.0,
            sin(radians(store.latitude)) * sin(radians(l.latitude)) +
            cos(radians(store.latitude)) * cos(radians(l.latitude)) * cos(radians(store.longitude - l.longitude))))) end as distance
      ) d on true
      where p.store_id = p_store_id and p.role = 'courier' and p.courier_status = 'active'
        and not coalesce(p.off_duty, false)
        and not exists (select 1 from public.orders o where o.courier_id = p.id and o.status not in ('delivered', 'cancelled'))
        and not exists (select 1 from public.nearby_dispatch_requests r
          where r.courier_id = p.id and r.status = 'pending' and r.expires_at > now() and r.order_id <> p_order_id)
      union all
      select n.courier_id, false, n.distance_meters,
        jsonb_build_object('id', n.courier_id, 'name', n.name, 'own', false,
          'distanceMeters', round(n.distance_meters), 'latitude', a.latitude, 'longitude', a.longitude)
      from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) n
      join public.nearby_courier_availability a on a.courier_id = n.courier_id
      where settings.enabled
        and not exists (select 1 from public.nearby_dispatch_requests r
          where r.courier_id = n.courier_id and r.status = 'pending' and r.expires_at > now() and r.order_id <> p_order_id)
      limit 20
    ) c;
    return jsonb_build_object(
      'ready', public.sangoub_nearby_order_ready(selected_order),
      'nearbyEnabled', settings.enabled,
      'radiusMeters', settings.radius_meters,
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

  -- Sending the order to one courier, who has 60 seconds to answer.
  if p_action = 'request' then
    select * into courier from public.profiles where id = p_courier_id for update;
    if not found or courier.role is distinct from 'courier' or courier.courier_status is distinct from 'active' then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    is_own := courier.store_id = p_store_id;
    if not is_own then
      -- A Sangoub courier goes through the nearby dispatch and its checks.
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
    if request.status = 'pending' and request.expires_at > now() then
      if request.courier_id = courier.id then return jsonb_build_object('ok', true, 'pending', true); end if;
      return jsonb_build_object('error', 'REQUEST_PENDING');
    end if;
    insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, expires_at)
      values (p_order_id, p_store_id, courier.id, now() + interval '60 seconds')
    on conflict (order_id) do update set id = gen_random_uuid(), store_id = excluded.store_id,
      courier_id = excluded.courier_id, status = 'pending', expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true, 'pending', true);
  end if;

  return jsonb_build_object('error', 'ORDER_NOT_READY');
end;
$function$;

revoke all on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) to service_role;
