-- Split public.coupons SELECT policy by role so anon visitors do not evaluate
-- sangoub_private.is_system_admin() (which is revoked from anon and raises 42501).
DROP POLICY IF EXISTS "Read active coupons" ON public.coupons;
DROP POLICY IF EXISTS "Anon reads active coupons" ON public.coupons;
DROP POLICY IF EXISTS "Authenticated reads coupons" ON public.coupons;

CREATE POLICY "Anon reads active coupons" ON public.coupons
  FOR SELECT TO anon
  USING (active = true);

CREATE POLICY "Authenticated reads coupons" ON public.coupons
  FOR SELECT TO authenticated
  USING (
    active = true
    OR (SELECT sangoub_private.is_system_admin())
  );
