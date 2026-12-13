BEGIN;
INSERT INTO public.v4_spot_rate_cache VALUES(1,1000000,floor(extract(epoch FROM clock_timestamp()))::bigint);
-- Known valid friendly zero account address and its raw representation.
DO $$ BEGIN
 IF v4_data_internal.nft_raw('EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c') IS DISTINCT FROM '0:'||repeat('0',64)
 OR v4_data_internal.nft_raw('EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9d') IS NOT NULL
 OR v4_data_internal.nft_raw('0:'||repeat('A',64)) IS DISTINCT FROM '0:'||repeat('a',64)
 THEN RAISE EXCEPTION 'address normalization failed'; END IF;
END $$;
SET LOCAL ROLE authenticated;
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,product_metadata)
VALUES('10000000-0000-0000-0000-000000000001',10,'listed','manual','fixed_price','GRAM','EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c','{}');
RESET ROLE;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.v4_auction_business_settings WHERE id=1 AND revision=0 AND drafts_enabled)
 THEN RAISE EXCEPTION 'CI service role cannot read initial auction settings'; END IF;
END $$;
DO $$
DECLARE a jsonb:=jsonb_build_object('nft_address','0:'||repeat('0',64),'collection_address','0:'||repeat('6',64),'item_index','1','asset_type','username','title','CI');
 w text:='0:'||repeat('4',64); rid uuid;
BEGIN
 IF public.v4_fixed_listing_available(a->>'nft_address') THEN RAISE EXCEPTION 'active fixed listing ignored'; END IF;
 BEGIN
  PERFORM public.v4_auction_submit_listing(w,a,'10000000000',NULL,0);
  RAISE EXCEPTION 'auction accepted for fixed asset';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'NFT_LISTING_CONFLICT' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
UPDATE public.products SET status='delisted' WHERE id='10000000-0000-0000-0000-000000000001';
SET LOCAL ROLE service_role;
SELECT public.v4_auction_submit_listing('0:'||repeat('4',64),jsonb_build_object('nft_address','0:'||repeat('0',64),'collection_address','0:'||repeat('6',64),'item_index','1','asset_type','username','title','CI'),'10000000000',NULL,0);
DO $$ BEGIN IF public.v4_fixed_listing_available('0:'||repeat('0',64)) THEN RAISE EXCEPTION 'pending auction ignored'; END IF; END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN
  UPDATE public.products SET status='listed' WHERE id='10000000-0000-0000-0000-000000000001';
  RAISE EXCEPTION 'manual relist accepted during auction request';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'NFT_LISTING_CONFLICT' THEN RAISE; END IF; END;
 IF has_table_privilege(current_user,'public.v4_nft_listing_identity','SELECT') OR has_function_privilege(current_user,'public.v4_fixed_listing_available(text)','EXECUTE') THEN RAISE EXCEPTION 'private identity exposed'; END IF;
END $$;
RESET ROLE;
-- Actual chain receipt reconciliation must not be blocked by pending request.
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,marketplace_contract_address,marketplace_product_id,product_metadata)
VALUES('10000000-0000-0000-0000-000000000002',10,'listed','escrow','fixed_price','TON','0:'||repeat('0',64),'0:'||repeat('a',64),1,'{}');
DO $$ BEGIN IF (SELECT count(*) FROM public.v4_nft_listing_conflicts)<>1 THEN RAISE EXCEPTION 'recovery conflict not reported'; END IF; END $$;
INSERT INTO public.marketplace_v3_mainnet_orders(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano)
VALUES('10000000-0000-0000-0000-000000000010','0:'||repeat('a',64),1,1,1,'0:'||repeat('b',64),'0:'||repeat('c',64),'0:'||repeat('0',64),'0:'||repeat('e',64),10000000000,200000000);
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.v4_fixed_order_listing_links WHERE catalog_product_id='10000000-0000-0000-0000-000000000002' AND match_count=1 AND NOT verified_sale) THEN RAISE EXCEPTION 'exact order association missing'; END IF; END $$;
UPDATE public.products SET status='sold' WHERE id='10000000-0000-0000-0000-000000000002';
SET LOCAL ROLE service_role;
SELECT public.v4_auction_cancel_listing('0:'||repeat('4',64),id) FROM public.v4_auction_listing_requests WHERE state='awaiting_deployment';
DO $$ BEGIN IF NOT public.v4_fixed_listing_available('0:'||repeat('0',64)) THEN RAISE EXCEPTION 'terminal rows block new admission'; END IF; END $$;
RESET ROLE;
ROLLBACK;
