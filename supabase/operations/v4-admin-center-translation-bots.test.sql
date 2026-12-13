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
RESET ROLE;
INSERT INTO public.ads_campaigns(id,status,moderation_due_at,moderation_version,moderation_local,title,description,target_url) VALUES
('30000000-0000-0000-0000-000000000001','pending',now(),1,'unchecked','Beautiful gifts','Explore our collection','https://example.com'),
('30000000-0000-0000-0000-000000000002','pending',now(),1,'unchecked','Telegram Premium','Save 20%','https://example.com');
SET LOCAL ROLE authenticated;
SELECT set_config('ci.j',public.v4_ops_translation_enqueue('30000000-0000-0000-0000-000000000001','zh','CI public copy')::text,true);
SELECT set_config('ci.protected',public.v4_ops_translation_enqueue('30000000-0000-0000-0000-000000000002','zh','CI protected copy')::text,true);
DO $test$ BEGIN
 IF public.v4_ops_translation_enqueue('30000000-0000-0000-0000-000000000001','zh','CI duplicate')::text<>current_setting('ci.j') THEN RAISE EXCEPTION 'duplicate';END IF;
 IF jsonb_array_length(public.v4_ops_translation_snapshot()->'jobs')<>2 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v4_ops_translation_snapshot()->'jobs') x WHERE x->>'id'=current_setting('ci.protected') AND x->>'state'='manual' AND x->>'current'='true' AND NOT(x ? 'lease')) THEN RAISE EXCEPTION 'snapshot invalid';END IF;
 IF has_function_privilege(current_user,'public.v4_translation_claim()','EXECUTE') THEN RAISE EXCEPTION 'worker exposed';END IF;
END $test$;
SELECT public.v4_ops_translation_policy(0,true,'CI fixture enable');
SELECT public.v4_ops_bot_template_save('internal',0,'{"urgent_en":"Freegment urgent operations review","urgent_zh":"Freegment 紧急待办","assignment_en":"Freegment assigned task","assignment_zh":"Freegment 已分配待办"}','CI draft');
SELECT public.v4_ops_bot_template_publish('internal',1,'CI publish');
SELECT set_config('ci.staff_invite',public.v4_ops_set_member('0:'||repeat('a',64),'CI editor',ARRAY['language:read','bots:read','bots:review'],now()+interval '1 day',0,'CI grant')::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_bot_template_publish('internal',2,'CI bypass');RAISE EXCEPTION 'employee published';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_translation_policy(1,false,'CI bypass');RAISE EXCEPTION 'employee policy';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('ci.claim',public.v4_translation_claim()::text,true);
DO $test$ BEGIN
 IF current_setting('ci.claim')::jsonb->>'id' IS DISTINCT FROM current_setting('ci.j') THEN RAISE EXCEPTION 'wrong claim';END IF;
 IF public.v4_translation_claim() IS NOT NULL THEN RAISE EXCEPTION 'double request';END IF;
 IF public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh') IS NOT NULL THEN RAISE EXCEPTION 'unreviewed cache';END IF;
END $test$;
SELECT public.v4_translation_finish(current_setting('ci.j')::uuid,(current_setting('ci.claim')::jsonb->>'lease')::uuid,'精美礼物','探索我们的系列',false);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_translation_review(current_setting('ci.j')::uuid,3,'精美礼物','探索我们的系列','CI human review');
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_translation_review(current_setting('ci.protected')::uuid,1,'Telegram Premium','节省 30%','CI changed amount');RAISE EXCEPTION 'amount changed';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_TRANSLATION' THEN RAISE;END IF;END;
END $test$;
SELECT public.v4_ops_translation_review(current_setting('ci.protected')::uuid,1,'Telegram Premium','节省 20%','CI manual review');
SELECT public.v4_ops_bot_template_publish('internal',2,'CI restore',1);
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh')->>'title' IS DISTINCT FROM '精美礼物' THEN RAISE EXCEPTION 'missing reviewed cache';END IF;
END $test$;
RESET ROLE;
UPDATE public.ads_campaigns SET title='Changed gifts' WHERE id='30000000-0000-0000-0000-000000000001';
DO $test$ BEGIN
 IF public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh') IS NOT NULL THEN RAISE EXCEPTION 'stale translation served';END IF;
 IF (SELECT count(*) FROM v4_ops_private.translation_usage)<>1 THEN RAISE EXCEPTION 'quota duplicate';END IF;
 IF has_function_privilege('anon','public.v4_ops_translation_snapshot()','EXECUTE') THEN RAISE EXCEPTION 'private data exposed';END IF;
END $test$;
ROLLBACK;
