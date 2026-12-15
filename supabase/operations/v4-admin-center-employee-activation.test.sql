BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES
 ('16000000-0000-0000-0000-000000000001','26000000-0000-0000-0000-000000000001'),
 ('16000000-0000-0000-0000-000000000002','26000000-0000-0000-0000-000000000002'),
 ('16000000-0000-0000-0000-000000000003','26000000-0000-0000-0000-000000000003');
UPDATE v4_ops_private.wallet_login_policy SET enabled=true,wallet_only=true;
UPDATE v4_ops_private.fast_session_policy SET enabled=true;
UPDATE v4_ops_private.wallet_step_policy SET mode='wallet';
INSERT INTO v4_ops_private.members(wallet,display_name,scopes,expires_at) VALUES
 ('0:'||repeat('d',64),'CI invite employee',ARRAY['support:read'],clock_timestamp()+interval '1 day'),
 ('0:'||repeat('f',64),'CI other employee',ARRAY['support:read'],clock_timestamp()+interval '1 day');
INSERT INTO v4_ops_private.invites(token,wallet,revision,expires_at) VALUES
 ('36000000-0000-0000-0000-000000000001','0:'||repeat('d',64),1,clock_timestamp()+interval '10 minutes');
SELECT set_config('request.jwt.claims','{"sub":"26000000-0000-0000-0000-000000000001","session_id":"16000000-0000-0000-0000-000000000001","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.employee_challenge',public.v4_ops_wallet_login_challenge()->>'payload',true);
DO $t$ BEGIN
 IF has_function_privilege('authenticated','public.v4_ops_employee_activation_reserve(uuid,uuid,text,text,text,uuid)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_employee_activation_bind(uuid)','EXECUTE') THEN RAISE EXCEPTION 'unsafe activation grant';END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF public.v4_ops_employee_activation_reserve('26000000-0000-0000-0000-000000000001','16000000-0000-0000-0000-000000000001',current_setting('ci.employee_challenge'),'0:'||repeat('f',64),'V4R2','36000000-0000-0000-0000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'wrong wallet accepted';END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.employee_challenge',public.v4_ops_wallet_login_challenge()->>'payload',true);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('ci.employee_ticket',public.v4_ops_employee_activation_reserve('26000000-0000-0000-0000-000000000001','16000000-0000-0000-0000-000000000001',current_setting('ci.employee_challenge'),'0:'||repeat('d',64),'V4R2','36000000-0000-0000-0000-000000000001')::text,true);
DO $t$ BEGIN
 IF coalesce(current_setting('ci.employee_ticket',true),'')='' THEN RAISE EXCEPTION 'valid invitation rejected';END IF;
 IF public.v4_ops_employee_activation_reserve('26000000-0000-0000-0000-000000000001','16000000-0000-0000-0000-000000000001',current_setting('ci.employee_challenge'),'0:'||repeat('d',64),'V4R2','36000000-0000-0000-0000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'challenge replay';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"26000000-0000-0000-0000-000000000003","session_id":"16000000-0000-0000-0000-000000000003","aal":"aal1","is_anonymous":false,"email":"wrong@example.invalid"}',true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_employee_activation_bind((current_setting('ci.employee_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'wrong account accepted';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','26000000-0000-0000-0000-000000000002','session_id','16000000-0000-0000-0000-000000000002','aal','aal1','is_anonymous',false,'email',current_setting('ci.employee_ticket')::jsonb->>'account_email')::text,true);
UPDATE v4_ops_private.members SET revision=2 WHERE wallet='0:'||repeat('d',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_employee_activation_bind((current_setting('ci.employee_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'revoked invitation accepted';END IF;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.members SET revision=1 WHERE wallet='0:'||repeat('d',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_employee_activation_bind((current_setting('ci.employee_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'valid employee activation rejected';END IF;
 IF public.v4_ops_fast_session_status()->>'verified'<>'true' OR public.v4_ops_legacy_wallet_admission(false) OR public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'employee admission mismatch';END IF;
 IF public.v4_ops_employee_activation_bind((current_setting('ci.employee_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'activation replay';END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.members WHERE wallet='0:'||repeat('d',64) AND active AND NOT is_root AND actor='26000000-0000-0000-0000-000000000002' AND scopes=ARRAY['support:read']) OR NOT EXISTS(SELECT 1 FROM v4_ops_private.invites WHERE token='36000000-0000-0000-0000-000000000001' AND consumed_at IS NOT NULL) THEN RAISE EXCEPTION 'invitation/permissions not preserved';END IF;
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'fresh signature bypass';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
END $t$;
ROLLBACK;
