-- One customer inbox record per order stage. Existing messages remain intact.
create schema if not exists private;
create table if not exists private.customer_order_notification_events (
  order_id uuid not null references public.orders(id) on delete cascade,
  stage text not null check (stage in ('received', 'preparing', 'ready', 'with_courier', 'delivered', 'cancelled')),
  customer_id uuid not null,
  title text not null,
  body text not null,
  push_claimed_at timestamptz,
  primary key (order_id, stage)
);
alter table private.customer_order_notification_events enable row level security;
revoke all on table private.customer_order_notification_events from public, anon, authenticated;

create or replace function public.notify_order_status_change()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  stage text;
  order_number text;
  title text;
  detail text;
begin
  if new.customer_id is null then return new; end if;
  if tg_op = 'INSERT' then
    stage := 'received';
  else
    if old.status is not distinct from new.status then return new; end if;
    stage := case new.status
      when 'picked_up' then 'with_courier'
      when 'canceled' then 'cancelled'
      else new.status
    end;
  end if;
  order_number := coalesce(nullif(new.order_number, ''), left(new.id::text, 8));

  case stage
    when 'received' then title := 'تم استلام طلبك'; detail := 'المتجر يراجع طلبك.';
    when 'preparing' then title := 'طلبك قيد التجهيز'; detail := 'بدأ المتجر بتجهيز طلبك.';
    when 'ready' then title := 'طلبك جاهز لدى المتجر'; detail := 'بانتظار استلام المندوب.';
    when 'with_courier' then title := 'طلبك مع المندوب'; detail := 'المندوب في الطريق إليك.';
    when 'delivered' then title := 'تم تسليم طلبك'; detail := 'يمكنك تقييم تجربتك من تفاصيل الطلب.';
    when 'cancelled' then title := 'تم إلغاء طلبك'; detail := 'تفاصيل الإلغاء متاحة في الطلب.';
    else return new;
  end case;

  detail := 'طلب #' || order_number || ' · ' || detail;
  insert into private.customer_order_notification_events (order_id, stage, customer_id, title, body)
  values (new.id, stage, new.customer_id, title, detail)
  on conflict on constraint customer_order_notification_events_pkey do nothing;
  if found then
    insert into public.notifications (user_id, title, body, type, data, target_screen, is_read)
    values (new.customer_id, title, detail, 'order',
      jsonb_build_object('orderId', new.id, 'orderNumber', order_number,
        'status', stage, 'customerOrderStage', stage, 'screen', 'track', 'targetId', new.id),
      'track', false);
  end if;
  return new;
end;
$$;

-- The second legacy trigger retains its merchant notifications only.
create or replace function public.trg_notify_order_events()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  order_number text;
  courier_name text;
  title text;
  detail text;
begin
  if old.status is not distinct from new.status or new.store_id is null then return new; end if;
  order_number := coalesce(nullif(new.order_number, ''), left(new.id::text, 8));
  courier_name := coalesce(new.courier_name, 'كابتن سنجوب');
  if new.status in ('with_courier', 'picked_up') and coalesce(old.status, '') not in ('with_courier', 'picked_up') then
    title := 'تم استلام الطلب من المحل';
    detail := 'استلم ' || courier_name || ' الطلب رقم #' || order_number || ' وانطلق لتسليمه للعميل.';
  elsif new.status = 'delivered' then
    title := 'اكتمل تسليم الطلب للعميل';
    detail := 'أكّد ' || courier_name || ' تسليم الطلب رقم #' || order_number || ' وتم إغلاق الفاتورة.';
  else
    return new;
  end if;

  insert into public.notifications (user_id, title, body, type, data, is_read)
  select profile.id, title, detail, 'order',
    jsonb_build_object('orderId', new.id, 'status', new.status), false
  from public.profiles profile where profile.store_id = new.store_id;
  return new;
end;
$$;

revoke execute on function public.notify_order_status_change() from public, anon, authenticated;
revoke execute on function public.trg_notify_order_events() from public, anon, authenticated;

-- Only the server can claim a push, using the message recorded by the order trigger.
create or replace function public.claim_sangoub_customer_order_push(p_order_id uuid, p_stage text)
returns table (recipient_id uuid, message_title text, message_body text)
language sql security definer set search_path = '' as $$
  update private.customer_order_notification_events as event
  set push_claimed_at = now()
  where event.order_id = p_order_id and event.stage = p_stage
    and event.push_claimed_at is null
    and exists (select 1 from public.orders as current_order
      where current_order.id = event.order_id and current_order.customer_id = event.customer_id)
  returning event.customer_id, event.title, event.body;
$$;
revoke all on function public.claim_sangoub_customer_order_push(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_sangoub_customer_order_push(uuid, text) to service_role;

-- Open browser tabs may still submit the older copy of a recorded customer event.
create or replace function private.skip_recorded_customer_order_notice()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  legacy_order text;
  legacy_stage text;
begin
  if new.campaign_id is not null or new.type not in ('order', 'operational')
    or coalesce(new.data ? 'customerOrderStage', false) then return new; end if;
  legacy_order := coalesce(new.data->>'orderId', new.data->>'targetId');
  if legacy_order is null or legacy_order !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return new; end if;

  -- Match the known customer templates so staff, payment and unrelated messages stay independent.
  legacy_stage := case
    when new.title like 'تم تأكيد طلبك بنجاح%' or new.title like 'تم استلام وتأكيد طلبك بنجاح%'
      or new.title like 'تم استلام طلبك بنجاح%' then 'received'
    when new.title like 'طلبك قيد التحضير%' or new.title like 'طلبك قيد التجهيز%' then 'preparing'
    when new.title like 'طلبك جاهز للاستلام%' or new.title like 'طلبك جاهز بالمحل%' then 'ready'
    when new.title like 'المندوب استلم طلبك%' or new.title like 'المندوب في الطريق إليك%'
      or new.title like 'الكابتن في الطريق إليك%' then 'with_courier'
    when new.title like 'تم تسليم طلبك بنجاح%' or new.title like 'تم توصيل طلبك بنجاح%'
      or new.title like 'تم توصيل الطلب بنجاح%' then 'delivered'
    when new.title like 'تم إلغاء الطلب%' then 'cancelled'
    else null
  end;
  if legacy_stage is not null and exists (
    select 1 from private.customer_order_notification_events as event
    where event.order_id = legacy_order::uuid and event.stage = legacy_stage and event.customer_id = new.user_id
  ) then return null; end if;
  return new;
end;
$$;
revoke all on function private.skip_recorded_customer_order_notice() from public, anon, authenticated;
create or replace trigger skip_recorded_customer_order_notice before insert on public.notifications
  for each row execute function private.skip_recorded_customer_order_notice();

create or replace trigger trg_notify_order_status after insert or update of status on public.orders
  for each row execute function public.notify_order_status_change();
create or replace trigger trg_orders_lifecycle_notifications after update of status on public.orders
  for each row execute function public.trg_notify_order_events();

notify pgrst, 'reload schema';
