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
INSERT INTO public.premium_orders(id,status,recipient_username,plan_name,payment_method) VALUES('30000000-0000-0000-0000-000000000001','paid','ci_recipient','3 months','GRAM');
INSERT INTO public.premium_payments VALUES('30000000-0000-0000-0000-000000000001','confirmed',true);
INSERT INTO public.ads_campaigns(id,status,moderation_due_at,moderation_version,moderation_local,title,description,target_url) VALUES('30000000-0000-0000-0000-000000000002','pending',now(),1,'unchecked','CI title','CI description','https://example.com');
INSERT INTO public.v4_telegram_identities VALUES('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','10001',now(),now()+interval '1 hour');
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_bot_config(0,true,true,'CI enable');
SELECT public.v4_ops_bot_bind();
SELECT set_config('ci.premium_task',(SELECT x->>'id' FROM jsonb_array_elements(public.v4_ops_snapshot()->'tasks') x WHERE x->>'module'='premium'),true);
SELECT set_config('ci.ads_task',(SELECT x->>'id' FROM jsonb_array_elements(public.v4_ops_snapshot()->'tasks') x WHERE x->>'module'='ads'),true);
SELECT public.v4_ops_task_action(current_setting('ci.ads_task')::uuid,1,'claim','CI ads claim',NULL);
SELECT public.v4_ops_reject_campaign(current_setting('ci.ads_task')::uuid,2,'CI pending reject');
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.staff_invite')::uuid);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_business_detail(current_setting('ci.premium_task')::uuid,1);RAISE EXCEPTION 'unclaimed data leaked';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_bot_config(1,true,true,'CI escalate');RAISE EXCEPTION 'staff changed policy';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT public.v4_ops_task_action(current_setting('ci.premium_task')::uuid,1,'claim','CI premium claim',NULL);
DO $test$ BEGIN
 IF public.v4_ops_business_detail(current_setting('ci.premium_task')::uuid,2)->>'recipient' IS DISTINCT FROM 'ci_recipient' THEN RAISE EXCEPTION 'missing scoped detail';END IF;
 BEGIN PERFORM public.v4_ops_reject_campaign(current_setting('ci.ads_task')::uuid,2,'CI cross scope');RAISE EXCEPTION 'scope bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
INSERT INTO public.v4_premium_refunds VALUES('30000000-0000-0000-0000-000000000001','requested');
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_business_detail(current_setting('ci.premium_task')::uuid,2);RAISE EXCEPTION 'refund gate bypass';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PREMIUM_REVIEW_UNAVAILABLE' THEN RAISE;END IF;END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT status FROM public.ads_campaigns WHERE id='30000000-0000-0000-0000-000000000002')<>'rejected' THEN RAISE EXCEPTION 'real rejection missing';END IF;
 IF (SELECT status FROM public.premium_orders WHERE id='30000000-0000-0000-0000-000000000001')<>'paid' THEN RAISE EXCEPTION 'premium mutation';END IF;
 IF has_function_privilege('authenticated','public.v4_ops_bot_claim()','EXECUTE') OR has_function_privilege('anon','public.v4_ops_business_detail(uuid,bigint)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grants';END IF;
END $test$;
INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority) VALUES('system','ci-urgent','CI urgent',0);
SET LOCAL ROLE service_role;
SELECT public.v4_ops_bot_health('internal',true);
SELECT set_config('ci.notice',public.v4_ops_bot_claim()::text,true);
DO $test$ BEGIN
 IF current_setting('ci.notice')::jsonb->>'chat_id' IS DISTINCT FROM '10001' THEN RAISE EXCEPTION 'wrong destination';END IF;
 IF public.v4_ops_bot_claim() IS NOT NULL THEN RAISE EXCEPTION 'duplicate send';END IF;
END $test$;
SELECT public.v4_ops_bot_finish((current_setting('ci.notice')::jsonb->>'id')::uuid,(current_setting('ci.notice')::jsonb->>'lease')::uuid,'uncertain',NULL);
RESET ROLE;
ROLLBACK;
