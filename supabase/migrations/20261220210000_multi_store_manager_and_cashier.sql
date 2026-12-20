-- Multi-Store Manager & Branch Cashier separation migration
-- 1) Ensure profiles.staff_duty exists so cashier/preparer/accountant/manager duties persist cleanly.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS staff_duty text;

-- 2) Allow the same user to hold the same role (e.g. Store Manager / Store Owner)
--    across multiple distinct stores in public.user_roles.
DO $$
DECLARE
  r record;
  idx record;
BEGIN
  -- Drop any UNIQUE constraint strictly on (user_id, role_id) without store_id
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'user_roles'
      AND con.contype = 'u'
      AND (
        SELECT array_agg(att.attname::text ORDER BY att.attname::text)
        FROM unnest(con.conkey) AS k(attnum)
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum
      ) = ARRAY['role_id', 'user_id']
  LOOP
    EXECUTE format('ALTER TABLE public.user_roles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  -- Drop any standalone UNIQUE index strictly on (user_id, role_id) without store_id
  FOR idx IN
    SELECT c.relname AS indexname
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indexrelid
    JOIN pg_class t ON t.oid = i.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    LEFT JOIN pg_constraint con ON con.conindid = i.indexrelid
    WHERE n.nspname = 'public'
      AND t.relname = 'user_roles'
      AND i.indisunique = true
      AND i.indisprimary = false
      AND con.oid IS NULL
      AND i.indexprs IS NULL
      AND (
        SELECT array_agg(att.attname::text ORDER BY att.attname::text)
        FROM unnest(i.indkey::int2[]) AS k(attnum)
        JOIN pg_attribute att ON att.attrelid = t.oid AND att.attnum = k.attnum
      ) = ARRAY['role_id', 'user_id']
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', idx.indexname);
  END LOOP;
END $$;

-- Remove any existing duplicate (user_id, role_id, store_id) rows (e.g. repeated NULL store_id)
DELETE FROM public.user_roles a
USING public.user_roles b
WHERE a.ctid > b.ctid
  AND a.user_id IS NOT DISTINCT FROM b.user_id
  AND a.role_id IS NOT DISTINCT FROM b.role_id
  AND COALESCE(a.store_id, '00000000-0000-0000-0000-000000000000'::uuid)
    = COALESCE(b.store_id, '00000000-0000-0000-0000-000000000000'::uuid);

-- Enforce uniqueness per (user_id, role_id, store_id), treating NULL store_id as zero UUID
CREATE UNIQUE INDEX IF NOT EXISTS user_roles_user_role_store_uniq
  ON public.user_roles (
    user_id,
    role_id,
    COALESCE(store_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );
