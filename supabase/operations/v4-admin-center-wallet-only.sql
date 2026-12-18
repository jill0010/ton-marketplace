BEGIN;
-- Wallet-only admission is opt-in and requires the deployed wallet-step policy.
-- Native JWT assurance remains AAL1; no forged AAL2, metadata grant or client-side bypass.
ALTER TABLE v4_ops_private.wallet_login_policy ADD COLUMN wallet_only boolean NOT NULL DEFAULT false;
ALTER TABLE v4_ops_private.wallet_login_challenges ADD COLUMN wallet_only boolean NOT NULL DEFAULT false;
ALTER TABLE v4_ops_private.wallet_login_tickets ADD COLUMN wallet_only boolean NOT NULL DEFAULT false;
ALTER TABLE v4_ops_private.fast_sessions ADD COLUMN wallet_only boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.v4_ops_wallet_login_challenge() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;p text;only_wallet boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.wallet_login_requester();
 PERFORM 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RAISE EXCEPTION 'WALLET_LOGIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'WALLET_LOGIN_DISABLED';END IF;
 PERFORM 1 FROM v4_ops_private.fast_session_policy WHERE singleton FOR SHARE;
 PERFORM 1 FROM v4_ops_private.wallet_step_policy WHERE singleton FOR SHARE;
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_challenges WHERE session_id=sid AND issued_at>clock_timestamp()-interval '5 seconds') THEN RAISE EXCEPTION 'WALLET_LOGIN_RATE_LIMIT';END IF;
 DELETE FROM v4_ops_private.wallet_login_challenges WHERE expires_at<=clock_timestamp();
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE expires_at<=clock_timestamp();
 only_wallet:=coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false);
 p:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 INSERT INTO v4_ops_private.wallet_login_challenges(session_id,actor,payload,expires_at,wallet_only) VALUES(sid,auth.uid(),p,clock_timestamp()+interval '5 minutes',only_wallet)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,payload=excluded.payload,issued_at=clock_timestamp(),expires_at=excluded.expires_at,wallet_only=excluded.wallet_only;
 RETURN jsonb_build_object('success',true,'payload',p,'wallet_only',only_wallet);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_wallet_login_context(p_payload text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;only_wallet boolean;
BEGIN
 sid:=v4_ops_private.wallet_login_requester();
 IF NOT (SELECT enabled FROM v4_ops_private.wallet_login_policy WHERE singleton) OR NOT EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_challenges WHERE session_id=sid AND actor=auth.uid() AND payload=p_payload AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'WALLET_LOGIN_CHALLENGE_INVALID' USING ERRCODE='42501';END IF;
 SELECT wallet_only INTO only_wallet FROM v4_ops_private.wallet_login_challenges WHERE session_id=sid AND actor=auth.uid() AND payload=p_payload AND expires_at>clock_timestamp();
 IF NOT FOUND OR only_wallet IS DISTINCT FROM coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false) THEN RAISE EXCEPTION 'WALLET_LOGIN_MODE_CHANGED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('actor',auth.uid(),'session',sid,'wallet_only',only_wallet);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_wallet_login_consume(p_actor uuid,p_session uuid,p_payload text,p_wallet text,p_version text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t uuid;only_wallet boolean;deadline timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 PERFORM 1 FROM auth.sessions n WHERE n.id=p_session AND n.user_id=p_actor FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=p_session AND n.user_id=p_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN NULL;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 PERFORM 1 FROM v4_ops_private.fast_session_policy WHERE singleton FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_step_policy WHERE singleton FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 DELETE FROM v4_ops_private.wallet_login_challenges WHERE session_id=p_session AND actor=p_actor AND payload=p_payload AND expires_at>clock_timestamp() RETURNING wallet_only,expires_at INTO only_wallet,deadline;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF only_wallet IS DISTINCT FROM coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false) THEN RETURN NULL;END IF;
 IF p_wallet IS NULL OR p_version IS NULL OR length(p_version) NOT BETWEEN 1 AND 16 THEN RETURN NULL;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=p_wallet AND active AND actor IS NOT NULL FOR SHARE;
 IF NOT FOUND OR (m.expires_at IS NOT NULL AND m.expires_at<=clock_timestamp()) OR deadline<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=p_session AND n.user_id=p_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_attempts WHERE wallet=m.wallet AND last_attempt>clock_timestamp()-interval '30 seconds') THEN RETURN NULL;END IF;
 INSERT INTO v4_ops_private.wallet_login_attempts(wallet,last_attempt) VALUES(m.wallet,clock_timestamp()) ON CONFLICT(wallet) DO UPDATE SET last_attempt=excluded.last_attempt;
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE wallet=m.wallet;
 INSERT INTO v4_ops_private.wallet_login_tickets(requester_session,requester_actor,actor,wallet,member_revision,wallet_version,expires_at,wallet_only)
 VALUES(p_session,p_actor,m.actor,m.wallet,m.revision,p_version,clock_timestamp()+interval '2 minutes',only_wallet) RETURNING id INTO t;
 RETURN jsonb_build_object('ticket',t,'actor',m.actor,'wallet_only',only_wallet);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_wallet_login_bind(p_ticket uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;t v4_ops_private.wallet_login_tickets;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'ADMIN_MFA_REQUIRED' USING ERRCODE='42501';END IF;
 sid:=v4_ops_private.formal_session();
 PERFORM 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE id=p_ticket AND actor=auth.uid() AND NOT wallet_only AND expires_at>clock_timestamp()
 RETURNING * INTO t;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM auth.sessions n WHERE n.id=t.requester_session AND n.user_id=t.requester_actor FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=t.requester_session AND n.user_id=t.requester_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.members m WHERE m.wallet=t.wallet AND m.actor=t.actor AND m.active AND m.revision=t.member_revision FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM v4_ops_private.members m WHERE m.wallet=t.wallet AND m.actor=t.actor AND m.active AND m.revision=t.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()))
 OR t.expires_at<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=t.requester_session AND n.user_id=t.requester_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version) VALUES(sid,t.actor,t.wallet,t.wallet_version)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,wallet=excluded.wallet,wallet_version=excluded.wallet_version,verified_at=clock_timestamp();
 PERFORM v4_ops_private.log(t.wallet,'wallet_passwordless_login','session');
 RETURN true;
END $fn$;

CREATE OR REPLACE FUNCTION v4_ops_private.auth_session() RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sid uuid; uid_now uuid:=auth.uid();
BEGIN
 IF uid_now IS NULL OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=uid_now AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f WHERE f.session_id=sid AND f.wallet_only) THEN
  IF auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' OR NOT coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false)
  OR NOT EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f JOIN v4_ops_private.sessions s ON s.session_id=f.session_id AND s.actor=f.actor AND s.wallet=f.wallet AND s.revision=f.revision JOIN v4_ops_private.members m ON m.wallet=f.wallet AND m.actor=f.actor AND m.revision=f.revision WHERE f.session_id=sid AND f.actor=uid_now AND f.wallet_only AND f.hard_expires_at>clock_timestamp() AND f.last_active_at+interval '30 minutes'>clock_timestamp() AND m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()))
  THEN RAISE EXCEPTION 'ADMIN_WALLET_SESSION_INVALID' USING ERRCODE='42501';END IF;
  RETURN sid;
 END IF;
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'ADMIN_MFA_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN sid;
END $fn$;

-- Single-use ticket is issued only by the service-role TON proof verifier.
-- Require the actual new native formal session and active member revision.
CREATE FUNCTION public.v4_ops_wallet_only_bind(p_ticket uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;t v4_ops_private.wallet_login_tickets;n timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF auth.uid() IS NULL OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal1'
 OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR NOT coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false) OR NOT (SELECT enabled FROM v4_ops_private.wallet_login_policy WHERE singleton) THEN RETURN false;END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 PERFORM 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled AND wallet_only FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.fast_session_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_step_policy WHERE singleton AND mode='wallet' FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.sessions WHERE session_id=sid) OR EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions WHERE session_id=sid) OR EXISTS(SELECT 1 FROM v4_ops_private.wallet_proofs WHERE session_id=sid) THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE id=p_ticket AND actor=auth.uid() AND wallet_only AND expires_at>clock_timestamp() RETURNING * INTO t;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM auth.sessions n WHERE n.id=t.requester_session AND n.user_id=t.requester_actor FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=t.requester_session AND n.user_id=t.requester_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.members m WHERE m.wallet=t.wallet AND m.actor=t.actor AND m.active AND m.revision=t.member_revision FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM v4_ops_private.members m WHERE m.wallet=t.wallet AND m.actor=t.actor AND m.active AND m.revision=t.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()))
 OR t.expires_at<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=t.requester_session AND n.user_id=t.requester_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 n:=clock_timestamp();
 INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version,verified_at) VALUES(sid,t.actor,t.wallet,t.wallet_version,n);
 INSERT INTO v4_ops_private.sessions(session_id,actor,wallet,revision,expires_at) VALUES(sid,t.actor,t.wallet,t.member_revision,n+interval '30 minutes');
 INSERT INTO v4_ops_private.fast_sessions(session_id,actor,wallet,revision,proof_at,last_active_at,hard_expires_at,wallet_only) VALUES(sid,t.actor,t.wallet,t.member_revision,n,n,n+interval '12 hours',true);
 PERFORM v4_ops_private.log(t.wallet,'wallet_only_login','session');
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_wallet_only_bind(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_only_bind(uuid) TO authenticated;
-- Explicit root-only bridge for legacy business endpoints. An AAL1 email
-- session, unbound wallet, employee, expired or revoked member never qualifies.
CREATE FUNCTION public.v4_ops_legacy_wallet_admission(p_sensitive boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;m v4_ops_private.members;
BEGIN
 IF p_sensitive IS NULL THEN RETURN false;END IF;
 sid:=v4_ops_private.formal_session();
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f WHERE f.session_id=sid AND f.actor=auth.uid() AND f.wallet_only) THEN RETURN false;END IF;
 IF p_sensitive THEN m:=v4_ops_private.member_for_session();ELSE m:=v4_ops_private.member_for_basic_session();END IF;
 RETURN m.is_root AND m.actor=auth.uid();
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_legacy_wallet_admission(boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_legacy_wallet_admission(boolean) TO authenticated;

-- Preserve existing fast expiry fields and return the actual bound mode.
CREATE OR REPLACE FUNCTION public.v4_ops_fast_session_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid; m v4_ops_private.members; f v4_ops_private.fast_sessions;
BEGIN
 sid:=v4_ops_private.formal_session();
 SELECT * INTO f FROM v4_ops_private.fast_sessions WHERE session_id=sid;
 IF NOT FOUND THEN RETURN jsonb_build_object('scoped',false,'verified',false);END IF;
 BEGIN m:=v4_ops_private.member_for_basic_session();EXCEPTION WHEN insufficient_privilege THEN RETURN jsonb_build_object('scoped',true,'verified',false);END;
 RETURN jsonb_build_object('scoped',true,'success',true,'verified',true,'network','-239','address',m.wallet,'expires_at',least(f.hard_expires_at,f.last_active_at+interval '30 minutes',coalesce(m.expires_at,'infinity'::timestamptz)),'recent_mfa',v4_ops_private.recent_native_totp(),'wallet_only',f.wallet_only);
END $fn$;

-- Optional channel schema may not exist on a fresh isolated Admin Center DB.
-- The original root check remains authoritative in both modes.
DO $bridge$
BEGIN
 IF to_regprocedure('v4_channel_admin_private.require_aal2()') IS NOT NULL THEN
  EXECUTE $sql$CREATE OR REPLACE FUNCTION v4_channel_admin_private.require_aal2()
  RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $gate$
  DECLARE a uuid:=v4_channel_admin_private.require_admin();
  BEGIN
   IF coalesce(auth.jwt()->>'aal','')<>'aal2' AND NOT public.v4_ops_legacy_wallet_admission(true)
   THEN RAISE EXCEPTION 'Administrator wallet confirmation required' USING ERRCODE='42501';END IF;
   RETURN a;
  END $gate$$sql$;
 END IF;
END $bridge$;
COMMIT;
