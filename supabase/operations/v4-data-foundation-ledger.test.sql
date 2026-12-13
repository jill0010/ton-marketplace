BEGIN;
-- Use actual source tables; deliberately reuse one UUID across sources.
INSERT INTO public.v4_offchain_channels(chat_id,seller_telegram_id,username,title)
VALUES('-100123','1001','current_name','CI channel');
INSERT INTO public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano,state,ended_at)
VALUES('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000010','-100123','historic_name','1001','1002','0:'||repeat('b',64),'0:'||repeat('c',64),'recipient',123456789012345678,'cancelled',now()),
('20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000011','-100123','historic_name','1001','1002','0:'||repeat('b',64),'0:'||repeat('c',64),'recipient',10000000000,'reserved',NULL);
INSERT INTO public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
VALUES('20000000-0000-0000-0000-000000000002','-100123',-3,'0:'||repeat('f',64),repeat('a',64),repeat('b',64),now());
INSERT INTO public.v4_nft_auctions(id,network_global_id,auction_address,auction_id,nft_address,seller_wallet,asset_type,title,opening_nano,highest_nano,minimum_step_nano,state,observed_at,evidence_hash)
VALUES('20000000-0000-0000-0000-000000000001',-239,'0:'||repeat('1',64),'1','0:'||repeat('2',64),'0:'||repeat('c',64),'gift','CI mainnet','1000000000','2000000000','10000000','settled',1800000000,repeat('c',64)),
('20000000-0000-0000-0000-000000000002',-3,'0:'||repeat('1',64),'1','0:'||repeat('2',64),'0:'||repeat('c',64),'gift','CI testnet','1000000000','2000000000','10000000','settled',1800000000,repeat('d',64));
INSERT INTO public.v4_nft_auction_bids(auction_ref,bid_id,payer_wallet,principal_nano,state,accepted_at,evidence_hash,receipt_hash)
VALUES('20000000-0000-0000-0000-000000000001','1','0:'||repeat('b',64),'1000000000','refunded',1799999999,repeat('1',64),repeat('2',64)),
('20000000-0000-0000-0000-000000000001','2','0:'||repeat('b',64),'2000000000','settled',1800000000,repeat('3',64),repeat('4',64)),
('20000000-0000-0000-0000-000000000002','2','0:'||repeat('b',64),'2000000000','settled',1800000000,repeat('5',64),repeat('6',64));
INSERT INTO public.v4_auction_ownership_history(auction_ref,transaction_hash,evidence_hash,kind,occurred_at)
VALUES('20000000-0000-0000-0000-000000000001',repeat('7',64),repeat('8',64),'delivery',1800000000),
('20000000-0000-0000-0000-000000000002',repeat('7',64),repeat('8',64),'delivery',1800000000);
INSERT INTO public.marketplace_v3_mainnet_orders(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano,payment_state,nft_delivery_state,reserve_state,settlement_state,payment_tx_hash,nft_delivery_tx_hash)
VALUES('20000000-0000-0000-0000-000000000001','0:'||repeat('a',64),1,1,1,'0:'||repeat('b',64),'0:'||repeat('c',64),'0:'||repeat('d',64),'0:'||repeat('e',64),10000000000,200000000,'finalized','finalized','refunded','finalized',repeat('1',64),repeat('2',64));
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.v4_trade_order_ledger)<>6 OR (SELECT count(DISTINCT order_key) FROM public.v4_trade_order_ledger)<>6
 THEN RAISE EXCEPTION 'source key collision or missing order'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.v4_channel_order_links WHERE username_at_order='historic_name' AND network_global_id IS NULL AND order_state='cancelled') THEN RAISE EXCEPTION 'channel history overwritten'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.v4_trade_order_amounts WHERE source='channel' AND principal_nano='123456789012345678' AND verified_sale_nano IS NULL AND network_global_id IS NULL) THEN RAISE EXCEPTION 'exact numeric or unknown network lost'; END IF;
 IF (SELECT count(*) FROM public.v4_trade_order_ledger WHERE accounting_state='testnet')<>2 OR (SELECT count(*) FROM public.v4_trade_order_ledger WHERE accounting_state='awaiting_mainnet_receipt_integration')<>1 OR (SELECT count(*) FROM public.v4_trade_order_ledger WHERE accounting_state='refund_or_refund_pending')<>1 THEN RAISE EXCEPTION 'order state classification failed'; END IF;
 IF (SELECT sale_count FROM public.v4_mainnet_sales_totals)<>'0' THEN RAISE EXCEPTION 'unproven sale counted'; END IF;
END $test$;
RESET ROLE;
INSERT INTO public.marketplace_v3_mainnet_receipts(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,query_id,amount_nano,tx_success,recipient_finalized,block_seqno)
SELECT '20000000-0000-0000-0000-000000000001'::uuid,kind,'0:'||repeat(acct,64),repeat(hash,64),repeat(hash,64),1,1,amount,true,true,1
FROM (VALUES ('payment_inbound','a','1',10200000000::numeric),('nft_delivery','d','2',NULL::numeric),('seller_payout','c','3',9700000000::numeric),('platform_payout','e','4',300000000::numeric),('reserve_refund_receipt','b','5',200000000::numeric)) AS f(kind,acct,hash,amount);
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.v4_mainnet_sales_totals WHERE sale_count='1' AND sale_nano='10000000000' AND seller_paid_nano='9700000000' AND fee_paid_nano='300000000' AND reserve_refunded_nano='200000000') THEN RAISE EXCEPTION 'verified totals mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.v4_trade_order_ledger WHERE source<>'fixed' AND verified_sale_nano IS NOT NULL) OR EXISTS(SELECT 1 FROM public.v4_trade_order_ledger WHERE sale_rate_micros IS NOT NULL) THEN RAISE EXCEPTION 'invented sale or historical rate'; END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF has_table_privilege('anon','public.v4_trade_order_amounts','SELECT') OR has_table_privilege('authenticated','public.v4_trade_order_ledger','SELECT') OR has_table_privilege('authenticated','public.v4_mainnet_sales_totals','SELECT') THEN RAISE EXCEPTION 'private ledger exposed'; END IF;
END $test$;
ROLLBACK;
