-- S09 Mainnet operator-observed settlement lifecycle projection.
-- Separate from chain-derived order state: never upgrade payment, NFT
-- delivery or reserve/settlement finality from a local worker report.
-- The Mainnet order table has a three-column unique constraint in its
-- original migration; use that exact key for the progress FK.
CREATE TABLE IF NOT EXISTS public.marketplace_v3_mainnet_settlement_progress (
  network_global_id integer NOT NULL DEFAULT -239 CHECK (network_global_id = -239),
  marketplace_raw text NOT NULL CHECK (marketplace_raw ~ '^0:[0-9a-f]{64}$'),
  chain_order_id numeric(20,0) NOT NULL
    CHECK (chain_order_id BETWEEN 1 AND 18446744073709551615),
  vault_raw text NOT NULL CHECK (vault_raw ~ '^0:[0-9a-f]{64}$'),
  statement_hash text NOT NULL CHECK (statement_hash ~ '^[0-9a-f]{64}$'),
  stage text NOT NULL CHECK (stage IN (
    'quorum_assembled','prepared_only','submission_uncertain','vault_observed_unfinalized'
  )),
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (network_global_id, marketplace_raw, chain_order_id),
  FOREIGN KEY (network_global_id, marketplace_raw, chain_order_id)
    REFERENCES public.marketplace_v3_mainnet_orders
      (network_global_id, marketplace_raw, chain_order_id)
);
ALTER TABLE public.marketplace_v3_mainnet_settlement_progress ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_v3_mainnet_settlement_progress FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.marketplace_v3_mainnet_settlement_progress TO service_role;
COMMENT ON TABLE public.marketplace_v3_mainnet_settlement_progress IS
  'Operator-observed Mainnet settlement progress only. Never constitutes chain finality or spend authorization.';
