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
SELECT set_config('ci.root_session_before',(public.v4_ops_snapshot()->>'session_expires_at'),true);
DO $test$ BEGIN
 IF NOT public.v4_ops_resume_session() OR (public.v4_ops_snapshot()->>'session_expires_at') IS DISTINCT FROM current_setting('ci.root_session_before') THEN RAISE EXCEPTION 'resume extended live session';END IF;
 IF public.v4_ops_ui_status()->>'needs_root_invite'<>'false' THEN RAISE EXCEPTION 'root invite still visible';END IF;
END $test$;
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
DO $test$ BEGIN
 IF public.v4_ops_resume_session() THEN RAISE EXCEPTION 'revoked member resumed';END IF;
END $test$;
SELECT public.v4_ops_wallet_clear();
RESET ROLE;
UPDATE v4_ops_private.tasks SET archived_at=clock_timestamp(),archive_reason='CI archive' WHERE source_ref='ci-formal-2';
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
DO $test$ DECLARE snap jsonb; aid uuid; BEGIN
 snap:=public.v4_ops_snapshot();
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'tasks') t WHERE t->>'source_ref'='ci-formal-2') OR jsonb_array_length(snap->'archived_tests')<>1 THEN RAISE EXCEPTION 'archive projection incorrect';END IF;
 aid:=(snap->'archived_tests'->0->>'id')::uuid;
 IF jsonb_array_length(public.v4_ops_task_history(aid))<1 THEN RAISE EXCEPTION 'archive audit missing';END IF;
 BEGIN PERFORM public.v4_ops_task_action(aid,1,'claim','CI forbidden archive claim',NULL);RAISE EXCEPTION 'archived task claim accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'TASK_CONFLICT' THEN RAISE;END IF;END;
END $test$;
RESET ROLE;
ROLLBACK;
