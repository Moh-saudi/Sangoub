-- Store staff get a "new order" inbox row in the same transaction that
-- creates the order, like customers already do, so the store's bell never
-- depends on the API finishing its background work. The API only sends the
-- device push for these rows.
create or replace function public.notify_store_new_order()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  order_number text;
begin
  if new.store_id is null then return new; end if;
  order_number := coalesce(nullif(new.order_number, ''), left(new.id::text, 8));
  insert into public.notifications (user_id, title, body, type, data, target_screen, is_read)
  select staff.user_id, 'طلب جديد #' || order_number,
    'وصلك طلب جديد. افتح شاشة الطلبات للمراجعة.', 'operational',
    jsonb_build_object('orderId', new.id, 'orderNumber', order_number,
      'screen', 'merchant-orders', 'targetId', new.id),
    'merchant-orders', false
  from (
    select profile.id as user_id from public.profiles profile
    where profile.store_id = new.store_id and profile.role = 'restaurant'
    union
    select member.user_id from public.user_roles member
    join public.roles role on role.id = member.role_id
    where member.store_id = new.store_id
      and role.name_en in ('Store Owner', 'Store Manager', 'Kitchen & Prep Staff')
  ) staff;
  return new;
end;
$function$;

revoke all on function public.notify_store_new_order() from public, anon, authenticated;

drop trigger if exists trg_notify_store_new_order on public.orders;
create trigger trg_notify_store_new_order
after insert on public.orders
for each row execute function public.notify_store_new_order();
