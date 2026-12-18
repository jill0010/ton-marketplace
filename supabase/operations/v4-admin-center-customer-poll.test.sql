BEGIN;
CREATE TABLE IF NOT EXISTS public.telegram_nft_items(nft_address text PRIMARY KEY,asset_type text,collection_address text,normalized_identifier text,synced_at timestamptz);
CREATE TABLE IF NOT EXISTS public.telegram_nft_collection_allowlist(collection_address text PRIMARY KEY,asset_type text,enabled boolean,network text);
INSERT INTO public.telegram_nft_collection_allowlist VALUES('ci-collection','username',true,'-239');
INSERT INTO public.telegram_nft_items VALUES('0:'||repeat('A',64),'username','ci-collection','ci_example','2026-11-10T00:00:00Z');
INSERT INTO auth.sessions(id,user_id) VALUES
 ('10000000-0000-0000-0000-000000000001','0744f173-3f36-438f-b265-9cb3be95ad78'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000004');
SELECT set_config('ci.root_wallet',(SELECT wallet FROM v4_ops_private.root_config),true);
SELECT set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"10000000-0000-0000-0000-000000000001","aal":"aal2","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.root_invite',public.v4_ops_root_invite()::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_challenge();RAISE EXCEPTION 'anonymous accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_challenge();RAISE EXCEPTION 'aal1 accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT set_config('ci.payload',public.v4_ops_wallet_challenge()->>'payload',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);RAISE EXCEPTION 'proof bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_function_privilege('authenticated','public.v4_ops_wallet_bind(uuid,uuid,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'browser can bind';END IF;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_context(current_setting('ci.payload'));RAISE EXCEPTION 'other session accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003',current_setting('ci.payload'),current_setting('ci.root_wallet'),'V4R2') THEN RAISE EXCEPTION 'cross-session bind';END IF;
 IF public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',current_setting('ci.payload'),'0:'||repeat('b',64),'V4R2') THEN RAISE EXCEPTION 'uninvited wallet';END IF;
 IF NOT public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',current_setting('ci.payload'),current_setting('ci.root_wallet'),'V4R2') THEN RAISE EXCEPTION 'proof binding failed';END IF;
 IF public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',current_setting('ci.payload'),current_setting('ci.root_wallet'),'V4R2') THEN RAISE EXCEPTION 'replay accepted';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN
 IF public.v4_ops_wallet_status()->>'verified'<>'false' THEN RAISE EXCEPTION 'proof leaked';END IF;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'browser can forge binding';END IF;
 BEGIN PERFORM public.v4_ops_bot_bind();RAISE EXCEPTION 'legacy binding enabled';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('ci.root_context',public.v4_ops_bot_identity_context()::text,true);
RESET ROLE;
-- Synthetic root identity provisioning is owner-only and rolls back with this test.
SET LOCAL ROLE service_role;
DO $test$ DECLARE c jsonb:=current_setting('ci.root_context')::jsonb; BEGIN
 IF public.v4_ops_bot_oidc_start((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),repeat('b',43),repeat('c',43)) THEN RAISE EXCEPTION 'unprovisioned root accepted';END IF;
END $test$;
RESET ROLE;
INSERT INTO v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision) VALUES((current_setting('ci.root_context')::jsonb)->>'wallet','10001',1);
SET LOCAL ROLE service_role;
DO $test$ DECLARE c jsonb:=current_setting('ci.root_context')::jsonb; BEGIN
 IF public.v4_ops_bot_oidc_start((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),repeat('b',43),repeat('c',43)) THEN RAISE EXCEPTION 'legacy expected ID without independent pin accepted';END IF;
END $test$;
RESET ROLE;
INSERT INTO v4_ops_private.bot_root_identity_pin(wallet,telegram_id,member_revision) VALUES((current_setting('ci.root_context')::jsonb)->>'wallet','10001',1);
SET LOCAL ROLE service_role;
DO $test$ DECLARE c jsonb:=current_setting('ci.root_context')::jsonb; BEGIN
 IF NOT public.v4_ops_bot_oidc_start((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),repeat('b',43),repeat('c',43)) THEN RAISE EXCEPTION 'root challenge failed';END IF;
 IF public.v4_ops_bot_oidc_finish((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),'10001','svipi') THEN RAISE EXCEPTION 'unclaimed challenge accepted';END IF;
 IF (SELECT count(*) FROM public.v4_ops_bot_oidc_claim((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43)))<>1 THEN RAISE EXCEPTION 'claim failed';END IF;
 IF public.v4_ops_bot_oidc_finish((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),'10002','other') THEN RAISE EXCEPTION 'wrong initial root identity';END IF;
 IF NOT public.v4_ops_bot_oidc_finish((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),'10001','svipi') THEN RAISE EXCEPTION 'root bind failed';END IF;
 IF public.v4_ops_bot_oidc_finish((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('a',43),'10001','svipi') THEN RAISE EXCEPTION 'replayed OIDC';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN IF public.v4_ops_bot_status()->>'bound'<>'true' THEN RAISE EXCEPTION 'root binding absent';END IF;END $test$;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_ops_customer_poll_context(text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_customer_index_lookup(text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe polling grants';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_poll_context('10002') IS NOT NULL OR public.v4_ops_customer_index_lookup('10002','username','ci_example') IS NOT NULL THEN RAISE EXCEPTION 'nonroot pilot accepted';END IF;
 IF public.v4_ops_customer_poll_context('10001')->>'welcome_en' IS DISTINCT FROM 'Welcome to Freegment' THEN RAISE EXCEPTION 'missing published welcome';END IF;
 IF jsonb_array_length(public.v4_ops_customer_index_lookup('10001','username','ci_example'))<>1 OR jsonb_array_length(public.v4_ops_customer_index_lookup('10001','nft_address','0:'||repeat('a',64)))<>1 THEN RAISE EXCEPTION 'indexed NFT missing';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.staff_invite',public.v4_ops_set_member('0:'||repeat('a',64),'CI worker',ARRAY['premium:read','premium:claim','premium:review'],now()+interval '1 day',0,'CI grant')::text,true);
SELECT set_config('ci.task',public.v4_ops_create_task('premium','ci-formal-1','Review delivery',1,NULL)::text,true);
SELECT public.v4_ops_create_task('finance','ci-formal-2','Review ledger',0,NULL);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","session_id":"10000000-0000-0000-0000-000000000004","aal":"aal2","is_anonymous":false}',true);
SELECT set_config('ci.staff_payload',public.v4_ops_wallet_challenge()->>'payload',true);
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF NOT public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004',current_setting('ci.staff_payload'),'0:'||repeat('a',64),'V4R2') THEN RAISE EXCEPTION 'staff proof binding failed';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
DO $test$ BEGIN IF public.v4_ops_bot_status()->>'can_bind'<>'false' THEN RAISE EXCEPTION 'unassigned employee eligible';END IF;END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT public.v4_ops_bot_expect_id('0:'||repeat('a',64),1,'10002','CI employee identity');
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","session_id":"10000000-0000-0000-0000-000000000004","aal":"aal2","is_anonymous":false}',true);
SELECT set_config('ci.staff_context',public.v4_ops_bot_identity_context()::text,true);
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ DECLARE c jsonb:=current_setting('ci.staff_context')::jsonb; BEGIN
 IF NOT public.v4_ops_bot_oidc_start((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('d',43),repeat('e',43),repeat('f',43)) THEN RAISE EXCEPTION 'staff challenge failed';END IF;
 IF (SELECT count(*) FROM public.v4_ops_bot_oidc_claim((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('d',43)))<>1 THEN RAISE EXCEPTION 'staff claim failed';END IF;
 IF public.v4_ops_bot_oidc_finish((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('d',43),'10003','staff') THEN RAISE EXCEPTION 'wrong staff ID accepted';END IF;
 IF NOT public.v4_ops_bot_oidc_finish((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('d',43),'10002','staff') THEN RAISE EXCEPTION 'staff bind failed';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(public.v4_ops_snapshot()->'tasks') t WHERE t->>'module'='finance') THEN RAISE EXCEPTION 'scope leaked';END IF;
END $test$;
SELECT public.v4_ops_task_action(current_setting('ci.task')::uuid,1,'claim','CI review claim',NULL);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT public.v4_ops_revoke_member('0:'||repeat('a',64),1,'CI revoke');
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","session_id":"10000000-0000-0000-0000-000000000004","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_snapshot();RAISE EXCEPTION 'revoked accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT public.v4_ops_wallet_clear();
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ DECLARE c jsonb:=current_setting('ci.staff_context')::jsonb;BEGIN
 IF public.v4_ops_bot_oidc_start((c->>'actor')::uuid,(c->>'session')::uuid,c->>'wallet',1,repeat('g',43),repeat('h',43),repeat('i',43)) THEN RAISE EXCEPTION 'revoked employee OIDC accepted';END IF;
END $test$;
RESET ROLE;
ROLLBACK;
