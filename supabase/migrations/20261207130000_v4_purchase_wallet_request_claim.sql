-- Candidate V4: a one-time wallet request claim, not a payment or finality record.
-- No change to existing V3 rows or payment/settlement permissions.
ALTER TABLE public.marketplace_v3_mainnet_purchase_intents
  ADD COLUMN IF NOT EXISTS wallet_requested_at timestamptz;
COMMENT ON COLUMN public.marketplace_v3_mainnet_purchase_intents.wallet_requested_at IS
  'V4 one-time wallet request claim. Does not certify broadcast, payment or chain finality. Never reset based solely on browser reports.';
