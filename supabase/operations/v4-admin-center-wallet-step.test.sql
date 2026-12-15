BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES('14000000-0000-0000-0000-000000000001','24000000-0000-0000-0000-000000000001'),('14000000-0000-0000-0000-000000000002','24000000-0000-0000-0000-000000000001');
INSERT INTO v4_ops_private.members(wallet,actor,display_name,active,scopes) VALUES('0:'||repeat('d',64),'24000000-0000-0000-0000-000000000001','CI signature operator',true,ARRAY['premium:read']);
INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version) VALUES('14000000-0000-0000-0000-000000000001','24000000-0000-0000-0000-000000000001','0:'||repeat('d',64),'V4R2');
UPDATE v4_ops_private.fast_session_policy SET enabled=true;
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','24000000-0000-0000-0000-000000000001','session_id','14000000-0000-0000-0000-000000000001','aal','aal2','is_anonymous',false,'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch FROM clock_timestamp())))))::text,true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_open_session() OR NOT public.v4_ops_fast_session_start() THEN RAISE EXCEPTION 'setup failed';END IF;
 IF public.v4_ops_wallet_step_status()->>'mode'<>'disabled' THEN RAISE EXCEPTION 'default enabled';END IF;
 BEGIN PERFORM public.v4_ops_wallet_step_challenge();RAISE EXCEPTION 'disabled allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_function_privilege('authenticated','public.v4_ops_wallet_step_consume(uuid,uuid,text,text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_wallet_step_challenge()','EXECUTE') THEN RAISE EXCEPTION 'unsafe grants';END IF;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.wallet_step_policy SET mode='observe';
SET LOCAL ROLE authenticated;
SELECT set_config('ci.step_nonce',public.v4_ops_wallet_step_challenge()->>'nonce',true);
DO $t$ BEGIN IF public.v4_ops_wallet_step_context(current_setting('ci.step_nonce'))->>'wallet'<>'0:'||repeat('d',64) THEN RAISE EXCEPTION 'context mismatch';END IF;END $t$;
RESET ROLE;
SELECT set_config('ci.step_user_claims',current_setting('request.jwt.claims'),true);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF public.v4_ops_wallet_step_consume('24000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000002',current_setting('ci.step_nonce'),'0:'||repeat('d',64)) THEN RAISE EXCEPTION 'wrong session consumed';END IF;
 IF NOT public.v4_ops_wallet_step_consume('24000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000001',current_setting('ci.step_nonce'),'0:'||repeat('d',64)) THEN RAISE EXCEPTION 'consume failed';END IF;
 IF public.v4_ops_wallet_step_consume('24000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000001',current_setting('ci.step_nonce'),'0:'||repeat('d',64)) THEN RAISE EXCEPTION 'replay accepted';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims',current_setting('ci.step_user_claims'),true);
DO $audit$ BEGIN IF NOT EXISTS(SELECT 1 FROM v4_ops_private.audit WHERE actor='24000000-0000-0000-0000-000000000001' AND wallet='0:'||repeat('d',64) AND action='wallet_sensitive_confirmation' AND detail->>'mode'='observe') THEN RAISE EXCEPTION 'missing verified actor audit'; END IF; END $audit$;
SELECT set_config('request.jwt.claims','{"sub":"24000000-0000-0000-0000-000000000001","session_id":"14000000-0000-0000-0000-000000000001","aal":"aal2","is_anonymous":false}',true);
DO $t$ BEGIN
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'observe mode granted rights';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_MFA_REQUIRED' THEN RAISE;END IF;END;
END $t$;
UPDATE v4_ops_private.wallet_step_policy SET mode='wallet';
DO $t$ BEGIN
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'observe receipt promoted';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
END $t$;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.step_nonce',public.v4_ops_wallet_step_challenge()->>'nonce',true);
RESET ROLE;
SELECT set_config('ci.step_user_claims',current_setting('request.jwt.claims'),true);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SET LOCAL ROLE service_role;
DO $t$ BEGIN IF NOT public.v4_ops_wallet_step_consume('24000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000001',current_setting('ci.step_nonce'),'0:'||repeat('d',64)) THEN RAISE EXCEPTION 'wallet-mode consume failed';END IF;END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims',current_setting('ci.step_user_claims'),true);
DO $t$ BEGIN PERFORM v4_ops_private.member_for_session();END $t$;
UPDATE v4_ops_private.wallet_step_receipts SET verified_at=clock_timestamp()-interval '6 minutes';
DO $t$ BEGIN
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'expired signature accepted';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
END $t$;
UPDATE v4_ops_private.wallet_step_receipts SET verified_at=clock_timestamp();
UPDATE v4_ops_private.members SET revision=revision+1 WHERE wallet='0:'||repeat('d',64);
DO $t$ BEGIN
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'revoked revision accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
ROLLBACK;
