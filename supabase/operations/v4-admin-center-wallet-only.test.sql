BEGIN;
-- Run after existing wallet-login, fast-session, wallet-step and wallet-only SQL.
INSERT INTO auth.sessions(id,user_id) VALUES
 ('15000000-0000-0000-0000-000000000001','25000000-0000-0000-0000-000000000001'),
 ('15000000-0000-0000-0000-000000000002','25000000-0000-0000-0000-000000000002'),
 ('15000000-0000-0000-0000-000000000003','25000000-0000-0000-0000-000000000002');
INSERT INTO v4_ops_private.members(wallet,actor,display_name,active,scopes) VALUES('0:'||repeat('e',64),'25000000-0000-0000-0000-000000000002','CI wallet-only operator',true,ARRAY['premium:read']);
UPDATE v4_ops_private.wallet_login_policy SET enabled=true,wallet_only=false;
UPDATE v4_ops_private.fast_session_policy SET enabled=true;
UPDATE v4_ops_private.wallet_step_policy SET mode='wallet';
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000001","session_id":"15000000-0000-0000-0000-000000000001","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.wallet_old',public.v4_ops_wallet_login_challenge()::text,true);
DO $t$ BEGIN IF current_setting('ci.wallet_old')::jsonb->>'wallet_only'<>'false' THEN RAISE EXCEPTION 'dormant mode failed';END IF;END $t$;
RESET ROLE;
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=true;
UPDATE v4_ops_private.wallet_login_challenges SET issued_at=clock_timestamp()-interval '6 seconds';
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_login_context(current_setting('ci.wallet_old')::jsonb->>'payload');RAISE EXCEPTION 'old challenge upgraded';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
SELECT set_config('ci.wallet_new',public.v4_ops_wallet_login_challenge()::text,true);
DO $t$ BEGIN
 IF current_setting('ci.wallet_new')::jsonb->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'wallet-only challenge missing';END IF;
 IF public.v4_ops_wallet_login_context(current_setting('ci.wallet_new')::jsonb->>'payload')->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'context mismatch';END IF;
 IF has_function_privilege('authenticated','public.v4_ops_wallet_login_consume(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_wallet_only_bind(uuid)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grant';END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('ci.wallet_ticket',public.v4_ops_wallet_login_consume('25000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001',current_setting('ci.wallet_new')::jsonb->>'payload','0:'||repeat('e',64),'V4R2')::text,true);
DO $t$ BEGIN
 IF current_setting('ci.wallet_ticket')::jsonb->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'ticket mode missing';END IF;
 IF public.v4_ops_wallet_login_consume('25000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001',current_setting('ci.wallet_new')::jsonb->>'payload','0:'||repeat('e',64),'V4R2') IS NOT NULL THEN RAISE EXCEPTION 'proof replay';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000002","session_id":"15000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'unbound native session allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF NOT public.v4_ops_wallet_only_bind((current_setting('ci.wallet_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'valid bind rejected';END IF;
 IF public.v4_ops_fast_session_status()->>'verified'<>'true' OR public.v4_ops_fast_session_status()->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'bound read failed';END IF;
 IF public.v4_ops_legacy_wallet_admission(false) OR public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'employee reached legacy root gate';END IF;
 IF public.v4_ops_wallet_only_bind((current_setting('ci.wallet_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'ticket replay';END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN
 PERFORM v4_ops_private.member_for_basic_session();
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'sensitive gate bypass';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
END $t$;
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000002","session_id":"15000000-0000-0000-0000-000000000003","aal":"aal1","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_wallet_only_bind((current_setting('ci.wallet_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'other session replay';END IF;
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'other session admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000002","session_id":"15000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
UPDATE v4_ops_private.members SET revision=revision+1 WHERE wallet='0:'||repeat('e',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'revoked member admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.members SET revision=revision-1 WHERE wallet='0:'||repeat('e',64);
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=false;
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'disabled mode admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
-- Isolated root fixture; no real user, permission or production changes.
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=true;
UPDATE v4_ops_private.members SET is_root=false WHERE is_root;
UPDATE v4_ops_private.members SET is_root=true WHERE wallet='0:'||repeat('e',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_legacy_wallet_admission(false) THEN RAISE EXCEPTION 'valid root read rejected';END IF;
 IF public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'missing sensitive signature admitted';END IF;
END $t$;
SELECT set_config('ci.root_step',public.v4_ops_wallet_step_challenge()->>'nonce',true);
RESET ROLE;
SELECT set_config('ci.step_user_claims',current_setting('request.jwt.claims'),true);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF NOT public.v4_ops_wallet_step_consume('25000000-0000-0000-0000-000000000002','15000000-0000-0000-0000-000000000002',current_setting('ci.root_step'),'0:'||repeat('e',64)) THEN RAISE EXCEPTION 'root signature fixture rejected';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims',current_setting('ci.step_user_claims'),true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'valid root signature rejected';END IF;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.wallet_step_receipts SET verified_at=clock_timestamp()-interval '6 minutes' WHERE session_id='15000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'expired root signature admitted';END IF;
END $t$;
RESET ROLE;
ROLLBACK;
