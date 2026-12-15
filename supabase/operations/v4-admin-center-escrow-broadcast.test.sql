BEGIN;
-- Disposable fixtures in v4_ops_ci, not production records.
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0),marketplace_query_id numeric(20,0),escrow_id numeric(20,0),created_at timestamptz,chain_verified_at timestamptz,name text,type text);
CREATE TABLE public.v4_manual_listing_versions(product_id uuid,version integer,currency text,price_nano numeric,nft_address text,admitted_at timestamptz);
CREATE TABLE public.v4_trade_order_ledger(source_order_id text,listing_ref text,source text,network_global_id integer,accounting_state text,currency text,verified_sale_nano numeric,evidence_observed_at timestamptz);
INSERT INTO public.products VALUES('90000000-0000-0000-0000-000000000001',200,'listed','escrowed','escrow','fixed_price','TON','0:'||repeat('a',64),'0:'||repeat('b',64),'{"v3_mainnet_product_id":"5","v3_mainnet_marketplace_address":"EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"}','0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5',5,2026120632,5,now()-interval '75 minutes',now()-interval '75 minutes');
DO $test$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours') WHERE event_key='escrow-listing:90000000-0000-0000-0000-000000000001' AND amount_nano=200000000000 AND kind='listing';
 IF n<>1 THEN RAISE EXCEPTION 'verified escrow listing omitted';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '1 hour')) THEN RAISE EXCEPTION 'before-enable listing accepted';END IF;
 UPDATE public.products SET status='delisted';
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours')) THEN RAISE EXCEPTION 'delisted listing accepted';END IF;
 UPDATE public.products SET status='listed',chain_status='pending';
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours')) THEN RAISE EXCEPTION 'unverified escrow accepted';END IF;
 UPDATE public.products SET chain_status='escrowed',marketplace_contract_address='0:'||repeat('c',64);
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours')) THEN RAISE EXCEPTION 'unapproved contract accepted';END IF;
 UPDATE public.products SET marketplace_contract_address='0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5',escrow_id=NULL;
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours')) THEN RAISE EXCEPTION 'missing custody accepted';END IF;
 UPDATE public.products SET escrow_id=5,chain_verified_at=NULL;
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours')) THEN RAISE EXCEPTION 'missing verification time accepted';END IF;
 UPDATE public.products SET chain_verified_at=created_at,product_metadata='{"v3_mainnet_product_id":"6","v3_mainnet_marketplace_address":"EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"}';
 IF EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours')) THEN RAISE EXCEPTION 'mismatched product accepted';END IF;
 -- Existing manual and verified-sale paths remain functional.
 UPDATE public.products SET delivery_mode='manual';
 INSERT INTO public.v4_manual_listing_versions VALUES('90000000-0000-0000-0000-000000000001',1,'GRAM',200000000000,'0:'||repeat('a',64),now());
 INSERT INTO public.v4_trade_order_ledger VALUES('fixture-sale','90000000-0000-0000-0000-000000000001','fixed',-239,'verified_mainnet_sale','GRAM',200000000000,now());
 IF (SELECT count(*) FROM v4_ops_private.trade_broadcast_candidates(now()-interval '2 hours'))<>2 THEN RAISE EXCEPTION 'existing broadcast sources changed';END IF;
 IF has_function_privilege('anon','public.v4_ops_trade_broadcast_tick()','EXECUTE') OR has_function_privilege('authenticated','public.v4_ops_trade_broadcast_authorize(uuid,boolean)','EXECUTE') THEN RAISE EXCEPTION 'unexpected broadcast grant';END IF;
END $test$;
DO $links$
DECLARE target uuid:='90000000-0000-0000-0000-000000000001';other uuid:='90000000-0000-0000-0000-000000000002';
BEGIN
 UPDATE public.products SET name='@Svip221',type='username',status='listed' WHERE id=target;
 IF v4_ops_private.trade_broadcast_product_url(target,'listing')<>'https://freegment.com/username/svip221' THEN RAISE EXCEPTION 'friendly link missing';END IF;
 IF v4_ops_private.trade_broadcast_product_url(target,'sale')<>'https://freegment.com/product/'||target::text THEN RAISE EXCEPTION 'sale link changed';END IF;
 INSERT INTO public.products(id,name,type,status,listing_kind) VALUES(other,'svip221','username','listed','fixed_price');
 IF v4_ops_private.trade_broadcast_product_url(target,'listing')<>'https://freegment.com/product/'||target::text THEN RAISE EXCEPTION 'ambiguous alias accepted';END IF;
 UPDATE public.products SET status='sold' WHERE id=other;
 IF v4_ops_private.trade_broadcast_product_url(target,'listing')<>'https://freegment.com/username/svip221' THEN RAISE EXCEPTION 'sold row blocks active alias';END IF;
 UPDATE public.products SET name='@invalid/name' WHERE id=target;
 IF v4_ops_private.trade_broadcast_product_url(target,'listing')<>'https://freegment.com/product/'||target::text THEN RAISE EXCEPTION 'invalid alias accepted';END IF;
END $links$;
DO $compact$
BEGIN
 IF has_function_privilege('anon','public.v4_ops_trade_broadcast_content(uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.v4_ops_trade_broadcast_content(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'unsafe compact content grant';END IF;
 BEGIN PERFORM public.v4_ops_trade_broadcast_content(gen_random_uuid(),gen_random_uuid());RAISE EXCEPTION 'unclaimed content allowed';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'NOTICE_NOT_AUTHORIZED' THEN RAISE;END IF;END;
END $compact$;
ROLLBACK;
