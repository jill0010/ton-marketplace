BEGIN;
-- Disposable fixtures in v4_ops_ci, not production records.
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0),marketplace_query_id numeric(20,0),escrow_id numeric(20,0),created_at timestamptz,chain_verified_at timestamptz,name text,type text);
CREATE TABLE public.v4_manual_listing_versions(product_id uuid,version integer,currency text,price_nano numeric,nft_address text,admitted_at timestamptz);
CREATE TABLE public.v4_trade_order_ledger(source_order_id text,listing_ref text,source text,network_global_id integer,accounting_state text,currency text,verified_sale_nano numeric,evidence_observed_at timestamptz);
ALTER TABLE public.v4_manual_listing_versions ADD COLUMN duration_seconds integer;
ALTER TABLE public.v4_trade_order_ledger ADD COLUMN asset_key text;
-- Enrich the existing isolated Admin Center auction stub; all changes roll back.
ALTER TABLE public.v4_nft_auctions ADD COLUMN nft_address text, ADD COLUMN title text, ADD COLUMN public_visible boolean,
 ADD COLUMN observed_at bigint, ADD COLUMN opening_nano text, ADD COLUMN highest_nano text, ADD COLUMN ends_at bigint;
CREATE TABLE public.v4_nft_auction_bids(auction_ref uuid,bid_id text,state text,principal_nano text,accepted_at bigint,receipt_hash text);
CREATE TABLE public.v4_auction_subscriptions(wallet text,auction_ref uuid,created_at timestamptz);
DO $test$
DECLARE p constant uuid:='90000000-0000-0000-0000-000000000001';
 q constant uuid:='90000000-0000-0000-0000-000000000002';
 auction_id constant uuid:='90000000-0000-0000-0000-000000000003';
 nft_raw constant text:='0:'||repeat('c',64);
 legacy_actor constant uuid:='90000000-0000-0000-0000-000000000004';
 legacy_session constant uuid:='90000000-0000-0000-0000-000000000005';
 fp text; w uuid; a jsonb; lease uuid; epoch_now bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint;
BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_watch_target(text,uuid)','execute')
 OR has_function_privilege('authenticated','public.v4_ops_customer_watch_alert_set(text,boolean,text,uuid,text)','execute')
 OR has_table_privilege('service_role','v4_ops_private.customer_watch_alert_outbox','select')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_watch_claim()','execute')
 THEN RAISE EXCEPTION 'watch grants';END IF;
 INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,name,type)
 VALUES(p,10,'listed','manual','fixed_price','GRAM',nft_raw,'@Sample','username');
 INSERT INTO public.v4_manual_listing_versions VALUES(p,1,'GRAM',10000000000,nft_raw,now()-interval '5 minutes',86400);
 fp:=public.v4_ops_customer_watch_target('product',p)->>'fingerprint';
 IF fp IS NULL OR public.v4_ops_customer_watch_alert_set('10001',true,'product',p,repeat('f',64)) THEN RAISE EXCEPTION 'direct offer fingerprint';END IF;
 -- Old watch rows do not receive alerts.
 INSERT INTO v4_ops_private.customer_watches(telegram_id,nft,label) VALUES('10002',nft_raw,'Old watch');
 IF NOT public.v4_ops_customer_watch_alert_set('10001',true,'product',p,fp) THEN RAISE EXCEPTION 'opt in';END IF;
 SELECT id INTO w FROM v4_ops_private.customer_watches WHERE telegram_id='10001';
 IF public.v4_ops_customer_watch_alert_set('10002',false,'watch',w,NULL) THEN RAISE EXCEPTION 'foreign watch';END IF;
 PERFORM public.v4_ops_customer_watch_scan();
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox) THEN RAISE EXCEPTION 'initial snapshot replay';END IF;
 UPDATE public.products SET price=8 WHERE id=p;
 -- Client/catalog price change without an admitted version is never enough.
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox) THEN RAISE EXCEPTION 'unadmitted price';END IF;
 -- Restore the last present baseline before an admitted price change.
 UPDATE public.products SET price=10 WHERE id=p;
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 UPDATE public.products SET price=8 WHERE id=p;
 INSERT INTO public.v4_manual_listing_versions VALUES(p,2,'GRAM',8000000000,nft_raw,clock_timestamp(),86400);
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF (SELECT count(*) FROM v4_ops_private.customer_watch_alert_outbox WHERE kind='price' AND amount='8' AND previous_amount='10' AND telegram_id='10001')<>1 THEN RAISE EXCEPTION 'price event';END IF;
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF (SELECT count(*) FROM v4_ops_private.customer_watch_alert_outbox)<>1 THEN RAISE EXCEPTION 'duplicate scan';END IF;
 a:=public.v4_ops_customer_watch_claim();lease:=(a->>'lease')::uuid;
 IF lease IS NULL OR NOT public.v4_ops_customer_watch_authorize(a->>'key',lease) THEN RAISE EXCEPTION 'lease';END IF;
 IF public.v4_ops_customer_watch_claim() IS NOT NULL THEN RAISE EXCEPTION 'duplicate lease';END IF;
 IF NOT public.v4_ops_customer_watch_finish(a->>'key',lease,'uncertain',NULL) OR public.v4_ops_customer_watch_authorize(a->>'key',lease) THEN RAISE EXCEPTION 'ambiguous send replay';END IF;
 -- Delisting, new product UUID, or expiry followed by an admitted version: same NFT.
 UPDATE public.products SET status='delisted' WHERE id=p;
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,name,type)
 VALUES(q,9,'listed','manual','fixed_price','GRAM',nft_raw,'@Sample','username');
 INSERT INTO public.v4_manual_listing_versions VALUES(q,1,'GRAM',9000000000,nft_raw,clock_timestamp(),86400);
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF (SELECT count(*) FROM v4_ops_private.customer_watch_alert_outbox WHERE kind='relisted' AND target=q)<>1 THEN RAISE EXCEPTION 'relist';END IF;
 IF public.v4_ops_customer_watch_claim() IS NOT NULL THEN RAISE EXCEPTION 'minute throttle';END IF;
 UPDATE v4_ops_private.customer_watch_alert_outbox SET attempted_at=clock_timestamp()-interval '61 seconds' WHERE status='uncertain';
 a:=public.v4_ops_customer_watch_claim();lease:=(a->>'lease')::uuid;
 IF lease IS NULL THEN RAISE EXCEPTION 'claim after throttle';END IF;
 IF NOT public.v4_ops_customer_watch_alert_set('10001',false,'watch',w,NULL) THEN RAISE EXCEPTION 'mute';END IF;
 IF public.v4_ops_customer_watch_authorize(a->>'key',lease) THEN RAISE EXCEPTION 'muted still authorized';END IF;
 PERFORM public.v4_ops_customer_watch_finish(a->>'key',lease,'suppressed',NULL);
 -- Private subscription persists, enabling again takes a fresh baseline.
 IF NOT public.v4_ops_customer_watch_alert_set('10001',true,'watch',w,NULL) THEN RAISE EXCEPTION 'resume';END IF;
 UPDATE public.products SET status='delisted' WHERE id=q;
 INSERT INTO public.v4_nft_auctions(id,network_global_id,state,operations_hold,nft_address,title,public_visible,observed_at,opening_nano)
 VALUES(auction_id,-3,'waiting_bid',false,nft_raw,'@Sample',true,epoch_now,'10000000000');
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox WHERE target=auction_id) THEN RAISE EXCEPTION 'testnet event';END IF;
 UPDATE public.v4_nft_auctions SET network_global_id=-239 WHERE id=auction_id;
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox WHERE kind='auction' AND target=auction_id) THEN RAISE EXCEPTION 'auction event';END IF;
 UPDATE public.v4_nft_auctions SET state='active',highest_nano='12000000000',ends_at=epoch_now+1800,observed_at=epoch_now+1 WHERE id=auction_id;
 -- No bid notice without the independently accepted leading bid.
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox WHERE kind IN ('highest_bid','ending_soon')) THEN RAISE EXCEPTION 'unverified bid';END IF;
 -- A deterministic test timestamp at/after consent and no later than current observation.
 UPDATE v4_ops_private.customer_watch_alert_state SET consent_at=to_timestamp(epoch_now-1),next_scan=now();
 INSERT INTO public.v4_nft_auction_bids VALUES(auction_id,'1','leading','12000000000',epoch_now,NULL);
 UPDATE public.v4_nft_auctions SET observed_at=epoch_now WHERE id=auction_id;
 PERFORM public.v4_ops_customer_watch_scan();
 IF (SELECT count(*) FROM v4_ops_private.customer_watch_alert_outbox WHERE target=auction_id AND kind IN ('highest_bid','ending_soon'))<>2 THEN RAISE EXCEPTION 'bid/deadline events';END IF;
 UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=now();
 PERFORM public.v4_ops_customer_watch_scan();
 IF (SELECT count(*) FROM v4_ops_private.customer_watch_alert_outbox WHERE target=auction_id AND kind IN ('highest_bid','ending_soon'))<>2 THEN RAISE EXCEPTION 'duplicate auctions';END IF;
 -- New claimant won the highest bid; legacy claimant may not send it again, even on a lost response.
 UPDATE v4_ops_private.customer_watch_alert_outbox SET status='uncertain',attempted_at=clock_timestamp()-interval '61 seconds'
 WHERE target=auction_id AND kind='highest_bid';
 INSERT INTO auth.sessions VALUES(legacy_session,legacy_actor);
 INSERT INTO public.v4_telegram_identities(session_id,actor,telegram_id,verified_at,expires_at)
 VALUES(legacy_session,legacy_actor,'10001',now()-interval '1 hour',now()+interval '1 hour');
 INSERT INTO public.v4_auction_alert_preferences(wallet,actor,session_id,telegram_id,consent_at)
 VALUES(nft_raw,legacy_actor,legacy_session,'10001',now());
 INSERT INTO public.v4_auction_subscriptions VALUES(nft_raw,auction_id,now());
 INSERT INTO public.v4_auction_alert_outbox(event_key,auction_ref,wallet,actor,session_id,telegram_id,consent_at,kind,title,amount_nano,deadline)
 VALUES('legacy-bid',auction_id,nft_raw,legacy_actor,legacy_session,'10001',now(),'highest_bid','@Sample','12000000000',epoch_now+1800);
 PERFORM public.v4_auction_claim_customer_alert();
 IF (SELECT status FROM public.v4_auction_alert_outbox WHERE event_key='legacy-bid')<>'suppressed' THEN RAISE EXCEPTION 'legacy duplicate';END IF;
 INSERT INTO public.v4_auction_alert_outbox(event_key,auction_ref,wallet,actor,session_id,telegram_id,consent_at,kind,title,amount_nano,deadline,status,attempted_at)
 VALUES('legacy-end',auction_id,nft_raw,gen_random_uuid(),gen_random_uuid(),'10001',now(),'ending_soon','@Sample','12000000000',epoch_now+1800,'sent',clock_timestamp()-interval '61 seconds');
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox o WHERE target=auction_id AND kind='ending_soon' AND v4_ops_private.customer_watch_event_current(o)) THEN RAISE EXCEPTION 'new duplicate';END IF;
 UPDATE public.v4_auction_alert_outbox SET status='failed' WHERE event_key='legacy-end';
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox o WHERE target=auction_id AND kind='ending_soon' AND status='pending' AND v4_ops_private.customer_watch_event_current(o)) THEN RAISE EXCEPTION 'daily throttle fixture not eligible';END IF;
 -- Ten prior attempts on the account in the rolling day prevent another claim.
 INSERT INTO v4_ops_private.customer_watch_alert_outbox(event_key,watch_id,telegram_id,consent_at,kind,target,label,amount,basis,status,attempted_at)
 SELECT 'rate-test-'||i,w,'10001',now(),'price',q,'@Sample','9','{}','failed',clock_timestamp()-interval '10 minutes' FROM generate_series(1,10) i;
 IF public.v4_ops_customer_watch_claim() IS NOT NULL THEN RAISE EXCEPTION 'daily throttle';END IF;
 UPDATE public.v4_nft_auctions SET operations_hold=true WHERE id=auction_id;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox o WHERE target=auction_id AND v4_ops_private.customer_watch_event_current(o)) THEN RAISE EXCEPTION 'held auction';END IF;
END $test$;
ROLLBACK;
