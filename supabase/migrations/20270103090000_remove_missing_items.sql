-- The administration removes items a store does not have, after calling the
-- customer. The bill is worked out by the server; this writes the items, the
-- ticket, the bill and the answer to the store together, or nothing at all.
create or replace function public.remove_sangoub_missing_items(
  p_order_id uuid, p_store_id uuid, p_actor_id uuid, p_item_ids text[],
  p_expected_total numeric, p_bill jsonb, p_answer text
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_order public.orders%rowtype;
  v_ticket public.order_fulfillments%rowtype;
  v_item jsonb;
  v_kept jsonb := '[]'::jsonb;
  v_removed jsonb := '[]'::jsonb;
  v_index bigint;
  v_row uuid;
  v_left numeric;
begin
  if not exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    where ur.user_id = p_actor_id
      and lower(coalesce(r.name_en, r.name_ar, '')) in ('super admin', 'مدير النظام', 'مدير المنظومة')
  ) then raise exception 'ADMIN_REQUIRED' using errcode = '42501'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_ticket from public.order_fulfillments
    where order_id = p_order_id and store_id = p_store_id for update;
  if not found then raise exception 'FULFILLMENT_NOT_FOUND' using errcode = 'P0002'; end if;

  -- Changed since the administration saw the new total, or answered already.
  if not v_ticket.issue_open or v_order.total_amount is distinct from p_expected_total then
    raise exception 'ORDER_CHANGED' using errcode = '40001';
  end if;
  if v_ticket.status not in ('received', 'preparing') or v_order.status in ('delivered', 'cancelled', 'picked_up', 'with_courier') then
    raise exception 'ORDER_LEFT' using errcode = '23514';
  end if;
  -- Money already sent needs a refund, which this does not make.
  if v_order.payment_method is null or v_order.payment_method not in ('cash', 'instapay', 'vodafone_cash')
    or v_order.payment_status = 'paid' or v_order.payment_confirmed_at is not null or v_order.receipt_url is not null then
    raise exception 'ORDER_PAID' using errcode = '23514';
  end if;

  for v_item, v_index in select value, ordinality - 1 from jsonb_array_elements(v_ticket.items) with ordinality loop
    if not (coalesce(v_item->>'id', v_index::text) = any (p_item_ids)) then
      v_kept := v_kept || jsonb_build_array(v_item);
      continue;
    end if;
    v_removed := v_removed || jsonb_build_array(v_item);
    select i.id into v_row from public.order_items i
      where i.order_id = p_order_id and i.store_id = p_store_id
        and i.product_name = v_item->'product'->>'name'
        and i.quantity = (v_item->>'quantity')::integer
        and i.price + coalesce(i.extra_price, 0)
          = (v_item->'product'->>'price')::numeric + coalesce((v_item->>'extraPrice')::numeric, 0)
      order by (coalesce(i.selected_options, '{}'::jsonb) = coalesce(v_item->'selectedOptions', '{}'::jsonb)) desc,
        (coalesce(i.notes, '') = coalesce(v_item->>'notes', '')) desc
      limit 1;
    if v_row is null then raise exception 'ITEM_NOT_FOUND' using errcode = '22023'; end if;
    delete from public.order_items where id = v_row;
  end loop;
  if jsonb_array_length(v_removed) = 0 or jsonb_array_length(v_removed) <> coalesce(array_length(p_item_ids, 1), 0)
    or jsonb_array_length(v_kept) = 0 then
    raise exception 'INVALID_ITEMS' using errcode = '22023';
  end if;

  -- The bill must be the one of what is left, and never more than before.
  select round(sum((price + coalesce(extra_price, 0)) * quantity), 2) into v_left
    from public.order_items where order_id = p_order_id;
  if v_left is distinct from (p_bill->>'subtotal')::numeric
    or coalesce((p_bill->>'total')::numeric, -1) < 0 or (p_bill->>'total')::numeric > v_order.total_amount
    or jsonb_typeof(p_bill->'storeSnapshots') is distinct from 'array' then
    raise exception 'INVALID_BILL' using errcode = '22023';
  end if;

  update public.orders set
    subtotal = v_left, discount = (p_bill->>'discount')::numeric,
    tax_total = (p_bill->>'taxTotal')::numeric, included_tax = (p_bill->>'includedTax')::numeric,
    additional_tax = (p_bill->>'additionalTax')::numeric, total_amount = (p_bill->>'total')::numeric,
    store_snapshots = p_bill->'storeSnapshots', updated_at = now()
  where id = p_order_id;
  update public.order_fulfillments set
    items = v_kept, issue_open = false, resolution = btrim(p_answer), updated_at = now()
  where order_id = p_order_id and store_id = p_store_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_state, after_state, source)
  values (p_actor_id, 'orders.items.removed', 'orders', p_order_id::text,
    jsonb_build_object('total', v_order.total_amount, 'subtotal', v_order.subtotal, 'discount', v_order.discount, 'storeSnapshots', v_order.store_snapshots),
    jsonb_build_object('storeId', p_store_id, 'removed', v_removed, 'total', p_bill->'total', 'subtotal', v_left), 'operations-api');
  return jsonb_build_object('ok', true, 'total', p_bill->'total');
end;
$function$;

revoke all on function public.remove_sangoub_missing_items(uuid, uuid, uuid, text[], numeric, jsonb, text) from public, anon, authenticated;
grant execute on function public.remove_sangoub_missing_items(uuid, uuid, uuid, text[], numeric, jsonb, text) to service_role;
