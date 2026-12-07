-- Candidate V4: a one-time wallet request claim, not a payment or finality record.
-- No change to existing V3 rows or payment/settlement permissions.
ALTER TABLE public.marketplace_v3_mainnet_purchase_intents
  ADD COLUMN IF NOT EXISTS wallet_requested_at timestamptz;
COMMENT ON COLUMN public.marketplace_v3_mainnet_purchase_intents.wallet_requested_at IS
  'V4 one-time wallet request claim. Does not certify broadcast, payment or chain finality. Never reset based solely on browser reports.';

-- Still-unapplied V4 candidate migration. V4 IDs cannot collide with V3 IDs.
CREATE TABLE IF NOT EXISTS public.mainnet_v4_settlement_attempts (
 network_global_id integer NOT NULL DEFAULT -239 CHECK(network_global_id=-239),
 marketplace_raw text NOT NULL CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$' AND marketplace_raw NOT IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f')),
 chain_order_id numeric(20,0) NOT NULL,
 statement_hash text NOT NULL CHECK(statement_hash ~ '^[0-9a-f]{64}$'),
 vault_raw text NOT NULL CHECK(vault_raw ~ '^0:[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(network_global_id,marketplace_raw,chain_order_id),
 FOREIGN KEY(network_global_id,marketplace_raw,chain_order_id) REFERENCES public.marketplace_v3_mainnet_orders(network_global_id,marketplace_raw,chain_order_id)
);
ALTER TABLE public.mainnet_v4_settlement_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mainnet_v4_settlement_attempts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.mainnet_v4_settlement_attempts TO service_role;
CREATE TRIGGER mainnet_v4_settlement_attempt_immutable BEFORE UPDATE OR DELETE ON public.mainnet_v4_settlement_attempts
 FOR EACH ROW EXECUTE FUNCTION public.mainnet_s09_reject_attempt_mutation();
CREATE TABLE IF NOT EXISTS public.marketplace_v4_mainnet_finalized_fees (
 order_id uuid PRIMARY KEY REFERENCES public.marketplace_v3_mainnet_orders(id) ON DELETE RESTRICT,
 fee_bps integer NOT NULL CHECK(fee_bps BETWEEN 0 AND 500),
 platform_fee_nano numeric(36,0) NOT NULL CHECK(platform_fee_nano>=0),
 seller_proceeds_nano numeric(36,0) NOT NULL CHECK(seller_proceeds_nano>0),
 marketplace_code_hash text NOT NULL CHECK(marketplace_code_hash ~ '^[0-9a-f]{64}$'),
 statement_hash text NOT NULL CHECK(statement_hash ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.marketplace_v4_mainnet_finalized_fees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_v4_mainnet_finalized_fees FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.marketplace_v4_mainnet_finalized_fees TO service_role;
CREATE TRIGGER mainnet_v4_finalized_fee_immutable BEFORE UPDATE OR DELETE ON public.marketplace_v4_mainnet_finalized_fees
 FOR EACH ROW EXECUTE FUNCTION public.mainnet_s09_reject_attempt_mutation();

-- The existing scoped VPS proof worker is the trust boundary for raw
-- MC/shard/transaction authentication. This RPC only persists its exact,
-- independently verified, order-bound receipts in one atomic transition.
-- No wallet transaction, signing credential, lock reset or release switch.
CREATE OR REPLACE FUNCTION public.mainnet_v4_finalize_verified_completed_order(
 p_order_id uuid,p_marketplace_raw text,p_statement_hash text,p_receipts jsonb,p_fee_snapshot jsonb,p_treasury_raw text,p_code_hash text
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
 fee numeric;
 bps integer;
 expected_count integer;
 seen text[]:=ARRAY[]::text[];
 hashes text[]:=ARRAY[]::text[];
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role'
    OR p_marketplace_raw IS NULL OR p_marketplace_raw !~ '^0:[0-9a-f]{64}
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
 bps:=(p_fee_snapshot->>'feeBps')::integer;
 IF bps NOT BETWEEN 0 AND 500 THEN RAISE EXCEPTION 'Invalid V4 fee rate'; END IF;
 fee:=floor(o.price_nano*bps/10000);
 expected_count:=CASE WHEN fee=0 THEN 4 ELSE 5 END;
 IF jsonb_array_length(p_receipts)<>expected_count
    OR p_fee_snapshot->>'platformFeeNano' IS DISTINCT FROM fee::text
    OR p_fee_snapshot->>'sellerProceedsNano' IS DISTINCT FROM (o.price_nano-fee)::text
    OR p_fee_snapshot->>'platformReceiptRequired' IS DISTINCT FROM (fee>0)::text
    OR coalesce(p_fee_snapshot->>'sellerQuery','') !~ '^[1-9][0-9]{0,19}
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_v4_settlement_attempts a
      WHERE a.network_global_id=-239 AND a.marketplace_raw=o.marketplace_raw AND a.chain_order_id=o.chain_order_id AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-fee;
    IF x.query_id IS DISTINCT FROM p_fee_snapshot->>'sellerQuery' THEN RAISE EXCEPTION 'V4 seller query mismatch'; END IF;
   WHEN 'platform_payout' THEN expected_account:=p_treasury_raw;expected_amount:=fee;
    IF fee=0 OR x.query_id IS DISTINCT FROM p_fee_snapshot->>'platformQuery' THEN RAISE EXCEPTION 'V4 platform query mismatch'; END IF;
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
    (fee>0 AND NOT ('platform_payout'=ANY(seen))) OR
    (fee=0 AND 'platform_payout'=ANY(seen)) OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 INSERT INTO public.marketplace_v4_mainnet_finalized_fees(order_id,fee_bps,platform_fee_nano,seller_proceeds_nano,marketplace_code_hash,statement_hash)
 VALUES(o.id,bps,fee,o.price_nano-fee,p_code_hash,p_statement_hash);
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_marketplace_raw IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f')
    OR p_treasury_raw IS NULL OR p_treasury_raw !~ '^0:[0-9a-f]{64}
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_statement_hash IS NULL
    OR jsonb_typeof(p_fee_snapshot) IS DISTINCT FROM 'object'
    OR (p_fee_snapshot->>'feeBps') IS NULL OR (p_fee_snapshot->>'feeBps') !~ '^(0|[1-9][0-9]{0,2})
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR coalesce(p_fee_snapshot->>'platformQuery','') !~ '^[1-9][0-9]{0,19}
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_marketplace_raw IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f')
    OR p_treasury_raw IS NULL OR p_treasury_raw !~ '^0:[0-9a-f]{64}
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_statement_hash IS NULL
    OR jsonb_typeof(p_fee_snapshot) IS DISTINCT FROM 'object'
    OR (p_fee_snapshot->>'feeBps') IS NULL OR (p_fee_snapshot->>'feeBps') !~ '^(0|[1-9][0-9]{0,2})
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_fee_snapshot->>'sellerQuery'=p_fee_snapshot->>'platformQuery'
 THEN RAISE EXCEPTION 'V4 fee snapshot mismatch'; END IF;
 IF fee=0 AND EXISTS(SELECT 1 FROM public.marketplace_v3_mainnet_receipts WHERE order_id=o.id AND evidence_kind='platform_payout')
 THEN RAISE EXCEPTION 'Conflicting zero-fee receipt'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_marketplace_raw IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f')
    OR p_treasury_raw IS NULL OR p_treasury_raw !~ '^0:[0-9a-f]{64}
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_statement_hash IS NULL
    OR jsonb_typeof(p_fee_snapshot) IS DISTINCT FROM 'object'
    OR (p_fee_snapshot->>'feeBps') IS NULL OR (p_fee_snapshot->>'feeBps') !~ '^(0|[1-9][0-9]{0,2})
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';

    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_receipts)<>5
 THEN RAISE EXCEPTION 'Invalid scoped Mainnet completed-order claim'; END IF;
 SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
  WHERE id=p_order_id AND network_global_id=-239 AND marketplace_raw=p_marketplace_raw FOR UPDATE;
 IF NOT FOUND OR o.payment_state<>'finalized' OR o.settlement_state<>'observed'
    OR o.nft_delivery_state NOT IN ('unverified','observed')
    OR o.reserve_state NOT IN ('unverified','allocated','in_flight','refunded')
    OR o.reserve_nano<>200000000
 THEN RAISE EXCEPTION 'Mainnet completed-order phase conflict'; END IF;
 SELECT * INTO p FROM public.marketplace_v3_mainnet_settlement_progress
  WHERE network_global_id=-239 AND marketplace_raw=o.marketplace_raw AND chain_order_id=o.chain_order_id FOR UPDATE;
 IF NOT FOUND OR p.stage<>'vault_observed_unfinalized' OR p.statement_hash IS DISTINCT FROM p_statement_hash
    OR NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts a
      WHERE a.order_id=o.chain_order_id::text AND a.statement_hash=p_statement_hash AND a.vault_raw=p.vault_raw)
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
   WHEN 'seller_payout' THEN expected_account:=o.seller_wallet_raw;expected_amount:=o.price_nano-floor(o.price_nano*3/100);
   WHEN 'platform_payout' THEN expected_account:='0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7';expected_amount:=floor(o.price_nano*3/100);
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
 IF cardinality(seen)<>5 OR nft_hash IS NULL OR
    (o.nft_delivery_tx_hash IS NOT NULL AND o.nft_delivery_tx_hash<>nft_hash)
 THEN RAISE EXCEPTION 'Incomplete Mainnet completed-order receipt set'; END IF;
 UPDATE public.marketplace_v3_mainnet_orders SET nft_delivery_state='finalized',
  nft_delivery_tx_hash=nft_hash,reserve_state='refunded',settlement_state='finalized',updated_at=now()
 WHERE id=o.id AND payment_state='finalized' AND settlement_state='observed';
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text) TO service_role;
COMMENT ON FUNCTION public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)
 IS 'Atomic completed-order projection from trusted native proof worker; no wallet permission, transaction or lock reset.';


-- Shared wallet lane retains the existing row, seqno and advisory lock.
-- Legacy order ID FK cannot represent a V4 attempt. Both version-specific
-- attempt inserts and the shared lane update occur in one transaction.
ALTER TABLE public.mainnet_s09_wallet_submission_gate
 ADD COLUMN marketplace_raw text NOT NULL DEFAULT '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5'
 CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$');
ALTER TABLE public.mainnet_s09_wallet_submission_gate
 DROP CONSTRAINT mainnet_s09_wallet_submission_gate_order_id_fkey,
 DROP CONSTRAINT mainnet_s09_wallet_submission_gate_order_id_key;

CREATE OR REPLACE FUNCTION public.mainnet_v4_claim_shared_wallet_submission(
 p_wallet_raw text,p_marketplace_raw text,p_order_id text,p_statement_hash text,
 p_vault_raw text,p_wallet_seqno bigint,p_previous_marketplace_raw text,
 p_previous_order_id text,p_previous_statement_hash text
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
 previous public.mainnet_s09_wallet_submission_gate%ROWTYPE;
 legacy constant text := '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5';
BEGIN
 IF current_user <> 'service_role' OR p_wallet_raw IS DISTINCT FROM '0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503'
 OR p_marketplace_raw IS NULL OR p_marketplace_raw !~ '^0:[0-9a-f]{64}$'
 OR p_marketplace_raw='0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f'
 OR p_order_id IS NULL OR p_order_id !~ '^[1-9][0-9]{0,19}$'
 OR p_wallet_seqno IS NULL OR p_wallet_seqno NOT BETWEEN 0 AND 4294967295
 OR p_statement_hash IS NULL OR p_statement_hash !~ '^[0-9a-f]{64}$'
 OR p_vault_raw IS NULL OR p_vault_raw !~ '^0:[0-9a-f]{64}$'
 THEN RETURN FALSE; END IF;
 IF p_order_id::numeric>18446744073709551615 THEN RETURN FALSE; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(1796491564,3909);
 SELECT * INTO previous FROM public.mainnet_s09_wallet_submission_gate WHERE wallet_raw=p_wallet_raw FOR UPDATE;
 IF FOUND THEN
  IF p_previous_marketplace_raw IS DISTINCT FROM previous.marketplace_raw OR p_previous_order_id IS DISTINCT FROM previous.order_id
   OR p_previous_statement_hash IS DISTINCT FROM previous.statement_hash OR p_wallet_seqno<>previous.wallet_seqno+1
   OR (p_marketplace_raw=previous.marketplace_raw AND p_order_id=previous.order_id) THEN RETURN FALSE; END IF;
 ELSE
  IF p_previous_marketplace_raw IS NOT NULL OR p_previous_order_id IS NOT NULL OR p_previous_statement_hash IS NOT NULL THEN RETURN FALSE; END IF;
 END IF;
 IF p_marketplace_raw=legacy THEN
  INSERT INTO public.mainnet_s09_settlement_attempts(order_id,statement_hash,vault_raw,submission_state)
  VALUES(p_order_id,p_statement_hash,p_vault_raw,'attempt_uncertain');
 ELSE
  -- A V4 claim requires native payment promotion and exact prepared progress.
  PERFORM 1 FROM public.marketplace_v3_mainnet_orders o
   JOIN public.marketplace_v3_mainnet_settlement_progress p
    ON p.network_global_id=o.network_global_id AND p.marketplace_raw=o.marketplace_raw AND p.chain_order_id=o.chain_order_id
   WHERE o.network_global_id=-239 AND o.marketplace_raw=p_marketplace_raw AND o.chain_order_id=p_order_id::numeric
    AND o.payment_state='finalized' AND o.settlement_state IN ('unverified','pending')
    AND p.stage='prepared_only' AND p.statement_hash=p_statement_hash AND p.vault_raw=p_vault_raw
   FOR UPDATE OF o,p;
  IF NOT FOUND THEN RETURN FALSE; END IF;
  INSERT INTO public.mainnet_v4_settlement_attempts(network_global_id,marketplace_raw,chain_order_id,statement_hash,vault_raw)
   VALUES(-239,p_marketplace_raw,p_order_id::numeric,p_statement_hash,p_vault_raw);
 END IF;
 INSERT INTO public.mainnet_s09_wallet_submission_gate(wallet_raw,marketplace_raw,order_id,statement_hash,vault_raw,wallet_seqno,claimed_at)
 VALUES(p_wallet_raw,p_marketplace_raw,p_order_id,p_statement_hash,p_vault_raw,p_wallet_seqno,now())
 ON CONFLICT(wallet_raw) DO UPDATE SET marketplace_raw=EXCLUDED.marketplace_raw,order_id=EXCLUDED.order_id,
 statement_hash=EXCLUDED.statement_hash,vault_raw=EXCLUDED.vault_raw,wallet_seqno=EXCLUDED.wallet_seqno,claimed_at=EXCLUDED.claimed_at;
 RETURN TRUE;
EXCEPTION WHEN unique_violation THEN RETURN FALSE;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_v4_claim_shared_wallet_submission(text,text,text,text,text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_claim_shared_wallet_submission(text,text,text,text,text,bigint,text,text,text) TO service_role;

-- Old clients can continue only while their previous slot is actually V3.
-- They cannot overwrite a V4 slot or bypass the same wallet-wide lock.
CREATE OR REPLACE FUNCTION public.mainnet_s09_claim_wallet_submission(
 p_wallet_raw text,p_order_id text,p_statement_hash text,p_vault_raw text,p_wallet_seqno bigint,
 p_previous_order_id text DEFAULT NULL,p_previous_statement_hash text DEFAULT NULL
) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT public.mainnet_v4_claim_shared_wallet_submission(p_wallet_raw,
 '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5',p_order_id,p_statement_hash,p_vault_raw,p_wallet_seqno,
 CASE WHEN p_previous_order_id IS NULL THEN NULL ELSE '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5' END,
 p_previous_order_id,p_previous_statement_hash);
$$;
REVOKE ALL ON FUNCTION public.mainnet_s09_claim_wallet_submission(text,text,text,text,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_claim_wallet_submission(text,text,text,text,bigint,text,text) TO service_role;

-- Rotate only the operator progress projection, never a wallet attempt.
-- Use the SAME advisory lock as mainnet_s09_claim_wallet_submission.
CREATE OR REPLACE FUNCTION public.mainnet_v4_replace_expired_preparation(
 p_marketplace_raw text, p_order_id text, p_vault_raw text,
 p_previous_statement_hash text, p_statement_hash text
)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 IF current_user <> 'service_role' OR p_marketplace_raw IS NULL
    OR p_marketplace_raw IN ('0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f')
    OR p_order_id IS NULL OR p_vault_raw IS NULL OR p_previous_statement_hash IS NULL OR p_statement_hash IS NULL
    OR p_marketplace_raw !~ '^0:[0-9a-f]{64}$'
    OR p_order_id !~ '^[1-9][0-9]{0,19}$'
    OR p_order_id::numeric > 18446744073709551615
    OR p_vault_raw !~ '^0:[0-9a-f]{64}$'
    OR p_previous_statement_hash !~ '^[0-9a-f]{64}$'
    OR p_statement_hash !~ '^[0-9a-f]{64}$'
    OR p_previous_statement_hash = p_statement_hash
 THEN RETURN FALSE; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(1796491564, 3909);
 IF EXISTS (SELECT 1 FROM public.mainnet_v4_settlement_attempts WHERE network_global_id=-239 AND marketplace_raw=p_marketplace_raw AND chain_order_id=p_order_id::numeric)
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
REVOKE ALL ON FUNCTION public.mainnet_v4_replace_expired_preparation(text,text,text,text,text)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_v4_replace_expired_preparation(text,text,text,text,text)
 TO service_role;

-- Dedicated oracle wallet; separate from the settlement owner wallet lane.
CREATE TABLE IF NOT EXISTS public.marketplace_v4_oracle_attempts (
 wallet_raw text NOT NULL CHECK(wallet_raw ~ '^0:[0-9a-f]{64}$'),
 wallet_seqno bigint NOT NULL CHECK(wallet_seqno BETWEEN 0 AND 4294967295),
 marketplace_raw text NOT NULL CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$'),
 observed_at_seconds bigint NOT NULL CHECK(observed_at_seconds BETWEEN 1 AND 4294967295),
 rate_micros numeric(10,0) NOT NULL CHECK(rate_micros BETWEEN 10000 AND 1000000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(wallet_raw,wallet_seqno)
);
ALTER TABLE public.marketplace_v4_oracle_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_v4_oracle_attempts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.marketplace_v4_oracle_attempts TO service_role;
CREATE TRIGGER marketplace_v4_oracle_attempt_immutable BEFORE UPDATE OR DELETE ON public.marketplace_v4_oracle_attempts
 FOR EACH ROW EXECUTE FUNCTION public.mainnet_s09_reject_attempt_mutation();
