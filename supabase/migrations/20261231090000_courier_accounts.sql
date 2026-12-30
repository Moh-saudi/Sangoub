-- The account between Sangoub and each independent courier (one with no
-- store of their own), like a ride-hailing driver's account.
--
-- When an order is delivered, its trip is recorded once:
--   payout = delivery fee - Sangoub's commission on it + tip
--   cash   = what the courier collected from the customer (cash orders)
--   amount = payout - cash   (positive: Sangoub owes the courier;
--                             negative: the courier holds Sangoub's money)
-- A settlement recorded by an admin moves the balance back toward zero.
-- The balance is the sum of the amounts.
--
-- The commission rate and the cash limit are read from the delivery
-- settings (delivery_service_coverage.config -> 'pricing'); both default to
-- 0, so nothing changes for couriers until an admin sets them.

create table if not exists public.courier_ledger (
  id uuid primary key default gen_random_uuid(),
  courier_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('trip', 'settlement')),
  order_id uuid references public.orders(id) on delete set null,
  delivery_fee numeric(12,2) not null default 0,
  commission numeric(12,2) not null default 0,
  commission_rate numeric(5,2) not null default 0,
  tip numeric(12,2) not null default 0,
  cash_collected numeric(12,2) not null default 0,
  amount numeric(12,2) not null,
  method text,
  note text,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind <> 'trip' or order_id is not null),
  check (kind <> 'settlement' or amount <> 0)
);

create unique index if not exists courier_ledger_one_trip_per_order
  on public.courier_ledger (order_id) where kind = 'trip';
create index if not exists courier_ledger_courier_created
  on public.courier_ledger (courier_id, created_at desc);

alter table public.courier_ledger enable row level security;
revoke all on public.courier_ledger from public, anon, authenticated;
grant all on public.courier_ledger to service_role;

create or replace function sangoub_private.courier_pricing_number(p_key text, p_max numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when jsonb_typeof(c.config -> 'pricing' -> p_key) = 'number'
      and (c.config -> 'pricing' ->> p_key)::numeric between 0 and p_max
    then (c.config -> 'pricing' ->> p_key)::numeric
    else 0
  end
  from public.delivery_service_coverage c
  limit 1
$$;

create or replace function sangoub_private.record_courier_trip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rate numeric := coalesce(sangoub_private.courier_pricing_number('courierCommissionPercent', 50), 0);
  fee numeric := round(greatest(coalesce(new.delivery_fee, 0), 0), 2);
  tip numeric := round(greatest(coalesce(new.tip, 0), 0), 2);
  commission numeric;
  cash numeric;
begin
  if new.status <> 'delivered' or old.status = 'delivered' or new.courier_id is null then
    return new;
  end if;
  -- A store's own courier settles with that store, not with Sangoub.
  if exists (select 1 from public.profiles p where p.id = new.courier_id and p.store_id is not null) then
    return new;
  end if;
  commission := round(fee * rate / 100, 2);
  cash := case when new.payment_method = 'cash' then round(greatest(coalesce(new.total_amount, 0), 0), 2) else 0 end;
  insert into public.courier_ledger
    (courier_id, kind, order_id, delivery_fee, commission, commission_rate, tip, cash_collected, amount)
  values
    (new.courier_id, 'trip', new.id, fee, commission, rate, tip, cash, fee - commission + tip - cash)
  on conflict (order_id) where kind = 'trip' do nothing;
  return new;
end;
$$;

drop trigger if exists orders_record_courier_trip on public.orders;
create trigger orders_record_courier_trip
  after update of status on public.orders
  for each row
  when (new.status = 'delivered' and old.status is distinct from 'delivered')
  execute function sangoub_private.record_courier_trip();

-- Balances for the admin's list and the courier's own screen.
create or replace function public.sangoub_courier_balances(p_courier_id uuid default null)
returns table (courier_id uuid, balance numeric, trips bigint, cash_held numeric, last_settlement_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.courier_id,
    coalesce(sum(l.amount), 0)::numeric(12,2),
    count(*) filter (where l.kind = 'trip'),
    greatest(-coalesce(sum(l.amount), 0), 0)::numeric(12,2),
    max(l.created_at) filter (where l.kind = 'settlement')
  from public.courier_ledger l
  where p_courier_id is null or l.courier_id = p_courier_id
  group by l.courier_id
$$;

revoke all on function public.sangoub_courier_balances(uuid) from public, anon, authenticated;
grant execute on function public.sangoub_courier_balances(uuid) to service_role;
revoke all on function sangoub_private.record_courier_trip() from public, anon, authenticated;
revoke all on function sangoub_private.courier_pricing_number(text, numeric) from public, anon, authenticated;
