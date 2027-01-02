-- A store's commission is set by the administration only. Whoever manages the
-- store still changes everything else about it.
-- Row policies decide which store may be changed, not which of its columns;
-- the column cannot be revoked either, because the administration saves with
-- the same database role. Same approach as guard_profile_update.
create or replace function sangoub_private.guard_store_commission()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
    and new.commission_rate is distinct from old.commission_rate
    and not sangoub_private.is_system_admin() then
    raise exception 'The commission can only be changed by administration' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_store_commission on public.stores;
create trigger guard_store_commission
  before update of commission_rate on public.stores
  for each row execute function sangoub_private.guard_store_commission();
