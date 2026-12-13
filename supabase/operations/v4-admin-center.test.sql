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
SELECT set_config('ci.task',public.v4_ops_create_task('premium','ci-order-1','Review delivery',1,NULL)::text,true);
SELECT public.v4_ops_create_task('finance','ci-fund-1','Review ledger',0,NULL);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
DO $test$ BEGIN
 IF jsonb_array_length(public.v4_ops_snapshot()->'tasks')<>1 OR jsonb_array_length(public.v4_ops_snapshot()->'members')<>0 THEN RAISE EXCEPTION 'scope leaked';END IF;
 BEGIN PERFORM public.v4_ops_create_task('finance','bad','unauthorized',0,NULL);RAISE EXCEPTION 'employee created root task';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT public.v4_ops_task_action(current_setting('ci.task')::uuid,1,'claim','CI review claim',NULL);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_task_action(current_setting('ci.task')::uuid,1,'claim','CI duplicate',NULL);RAISE EXCEPTION 'duplicate claim';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'TASK_CONFLICT' THEN RAISE;END IF;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_revoke_member('0:'||repeat('a',64),1,'CI revoke');
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_snapshot();RAISE EXCEPTION 'revoked session accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_task_action(current_setting('ci.task')::uuid,2,'review','CI revoked actor',NULL);RAISE EXCEPTION 'revoked task action accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.tasks WHERE id=current_setting('ci.task')::uuid AND state='claimed' AND assignee='0:'||repeat('a',64)) THEN RAISE EXCEPTION 'revocation lost in-flight task';END IF;
 IF has_schema_privilege('authenticated','v4_ops_private','USAGE') OR has_function_privilege('anon','public.v4_ops_snapshot()','EXECUTE') THEN RAISE EXCEPTION 'private workspace exposed';END IF;
END $test$;
ROLLBACK;
