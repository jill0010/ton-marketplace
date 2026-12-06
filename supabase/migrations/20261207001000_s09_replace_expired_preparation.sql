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
 IF EXISTS (SELECT 1 FROM public.mainnet_s09_settlement_attempts WHERE order_id=p_order_id)
    OR EXISTS (SELECT 1 FROM public.mainnet_s09_wallet_submission_gate WHERE order_id=p_order_id)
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
