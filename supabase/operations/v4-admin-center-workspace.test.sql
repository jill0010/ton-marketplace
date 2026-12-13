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
SELECT set_config('ci.task',public.v4_ops_create_task('premium','ci-review','CI review',1,NULL)::text,true);
SELECT set_config('ci.other',public.v4_ops_create_task('ads','ci-other','CI other',1,NULL)::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_task_history(current_setting('ci.task')::uuid);RAISE EXCEPTION 'unassigned history leaked';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_task_action(current_setting('ci.task')::uuid,1,'assign','CI bypass','0:'||repeat('a',64));RAISE EXCEPTION 'assignment bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_task_action(current_setting('ci.task')::uuid,1,'assign','CI root assign','0:'||repeat('a',64));
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_task_action(current_setting('ci.other')::uuid,1,'assign','CI invalid target','0:'||repeat('a',64));RAISE EXCEPTION 'cross module';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'TARGET_NOT_AUTHORIZED' THEN RAISE;END IF;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_task_note(current_setting('ci.task')::uuid,2,'CI checked source');
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v4_ops_task_history(current_setting('ci.task')::uuid)) x WHERE x->>'action'='task_note' AND x->'detail'->>'reason'='CI checked source') THEN RAISE EXCEPTION 'note missing';END IF;
 BEGIN PERFORM public.v4_ops_task_note(current_setting('ci.task')::uuid,2,'CI stale note');RAISE EXCEPTION 'stale note accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_task_history(current_setting('ci.other')::uuid);RAISE EXCEPTION 'cross scope history';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_task_action(current_setting('ci.task')::uuid,3,'release','CI verified release',NULL);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_task_history(current_setting('ci.task')::uuid);RAISE EXCEPTION 'released history leaked';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT state FROM v4_ops_private.tasks WHERE id=current_setting('ci.task')::uuid)<>'open' OR (SELECT assignee FROM v4_ops_private.tasks WHERE id=current_setting('ci.task')::uuid) IS NOT NULL THEN RAISE EXCEPTION 'release failed';END IF;
 IF has_function_privilege('anon','public.v4_ops_task_history(uuid)','EXECUTE') OR has_function_privilege('service_role','public.v4_ops_task_note(uuid,bigint,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grants';END IF;
END $test$;
ROLLBACK;
