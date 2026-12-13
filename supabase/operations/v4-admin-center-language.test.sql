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
SELECT set_config('ci.staff_invite',public.v4_ops_set_member('0:'||repeat('a',64),'CI translator',ARRAY['language:read','language:review'],now()+interval '1 day',0,'CI grant')::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
SELECT public.v4_ops_language_edit(0,'nav.home','zh','商城首页','CI revision');
DO $test$ BEGIN
 IF public.v4_public_language_pack('zh')->'entries'->>'nav.home'<>'首页' THEN RAISE EXCEPTION 'draft leaked';END IF;
 BEGIN PERFORM public.v4_ops_language_edit(1,'brand.premium','zh','高级版','CI protection');RAISE EXCEPTION 'protected brand lost';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_TRANSLATION' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_language_edit(1,'nav.home','zh','https://example.com','CI unsafe');RAISE EXCEPTION 'URL accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_TRANSLATION' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_language_publish(1,'CI escalation');RAISE EXCEPTION 'employee published';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_language_publish(1,'CI publish');
DO $test$ BEGIN
 IF public.v4_public_language_pack('zh')->'entries'->>'nav.home'<>'商城首页' THEN RAISE EXCEPTION 'publication missing';END IF;
 BEGIN PERFORM public.v4_ops_language_edit(1,'nav.home','zh','过期草稿','CI stale');RAISE EXCEPTION 'stale draft accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LANGUAGE_REVISION_CONFLICT' THEN RAISE;END IF;END;
END $test$;
SELECT public.v4_ops_language_publish(2,'CI restore',1);
RESET ROLE;
SET LOCAL ROLE anon;
DO $test$ BEGIN
 IF public.v4_public_language_pack('zh')->'entries'->>'nav.home'<>'首页' OR (public.v4_public_language_pack('zh')->>'version')::int<>3 THEN RAISE EXCEPTION 'rollback not versioned';END IF;
 IF has_function_privilege(current_user,'public.v4_ops_language_snapshot()','EXECUTE') THEN RAISE EXCEPTION 'draft accessible';END IF;
END $test$;
RESET ROLE;
ROLLBACK;
