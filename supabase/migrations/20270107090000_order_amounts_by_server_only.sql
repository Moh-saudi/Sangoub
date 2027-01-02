-- Amounts, payment and stage of an order are written by the server only.
-- Until now this held for the customer; the store's staff and the courier could
-- write any column of their own orders. What is left to them directly:
--   the store's staff: who delivers the order, until it is delivered or cancelled
--   everyone on the order: its notes
-- The administration and the server (service role) are not limited here.
-- The trigger guard_customer_order_fields on public.orders stays as it is.
create or replace function sangoub_private.guard_customer_order_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  editable text[] := array['notes', 'updated_at'];
begin
  -- Security definer: current_user is the owner here, the setting is the caller.
  if current_setting('role', true) not in ('anon', 'authenticated')
    or sangoub_private.is_system_admin() then
    return new;
  end if;

  if old.status not in ('delivered', 'cancelled', 'canceled')
    and sangoub_private.can_read_store_order(old.store_id, old.store_ids) then
    editable := editable || array['courier_id', 'courier_name', 'courier_phone'];
  end if;

  if (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception 'SERVER_CHECKOUT_REQUIRED' using errcode = '42501';
  end if;
  return new;
end;
$$;
