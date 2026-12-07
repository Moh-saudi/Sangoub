begin;

-- Initialize delivery details only when creating a profile.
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
      id, auth_user_id, full_name, email, phone, avatar_url, role, wallet_balance,
      ministry, floor_number, room_number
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
      0,
      case when jsonb_typeof(new.raw_user_meta_data -> 'ministry') = 'string'
        then left(trim(new.raw_user_meta_data ->> 'ministry'), 500) else '' end,
      case when jsonb_typeof(new.raw_user_meta_data -> 'floor_number') = 'string'
        then left(trim(new.raw_user_meta_data ->> 'floor_number'), 60) else '' end,
      case when jsonb_typeof(new.raw_user_meta_data -> 'room_number') = 'string'
        then left(trim(new.raw_user_meta_data ->> 'room_number'), 80) else '' end
    )
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.create_or_update_customer_profile() from public, anon, authenticated;

commit;
