create table public.nearby_dispatch_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  radius_meters integer not null default 500 check (radius_meters between 200 and 500)
);
insert into public.nearby_dispatch_settings default values;

create table public.nearby_courier_availability (
  courier_id uuid primary key references public.profiles(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  expires_at timestamptz not null
);

create table public.nearby_dispatch_requests (
  order_id uuid primary key references public.orders(id) on delete cascade,
  id uuid not null unique default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  courier_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  expires_at timestamptz not null
);
create index nearby_dispatch_pending_courier_idx on public.nearby_dispatch_requests (courier_id, expires_at)
  where status = 'pending';
create index nearby_availability_expiry_idx on public.nearby_courier_availability (expires_at);

alter table public.nearby_dispatch_settings enable row level security;
alter table public.nearby_courier_availability enable row level security;
alter table public.nearby_dispatch_requests enable row level security;
revoke all on public.nearby_dispatch_settings, public.nearby_courier_availability, public.nearby_dispatch_requests from public, anon, authenticated;
grant select, insert, update, delete on public.nearby_dispatch_settings, public.nearby_courier_availability, public.nearby_dispatch_requests to service_role;

create function public.sangoub_nearby_order_ready(o public.orders)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(o.status = 'ready' and o.courier_id is null and (
    o.payment_method = 'cash' or (o.payment_method in ('instapay', 'vodafone_cash') and o.payment_status in ('pending', 'failed'))
    or (o.payment_status = 'paid' and o.payment_confirmed_at is not null)
  ) and (o.fulfillment_version is distinct from 2 or (
    exists (select 1 from public.order_fulfillments f where f.order_id = o.id)
    and not exists (select 1 from public.order_fulfillments f where f.order_id = o.id and (f.status <> 'ready' or f.issue_open))
  )), false);
$$;

create function public.sangoub_available_nearby_couriers(p_store_id uuid, p_radius integer)
returns table (courier_id uuid, name text, distance_meters double precision)
language sql stable set search_path = '' as $$
  select candidate.id, candidate.full_name, candidate.distance
  from (
    select p.id, p.full_name,
      6371000 * acos(least(1.0, greatest(-1.0,
        sin(radians(s.latitude)) * sin(radians(a.latitude)) +
        cos(radians(s.latitude)) * cos(radians(a.latitude)) * cos(radians(s.longitude - a.longitude))
      ))) as distance
    from public.nearby_courier_availability a
    join public.profiles p on p.id = a.courier_id
    join public.stores s on s.id = p_store_id
    where a.expires_at > now() and s.latitude between -90 and 90 and s.longitude between -180 and 180
      and p.role = 'courier' and p.courier_status = 'active' and p.store_id is null
      and not exists (select 1 from public.user_roles r where r.user_id = p.id and r.store_id is not null)
      and not exists (select 1 from public.orders o where o.courier_id = p.id and o.status not in ('delivered', 'cancelled'))
  ) candidate
  where candidate.distance <= p_radius
  order by candidate.distance, candidate.id;
$$;

create function public.sangoub_nearby_dispatch(
  p_action text, p_actor_id uuid, p_store_id uuid default null, p_order_id uuid default null,
  p_courier_id uuid default null, p_request_id uuid default null, p_accept boolean default null,
  p_available boolean default null, p_latitude double precision default null, p_longitude double precision default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  settings public.nearby_dispatch_settings%rowtype;
  selected_order public.orders%rowtype;
  request public.nearby_dispatch_requests%rowtype;
  courier public.profiles%rowtype;
  target_courier uuid;
  response jsonb;
begin
  select * into settings from public.nearby_dispatch_settings where id;

  if p_action = 'courier-availability' and p_available is false then
    perform 1 from public.profiles where id = p_actor_id for update;
    delete from public.nearby_courier_availability where courier_id = p_actor_id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'courier-dispatch-inbox' then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'storeName', s.name,
      'orderNumber', o.order_number, 'expiresAt', r.expires_at) order by r.expires_at), '[]'::jsonb)
      into response
    from public.nearby_dispatch_requests r
    join public.stores s on s.id = r.store_id
    join public.orders o on o.id = r.order_id
    where settings.enabled and r.courier_id = p_actor_id and r.status = 'pending' and r.expires_at > now()
      and public.sangoub_nearby_order_ready(o);
    return jsonb_build_object('enabled', settings.enabled, 'requests', response);
  end if;

  if p_action = 'nearby-couriers' then
    if not settings.enabled then return jsonb_build_object('enabled', false, 'couriers', '[]'::jsonb); end if;
    select * into selected_order from public.orders where id = p_order_id and store_id = p_store_id;
    if not found then return jsonb_build_object('error', 'ORDER_NOT_FOUND'); end if;
    if not exists (select 1 from public.stores where id = p_store_id and latitude between -90 and 90 and longitude between -180 and 180) then
      return jsonb_build_object('error', 'STORE_LOCATION_MISSING');
    end if;
    select * into request from public.nearby_dispatch_requests where order_id = p_order_id;
    if selected_order.courier_id is not null or (request.status = 'pending' and request.expires_at > now()) then
      return jsonb_build_object('enabled', true, 'pending', selected_order.courier_id is null,
        'assigned', selected_order.courier_id is not null, 'couriers', '[]'::jsonb, 'radiusMeters', settings.radius_meters);
    end if;
    if not public.sangoub_nearby_order_ready(selected_order) then return jsonb_build_object('error', 'ORDER_NOT_READY'); end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', c.courier_id, 'name', c.name,
      'distanceMeters', round(c.distance_meters)) order by c.distance_meters), '[]'::jsonb) into response
    from (
      select candidate.* from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) candidate
      where not exists (select 1 from public.nearby_dispatch_requests r
        where r.courier_id = candidate.courier_id and r.status = 'pending' and r.expires_at > now())
      order by candidate.distance_meters, candidate.courier_id
      limit 12
    ) c;
    return jsonb_build_object('enabled', true, 'couriers', response, 'radiusMeters', settings.radius_meters);
  end if;

  if not settings.enabled then return jsonb_build_object('error', 'DISPATCH_DISABLED'); end if;
  target_courier := case when p_action = 'request-nearby-courier' then p_courier_id else p_actor_id end;
  select * into courier from public.profiles where id = target_courier for update;
  if not found or courier.role is distinct from 'courier' or courier.courier_status is distinct from 'active' or courier.store_id is not null
    or exists (select 1 from public.user_roles r where r.user_id = courier.id and r.store_id is not null) then
    return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
  end if;

  if p_action = 'courier-availability' then
    if exists (select 1 from public.orders where courier_id = target_courier and status not in ('delivered', 'cancelled')) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    delete from public.nearby_courier_availability where expires_at <= now();
    insert into public.nearby_courier_availability (courier_id, latitude, longitude, expires_at)
      values (target_courier, p_latitude, p_longitude, now() + interval '90 seconds')
    on conflict (courier_id) do update set latitude = excluded.latitude, longitude = excluded.longitude, expires_at = excluded.expires_at;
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
  select * into request from public.nearby_dispatch_requests where order_id = p_order_id;

  if p_action = 'respond-to-dispatch' then
    if request.id is distinct from p_request_id then return jsonb_build_object('error', 'REQUEST_NOT_FOUND'); end if;
    if request.status = 'accepted' and p_accept and selected_order.courier_id = target_courier then
      return jsonb_build_object('ok', true, 'assigned', true);
    end if;
    if request.status <> 'pending' or request.expires_at <= now() then return jsonb_build_object('error', 'REQUEST_EXPIRED'); end if;
    if not p_accept then
      update public.nearby_dispatch_requests set status = 'declined' where id = p_request_id;
      return jsonb_build_object('ok', true, 'assigned', false);
    end if;
  end if;

  if not public.sangoub_nearby_order_ready(selected_order) then
    return jsonb_build_object('error', 'ORDER_NOT_READY');
  end if;
  if not exists (select 1 from public.sangoub_available_nearby_couriers(p_store_id, settings.radius_meters) c where c.courier_id = target_courier) then
    return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
  end if;

  if p_action = 'request-nearby-courier' then
    if request.status = 'pending' and request.expires_at > now() then
      if request.courier_id = target_courier then return jsonb_build_object('ok', true, 'pending', true); end if;
      return jsonb_build_object('error', 'REQUEST_PENDING');
    end if;
    if exists (select 1 from public.nearby_dispatch_requests r where r.courier_id = target_courier and r.status = 'pending' and r.expires_at > now()) then
      return jsonb_build_object('error', 'COURIER_UNAVAILABLE');
    end if;
    insert into public.nearby_dispatch_requests (order_id, store_id, courier_id, expires_at)
      values (p_order_id, p_store_id, target_courier, now() + interval '60 seconds')
    on conflict (order_id) do update set id = excluded.id, courier_id = excluded.courier_id, status = 'pending', expires_at = excluded.expires_at;
    return jsonb_build_object('ok', true, 'pending', true);
  end if;

  if p_action = 'respond-to-dispatch' and p_accept then
    update public.orders set courier_id = target_courier, courier_name = courier.full_name,
      courier_phone = courier.phone, updated_at = now() where id = p_order_id;
    update public.nearby_dispatch_requests set status = 'accepted' where id = p_request_id;
    delete from public.nearby_courier_availability where courier_id = target_courier;
    return jsonb_build_object('ok', true, 'assigned', true);
  end if;
  return jsonb_build_object('error', 'ORDER_NOT_READY');
end;
$$;

revoke all on function public.sangoub_available_nearby_couriers(uuid, integer) from public, anon, authenticated;
revoke all on function public.sangoub_nearby_order_ready(public.orders) from public, anon, authenticated;
revoke all on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) from public, anon, authenticated;
grant execute on function public.sangoub_available_nearby_couriers(uuid, integer) to service_role;
grant execute on function public.sangoub_nearby_order_ready(public.orders) to service_role;
grant execute on function public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision) to service_role;
