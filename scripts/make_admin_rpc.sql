DROP FUNCTION IF EXISTS public.make_admin(UUID);


REVOKE ALL ON FUNCTION public.make_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.make_admin(uuid) TO service_role;
