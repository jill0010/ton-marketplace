BEGIN;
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
RESET ROLE;
INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority,source_active) VALUES('ads','auto:campaign:30000000-0000-0000-0000-000000000201','CI active source',2,true);
SELECT set_config('ci.guard_task',(SELECT id::text FROM v4_ops_private.tasks WHERE source_ref='auto:campaign:30000000-0000-0000-0000-000000000201'),true);
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_task_action(current_setting('ci.guard_task')::uuid,1,'claim','CI claim',NULL);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_task_action(current_setting('ci.guard_task')::uuid,2,'review','CI active review',NULL);RAISE EXCEPTION 'active review accepted';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'SOURCE_REVIEW_REQUIRED' THEN RAISE;END IF;END;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.tasks SET source_active=false,revision=revision+1 WHERE id=current_setting('ci.guard_task')::uuid;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_task_action(current_setting('ci.guard_task')::uuid,3,'review','CI source checked',NULL);
RESET ROLE;
ROLLBACK;
