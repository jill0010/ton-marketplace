-- Local-only after all 18 original source steps, before managed writer/reader.
-- No fund-bearing RPCs called; only catalog checks and synthetic relisting
-- uniqueness regression in a rollback-only transaction.
DO $foundation_post$
DECLARE n text; oid_rel oid; nfunc integer; r record;
BEGIN
 FOREACH n IN ARRAY ARRAY[
  'public.products','public.ton_proof_challenges','private.wallet_identities',
  'private.wallet_identity_sessions','public.manual_product_orders',
  'public.marketplace_v3_mainnet_orders','public.marketplace_v3_mainnet_receipts',
  'public.marketplace_v3_mainnet_settlement_progress','public.mainnet_s09_settlement_attempts',
  'public.mainnet_s09_wallet_submission_gate','public.marketplace_v3_mainnet_payment_proof_bindings',
  'public.marketplace_v3_mainnet_purchase_intents'] LOOP
  oid_rel:=to_regclass(n);
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=oid_rel AND relkind='r' AND relrowsecurity)
  THEN RAISE EXCEPTION 'W03_FOUNDATION_RLS_OR_RELATION_MISSING: %',n; END IF;
 END LOOP;
 -- These are the specifically private S09/identity relations. The legacy
 -- products/manual-order policies are separate; this does not approve them.
 FOREACH n IN ARRAY ARRAY['private.wallet_identities','private.wallet_identity_sessions',
  'public.marketplace_v3_mainnet_orders','public.marketplace_v3_mainnet_receipts',
  'public.marketplace_v3_mainnet_settlement_progress','public.mainnet_s09_settlement_attempts',
  'public.mainnet_s09_wallet_submission_gate','public.marketplace_v3_mainnet_payment_proof_bindings',
  'public.marketplace_v3_mainnet_purchase_intents'] LOOP
  IF has_table_privilege('anon',n,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_table_privilege('authenticated',n,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege('anon',n,'SELECT,INSERT,UPDATE,REFERENCES')
  OR has_any_column_privilege('authenticated',n,'SELECT,INSERT,UPDATE,REFERENCES')
  THEN RAISE EXCEPTION 'W03_FOUNDATION_UNEXPECTED_BROWSER_ACL: %',n; END IF;
  EXECUTE format('SELECT count(*) FROM %s',n) INTO nfunc;
  IF nfunc<>0 THEN RAISE EXCEPTION 'W03_FOUNDATION_UNEXPECTED_ROWS'; END IF;
 END LOOP;
 FOR r IN SELECT unnest(ARRAY[
  'bind_verified_ton_wallet_identity','get_current_ton_wallet_identity',
  'mainnet_s09_claim_wallet_submission','mainnet_s09_finalize_verified_payment',
  'mainnet_s09_bind_chain_order_intent','mainnet_s09_replace_expired_preparation',
  'mainnet_s09_finalize_verified_completed_order']) AS name LOOP
  SELECT count(*) INTO nfunc FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
  WHERE s.nspname='public' AND p.proname=r.name
   AND has_function_privilege('service_role',p.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
   AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE');
  IF nfunc<>1 THEN RAISE EXCEPTION 'W03_FOUNDATION_SERVICE_RPC_MISSING_OR_ACL: %',r.name; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.mainnet_s09_settlement_attempts'::regclass
     AND tgname='mainnet_s09_settlement_attempt_immutable' AND tgenabled<>'D')
 OR to_regclass('public.products_nft_item_address_unique') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public.products_nft_item_active_unique')
      AND i.indrelid='public.products'::regclass AND i.indisunique AND i.indisvalid AND i.indpred IS NOT NULL)
 THEN RAISE EXCEPTION 'W03_FOUNDATION_HISTORY_SCHEMA_DRIFT'; END IF;
END $foundation_post$;
BEGIN;
-- Same NFT may have sold and delisted history and one active listing. Two
-- active rows for the same NFT and the same marketplace/product are denied.
INSERT INTO public.products(id,type,price,currency,status,nft_item_address,marketplace_contract_address,marketplace_product_id)
VALUES
 ('f2000000-0000-4000-8000-000000000001','username',1,'GRAM','sold','0:'||repeat('f',64),'0:'||repeat('a',64),1),
 ('f2000000-0000-4000-8000-000000000002','username',1,'GRAM','delisted','0:'||repeat('f',64),'0:'||repeat('a',64),2),
 ('f2000000-0000-4000-8000-000000000003','username',1,'GRAM','listed','0:'||repeat('f',64),'0:'||repeat('a',64),3);
DO $history$
BEGIN
 BEGIN
  INSERT INTO public.products(id,type,price,currency,status,nft_item_address,marketplace_contract_address,marketplace_product_id)
  VALUES ('f2000000-0000-4000-8000-000000000004','username',1,'GRAM','listed','0:'||repeat('f',64),'0:'||repeat('a',64),4);
  RAISE EXCEPTION 'W03_FOUNDATION_DUPLICATE_ACTIVE_ACCEPTED';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO public.products(id,type,price,currency,status,nft_item_address,marketplace_contract_address,marketplace_product_id)
  VALUES ('f2000000-0000-4000-8000-000000000005','username',1,'GRAM','sold','0:'||repeat('e',64),'0:'||repeat('a',64),3);
  RAISE EXCEPTION 'W03_FOUNDATION_DUPLICATE_CHAIN_PRODUCT_ACCEPTED';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
END $history$;
ROLLBACK;
