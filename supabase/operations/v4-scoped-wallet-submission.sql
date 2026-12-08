-- Staged V4 migration: use supabase migration new to install only after review.
-- Run transactionally. Never reset or delete an existing attempt.
BEGIN;
SELECT pg_catalog.pg_advisory_xact_lock(1796491564, 3909);
ALTER TABLE public.mainnet_s09_settlement_attempts
 ADD COLUMN marketplace_raw text NOT NULL DEFAULT '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5' CHECK (marketplace_raw IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f'));
ALTER TABLE public.mainnet_s09_wallet_submission_gate
 ADD COLUMN marketplace_raw text NOT NULL DEFAULT '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5' CHECK (marketplace_raw IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f'));
ALTER TABLE public.mainnet_s09_wallet_submission_gate DROP CONSTRAINT mainnet_s09_wallet_submission_gate_order_id_fkey;
ALTER TABLE public.mainnet_s09_wallet_submission_gate DROP CONSTRAINT mainnet_s09_wallet_submission_gate_order_id_key;
ALTER TABLE public.mainnet_s09_settlement_attempts DROP CONSTRAINT mainnet_s09_settlement_attempts_pkey;
ALTER TABLE public.mainnet_s09_settlement_attempts ADD PRIMARY KEY (marketplace_raw,order_id);
ALTER TABLE public.mainnet_s09_wallet_submission_gate ADD FOREIGN KEY (marketplace_raw,order_id)
 REFERENCES public.mainnet_s09_settlement_attempts(marketplace_raw,order_id);
ALTER TABLE public.mainnet_s09_wallet_submission_gate ADD UNIQUE(marketplace_raw,order_id);
CREATE OR REPLACE FUNCTION public.mainnet_claim_scoped_wallet_submission(
 p_wallet_raw text,
 p_marketplace_raw text,
 p_order_id text,
 p_statement_hash text,
 p_vault_raw text,
 p_wallet_seqno bigint,
 p_previous_marketplace_raw text DEFAULT NULL,
 p_previous_order_id text DEFAULT NULL,
 p_previous_statement_hash text DEFAULT NULL
)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 previous public.mainnet_s09_wallet_submission_gate%ROWTYPE;
BEGIN
 IF p_marketplace_raw IS NULL OR p_marketplace_raw NOT IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f')
    OR p_wallet_raw IS NULL OR p_order_id IS NULL OR p_statement_hash IS NULL OR p_vault_raw IS NULL OR p_wallet_seqno IS NULL
    OR p_wallet_raw <> '0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503'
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
  IF p_previous_marketplace_raw IS DISTINCT FROM previous.marketplace_raw
     OR p_previous_order_id IS DISTINCT FROM previous.order_id
     OR p_previous_statement_hash IS DISTINCT FROM previous.statement_hash
     OR (p_marketplace_raw = previous.marketplace_raw AND p_order_id = previous.order_id)
     OR p_wallet_seqno <> previous.wallet_seqno + 1
  THEN RETURN FALSE;
  END IF;
 ELSE
  IF p_previous_marketplace_raw IS NOT NULL OR p_previous_order_id IS NOT NULL OR p_previous_statement_hash IS NOT NULL
  THEN RETURN FALSE;
  END IF;
 END IF;
 -- The immutable per-order lock is inserted before the wallet gate rotates,
 -- in the same transaction. Duplicates reject the WHOLE claim.
 INSERT INTO public.mainnet_s09_settlement_attempts
  (marketplace_raw,order_id,statement_hash,vault_raw,submission_state)
 VALUES (p_marketplace_raw,p_order_id,p_statement_hash,p_vault_raw,'attempt_uncertain');
 IF FOUND THEN
  INSERT INTO public.mainnet_s09_wallet_submission_gate
   (wallet_raw,marketplace_raw,order_id,statement_hash,vault_raw,wallet_seqno,claimed_at)
  VALUES (p_wallet_raw,p_marketplace_raw,p_order_id,p_statement_hash,p_vault_raw,p_wallet_seqno,now())
  ON CONFLICT (wallet_raw) DO UPDATE SET
   marketplace_raw=EXCLUDED.marketplace_raw,order_id=EXCLUDED.order_id,statement_hash=EXCLUDED.statement_hash,
   vault_raw=EXCLUDED.vault_raw,wallet_seqno=EXCLUDED.wallet_seqno,
   claimed_at=EXCLUDED.claimed_at;
  RETURN TRUE;
 END IF;
 RETURN FALSE;
EXCEPTION WHEN unique_violation THEN
 RETURN FALSE;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_claim_scoped_wallet_submission(
 text,text,text,text,text,bigint,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_claim_scoped_wallet_submission(
 text,text,text,text,text,bigint,text,text,text) TO service_role;

-- Old V3 callers remain compatible, but cannot rotate a V4 slot.
CREATE OR REPLACE FUNCTION public.mainnet_s09_claim_wallet_submission(
 p_wallet_raw text,p_order_id text,p_statement_hash text,p_vault_raw text,p_wallet_seqno bigint,
 p_previous_order_id text DEFAULT NULL,p_previous_statement_hash text DEFAULT NULL
) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT public.mainnet_claim_scoped_wallet_submission(p_wallet_raw,'0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5',p_order_id,
  p_statement_hash,p_vault_raw,p_wallet_seqno,
  CASE WHEN p_previous_order_id IS NULL THEN NULL ELSE '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5' END,
  p_previous_order_id,p_previous_statement_hash)
$$;
REVOKE ALL ON FUNCTION public.mainnet_s09_claim_wallet_submission(text,text,text,text,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_claim_wallet_submission(text,text,text,text,bigint,text,text) TO service_role;
-- Rotate only the operator progress projection, never a wallet attempt.
-- Use the SAME advisory lock as mainnet_s09_claim_wallet_submission.
CREATE OR REPLACE FUNCTION public.mainnet_s09_replace_expired_preparation(
 p_marketplace_raw text, p_order_id text, p_vault_raw text,
 p_previous_statement_hash text, p_statement_hash text
)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 IF p_marketplace_raw !~ '^0:[0-9a-f]{64}$'
    OR p_order_id !~ '^[1-9][0-9]{0,19}$'
    OR p_order_id::numeric > 18446744073709551615
    OR p_vault_raw !~ '^0:[0-9a-f]{64}$'
    OR p_previous_statement_hash !~ '^[0-9a-f]{64}$'
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR p_previous_statement_hash = p_statement_hash
 THEN RETURN FALSE; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(1796491564, 3909);
 IF EXISTS (SELECT 1 FROM public.mainnet_s09_settlement_attempts WHERE marketplace_raw=p_marketplace_raw AND order_id=p_order_id)
    OR EXISTS (SELECT 1 FROM public.mainnet_s09_wallet_submission_gate WHERE marketplace_raw=p_marketplace_raw AND order_id=p_order_id)
 THEN RETURN FALSE; END IF;
 UPDATE public.marketplace_v3_mainnet_settlement_progress p
 SET statement_hash=p_statement_hash,stage='prepared_only',observed_at=now()
 WHERE p.network_global_id=-239 AND p.marketplace_raw=p_marketplace_raw
   AND p.chain_order_id=p_order_id::numeric AND p.vault_raw=p_vault_raw
   AND p.statement_hash=p_previous_statement_hash
   AND p.stage IN ('quorum_assembled','prepared_only')
   AND EXISTS (SELECT 1 FROM public.marketplace_v3_mainnet_orders o
     WHERE o.network_global_id=-239 AND o.marketplace_raw=p_marketplace_raw
       AND o.chain_order_id=p_order_id::numeric
       AND o.payment_state='finalized' AND o.settlement_state IN ('unverified','pending'));
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_s09_replace_expired_preparation(text,text,text,text,text)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_replace_expired_preparation(text,text,text,text,text)
 TO service_role;

-- The existing scoped VPS proof worker is the trust boundary for raw
-- MC/shard/transaction authentication. This RPC only persists its exact,
-- independently verified, order-bound receipts in one atomic transition.
-- No wallet transaction, signing credential, lock reset or release switch.
CREATE OR REPLACE FUNCTION public.mainnet_s09_finalize_verified_completed_order(
 p_order_id uuid,p_marketplace_raw text,p_statement_hash text,p_receipts jsonb
)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 o public.marketplace_v3_mainnet_orders%ROWTYPE;
 p public.marketplace_v3_mainnet_settlement_progress%ROWTYPE;
 x record;
 existing public.marketplace_v3_mainnet_receipts%ROWTYPE;
 expected_account text;
 expected_amount numeric;
 nft_hash text;
 v4 boolean;
 fee_amount numeric;
 seller_amount numeric;
 min_bps numeric;
 expected_count integer;
 seen text[]:=ARRAY[]::text[];
 hashes text[]:=ARRAY[]::text[];
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role'
    OR p_marketplace_raw IS NULL OR p_marketplace_raw NOT IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f')
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts) NOT IN (4,5)
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 v4:=o.marketplace_raw<>'0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5';
 IF v4 THEN
  -- The scoped native verifier has authenticated the entire delivery
  -- transaction and all original payout receipts. Independently repeat
  -- integer fee bounds, exact conservation and required receipt set here.
  SELECT COALESCE(sum((e->>'amount_nano')::numeric),0) INTO fee_amount
   FROM jsonb_array_elements(p_receipts) e WHERE e->>'evidence_kind'='platform_payout';
  SELECT COALESCE(sum((e->>'amount_nano')::numeric),0) INTO seller_amount
   FROM jsonb_array_elements(p_receipts) e WHERE e->>'evidence_kind'='seller_payout';
  min_bps:=ceil(fee_amount*10000/o.price_nano);
  IF fee_amount<0 OR seller_amount<=0 OR seller_amount+fee_amount<>o.price_nano
     OR min_bps NOT BETWEEN 0 AND 500 OR floor(o.price_nano*min_bps/10000)<>fee_amount
  THEN RAISE EXCEPTION 'V4 completed-order fee mismatch'; END IF;
 ELSE
  fee_amount:=floor(o.price_nano*3/100);
  seller_amount:=o.price_nano-fee_amount;
  IF fee_amount<=0 THEN RAISE EXCEPTION 'V3 zero payout unsupported'; END IF;
 END IF;
 expected_count:=CASE WHEN fee_amount=0 THEN 4 ELSE 5 END;
 IF jsonb_array_length(p_receipts)<>expected_count
 THEN RAISE EXCEPTION 'Completed-order receipt count mismatch'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.marketplace_raw=o.marketplace_raw AND a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
    OR NOT EXISTS(SELECT 1 FROM public.marketplace_v3_mainnet_payment_proof_bindings b
      WHERE b.order_id=o.id AND b.account_raw=o.buyer_wallet_raw)
    OR (SELECT count(*) FROM public.marketplace_v3_mainnet_receipts z
      WHERE z.order_id=o.id AND z.evidence_kind='payment_inbound'
      AND z.account_raw=o.marketplace_raw AND z.tx_hash=o.payment_tx_hash
      AND z.query_id=o.payment_query_id AND z.amount_nano=o.price_nano+o.reserve_nano
      AND z.tx_success AND z.recipient_finalized AND z.block_seqno>0)<>1
 THEN RAISE EXCEPTION 'Mainnet completed-order prerequisite evidence missing'; END IF;
 FOR x IN SELECT * FROM jsonb_to_recordset(p_receipts) AS x(
   evidence_kind text,account_raw text,tx_hash text,message_hash text,lt text,
   query_id text,amount_nano text,block_seqno bigint)
 LOOP
  IF x.evidence_kind IS NULL OR x.evidence_kind=ANY(seen)
     OR x.tx_hash IS NULL OR x.tx_hash=ANY(hashes) OR x.tx_hash=o.payment_tx_hash
     OR x.tx_hash !~ '^[0-9a-f]{64}$' OR x.message_hash IS NULL OR x.message_hash !~ '^[0-9a-f]{64}$'
     OR x.lt IS NULL OR x.lt !~ '^[1-9][0-9]{0,19}$' OR x.lt::numeric>18446744073709551615
     OR x.query_id IS NULL OR x.query_id !~ '^[1-9][0-9]{0,19}$' OR x.query_id::numeric>18446744073709551615
     OR x.block_seqno IS NULL OR x.block_seqno NOT BETWEEN 1 AND 4294967295
  THEN RAISE EXCEPTION 'Invalid or duplicate Mainnet completed-order receipt'; END IF;
  seen:=array_append(seen,x.evidence_kind);hashes:=array_append(hashes,x.tx_hash);
  CASE x.evidence_kind
   WHEN 'nft_delivery' THEN expected_account:=o.nft_item_raw;expected_amount:=NULL;nft_hash:=x.tx_hash;
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=seller_amount;
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=fee_amount;
   WHEN 'reserve_refund_receipt' THEN expected_account:=o.buyer_wallet_raw;expected_amount:=o.reserve_nano;
   WHEN 'reserve_attestation' THEN expected_account:=p.vault_raw;expected_amount:=o.reserve_nano;
   ELSE RAISE EXCEPTION 'Unexpected Mainnet completed-order phase';
  END CASE;
  IF x.account_raw IS DISTINCT FROM expected_account OR
     (expected_amount IS NULL AND x.amount_nano IS NOT NULL) OR
     (expected_amount IS NOT NULL AND (x.amount_nano IS NULL OR
       x.amount_nano !~ '^[1-9][0-9]{0,35}$' OR x.amount_nano::numeric IS DISTINCT FROM expected_amount))
  THEN RAISE EXCEPTION 'Mainnet completed-order beneficiary/amount mismatch'; END IF;
  INSERT INTO public.marketplace_v3_mainnet_receipts
   (order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,query_id,amount_nano,tx_success,recipient_finalized,block_seqno)
   VALUES(o.id,x.evidence_kind,x.account_raw,x.tx_hash,x.message_hash,x.lt::numeric,x.query_id::numeric,
    x.amount_nano::numeric,true,true,x.block_seqno)
   ON CONFLICT(account_raw,tx_hash,message_hash,evidence_kind) DO NOTHING;
  SELECT * INTO existing FROM public.marketplace_v3_mainnet_receipts z
   WHERE z.order_id=o.id AND z.evidence_kind=x.evidence_kind AND z.account_raw=x.account_raw
    AND z.tx_hash=x.tx_hash AND z.message_hash=x.message_hash;
  IF NOT FOUND OR existing.lt IS DISTINCT FROM x.lt::numeric
    OR existing.query_id IS DISTINCT FROM x.query_id::numeric OR existing.amount_nano IS DISTINCT FROM x.amount_nano::numeric
    OR existing.block_seqno IS DISTINCT FROM x.block_seqno OR NOT existing.tx_success OR NOT existing.recipient_finalized
    OR EXISTS(SELECT 1 FROM public.marketplace_v3_mainnet_receipts z
       WHERE z.order_id=o.id AND z.evidence_kind=x.evidence_kind AND z.id<>existing.id)
  THEN RAISE EXCEPTION 'Conflicting immutable Mainnet completed-order receipt'; END IF;
 END LOOP;
 IF cardinality(seen)<>expected_count OR nft_hash IS NULL OR
    NOT (seen @> ARRAY['nft_delivery','seller_payout','reserve_refund_receipt','reserve_attestation']::text[]) OR
    (('platform_payout'=ANY(seen)) IS DISTINCT FROM (fee_amount>0)) OR
    (fee_amount=0 AND EXISTS(SELECT 1 FROM public.marketplace_v3_mainnet_receipts z WHERE z.order_id=o.id AND z.evidence_kind='platform_payout')) OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_s09_finalize_verified_completed_order(uuid,text,text,jsonb)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_finalize_verified_completed_order(uuid,text,text,jsonb) TO service_role;
COMMENT ON FUNCTION public.mainnet_s09_finalize_verified_completed_order(uuid,text,text,jsonb)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

COMMIT;
