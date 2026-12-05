-- S09: one wallet-wide submission lane for the pinned Mainnet V5R1 owner.
-- Existing per-order attempt locks are preserved. This migration never sends TON.
-- A prior slot may only be advanced after the signer independently observes
-- previous Vault PAID and wallet seqno advancement. Ambiguous sends block.
CREATE TABLE IF NOT EXISTS public.mainnet_s09_wallet_submission_gate (
 wallet_raw text PRIMARY KEY
   CHECK (wallet_raw = '0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503'),
 order_id text NOT NULL UNIQUE REFERENCES public.mainnet_s09_settlement_attempts(order_id),
 statement_hash text NOT NULL CHECK (statement_hash ~ '^[0-9a-f]{64}$'),
 vault_raw text NOT NULL CHECK (vault_raw ~ '^0:[0-9a-f]{64}$'),
 wallet_seqno bigint NOT NULL CHECK (wallet_seqno BETWEEN 0 AND 4294967295),
 claimed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mainnet_s09_wallet_submission_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mainnet_s09_wallet_submission_gate FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mainnet_s09_wallet_submission_gate TO service_role;

-- All claims happen under the same transaction-level advisory lock, including
-- the FIRST claim when the wallet row does not exist.
-- Atomically moves the wallet lane AND inserts the irreversible per-order
-- attempt. A failure rolls back both writes. No blind timeout-based unlock.
CREATE OR REPLACE FUNCTION public.mainnet_s09_claim_wallet_submission(
 p_wallet_raw text,
 p_order_id text,
 p_statement_hash text,
 p_vault_raw text,
 p_wallet_seqno bigint,
 p_previous_order_id text DEFAULT NULL,
 p_previous_statement_hash text DEFAULT NULL
)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 previous public.mainnet_s09_wallet_submission_gate%ROWTYPE;
BEGIN
 IF p_wallet_raw <> '0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503'
    OR p_wallet_seqno NOT BETWEEN 0 AND 4294967295
    OR p_order_id !~ '^[1-9][0-9]{0,19}$'
    OR p_order_id::numeric > 18446744073709551615
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR p_vault_raw !~ '^0:[0-9a-f]{64}$'
 THEN RETURN FALSE;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(1796491564, 3909);
 SELECT * INTO previous FROM public.mainnet_s09_wallet_submission_gate
  WHERE wallet_raw = p_wallet_raw FOR UPDATE;
 IF FOUND THEN
  IF p_previous_order_id IS DISTINCT FROM previous.order_id
     OR p_previous_statement_hash IS DISTINCT FROM previous.statement_hash
     OR p_order_id = previous.order_id
     OR p_wallet_seqno <> previous.wallet_seqno + 1
  THEN RETURN FALSE;
  END IF;
 ELSE
  IF p_previous_order_id IS NOT NULL OR p_previous_statement_hash IS NOT NULL
  THEN RETURN FALSE;
  END IF;
 END IF;
 -- The immutable per-order lock is inserted before the wallet gate rotates,
 -- in the same transaction. Duplicates reject the WHOLE claim.
 INSERT INTO public.mainnet_s09_settlement_attempts
  (order_id,statement_hash,vault_raw,submission_state)
 VALUES (p_order_id,p_statement_hash,p_vault_raw,'attempt_uncertain');
 IF FOUND THEN
  INSERT INTO public.mainnet_s09_wallet_submission_gate
   (wallet_raw,order_id,statement_hash,vault_raw,wallet_seqno,claimed_at)
  VALUES (p_wallet_raw,p_order_id,p_statement_hash,p_vault_raw,p_wallet_seqno,now())
  ON CONFLICT (wallet_raw) DO UPDATE SET
   order_id=EXCLUDED.order_id,statement_hash=EXCLUDED.statement_hash,
   vault_raw=EXCLUDED.vault_raw,wallet_seqno=EXCLUDED.wallet_seqno,
   claimed_at=EXCLUDED.claimed_at;
  RETURN TRUE;
 END IF;
 RETURN FALSE;
EXCEPTION WHEN unique_violation THEN
 RETURN FALSE;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_s09_claim_wallet_submission(
 text,text,text,text,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_claim_wallet_submission(
 text,text,text,text,bigint,text,text) TO service_role;
COMMENT ON TABLE public.mainnet_s09_wallet_submission_gate IS
 'One active pinned V5R1 sender slot; advance only after independent previous Vault paid + wallet seqno observation; never expire uncertain attempts.';
