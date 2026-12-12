-- make_admin and admin_create_user were callable by anyone, signed out
-- included: one call made any account an admin, and admin_create_user
-- reset the password of any existing email. Nothing in the apps calls
-- them, so they are closed to the public API. The database owner (SQL
-- editor) and the server's service role keep access.

REVOKE ALL ON FUNCTION public.make_admin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_user(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.make_admin(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text, text, text) TO service_role;

ALTER FUNCTION public.make_admin(uuid) SET search_path TO 'public';
