BEGIN;
INSERT INTO public.v4_spot_rate_cache VALUES(1,1000000,floor(extract(epoch FROM clock_timestamp()))::bigint);
SELECT set_config('v4.test_observed',(SELECT observed_at_epoch::text FROM public.v4_spot_rate_cache WHERE id=1),true);
SET LOCAL ROLE service_role;
SELECT public.v4_record_fixed_preflight('0:'||repeat('a',64),'0:'||repeat('b',64),'6150000000','6150000',0,1000000,current_setting('v4.test_observed')::bigint);
SELECT public.v4_auction_submit_listing('0:'||repeat('b',64),jsonb_build_object('nft_address','0:'||repeat('c',64),'collection_address','0:'||repeat('d',64),'item_index','1','asset_type','username','title','CI'),'8001000000001',NULL,0);
INSERT INTO public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
VALUES('-100777','1001','ci_channel','CI','listed',6150000000,'0:'||repeat('b',64));
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.v4_listing_rate_snapshots)<>3 THEN RAISE EXCEPTION 'missing snapshot'; END IF;
 BEGIN
  UPDATE public.v4_offchain_channels SET price_nano=8001000000001,revision=gen_random_uuid() WHERE chat_id='-100777';
  RAISE EXCEPTION 'indefinite high-price channel accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_DURATION_TOO_LONG' THEN RAISE; END IF; END;
 BEGIN
  UPDATE public.v4_offchain_channels SET price_nano=6149999999,revision=gen_random_uuid() WHERE chat_id='-100777';
  RAISE EXCEPTION 'low-price channel accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_BELOW_MINIMUM' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.v4_record_fixed_preflight('0:'||repeat('a',64),'0:'||repeat('b',64),'6150000001','6150000',0,1000000,current_setting('v4.test_observed')::bigint);
  RAISE EXCEPTION 'incorrect anchor conversion accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_RATE_CHANGED' THEN RAISE; END IF; END;
END $test$;
RESET ROLE;
UPDATE public.v4_spot_rate_cache SET observed_at_epoch=1;
SET LOCAL ROLE service_role;
UPDATE public.v4_offchain_channels SET checked_at=now(),revision=gen_random_uuid() WHERE chat_id='-100777';
DO $test$ BEGIN
 IF (SELECT count(*) FROM public.v4_listing_rate_snapshots)<>3 THEN RAISE EXCEPTION 'observation created listing history'; END IF;
 BEGIN
  UPDATE public.v4_offchain_channels SET price_nano=7000000000,revision=gen_random_uuid() WHERE chat_id='-100777';
  RAISE EXCEPTION 'stale rate accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LISTING_RATE_UNAVAILABLE' THEN RAISE; END IF; END;
END $test$;
UPDATE public.v4_offchain_channels SET state='delisted' WHERE chat_id='-100777';
RESET ROLE;
DO $test$ BEGIN
 IF has_table_privilege('authenticated','public.v4_listing_rate_snapshots','SELECT')
 OR has_function_privilege('anon','public.v4_record_fixed_preflight(text,text,text,text,integer,bigint,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'private admission exposed'; END IF;
END $test$;
ROLLBACK;
