-- Cash a courier hands over after collecting it from cash-on-delivery orders.
-- The courier records the handover; an admin confirms or rejects it. The
-- courier's balance is computed by the server: cash collected on delivered
-- cash orders minus confirmed handovers. Couriers read only their own rows;
-- every write goes through the server with the service role.
CREATE TABLE IF NOT EXISTS public.courier_cash_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('cash_to_admin', 'cash_to_store', 'instapay', 'wallet')),
  reference text CHECK (reference IS NULL OR char_length(reference) <= 120),
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  rejection_reason text CHECK (rejection_reason IS NULL OR char_length(rejection_reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'pending' OR confirmed_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS courier_cash_handovers_courier_created_idx
  ON public.courier_cash_handovers (courier_id, created_at DESC);

CREATE INDEX IF NOT EXISTS courier_cash_handovers_pending_idx
  ON public.courier_cash_handovers (created_at)
  WHERE status = 'pending';

ALTER TABLE public.courier_cash_handovers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.courier_cash_handovers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.courier_cash_handovers TO authenticated;
GRANT ALL ON TABLE public.courier_cash_handovers TO service_role;

DROP POLICY IF EXISTS courier_cash_handovers_read_own ON public.courier_cash_handovers;
CREATE POLICY courier_cash_handovers_read_own
  ON public.courier_cash_handovers
  FOR SELECT
  TO authenticated
  USING (courier_id = (SELECT auth.uid()));
