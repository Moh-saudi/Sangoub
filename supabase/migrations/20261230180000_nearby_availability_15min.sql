-- A courier who turned on nearby requests stays listed for the stores for
-- 15 minutes after the app last renewed it (it was 90 seconds), so closing
-- the app or the phone holding it back no longer drops them at once. They
-- still get each request as a push notification, have 60 seconds to accept,
-- and the store moves on to the next courier otherwise. Only the interval
-- changes: the rest of the function is kept as it is.

do $migration$
declare
  definition text;
begin
  select pg_get_functiondef('public.sangoub_nearby_dispatch(text, uuid, uuid, uuid, uuid, uuid, boolean, boolean, double precision, double precision)'::regprocedure)
    into definition;
  if position($q$now() + interval '90 seconds'$q$ in definition) = 0 then
    raise exception 'sangoub_nearby_dispatch no longer sets availability to 90 seconds';
  end if;
  execute replace(definition, $q$now() + interval '90 seconds'$q$, $q$now() + interval '15 minutes'$q$);
end
$migration$;
