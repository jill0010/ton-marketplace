BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES
 ('10000000-0000-0000-0000-000000000001','0744f173-3f36-438f-b265-9cb3be95ad78'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003');
INSERT INTO public.ci_ops_proofs VALUES
 ('20000000-0000-0000-0000-000000000002',(SELECT wallet FROM v4_ops_private.root_config),'-239',now(),now()+interval '1 day'),
 ('20000000-0000-0000-0000-000000000003','0:'||repeat('a',64),'-239',now(),now()+interval '1 day');
SELECT set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"10000000-0000-0000-0000-000000000001","aal":"aal2","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.root_invite',public.v4_ops_root_invite()::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);RAISE EXCEPTION 'wrong wallet accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);RAISE EXCEPTION 'MFA bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);
SELECT set_config('ci.staff_invite',public.v4_ops_set_member('0:'||repeat('a',64),'CI worker',ARRAY['premium:read','premium:claim','premium:review'],now()+interval '1 day',0,'CI grant')::text,true);
RESET ROLE;
INSERT INTO public.premium_orders VALUES('30000000-0000-0000-0000-000000000001','paid'),('30000000-0000-0000-0000-000000000002','pending');
INSERT INTO public.manual_product_orders VALUES('30000000-0000-0000-0000-000000000003','manual_review');
INSERT INTO public.marketplace_v3_mainnet_orders VALUES('30000000-0000-0000-0000-000000000004',-239,'finalized','bounced','allocated','pending');
INSERT INTO public.v4_nft_listing_conflicts VALUES('0:'||repeat('c',64),1,1,0);
INSERT INTO public.v4_offchain_delivery VALUES('30000000-0000-0000-0000-000000000005',-3,'disputed','unknown',now());
INSERT INTO public.v4_auction_listing_requests VALUES('30000000-0000-0000-0000-000000000006','awaiting_deployment');
INSERT INTO public.v4_nft_auctions VALUES('30000000-0000-0000-0000-000000000007',-3,'quarantined',true);
INSERT INTO public.ads_campaigns VALUES('30000000-0000-0000-0000-000000000008','pending',now(),1,'unchecked');
INSERT INTO public.ads_appeals VALUES('30000000-0000-0000-0000-000000000009','open');
INSERT INTO public.ads_account_penalty_appeals VALUES('30000000-0000-0000-0000-000000000010','open');
SET LOCAL ROLE authenticated;
DO $test$ DECLARE s jsonb;BEGIN
 s:=public.v4_ops_snapshot();
 IF (s->'counts'->>'total')::int<>9 OR (s->>'source_degraded')::boolean THEN RAISE EXCEPTION 'source sync failed %',s->'counts';END IF;
 IF (public.v4_ops_snapshot()->'counts'->>'total')::int<>9 THEN RAISE EXCEPTION 'duplicate task';END IF;
 BEGIN PERFORM public.v4_ops_create_task('premium','auto:fake','bad',1,NULL);RAISE EXCEPTION 'reserved namespace accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'RESERVED_SOURCE_REFERENCE' THEN RAISE;END IF;END;
END $test$;
SELECT set_config('ci.auto_task',(SELECT x->>'id' FROM jsonb_array_elements(public.v4_ops_snapshot()->'tasks') x WHERE x->>'module'='premium'),true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
DO $test$ BEGIN
 IF (public.v4_ops_snapshot()->'counts'->>'total')::int<>1 THEN RAISE EXCEPTION 'employee scope leak';END IF;
END $test$;
SELECT public.v4_ops_task_action(current_setting('ci.auto_task')::uuid,1,'claim','CI claim',NULL);
RESET ROLE;
UPDATE public.premium_orders SET status='completed' WHERE id='30000000-0000-0000-0000-000000000001';
UPDATE v4_ops_private.source_sync SET last_success_at=NULL;
SET LOCAL ROLE authenticated;
DO $test$ DECLARE s jsonb;BEGIN
 s:=public.v4_ops_snapshot();
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(s->'tasks') x WHERE x->>'state'='claimed' AND x->>'source_active'='false') THEN RAISE EXCEPTION 'live claim lost or falsely resolved';END IF;
END $test$;
RESET ROLE;
UPDATE public.premium_orders SET status='processing' WHERE id='30000000-0000-0000-0000-000000000001';
UPDATE v4_ops_private.source_sync SET last_success_at=NULL;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v4_ops_snapshot()->'tasks') x WHERE x->>'state'='claimed' AND x->>'source_state'='processing' AND x->>'source_active'='true') THEN RAISE EXCEPTION 'source transition lost';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_ops_sync_sources()','EXECUTE') OR has_schema_privilege('authenticated','v4_ops_private','USAGE') THEN RAISE EXCEPTION 'source privileges exposed';END IF;
 IF (SELECT count(*) FROM public.premium_orders WHERE status='processing')<>1 THEN RAISE EXCEPTION 'source mutated';END IF;
END $test$;
ROLLBACK;
