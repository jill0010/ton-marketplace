BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES
 ('11000000-0000-0000-0000-000000000001','21000000-0000-0000-0000-000000000001'),
 ('11000000-0000-0000-0000-000000000002','21000000-0000-0000-0000-000000000002'),
 ('11000000-0000-0000-0000-000000000003','21000000-0000-0000-0000-000000000003');
INSERT INTO v4_ops_private.members(wallet,actor,display_name,active,scopes) VALUES('0:'||repeat('b',64),'21000000-0000-0000-0000-000000000002','CI wallet operator',true,ARRAY['premium:read']);
SELECT set_config('request.jwt.claims','{"sub":"21000000-0000-0000-0000-000000000001","session_id":"11000000-0000-0000-0000-000000000001","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_login_challenge();RAISE EXCEPTION 'disabled allowed';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'WALLET_LOGIN_DISABLED' THEN RAISE;END IF;END;
 IF has_function_privilege('authenticated','public.v4_ops_wallet_login_consume(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_wallet_login_challenge()','EXECUTE') THEN RAISE EXCEPTION 'unsafe grant';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.wallet_login_policy SET enabled=true WHERE singleton;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.login_payload',public.v4_ops_wallet_login_challenge()->>'payload',true);
DO $test$ BEGIN
 IF public.v4_ops_wallet_login_context(current_setting('ci.login_payload'))->>'actor'<>'21000000-0000-0000-0000-000000000001' THEN RAISE EXCEPTION 'wrong context';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('ci.login_ticket',public.v4_ops_wallet_login_consume('21000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',current_setting('ci.login_payload'),'0:'||repeat('b',64),'V4R2')->>'ticket',true);
DO $test$ BEGIN
 IF public.v4_ops_wallet_login_consume('21000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',current_setting('ci.login_payload'),'0:'||repeat('b',64),'V4R2') IS NOT NULL THEN RAISE EXCEPTION 'proof replay';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"21000000-0000-0000-0000-000000000002","session_id":"11000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_login_bind(current_setting('ci.login_ticket')::uuid);RAISE EXCEPTION 'aal1 bound';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"21000000-0000-0000-0000-000000000003","session_id":"11000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN IF public.v4_ops_wallet_login_bind(current_setting('ci.login_ticket')::uuid) THEN RAISE EXCEPTION 'wrong actor bound';END IF;END $test$;
SELECT set_config('request.jwt.claims','{"sub":"21000000-0000-0000-0000-000000000002","session_id":"11000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN
 IF NOT public.v4_ops_wallet_login_bind(current_setting('ci.login_ticket')::uuid) THEN RAISE EXCEPTION 'valid bind rejected';END IF;
 IF public.v4_ops_wallet_status()->>'address'<>'0:'||repeat('b',64) THEN RAISE EXCEPTION 'proof missing';END IF;
 IF public.v4_ops_wallet_login_bind(current_setting('ci.login_ticket')::uuid) THEN RAISE EXCEPTION 'ticket replay';END IF;
 IF NOT public.v4_ops_resume_session() THEN RAISE EXCEPTION 'session resume failed';END IF;
END $test$;
RESET ROLE;
ROLLBACK;
