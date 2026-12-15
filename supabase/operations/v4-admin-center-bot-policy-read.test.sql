BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES('13000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001');
INSERT INTO v4_ops_private.members(wallet,actor,display_name,active,scopes) VALUES('0:'||repeat('c',64),'23000000-0000-0000-0000-000000000001','CI fast operator',true,ARRAY['premium:read']);
INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version) VALUES('13000000-0000-0000-0000-000000000001','23000000-0000-0000-0000-000000000001','0:'||repeat('c',64),'V4R2');
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','23000000-0000-0000-0000-000000000001','session_id','13000000-0000-0000-0000-000000000001','aal','aal2','is_anonymous',false,'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch FROM clock_timestamp())))))::text,true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_open_session() OR public.v4_ops_fast_session_start() THEN RAISE EXCEPTION 'dormant policy failed';END IF;
 IF has_function_privilege('anon','public.v4_ops_fast_session_start()','EXECUTE') THEN RAISE EXCEPTION 'unsafe grants';END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN
 IF has_schema_privilege('authenticated','v4_ops_private','USAGE') OR has_table_privilege('authenticated','v4_ops_private.fast_sessions','UPDATE') THEN RAISE EXCEPTION 'unsafe private grants';END IF;
END $t$;
UPDATE v4_ops_private.fast_session_policy SET enabled=true;
SET LOCAL ROLE authenticated;
DO $t$ BEGIN IF NOT public.v4_ops_fast_session_start() OR public.v4_ops_fast_session_status()->>'verified'<>'true' THEN RAISE EXCEPTION 'start failed';END IF;END $t$;
RESET ROLE;
UPDATE v4_ops_private.wallet_proofs SET verified_at=clock_timestamp()-interval '1 hour';
UPDATE v4_ops_private.sessions SET expires_at=clock_timestamp()-interval '30 minutes';
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','23000000-0000-0000-0000-000000000001','session_id','13000000-0000-0000-0000-000000000001','aal','aal2','is_anonymous',false,'amr',jsonb_build_array(jsonb_build_object('method','totp','timestamp',floor(extract(epoch FROM clock_timestamp()-interval '1 hour')))))::text,true);
UPDATE v4_ops_private.wallet_step_policy SET mode='wallet';
-- Verify ordinary Bot policy reads still require root, but not a recent signature.
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_customer_lookup_policy();RAISE EXCEPTION 'staff read accepted';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ROOT_REQUIRED' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_trade_broadcast_policy();RAISE EXCEPTION 'staff read accepted';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ROOT_REQUIRED' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
-- Fixture-only role switch, rolled back at the end of this isolated test.
UPDATE v4_ops_private.members SET is_root=false WHERE is_root;
UPDATE v4_ops_private.members SET is_root=true WHERE wallet='0:'||repeat('c',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_customer_lookup_policy()->>'enabled' IS DISTINCT FROM 'false' OR public.v4_ops_trade_broadcast_policy()->>'enabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Bot policy read failed';END IF;
 BEGIN PERFORM public.v4_ops_customer_lookup_config(0,true,'CI reject stale MFA');RAISE EXCEPTION 'lookup write bypass';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_trade_broadcast_config(0,true,'CI reject stale MFA');RAISE EXCEPTION 'broadcast write bypass';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.members SET is_root=false WHERE wallet='0:'||repeat('c',64);
UPDATE v4_ops_private.members SET is_root=true WHERE wallet='0:'||repeat('c',64);
UPDATE v4_ops_private.members SET revision=revision+1 WHERE wallet='0:'||repeat('c',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_customer_lookup_policy();RAISE EXCEPTION 'revoked root read accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN PERFORM public.v4_ops_trade_broadcast_policy();RAISE EXCEPTION 'revoked root read accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
ROLLBACK;
