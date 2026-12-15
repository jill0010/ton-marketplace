BEGIN;
-- Disposable isolated fixtures: never insert these into production.
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric,marketplace_query_id numeric,escrow_id numeric,created_at timestamptz,chain_verified_at timestamptz);
-- Reuse the order fixture installed by the earlier Admin Center source tests.
-- These extra columns exist in production; ALTER is rolled back with this test.
ALTER TABLE public.marketplace_v3_mainnet_orders ADD COLUMN buyer_wallet_raw text,ADD COLUMN seller_wallet_raw text,ADD COLUMN nft_item_raw text,ADD COLUMN price_nano numeric;
CREATE TABLE public.v4_trade_order_ledger(source_order_id text,listing_ref text,source text,network_global_id integer,accounting_state text,currency text,verified_sale_nano numeric,evidence_observed_at timestamptz);
ALTER TABLE public.ads_charges ADD COLUMN campaign_id uuid,ADD COLUMN kind text,ADD COLUMN amount_nano bigint,ADD COLUMN paid_nano bigint,ADD COLUMN coupon_nano bigint,ADD COLUMN created_at timestamptz;
ALTER TABLE public.ads_campaigns ADD COLUMN IF NOT EXISTS wallet_raw text;
CREATE TABLE public.ads_view_receipts(id uuid PRIMARY KEY,campaign_id uuid,issued_at timestamptz,visible_at timestamptz,clicked_at timestamptz,rejected_at timestamptz,viewer_wallet text);
INSERT INTO public.products VALUES('91000000-0000-0000-0000-000000000001',2,'listed','escrowed','escrow','fixed_price','TON','0:'||repeat('a',64),'0:'||repeat('b',64),'{"v3_mainnet_product_id":"5","v3_mainnet_marketplace_address":"EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"}','0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5',5,6,7,now()-interval '2 hours',now()-interval '2 hours');
INSERT INTO public.marketplace_v3_mainnet_orders(id,network_global_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,price_nano) VALUES('91000000-0000-0000-0000-000000000002',-239,'0:'||repeat('c',64),'0:'||repeat('b',64),'0:'||repeat('a',64),2000000000);
INSERT INTO public.v4_trade_order_ledger VALUES('91000000-0000-0000-0000-000000000002','91000000-0000-0000-0000-000000000001','fixed',-239,'verified_mainnet_sale','GRAM',2000000000,now()-interval '1 hour');
DO $test$ DECLARE l uuid:='91000000-0000-0000-0000-000000000001';s uuid:='91000000-0000-0000-0000-000000000002'; BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('first_listing',l)) THEN RAISE EXCEPTION 'valid listing rejected';END IF;
 UPDATE public.products SET chain_status='pending' WHERE id=l;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('first_listing',l)) THEN RAISE EXCEPTION 'unverified listing accepted';END IF;
 UPDATE public.products SET chain_status='escrowed' WHERE id=l;
 INSERT INTO public.products SELECT '91000000-0000-0000-0000-000000000003',price,status,chain_status,delivery_mode,listing_kind,currency,nft_item_address,seller_wallet_raw,product_metadata,marketplace_contract_address,marketplace_product_id,marketplace_query_id,escrow_id,created_at-interval '1 day',chain_verified_at-interval '1 day' FROM public.products WHERE id=l;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('first_listing',l)) THEN RAISE EXCEPTION 'relisting accepted';END IF;
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('first_settled_sale',s)) THEN RAISE EXCEPTION 'valid sale rejected';END IF;
 UPDATE public.v4_trade_order_ledger SET accounting_state='unverified_or_incomplete';
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('first_settled_sale',s)) THEN RAISE EXCEPTION 'unsettled sale accepted';END IF;
 UPDATE public.v4_trade_order_ledger SET accounting_state='verified_mainnet_sale';
 UPDATE public.marketplace_v3_mainnet_orders SET buyer_wallet_raw=seller_wallet_raw WHERE id=s;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('first_settled_sale',s)) THEN RAISE EXCEPTION 'self-sale accepted';END IF;
 IF has_function_privilege('authenticated','v4_ops_private.growth_discover_legacy(uuid,bigint,integer,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'legacy discovery exposed';END IF;
END $test$;
-- Use the existing CI campaign/account fixture schema, with an actual CPC
-- receipt and matching immutable ledger entry; no grant row is created.
INSERT INTO public.ads_campaigns(id,wallet_raw,status) VALUES('91000000-0000-0000-0000-000000000004','0:'||repeat('d',64),'active');
INSERT INTO public.ads_charges(id,wallet_raw,gift_nano,campaign_id,kind,amount_nano,paid_nano,coupon_nano,created_at) VALUES('91000000-0000-0000-0000-000000000005','0:'||repeat('d',64),0,'91000000-0000-0000-0000-000000000004','cpc',100,100,0,now()-interval '1 minute');
INSERT INTO public.ads_ledger(request_id,wallet_raw,kind,amount_nano) VALUES('91000000-0000-0000-0000-000000000005','0:'||repeat('d',64),'cpc',100);
INSERT INTO public.ads_view_receipts VALUES('91000000-0000-0000-0000-000000000005','91000000-0000-0000-0000-000000000004',now()-interval '3 minutes',now()-interval '2 minutes',now()-interval '1 minute',NULL,'0:'||repeat('e',64));
DO $test$ DECLARE x uuid:='91000000-0000-0000-0000-000000000005'; BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_valid_spend',x)) THEN RAISE EXCEPTION 'valid paid CPC rejected';END IF;
 UPDATE public.ads_charges SET paid_nano=0,gift_nano=100 WHERE id=x;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_valid_spend',x)) THEN RAISE EXCEPTION 'gift-only spend accepted';END IF;
 UPDATE public.ads_charges SET paid_nano=100,gift_nano=0 WHERE id=x;
 UPDATE public.ads_view_receipts SET rejected_at=now() WHERE id=x;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_valid_spend',x)) THEN RAISE EXCEPTION 'rejected click accepted';END IF;
END $test$;
ROLLBACK;
