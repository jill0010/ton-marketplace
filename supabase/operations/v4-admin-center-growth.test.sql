BEGIN;
DO $test$ BEGIN
 IF has_table_privilege('authenticated','v4_ops_private.growth_attributions','INSERT') OR has_function_privilege('anon','public.v4_growth_capture_referral(text)','EXECUTE') OR has_function_privilege('service_role','public.v4_ops_growth_capture_policy(bigint,boolean,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe growth grants';END IF;
 IF (SELECT capture_enabled FROM v4_ops_private.growth_policy WHERE singleton) THEN RAISE EXCEPTION 'growth default enabled';END IF;
END $test$;
INSERT INTO auth.sessions(id,user_id) VALUES
 ('a0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001'),
 ('a0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000002'),
 ('a0000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000003');
INSERT INTO public.ci_ops_proofs VALUES
 ('b0000000-0000-0000-0000-000000000001','0:'||repeat('1',64),'-239',now(),now()+interval '1 hour'),
 ('b0000000-0000-0000-0000-000000000002','0:'||repeat('2',64),'-239',now(),now()+interval '1 hour'),
 ('b0000000-0000-0000-0000-000000000003','0:'||repeat('3',64),'-239',now(),now()+interval '1 hour');
INSERT INTO public.v4_telegram_identities(session_id,actor,telegram_id,verified_at,expires_at) VALUES
 ('a0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','90001',now(),now()+interval '1 hour'),
 ('a0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000002','90002',now(),now()+interval '1 hour'),
 ('a0000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000003','90002',now(),now()+interval '1 hour');
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000001","session_id":"a0000000-0000-0000-0000-000000000001","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.v4_growth_my_referral();RAISE EXCEPTION 'disabled capture allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_growth_snapshot();RAISE EXCEPTION 'customer admin access';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
-- Test-only policy change; production must use root RPC.
UPDATE v4_ops_private.growth_policy SET capture_enabled=true WHERE singleton;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.growth_code',public.v4_growth_my_referral()->>'code',true);
DO $test$ BEGIN
 IF public.v4_growth_my_referral()->>'code' IS DISTINCT FROM current_setting('ci.growth_code') THEN RAISE EXCEPTION 'unstable code';END IF;
 IF public.v4_growth_capture_referral(current_setting('ci.growth_code')) THEN RAISE EXCEPTION 'self invite accepted';END IF;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000002","session_id":"a0000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":true}',true);
DO $test$ BEGIN
 IF NOT public.v4_growth_capture_referral(current_setting('ci.growth_code')) THEN RAISE EXCEPTION 'valid capture rejected';END IF;
 IF public.v4_growth_capture_referral(current_setting('ci.growth_code')) THEN RAISE EXCEPTION 'repeat capture accepted';END IF;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000003","session_id":"a0000000-0000-0000-0000-000000000003","aal":"aal1","is_anonymous":true}',true);
DO $test$ BEGIN
 IF public.v4_growth_capture_referral(current_setting('ci.growth_code')) THEN RAISE EXCEPTION 'duplicate TG accepted';END IF;
 BEGIN PERFORM public.v4_growth_my_referral();RAISE EXCEPTION 'duplicate TG code accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM v4_ops_private.growth_attributions)<>1 THEN RAISE EXCEPTION 'wrong attribution count';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_referrers)<>1 THEN RAISE EXCEPTION 'wrong referral code count';END IF;
END $test$;
ROLLBACK;
