-- S09 payment-only finality promotion. Existing TON mainnet order and receipt rows
-- are preserved. No wallet signing, broadcast, or order-wide completion.
-- The service-role caller MUST first independently authenticate BOTH buyer
-- and Marketplace transactions using official pinned Mainnet Lite Client.
-- This RPC protects the irreversible DB transition, not proof verification.
CREATE OR REPLACE FUNCTION public.mainnet_s09_finalize_verified_payment(
 p_marketplace_raw text,
 p_chain_order_id text,
 p_chain_product_id text,
 p_payment_query_id text,
 p_buyer_wallet_raw text,
 p_payment_tx_hash text,
 p_inbound_message_hash text,
 p_payment_tx_lt text,
 p_payment_masterchain_seqno bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  row_id uuid;
  current_payment_state text;
  current_payment_hash text;
  receipt_id bigint;
  receipt_finalized boolean;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN
   RAISE EXCEPTION 'S09 Mainnet finality requires service role';
 END IF;
 IF p_marketplace_raw !~ '^0:[0-9a-f]{64}$'
    OR p_buyer_wallet_raw !~ '^0:[0-9a-f]{64}$'
    OR p_payment_tx_hash !~ '^[0-9a-f]{64}$'
    OR p_inbound_message_hash !~ '^[0-9a-f]{64}$'
    OR p_chain_order_id !~ '^[1-9][0-9]{0,19}$'
    OR p_chain_product_id !~ '^[1-9][0-9]{0,19}$'
    OR p_payment_query_id !~ '^[1-9][0-9]{0,19}$'
    OR p_chain_order_id::numeric > 18446744073709551615
    OR p_chain_product_id::numeric > 18446744073709551615
    OR p_payment_query_id::numeric > 18446744073709551615
    OR p_payment_tx_lt !~ '^[1-9][0-9]{0,19}$'
    OR p_payment_tx_lt::numeric > 18446744073709551615
    OR p_payment_masterchain_seqno IS NULL OR p_payment_masterchain_seqno <= 0
 THEN RAISE EXCEPTION 'Unpinned S09 verified payment claim'; END IF;

 SELECT id, payment_state, payment_tx_hash
 INTO row_id,current_payment_state,current_payment_hash
 FROM public.marketplace_v3_mainnet_orders
 WHERE network_global_id = -239 AND marketplace_raw = p_marketplace_raw
   AND chain_order_id = p_chain_order_id::numeric
   AND chain_product_id = p_chain_product_id::numeric
   AND payment_query_id = p_payment_query_id::numeric
   AND buyer_wallet_raw = p_buyer_wallet_raw
 FOR UPDATE;

 IF row_id IS NULL
    OR current_payment_state NOT IN ('observed','finalized')
    OR current_payment_hash IS DISTINCT FROM p_payment_tx_hash THEN
    RAISE EXCEPTION 'S09 indexed payment identity/state conflict';
 END IF;

 SELECT id,recipient_finalized INTO receipt_id,receipt_finalized
 FROM public.marketplace_v3_mainnet_receipts
 WHERE order_id=row_id AND evidence_kind='payment_inbound'
   AND account_raw=p_marketplace_raw AND tx_hash=p_payment_tx_hash
   AND message_hash=p_inbound_message_hash
   AND lt=p_payment_tx_lt::numeric
   AND tx_success IS TRUE
 FOR UPDATE;
 IF receipt_id IS NULL THEN
   RAISE EXCEPTION 'S09 exact indexed inbound payment receipt absent';
 END IF;
 IF EXISTS (
   SELECT 1 FROM public.marketplace_v3_mainnet_receipts
   WHERE order_id=row_id AND evidence_kind='payment_inbound'
     AND id<>receipt_id
 ) THEN RAISE EXCEPTION 'S09 multiple indexed payment receipts'; END IF;

 -- Only the already independently verified exact transaction can be
 -- promoted. Strict CAS means a failed/duplicate invocation cannot reset
 -- later NFT/reserve/settlement states or replace a historical receipt.
 UPDATE public.marketplace_v3_mainnet_receipts
 SET recipient_finalized=TRUE,
     block_seqno=p_payment_masterchain_seqno
 WHERE id=receipt_id
   AND (recipient_finalized=FALSE OR
        (recipient_finalized=TRUE AND block_seqno=p_payment_masterchain_seqno));
 IF NOT FOUND THEN
   RAISE EXCEPTION 'S09 conflicting payment finality checkpoint';
 END IF;
 UPDATE public.marketplace_v3_mainnet_orders
 SET payment_state='finalized',updated_at=now()
 WHERE id=row_id AND payment_state='observed';
 RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.mainnet_s09_finalize_verified_payment(
 text,text,text,text,text,text,text,text,bigint
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_finalize_verified_payment(
 text,text,text,text,text,text,text,text,bigint
) TO service_role;
COMMENT ON FUNCTION public.mainnet_s09_finalize_verified_payment(
 text,text,text,text,text,text,text,text,bigint
) IS 'S09 payment-only, proof-prevalidated atomic finalization. Not transaction authentication, signing, delivery, payout or refund.';
