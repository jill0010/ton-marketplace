BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES('91000000-0000-0000-0000-000000000001','91000000-0000-0000-0000-000000000002');
INSERT INTO public.v4_telegram_identities(session_id,actor,telegram_id,verified_at,expires_at)
VALUES('91000000-0000-0000-0000-000000000001','91000000-0000-0000-0000-000000000002','999123',now(),now()+interval '1 hour');
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_lookup_context('999123') IS NOT NULL OR public.v4_ops_customer_lookup_reserve('999123') THEN RAISE EXCEPTION 'default gate bypass';END IF;
 IF has_function_privilege('authenticated','public.v4_ops_customer_lookup_context(text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_customer_lookup_reserve(text)','EXECUTE') OR has_function_privilege('service_role','public.v4_ops_customer_lookup_config(bigint,boolean,text)','EXECUTE') THEN RAISE EXCEPTION 'incorrect lookup grants';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_lookup_policy SET enabled=true WHERE singleton;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_lookup_context('999123')->>'lookup_access' IS DISTINCT FROM 'customer' OR public.v4_ops_customer_poll_context('999123') IS NOT NULL THEN RAISE EXCEPTION 'customer context missing or pilot expanded';END IF;
 IF public.v4_ops_customer_lookup_context('999124') IS NOT NULL THEN RAISE EXCEPTION 'unverified lookup accepted';END IF;
 FOR i IN 1..10 LOOP IF NOT public.v4_ops_customer_lookup_reserve('999123') THEN RAISE EXCEPTION 'unexpected quota denial';END IF;END LOOP;
 IF public.v4_ops_customer_lookup_reserve('999123') THEN RAISE EXCEPTION 'quota exceeded';END IF;
END $test$;
RESET ROLE;
DELETE FROM auth.sessions WHERE id='91000000-0000-0000-0000-000000000001';
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_ops_customer_lookup_context('999123') IS NOT NULL THEN RAISE EXCEPTION 'revoked session accepted';END IF;END $test$;
RESET ROLE;
ROLLBACK;
