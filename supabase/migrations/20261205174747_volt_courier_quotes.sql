create table public.volt_delivery_requests (
  id uuid primary key,
  customer_id uuid not null references public.profiles(id) on delete cascade,
  courier_id uuid references public.profiles(id) on delete set null,
  pickup jsonb not null,
  destination jsonb not null,
  description text not null check (char_length(description) between 3 and 300),
  state text not null check (state in ('requested','declined','quoted','cart','booked','cancelled')),
  amount numeric(10,2) check (amount between 1 and 10000),
  attempted_couriers uuid[] not null default '{}',
  order_id uuid unique references public.orders(id),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index volt_customer_activity on public.volt_delivery_requests (customer_id, updated_at desc);
create index volt_courier_activity on public.volt_delivery_requests (courier_id, updated_at desc);
alter table public.volt_delivery_requests enable row level security;
revoke all on public.volt_delivery_requests from public, anon, authenticated;
grant select, insert, update on public.volt_delivery_requests to service_role;

-- Realtime sends a refresh signal to each participant without exposing addresses or prices.
create table public.volt_delivery_updates (
  request_id uuid not null references public.volt_delivery_requests(id) on delete cascade,
  recipient_id uuid not null,
  changed_at timestamptz not null default now(),
  primary key (request_id, recipient_id)
);
alter table public.volt_delivery_updates enable row level security;
revoke all on public.volt_delivery_updates from public, anon, authenticated;
grant select on public.volt_delivery_updates to authenticated;
grant select, insert, update on public.volt_delivery_updates to service_role;
create policy "Volt update recipient" on public.volt_delivery_updates for select to authenticated
  using (recipient_id = (select auth.uid()));
alter publication supabase_realtime add table public.volt_delivery_updates;

create function public.sangoub_volt_publish_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.volt_delivery_updates(request_id, recipient_id)
    select new.id, recipient from unnest(array[new.customer_id, new.courier_id]) distinct_recipient(recipient)
      where recipient is not null
  on conflict (request_id, recipient_id) do update set changed_at = now();
  return new;
end;
$$;
create trigger notify_volt_participants after insert or update on public.volt_delivery_requests
for each row execute function public.sangoub_volt_publish_update();
revoke all on function public.sangoub_volt_publish_update() from public, anon, authenticated;
grant execute on function public.sangoub_volt_publish_update() to service_role;

-- Parcel invoices are owned by the customer and have no merchant or kitchen ticket.
alter table public.orders alter column store_id drop not null;
alter table public.orders add constraint orders_store_or_volt_invoice
  check (store_id is not null or coalesce(client_request_id like 'api-ord-volt-%', false));

create function public.sangoub_volt_reserved(p_courier_id uuid, p_except uuid default null)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.volt_delivery_requests v left join public.orders o on o.id = v.order_id
    where v.courier_id = p_courier_id and v.id is distinct from p_except and (
      (v.state in ('requested','quoted','cart') and v.expires_at > now())
      or (v.state = 'booked' and o.status not in ('cancelled','delivered'))
    )
  );
$$;

-- Keep the existing merchant dispatch picker consistent with the shared fleet.
create or replace function public.sangoub_available_nearby_couriers(p_store_id uuid, p_radius integer)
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
      and not public.sangoub_volt_reserved(p.id)
  ) candidate
  where candidate.distance <= p_radius
  order by candidate.distance, candidate.id;
$$;

create function public.sangoub_volt_order_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.store_id is null and old.client_request_id like 'api-ord-volt-%' then
    if new.payment_method is distinct from 'geidea' then
      raise exception 'VOLT_CARD_REQUIRED' using errcode = '23514';
    end if;
    if new.status = 'cancelled' and old.status <> 'cancelled'
      and exists (select 1 from public.order_payments where order_id = old.id) then
      raise exception 'VOLT_PAYMENT_ALREADY_STARTED' using errcode = '23514';
    end if;
    if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' and new.status = 'received' then
      new.status := 'ready';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_volt_invoice before update of payment_status, payment_method, status on public.orders
for each row execute function public.sangoub_volt_order_guard();

create function public.sangoub_volt_action(
  p_action text, p_actor uuid, p_request uuid, p_amount numeric default null,
  p_pickup jsonb default null, p_destination jsonb default null, p_description text default null,
  p_customer_name text default null, p_customer_phone text default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  request public.volt_delivery_requests%rowtype;
  settings public.nearby_dispatch_settings%rowtype;
  courier public.profiles%rowtype;
  current_order public.orders%rowtype;
  next_status text;
begin
  if p_action in ('request','retry') then
    perform 1 from public.profiles where id = p_actor for update;
    if not found then return jsonb_build_object('error','PROFILE_REQUIRED'); end if;
  end if;
  select * into request from public.volt_delivery_requests where id = p_request for update;

  if p_action in ('request','retry') then
    if request.id is not null and request.customer_id <> p_actor then return jsonb_build_object('error','NOT_FOUND'); end if;
    if p_action = 'request' and request.id is not null then return jsonb_build_object('ok',true); end if;
    if p_action = 'retry' and (request.id is null or request.state in ('booked','cancelled') or
      (request.state <> 'declined' and request.expires_at > now())) then return jsonb_build_object('error','NOT_AVAILABLE'); end if;
    if exists (select 1 from public.volt_delivery_requests v left join public.orders o on o.id = v.order_id
      where v.customer_id = p_actor and v.id <> p_request and (
        (v.state in ('requested','quoted','cart') and v.expires_at > now())
        or (v.state = 'booked' and o.status not in ('cancelled','delivered'))
      )) then return jsonb_build_object('error','OPEN_REQUEST'); end if;
    select * into settings from public.nearby_dispatch_settings where id;
    if not coalesce(settings.enabled,false) then return jsonb_build_object('error','DISABLED'); end if;
    select c.* into courier from public.profiles c join public.nearby_courier_availability l on l.courier_id = c.id
    cross join lateral (select 6371000 * acos(least(1.0, greatest(-1.0,
      sin(radians(l.latitude)) * sin(radians((p_pickup->>'latitude')::double precision)) +
      cos(radians(l.latitude)) * cos(radians((p_pickup->>'latitude')::double precision)) *
      cos(radians(l.longitude - (p_pickup->>'longitude')::double precision))
    ))) as meters) distance
    where l.expires_at > now() and distance.meters <= settings.radius_meters
      and c.id <> p_actor and c.role = 'courier' and c.courier_status = 'active' and c.store_id is null
      and not (c.id = any(coalesce(request.attempted_couriers, '{}'::uuid[])))
      and not exists (select 1 from public.user_roles r where r.user_id = c.id and r.store_id is not null)
      and not exists (select 1 from public.orders o where o.courier_id = c.id and o.status not in ('cancelled','delivered'))
      and not exists (select 1 from public.nearby_dispatch_requests d where d.courier_id = c.id and d.status = 'pending' and d.expires_at > now())
      and not public.sangoub_volt_reserved(c.id)
    order by distance.meters, c.id limit 1 for no key update of c skip locked;
    if not found then return jsonb_build_object('error','NO_COURIER'); end if;
    -- A competing transaction may have finished while the candidate query took its lock.
    if public.sangoub_volt_reserved(courier.id) or exists (
      select 1 from public.nearby_dispatch_requests d where d.courier_id = courier.id and d.status = 'pending' and d.expires_at > now()
    ) then return jsonb_build_object('error','NO_COURIER'); end if;
    insert into public.volt_delivery_requests (id, customer_id, courier_id, pickup, destination, description, state, attempted_couriers, expires_at)
      values (p_request,p_actor,courier.id,p_pickup,p_destination,p_description,'requested',array[courier.id],now() + interval '90 seconds')
    on conflict (id) do update set courier_id = excluded.courier_id, state = 'requested', amount = null,
      attempted_couriers = array_append(volt_delivery_requests.attempted_couriers, excluded.courier_id),
      expires_at = excluded.expires_at, updated_at = now()
      where volt_delivery_requests.customer_id = excluded.customer_id;
    if not found then return jsonb_build_object('error','NOT_FOUND'); end if;
    return jsonb_build_object('ok',true);
  end if;

  if request.id is null or (
    case when p_action in ('quote','decline','picked-up','delivered')
      then request.courier_id is distinct from p_actor else request.customer_id is distinct from p_actor end
  ) then return jsonb_build_object('error','NOT_FOUND'); end if;

  if p_action in ('quote','decline','accept','cancel','book') and request.state <> 'booked' and request.expires_at <= now() then
    return jsonb_build_object('error','EXPIRED');
  end if;

  if p_action = 'quote' and request.state = 'requested' and p_amount between 1 and 10000 then
    update public.volt_delivery_requests set state = 'quoted', amount = p_amount, expires_at = now() + interval '5 minutes', updated_at = now() where id = p_request;
  elsif p_action = 'decline' and request.state = 'requested' then
    update public.volt_delivery_requests set state = 'declined', expires_at = now(), updated_at = now() where id = p_request;
  elsif p_action = 'accept' and request.state in ('quoted','cart') then
    update public.volt_delivery_requests set state = 'cart', updated_at = now() where id = p_request;
  elsif p_action = 'cancel' and request.state in ('requested','quoted','cart') then
    update public.volt_delivery_requests set state = 'cancelled', expires_at = now(), updated_at = now() where id = p_request;
  elsif p_action = 'cancel' and request.state = 'booked' then
    select * into current_order from public.orders where id = request.order_id for update;
    if current_order.status = 'cancelled' then return jsonb_build_object('ok',true); end if;
    if current_order.status <> 'received' or exists (select 1 from public.order_payments where order_id = current_order.id) then
      return jsonb_build_object('error','PAYMENT_STARTED');
    end if;
    update public.orders set status = 'cancelled', updated_at = now() where id = current_order.id;
    update public.volt_delivery_requests set updated_at = now() where id = p_request;
  elsif p_action = 'book' and request.state = 'booked' then
    return jsonb_build_object('ok',true,'orderId',request.order_id);
  elsif p_action = 'book' and request.state = 'cart' then
    select * into courier from public.profiles where id = request.courier_id for no key update;
    if not found or courier.role is distinct from 'courier' or courier.courier_status is distinct from 'active' or courier.store_id is not null
      or exists (select 1 from public.user_roles r where r.user_id = courier.id and r.store_id is not null)
      or exists (select 1 from public.orders o where o.courier_id = courier.id and o.status not in ('delivered','cancelled'))
      or public.sangoub_volt_reserved(courier.id, request.id) then return jsonb_build_object('error','NO_COURIER'); end if;
    insert into public.orders (customer_id, customer_name, customer_phone, store_id, store_ids, courier_name, restaurant_name,
      order_number, status, subtotal, delivery_fee, total_amount, payment_method, payment_status, delivery_address, coordinates,
      delivery_lat, delivery_lng, client_request_id, notes)
    values (p_actor,p_customer_name,p_customer_phone,null,'{}',courier.full_name,'سنجوب فولت',
      'VLT-' || upper(replace(p_request::text,'-','')),'received',0,request.amount,request.amount,'geidea','pending',
      request.destination->>'address',request.destination - 'address',
      (request.destination->>'latitude')::double precision,(request.destination->>'longitude')::double precision,
      'api-ord-volt-' || p_request::text,request.description) returning * into current_order;
    update public.volt_delivery_requests set state = 'booked', order_id = current_order.id, updated_at = now() where id = p_request;
    return jsonb_build_object('ok',true,'orderId',current_order.id);
  elsif p_action in ('picked-up','delivered') and request.state = 'booked' then
    select * into current_order from public.orders where id = request.order_id for update;
    if current_order.payment_status is distinct from 'paid' then return jsonb_build_object('error','NOT_AVAILABLE'); end if;
    next_status := case when p_action = 'picked-up' then 'with_courier' else 'delivered' end;
    if current_order.status = next_status then return jsonb_build_object('ok',true); end if;
    if (p_action = 'picked-up' and current_order.status <> 'ready') or (p_action = 'delivered' and current_order.status <> 'with_courier')
      then return jsonb_build_object('error','NOT_AVAILABLE'); end if;
    update public.orders set status = next_status, updated_at = now(),
      delivered_at = case when next_status = 'delivered' then now() else null end where id = current_order.id;
    update public.volt_delivery_requests set updated_at = now() where id = p_request;
  else
    return jsonb_build_object('error','NOT_AVAILABLE');
  end if;
  return jsonb_build_object('ok',true);
end;
$$;

revoke all on function public.sangoub_volt_reserved(uuid,uuid), public.sangoub_volt_order_guard(),
  public.sangoub_volt_action(text,uuid,uuid,numeric,jsonb,jsonb,text,text,text) from public, anon, authenticated;
grant execute on function public.sangoub_volt_reserved(uuid,uuid),
  public.sangoub_volt_action(text,uuid,uuid,numeric,jsonb,jsonb,text,text,text) to service_role;
