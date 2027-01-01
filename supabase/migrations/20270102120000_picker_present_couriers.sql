-- The cashier's list of nearby couriers shows only those who are there now:
-- receiving orders, with a position from the last 15 minutes. It used to list
-- every approved courier, with the last place they were seen (days old) or, when
-- there was none, with the search radius as if it were their distance.
-- Everyone approved is still notified when an order is offered to all.
-- Each courier also carries `asked`: this order is waiting for their answer.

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
    select coalesce(jsonb_agg(c.entry || jsonb_build_object('asked', exists (
        select 1 from public.nearby_dispatch_requests r
        where r.order_id = p_order_id and r.courier_id = c.id and r.status = 'pending' and r.expires_at > now()
      )) order by c.own desc, c.distance nulls last, c.id), '[]'::jsonb) into couriers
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
          'distanceMeters', round(n.distance_meters), 'latitude', coalesce(a.latitude, pr.latitude, l.latitude), 'longitude', coalesce(a.longitude, pr.longitude, l.longitude))
      from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) n
      left join public.nearby_courier_availability a on a.courier_id = n.courier_id and a.expires_at > now()
      left join public.courier_presence pr on pr.courier_id = n.courier_id
        and pr.receiving and pr.location_at > now() - interval '15 minutes'
      left join public.courier_locations l on l.courier_id = n.courier_id and l.updated_at > now() - interval '15 minutes'
      where settings.enabled and coalesce(a.latitude, pr.latitude, l.latitude) is not null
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

revoke all on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.sangoub_store_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean) to service_role;
