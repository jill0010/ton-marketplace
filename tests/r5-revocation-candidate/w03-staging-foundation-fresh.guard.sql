-- Local disposable native foundation only: fail before any app DDL.
-- System catalogs only; no Auth/business rows, no changes to managed roles.
DO $foundation_fresh$
DECLARE n text;
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' OR session_user<>'postgres'
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('auth.users') AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('auth.sessions') AND relrowsecurity)
 THEN RAISE EXCEPTION 'W03_FOUNDATION_NATIVE_REQUIRED'; END IF;
 FOREACH n IN ARRAY ARRAY[
  'public.products','public.ton_proof_challenges','private.wallet_identities','private.wallet_identity_sessions',
  'public.manual_product_orders','public.manual_product_order_logs',
  'public.marketplace_v3_mainnet_orders','public.marketplace_v3_mainnet_receipts',
  'public.marketplace_v3_mainnet_settlement_progress','public.mainnet_s09_settlement_attempts',
  'public.mainnet_s09_wallet_submission_gate','public.marketplace_v3_mainnet_payment_proof_bindings',
  'public.marketplace_v3_mainnet_purchase_intents',
  'public.products_nft_item_address_unique','public.products_nft_item_active_unique',
  'public.w03_v3_intents_wallet_recent_idx','public.w03_v3_status_bound_requester_idx'] LOOP
  IF to_regclass(n) IS NOT NULL THEN RAISE EXCEPTION 'W03_FOUNDATION_COLLISION'; END IF;
 END LOOP;
 IF to_regnamespace('w03_managed_auth_private') IS NOT NULL
 OR to_regnamespace('w03_v3_buyer_private') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('w03_v3_buyer_writer','w03_v3_status_reader'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
    WHERE s.nspname='public' AND p.proname IN ('bind_verified_ton_wallet_identity',
    'get_current_ton_wallet_identity','mainnet_s09_claim_wallet_submission','mainnet_s09_finalize_verified_payment',
    'mainnet_s09_bind_chain_order_intent','mainnet_s09_replace_expired_preparation',
    'mainnet_s09_finalize_verified_completed_order','mainnet_s09_reject_attempt_mutation',
    'w03_v3_catalog_snapshot','w03_v3_prepare_unsigned','w03_v3_order_status_snapshot'))
 THEN RAISE EXCEPTION 'W03_FOUNDATION_COLLISION'; END IF;
END $foundation_fresh$;
