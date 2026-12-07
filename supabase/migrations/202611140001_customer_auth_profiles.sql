begin;

alter table public.profiles
  add column if not exists email text,
  add column if not exists phone text not null default '',
  add column if not exists ministry text not null default '',
  add column if not exists floor_number text not null default '',
  add column if not exists room_number text not null default '',
  add column if not exists avatar_url text,
  add column if not exists wallet_balance numeric not null default 0,
  add column if not exists role text not null default 'employee',
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, ministry, floor_number, room_number, avatar_url, updated_at)
  on public.profiles to authenticated;

create policy customer_reads_own_profile
  on public.profiles
  for select
  to authenticated
  using (id = (select auth.uid()) or auth_user_id = (select auth.uid()));

create policy customer_updates_own_profile
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()) or auth_user_id = (select auth.uid()))
  with check (id = (select auth.uid()) or auth_user_id = (select auth.uid()));

create or replace function public.create_or_update_customer_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  customer_name text;
  customer_phone text;
begin
  customer_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'عميل سنجوب'
  );
  customer_phone := coalesce(nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), '');

  update public.profiles
     set auth_user_id = new.id,
         full_name = customer_name,
         email = new.email,
         phone = case when customer_phone <> '' then customer_phone else phone end,
         avatar_url = coalesce(
           nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
           nullif(new.raw_user_meta_data ->> 'picture', ''),
           avatar_url
         ),
         updated_at = now()
   where auth_user_id = new.id
      or (id = new.id and auth_user_id is null);

  if not found then
    insert into public.profiles (
      id, auth_user_id, full_name, email, phone, avatar_url, role, wallet_balance
    ) values (
      new.id,
      new.id,
      customer_name,
      new.email,
      customer_phone,
      coalesce(
        nullif(new.raw_user_meta_data ->> 'avatar_url', ''),
        nullif(new.raw_user_meta_data ->> 'picture', '')
      ),
      'employee',
      0
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.create_or_update_customer_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_customer_profile on auth.users;
create trigger on_auth_user_customer_profile
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.create_or_update_customer_profile();

commit;
