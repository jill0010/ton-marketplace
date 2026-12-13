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
SELECT set_config('ci.staff_invite',public.v4_ops_set_member('0:'||repeat('a',64),'CI layout editor',ARRAY['system:read','system:review'],now()+interval '1 day',0,'CI grant')::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
SELECT public.v4_ops_layout_save(0,'{"density":"compact","header":["ads","premium","channels"],"footer":["privacy","terms","support","about","auctions"],"brand_line":false}','CI draft');
DO $test$ BEGIN
 IF public.v4_public_layout()->'config'->>'density'<>'standard' THEN RAISE EXCEPTION 'draft leaked';END IF;
 BEGIN PERFORM public.v4_ops_layout_save(1,'{"density":"compact","header":["ads","premium","channels"],"footer":["privacy","privacy","support","about","auctions"],"brand_line":false}','CI missing legal');RAISE EXCEPTION 'missing terms accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_LAYOUT' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_layout_save(1,'{"density":"compact","header":["ads","premium","channels"],"footer":["privacy","terms","support","about","auctions"],"brand_line":false,"mayBroadcast":true}','CI forbidden flag');RAISE EXCEPTION 'business flag accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_LAYOUT' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_layout_publish(1,'CI escalate');RAISE EXCEPTION 'employee published';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_layout_publish(1,'CI publish');
DO $test$ BEGIN
 IF public.v4_public_layout()->'config' IS DISTINCT FROM '{"density":"compact","header":["ads","premium","channels"],"footer":["privacy","terms","support","about","auctions"],"brand_line":false}'::jsonb THEN RAISE EXCEPTION 'wrong public layout';END IF;
 BEGIN PERFORM public.v4_ops_layout_save(1,'{"density":"standard","header":["channels","premium","ads"],"footer":["auctions","about","terms","privacy","support"],"brand_line":true}','CI stale');RAISE EXCEPTION 'stale write';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LAYOUT_REVISION_CONFLICT' THEN RAISE;END IF;END;
END $test$;
SELECT public.v4_ops_layout_publish(2,'CI restore',1);
SELECT public.v4_ops_revoke_member('0:'||repeat('a',64),1,'CI revoke');
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_layout_snapshot();RAISE EXCEPTION 'revoked access';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $test$ BEGIN
 IF public.v4_public_layout()->'config' IS DISTINCT FROM '{"density":"standard","header":["channels","premium","ads"],"footer":["auctions","about","terms","privacy","support"],"brand_line":true}'::jsonb OR (public.v4_public_layout()->>'version')::int<>3 THEN RAISE EXCEPTION 'restore failed';END IF;
 IF has_function_privilege(current_user,'public.v4_ops_layout_snapshot()','EXECUTE') THEN RAISE EXCEPTION 'private layout exposed';END IF;
END $test$;
RESET ROLE;
ROLLBACK;
