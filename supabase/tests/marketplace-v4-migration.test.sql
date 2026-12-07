-- Synthetic disposable database only. No actual chain proof or wallet action.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['mainnet_v4_settlement_attempts','marketplace_v4_mainnet_finalized_fees','marketplace_v4_oracle_attempts'] LOOP
  IF has_table_privilege('anon','public.'||t,'SELECT') OR has_table_privilege('authenticated','public.'||t,'INSERT') OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=('public.'||t)::regclass AND relrowsecurity) THEN RAISE EXCEPTION 'V4 table ACL/RLS mismatch'; END IF;
 END LOOP;
 IF has_function_privilege('authenticated','public.mainnet_v4_finalize_verified_completed_order(uuid,text,text,jsonb,jsonb,text,text)','EXECUTE') THEN RAISE EXCEPTION 'V4 finality public'; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$
DECLARE
 legacy text := '0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5';
 market text := '0:'||repeat('a',64);
 owner_wallet text := '0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503';
 buyer text := '0:'||repeat('b',64);
 seller text := '0:'||repeat('c',64);
 nft text := '0:'||repeat('d',64);
 vault text := '0:'||repeat('e',64);
 treasury text := '0:'||repeat('f',64);
 escrow text := '0:'||repeat('8',64);
 oid uuid;
 fee numeric;
 rate integer;
 st text;
 previous_hash text := repeat('1',64);
 previous_market text := legacy;
 previous_id text := '1';
 receipts jsonb;
 snap jsonb;
 i integer;
BEGIN
 IF NOT public.mainnet_s09_claim_wallet_submission(owner_wallet,'1',previous_hash,vault,10) THEN RAISE EXCEPTION 'Legacy claim failed'; END IF;
 FOR i IN 1..2 LOOP
  oid:=gen_random_uuid(); st:=lpad(to_hex(i+10),64,'0');
  rate:=CASE WHEN i=1 THEN 0 ELSE 500 END; fee:=floor(1000000000::numeric*rate/10000);
  INSERT INTO public.marketplace_v3_mainnet_orders(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano,payment_state,settlement_state,payment_tx_hash)
   VALUES(oid,market,i,i,i,buyer,seller,nft,escrow,1000000000,200000000,'finalized','pending',lpad(to_hex(i+100),64,'0'));
  INSERT INTO public.marketplace_v3_mainnet_settlement_progress(marketplace_raw,chain_order_id,vault_raw,statement_hash,stage) VALUES(market,i,vault,st,'prepared_only');
  IF NOT public.mainnet_v4_claim_shared_wallet_submission(owner_wallet,market,i::text,st,vault,10+i,previous_market,previous_id,previous_hash) THEN RAISE EXCEPTION 'V4 shared wallet claim failed'; END IF;
  IF public.mainnet_v4_claim_shared_wallet_submission(owner_wallet,market,i::text,st,vault,11+i,market,i::text,st) THEN RAISE EXCEPTION 'Duplicate V4 claim'; END IF;
  IF public.mainnet_v4_replace_expired_preparation(market,i::text,vault,st,repeat('9',64)) THEN RAISE EXCEPTION 'Irreversible attempt rotated'; END IF;
  IF public.mainnet_s09_claim_wallet_submission(owner_wallet,'3',repeat('6',64),vault,11+i,i::text,st) THEN RAISE EXCEPTION 'Legacy client overwrote V4 lane'; END IF;
  UPDATE public.marketplace_v3_mainnet_orders SET settlement_state='observed' WHERE id=oid;
  UPDATE public.marketplace_v3_mainnet_settlement_progress SET stage='vault_observed_unfinalized' WHERE marketplace_raw=market AND chain_order_id=i;
  INSERT INTO public.marketplace_v3_mainnet_payment_proof_bindings(order_id,account_raw,tx_hash,lt) VALUES(oid,buyer,lpad(to_hex(i+200),64,'0'),1);
  INSERT INTO public.marketplace_v3_mainnet_receipts(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,query_id,amount_nano,tx_success,recipient_finalized,block_seqno)
   VALUES(oid,'payment_inbound',market,lpad(to_hex(i+100),64,'0'),lpad(to_hex(i+300),64,'0'),1,i,1200000000,true,true,1);
  SELECT jsonb_agg(jsonb_build_object('evidence_kind',kind,'account_raw',account,'tx_hash',lpad(to_hex(i*1000+idx),64,'0'),'message_hash',lpad(to_hex(i*2000+idx),64,'0'),'lt',idx::text,'query_id',q,'amount_nano',amt,'block_seqno',1))
  INTO receipts FROM (VALUES (1,'nft_delivery',nft,'10',NULL::text),(2,'seller_payout',seller,'11',(1000000000-fee)::text),(3,'reserve_refund_receipt',buyer,'13','200000000'),(4,'reserve_attestation',vault,'14','200000000'),(5,'platform_payout',treasury,'12',fee::text)) AS v(idx,kind,account,q,amt) WHERE idx<>5 OR fee>0;
  snap:=jsonb_build_object('feeBps',rate,'platformFeeNano',fee::text,'sellerProceedsNano',(1000000000-fee)::text,'sellerOperation','21','platformOperation','22','sellerQuery','11','platformQuery','12','platformReceiptRequired',fee>0);
  BEGIN
   PERFORM public.mainnet_v4_finalize_verified_completed_order(oid,market,st,receipts,snap||jsonb_build_object('platformFeeNano','999'),treasury,repeat('4',64));
   RAISE EXCEPTION 'Invalid fee accepted';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'V4 fee snapshot mismatch' THEN RAISE; END IF;
  END;
  IF NOT public.mainnet_v4_finalize_verified_completed_order(oid,market,st,receipts,snap,treasury,repeat('4',64)) THEN RAISE EXCEPTION 'V4 finalization failed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.marketplace_v4_mainnet_finalized_fees WHERE order_id=oid AND fee_bps=rate AND platform_fee_nano=fee) THEN RAISE EXCEPTION 'Immutable fee missing'; END IF;
  IF (SELECT count(*) FROM public.marketplace_v3_mainnet_receipts WHERE order_id=oid AND evidence_kind='platform_payout')<>(CASE WHEN fee=0 THEN 0 ELSE 1 END) THEN RAISE EXCEPTION 'Incorrect platform receipt count'; END IF;
  previous_hash:=st;previous_market:=market;previous_id:=i::text;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts WHERE order_id='1' AND statement_hash=repeat('1',64)) THEN RAISE EXCEPTION 'Legacy attempt lost'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
