-- Add soft-archive flag for stores so partners with financial/order history
-- can be hidden from customer storefronts (Web & Flutter) while keeping ledgers intact.
ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS stores_archived_status_idx
  ON public.stores (archived, status);
