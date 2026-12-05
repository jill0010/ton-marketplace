-- S09 mainnet product #1: exactly one privileged wallet submission attempt.
-- Insert must happen atomically BEFORE any V5 wallet seqno/broadcast operation.
-- An API timeout, send error, crash or ambiguous trace leaves the lock in place.
CREATE TABLE IF NOT EXISTS public.mainnet_s09_settlement_attempts (
  order_id text PRIMARY KEY CHECK (order_id = '1'),
  statement_hash text NOT NULL CHECK (statement_hash ~ '^[0-9a-f]{64}$'),
  vault_raw text NOT NULL CHECK (vault_raw ~ '^0:[0-9a-f]{64}$'),
  submission_state text NOT NULL DEFAULT 'attempt_uncertain'
    CHECK (submission_state = 'attempt_uncertain'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mainnet_s09_settlement_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mainnet_s09_settlement_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.mainnet_s09_settlement_attempts TO service_role;
COMMENT ON TABLE public.mainnet_s09_settlement_attempts IS
  'Single irreversible S09 owner-wallet attempt lock. HTTP success is never chain finality. No automatic retries or public access.';
