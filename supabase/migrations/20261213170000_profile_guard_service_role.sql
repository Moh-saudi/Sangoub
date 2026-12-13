-- The profile guard named a function in sangoub_private inside the same
-- condition that checks the caller. Postgres resolves that name before
-- evaluating the condition, so the API's service role (which has no usage
-- on sangoub_private) was refused with "permission denied for schema
-- sangoub_private" on every admin create or edit of a profile. Return
-- early for anyone who is not a signed-in user, so the private function is
-- only looked up for the callers it applies to. The rule itself is unchanged.
create or replace function sangoub_private.guard_profile_update()
returns trigger
language plpgsql
set search_path to ''
as $function$
declare
  editable text[] := array['full_name','phone','email','ministry','floor_number','room_number','avatar_url',
    'updated_at','vehicle_type','vehicle_plate','vehicle_make','vehicle_model','has_thermal_box','has_thermal_backpack'];
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if not sangoub_private.is_system_admin()
     and (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception 'Profile access fields can only be changed by administration' using errcode = '42501';
  end if;
  return new;
end;
$function$;
