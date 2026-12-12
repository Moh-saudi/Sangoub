-- App content (banners, launch popup, home layout) is public to read but
-- only a system admin may change it. Before this, anyone, even signed out,
-- could overwrite it through save_sangoub_app_content, and any signed-in
-- customer could write the table directly.

CREATE OR REPLACE FUNCTION public.save_sangoub_app_content(p_content jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (SELECT sangoub_private.is_system_admin()) THEN
    RAISE EXCEPTION 'APP_CONTENT_ADMIN_ONLY' USING ERRCODE = '42501';
  END IF;
  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_APP_CONTENT' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.app_content (id, content, updated_at)
  VALUES (true, p_content, now())
  ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, updated_at = now();
  RETURN p_content;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_sangoub_app_content(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_sangoub_app_content(jsonb) TO authenticated;

DROP POLICY IF EXISTS "Allow authenticated all app_content" ON public.app_content;
DROP POLICY IF EXISTS "Admin writes app_content" ON public.app_content;
CREATE POLICY "Admin writes app_content" ON public.app_content
  FOR ALL TO authenticated
  USING ((SELECT sangoub_private.is_system_admin()))
  WITH CHECK ((SELECT sangoub_private.is_system_admin()));
