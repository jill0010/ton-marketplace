-- Isolated fixture only, run after the staged data foundation SQL.
BEGIN;
INSERT INTO public.v4_spot_rate_cache VALUES(1,1000000,floor(extract(epoch from clock_timestamp()))::bigint);
SET LOCAL ROLE authenticated;
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,product_metadata)
VALUES('00000000-0000-0000-0000-000000000001',6.15,'listed','manual','fixed_price','GRAM','{}');
DO $$
BEGIN
 BEGIN
  INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,product_metadata)
  VALUES('00000000-0000-0000-0000-000000000002',6.149999999,'listed','manual','fixed_price','GRAM','{}');
  RAISE EXCEPTION 'below minimum accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_BELOW_MINIMUM' THEN RAISE; END IF; END;
 BEGIN
  INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,product_metadata)
  VALUES('00000000-0000-0000-0000-000000000003',8001.000000001,'listed','manual','fixed_price','GRAM','{}');
  RAISE EXCEPTION 'long high price accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_DURATION_TOO_LONG' THEN RAISE; END IF; END;
END $$;
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,product_metadata)
VALUES('00000000-0000-0000-0000-000000000004',8001,'listed','manual','fixed_price','GRAM','{}'),
('00000000-0000-0000-0000-000000000005',8001.000000001,'listed','manual','fixed_price','GRAM','{"admin_sale_cycle_seconds":2592000}');
RESET ROLE;
UPDATE public.v4_spot_rate_cache SET rate_micros=2000000;
SET LOCAL ROLE authenticated;
-- Unrelated update and delisting must not reprice or readmit old terms.
UPDATE public.products SET product_metadata='{"label":"changed"}' WHERE id='00000000-0000-0000-0000-000000000004';
UPDATE public.products SET status='delisted' WHERE id='00000000-0000-0000-0000-000000000004';
DO $$
BEGIN
 BEGIN
  UPDATE public.products SET status='listed' WHERE id='00000000-0000-0000-0000-000000000004';
  RAISE EXCEPTION 'invalid relist accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_DURATION_TOO_LONG' THEN RAISE; END IF; END;
 IF has_table_privilege(current_user,'public.v4_manual_listing_versions','SELECT') OR has_table_privilege(current_user,'public.v4_verified_fixed_sales','SELECT') THEN
  RAISE EXCEPTION 'private data exposed';
 END IF;
END $$;
RESET ROLE;
UPDATE public.products SET price=7 WHERE id='00000000-0000-0000-0000-000000000001';
DO $$
BEGIN
 IF (SELECT count(*) FROM public.v4_manual_listing_versions)<>4 OR
    (SELECT count(*) FROM public.v4_manual_listing_versions WHERE product_id='00000000-0000-0000-0000-000000000001' AND version=2 AND rate_micros=2000000)<>1
 THEN RAISE EXCEPTION 'version history mismatch'; END IF;
END $$;
-- Stale quote may not admit a new listing; it must not block old order/status recovery.
UPDATE public.v4_spot_rate_cache SET observed_at_epoch=1;
DO $$
BEGIN
 BEGIN
  UPDATE public.products SET price=8 WHERE id='00000000-0000-0000-0000-000000000001';
  RAISE EXCEPTION 'stale rate accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_RATE_UNAVAILABLE' THEN RAISE; END IF; END;
END $$;
UPDATE public.products SET status='sold' WHERE id='00000000-0000-0000-0000-000000000001';
INSERT INTO public.marketplace_v3_mainnet_orders(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano,payment_state,nft_delivery_state,reserve_state,settlement_state,payment_tx_hash,nft_delivery_tx_hash)
VALUES('00000000-0000-0000-0000-000000000010','0:'||repeat('a',64),1,1,1,'0:'||repeat('b',64),'0:'||repeat('c',64),'0:'||repeat('d',64),'0:'||repeat('e',64),10000000000,200000000,'finalized','finalized','refunded','finalized',repeat('1',64),repeat('2',64));
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.v4_verified_fixed_sales) THEN RAISE EXCEPTION 'unproven sale counted'; END IF; END $$;
INSERT INTO public.marketplace_v3_mainnet_receipts(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,query_id,amount_nano,tx_success,recipient_finalized,block_seqno)
SELECT '00000000-0000-0000-0000-000000000010'::uuid,kind,'0:'||repeat(acct,64),repeat(hash,64),repeat(hash,64),1,1,amount,true,true,1
FROM (VALUES ('payment_inbound','a','1',10200000000::numeric),('nft_delivery','d','2',NULL::numeric),('seller_payout','c','3',9700000000::numeric),('platform_payout','e','4',300000000::numeric),('reserve_refund_receipt','b','5',200000000::numeric)) AS f(kind,acct,hash,amount);
DO $$ BEGIN IF (SELECT count(*) FROM public.v4_verified_fixed_sales WHERE price_nano=10000000000 AND seller_nano=9700000000 AND fee_nano=300000000)<>1 THEN RAISE EXCEPTION 'verified sale absent'; END IF; END $$;
UPDATE public.marketplace_v3_mainnet_orders SET settlement_state='manual_review';
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.v4_verified_fixed_sales) THEN RAISE EXCEPTION 'review order counted'; END IF; END $$;
ROLLBACK;
