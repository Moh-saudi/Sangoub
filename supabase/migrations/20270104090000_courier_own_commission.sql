-- Sangoub's percentage is set for each courier. A courier without one of
-- their own follows the general percentage in the delivery settings.
--
-- It is not a column of profiles because a courier may edit their own
-- profile; this table is reachable by the server only.
--
-- A trip keeps the percentage it was recorded with, so a later change never
-- touches what is already in the account.

create table if not exists public.courier_commissions (
  courier_id uuid primary key references public.profiles(id) on delete cascade,
  percent numeric(5,2) not null check (percent between 0 and 50),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.courier_commissions enable row level security;
revoke all on public.courier_commissions from public, anon, authenticated;
grant all on public.courier_commissions to service_role;

create or replace function sangoub_private.record_courier_trip()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rate numeric := coalesce(
    (select c.percent from public.courier_commissions c where c.courier_id = new.courier_id),
    sangoub_private.courier_pricing_number('courierCommissionPercent', 50), 0);
  fee numeric := round(greatest(coalesce(new.delivery_fee, 0), 0), 2);
  tip numeric := round(greatest(coalesce(new.tip, 0), 0), 2);
  commission numeric;
  cash numeric;
begin
  if new.status <> 'delivered' or old.status = 'delivered' or new.courier_id is null then
    return new;
  end if;
  if exists (
    select 1 from public.profiles p
    where p.id = new.courier_id and p.store_id is not null
      and (new.store_id is null or p.store_id = new.store_id or p.store_id = any (coalesce(new.store_ids, '{}'::uuid[])))
  ) then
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
revoke all on function sangoub_private.record_courier_trip() from public, anon, authenticated;
