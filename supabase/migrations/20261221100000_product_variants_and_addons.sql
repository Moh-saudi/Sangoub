-- ==============================================================================
-- SANGOUB PRODUCT VARIANTS, OPTION GROUPS & CATEGORY-SCOPED ADDONS SCHEMA
-- Eliminates duplicate SKUs caused by bread/size/style/sauce variations
-- while preserving 100% backward compatibility with legacy products.options JSONB
-- ==============================================================================

-- 1. Product Option Groups (primary variations linked to products)
CREATE TABLE IF NOT EXISTS public.product_option_groups (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    group_type TEXT NOT NULL DEFAULT 'size'
        CHECK (group_type IN ('bread', 'size', 'style', 'custom')),
    is_required BOOLEAN NOT NULL DEFAULT TRUE,
    selection_type TEXT NOT NULL DEFAULT 'single'
        CHECK (selection_type IN ('single', 'multiple')),
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_option_groups_product
    ON public.product_option_groups(product_id, sort_order);

-- 2. Product Option Values (e.g. بلدي, شامي, سوري, وسط, كبير, رول, M, L, صغير, جامبو, كمالة, عادي, موزاريلا)
CREATE TABLE IF NOT EXISTS public.product_option_values (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES public.product_option_groups(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    pricing_mode TEXT NOT NULL DEFAULT 'override'
        CHECK (pricing_mode IN ('delta', 'override')),
    price_value NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (price_value >= 0 AND price_value <= 100000),
    sku_suffix TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_option_values_group
    ON public.product_option_values(group_id, sort_order);

-- Prevent duplicate non-empty SKU suffixes inside the same option group
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_option_values_unique_sku_suffix
    ON public.product_option_values(group_id, UPPER(TRIM(sku_suffix)))
    WHERE sku_suffix IS NOT NULL AND TRIM(sku_suffix) <> '';

-- 3. Store Addon Groups (reusable modifier groups scoped by store_id)
CREATE TABLE IF NOT EXISTS public.addon_groups (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    code TEXT,
    name_ar TEXT NOT NULL,
    name_en TEXT,
    selection_type TEXT NOT NULL DEFAULT 'multiple'
        CHECK (selection_type IN ('single', 'multiple')),
    is_required BOOLEAN NOT NULL DEFAULT FALSE,
    min_select INT NOT NULL DEFAULT 0 CHECK (min_select >= 0),
    max_select INT CHECK (max_select IS NULL OR max_select >= 1),
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_addon_groups_store
    ON public.addon_groups(store_id, sort_order);

CREATE UNIQUE INDEX IF NOT EXISTS idx_addon_groups_store_code
    ON public.addon_groups(store_id, LOWER(TRIM(code)))
    WHERE code IS NOT NULL AND TRIM(code) <> '';

-- 4. Store Addon Items (individual addons linked to addon_groups & store_id)
CREATE TABLE IF NOT EXISTS public.addon_items (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES public.addon_groups(id) ON DELETE CASCADE,
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL,
    name_en TEXT,
    price NUMERIC(12, 2) NOT NULL DEFAULT 0
        CHECK (price >= 0 AND price <= 100000),
    sku_suffix TEXT,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_addon_items_group
    ON public.addon_items(group_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_addon_items_store
    ON public.addon_items(store_id);

-- 5. Category <-> Addon Group Mapping (blocks mismatched addons like sweet on savory/koshary)
CREATE TABLE IF NOT EXISTS public.category_addon_group_map (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
    category_id UUID REFERENCES public.categories(id) ON DELETE CASCADE,
    category_name TEXT NOT NULL,
    addon_group_id UUID NOT NULL REFERENCES public.addon_groups(id) ON DELETE CASCADE,
    is_allowed BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_category_addon_map_group
    ON public.category_addon_group_map(addon_group_id);

CREATE INDEX IF NOT EXISTS idx_category_addon_map_category_name
    ON public.category_addon_group_map(LOWER(TRIM(category_name)));

CREATE UNIQUE INDEX IF NOT EXISTS idx_category_addon_map_unique
    ON public.category_addon_group_map(
        COALESCE(store_id, '00000000-0000-0000-0000-000000000000'::uuid),
        LOWER(TRIM(category_name)),
        addon_group_id
    );

-- Optional product-to-addon-group junction table for explicit per-product linking
CREATE TABLE IF NOT EXISTS public.product_addon_group_links (
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    addon_group_id UUID NOT NULL REFERENCES public.addon_groups(id) ON DELETE CASCADE,
    sort_order INT NOT NULL DEFAULT 0,
    PRIMARY KEY (product_id, addon_group_id)
);

-- 6. Backward-compatible optional metadata columns on products
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS primary_option_type TEXT
        CHECK (primary_option_type IS NULL OR primary_option_type IN ('bread', 'size', 'style', 'custom')),
    ADD COLUMN IF NOT EXISTS addon_group_codes TEXT[] DEFAULT '{}'::text[];

-- 7. Row Level Security (RLS)
ALTER TABLE public.product_option_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_option_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.category_addon_group_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_addon_group_links ENABLE ROW LEVEL SECURITY;

-- Public read access for storefront rendering
DROP POLICY IF EXISTS "Public can view product option groups" ON public.product_option_groups;
CREATE POLICY "Public can view product option groups"
    ON public.product_option_groups FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public can view product option values" ON public.product_option_values;
CREATE POLICY "Public can view product option values"
    ON public.product_option_values FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public can view addon groups" ON public.addon_groups;
CREATE POLICY "Public can view addon groups"
    ON public.addon_groups FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public can view addon items" ON public.addon_items;
CREATE POLICY "Public can view addon items"
    ON public.addon_items FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public can view category addon map" ON public.category_addon_group_map;
CREATE POLICY "Public can view category addon map"
    ON public.category_addon_group_map FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public can view product addon links" ON public.product_addon_group_links;
CREATE POLICY "Public can view product addon links"
    ON public.product_addon_group_links FOR SELECT USING (true);

-- Authenticated admin & owning merchant write access
DROP POLICY IF EXISTS "Admins manage product option groups" ON public.product_option_groups;
CREATE POLICY "Admins manage product option groups"
    ON public.product_option_groups FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid()) AND pr.role = 'admin'
        )
        OR EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.profiles pr ON pr.store_id = p.store_id
            WHERE p.id = product_option_groups.product_id
              AND pr.id = (SELECT auth.uid())
              AND pr.role = 'restaurant'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid()) AND pr.role = 'admin'
        )
        OR EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.profiles pr ON pr.store_id = p.store_id
            WHERE p.id = product_option_groups.product_id
              AND pr.id = (SELECT auth.uid())
              AND pr.role = 'restaurant'
        )
    );

DROP POLICY IF EXISTS "Admins manage product option values" ON public.product_option_values;
CREATE POLICY "Admins manage product option values"
    ON public.product_option_values FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid()) AND pr.role = 'admin'
        )
        OR EXISTS (
            SELECT 1 FROM public.product_option_groups g
            JOIN public.products p ON p.id = g.product_id
            JOIN public.profiles pr ON pr.store_id = p.store_id
            WHERE g.id = product_option_values.group_id
              AND pr.id = (SELECT auth.uid())
              AND pr.role = 'restaurant'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid()) AND pr.role = 'admin'
        )
        OR EXISTS (
            SELECT 1 FROM public.product_option_groups g
            JOIN public.products p ON p.id = g.product_id
            JOIN public.profiles pr ON pr.store_id = p.store_id
            WHERE g.id = product_option_values.group_id
              AND pr.id = (SELECT auth.uid())
              AND pr.role = 'restaurant'
        )
    );

DROP POLICY IF EXISTS "Admins and owners manage addon groups" ON public.addon_groups;
CREATE POLICY "Admins and owners manage addon groups"
    ON public.addon_groups FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid())
              AND (pr.role = 'admin' OR (pr.role = 'restaurant' AND pr.store_id = addon_groups.store_id))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid())
              AND (pr.role = 'admin' OR (pr.role = 'restaurant' AND pr.store_id = addon_groups.store_id))
        )
    );

DROP POLICY IF EXISTS "Admins and owners manage addon items" ON public.addon_items;
CREATE POLICY "Admins and owners manage addon items"
    ON public.addon_items FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid())
              AND (pr.role = 'admin' OR (pr.role = 'restaurant' AND pr.store_id = addon_items.store_id))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid())
              AND (pr.role = 'admin' OR (pr.role = 'restaurant' AND pr.store_id = addon_items.store_id))
        )
    );

DROP POLICY IF EXISTS "Admins and owners manage category addon map" ON public.category_addon_group_map;
CREATE POLICY "Admins and owners manage category addon map"
    ON public.category_addon_group_map FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid())
              AND (pr.role = 'admin' OR (pr.role = 'restaurant' AND pr.store_id = category_addon_group_map.store_id))
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid())
              AND (pr.role = 'admin' OR (pr.role = 'restaurant' AND pr.store_id = category_addon_group_map.store_id))
        )
    );

DROP POLICY IF EXISTS "Admins and owners manage product addon links" ON public.product_addon_group_links;
CREATE POLICY "Admins and owners manage product addon links"
    ON public.product_addon_group_links FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid()) AND pr.role = 'admin'
        )
        OR EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.profiles pr ON pr.store_id = p.store_id
            WHERE p.id = product_addon_group_links.product_id
              AND pr.id = (SELECT auth.uid())
              AND pr.role = 'restaurant'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.profiles pr
            WHERE pr.id = (SELECT auth.uid()) AND pr.role = 'admin'
        )
        OR EXISTS (
            SELECT 1 FROM public.products p
            JOIN public.profiles pr ON pr.store_id = p.store_id
            WHERE p.id = product_addon_group_links.product_id
              AND pr.id = (SELECT auth.uid())
              AND pr.role = 'restaurant'
        )
    );
