BEGIN;
-- Default dormant. Long sessions never extend the original wallet proof or
-- native Auth lifetime. New sessions are separately tied to an actual AAL2
-- Auth session, member revision, fresh wallet proof and recent signed TOTP AMR.
CREATE TABLE v4_ops_private.fast_session_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),enabled boolean NOT NULL DEFAULT false);
INSERT INTO v4_ops_private.fast_session_policy DEFAULT VALUES;
CREATE TABLE v4_ops_private.fast_sessions(
 session_id uuid PRIMARY KEY,actor uuid NOT NULL,wallet text NOT NULL,revision bigint NOT NULL,
 proof_at timestamptz NOT NULL,last_active_at timestamptz NOT NULL,hard_expires_at timestamptz NOT NULL
);
ALTER TABLE v4_ops_private.fast_session_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.fast_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.fast_session_policy,v4_ops_private.fast_sessions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION v4_ops_private.recent_native_totp() RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(auth.jwt()->'amr')='array' THEN auth.jwt()->'amr' ELSE '[]'::jsonb END) x
 WHERE x->>'method'='totp' AND CASE WHEN coalesce(x->>'timestamp','') ~ '^[0-9]{1,12}$'
 THEN (x->>'timestamp')::bigint BETWEEN extract(epoch FROM clock_timestamp())-300 AND extract(epoch FROM clock_timestamp())+5 ELSE false END)
$fn$;
CREATE FUNCTION v4_ops_private.member_for_basic_session() RETURNS v4_ops_private.members
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sid uuid; w text; m v4_ops_private.members; f v4_ops_private.fast_sessions;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.formal_session();
 PERFORM 1 FROM auth.sessions a WHERE a.id=sid AND a.user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions a WHERE a.id=sid AND a.user_id=auth.uid() AND (a.not_after IS NULL OR a.not_after>clock_timestamp())) THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM v4_ops_private.fast_sessions WHERE session_id=sid FOR SHARE;
 IF FOUND THEN
  PERFORM 1 FROM v4_ops_private.fast_session_policy WHERE singleton AND enabled FOR SHARE;
  IF NOT FOUND OR f.actor IS DISTINCT FROM auth.uid()
  OR f.hard_expires_at<=clock_timestamp() OR f.last_active_at+interval '30 minutes'<=clock_timestamp()
  THEN RAISE EXCEPTION 'ADMIN_FAST_SESSION_EXPIRED' USING ERRCODE='42501';END IF;
  SELECT * INTO m FROM v4_ops_private.members WHERE wallet=f.wallet AND actor=auth.uid() AND active AND revision=f.revision FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE='42501';END IF;
  PERFORM 1 FROM v4_ops_private.sessions s WHERE s.session_id=sid AND s.actor=auth.uid() AND s.wallet=f.wallet AND s.revision=f.revision FOR SHARE;
  IF NOT FOUND OR (m.expires_at IS NOT NULL AND m.expires_at<=clock_timestamp()) OR f.hard_expires_at<=clock_timestamp() OR f.last_active_at+interval '30 minutes'<=clock_timestamp() THEN RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE='42501';END IF;
  IF v4_ops_private.formal_session() IS DISTINCT FROM sid THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
  RETURN m;
 END IF;
 -- Legacy path unchanged; not a fallback for an expired long session.
 w:=v4_ops_private.proved_wallet();
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=w AND actor=auth.uid() AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM v4_ops_private.sessions s WHERE s.session_id=sid AND s.actor=auth.uid() AND s.wallet=w AND s.revision=m.revision FOR SHARE;
 IF NOT FOUND OR (m.expires_at IS NOT NULL AND m.expires_at<=clock_timestamp()) OR NOT EXISTS(SELECT 1 FROM v4_ops_private.sessions s WHERE s.session_id=sid AND s.expires_at>clock_timestamp()) OR v4_ops_private.proved_wallet() IS DISTINCT FROM w THEN RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF v4_ops_private.formal_session() IS DISTINCT FROM sid THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 RETURN m;
END $fn$;
-- Every existing operation not explicitly listed below remains sensitive.
-- Long sessions require a verified native TOTP within five minutes.
CREATE OR REPLACE FUNCTION v4_ops_private.member_for_session() RETURNS v4_ops_private.members
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_basic_session();
 IF EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions WHERE session_id=v4_ops_private.formal_session())
 AND NOT v4_ops_private.recent_native_totp() THEN RAISE EXCEPTION 'ADMIN_RECENT_MFA_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN m;
END $fn$;
CREATE FUNCTION public.v4_ops_fast_session_start() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid; p v4_ops_private.wallet_proofs; m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) THEN RETURN false;END IF;
 sid:=v4_ops_private.formal_session();
 IF NOT v4_ops_private.recent_native_totp() THEN RETURN false;END IF;
 SELECT * INTO p FROM v4_ops_private.wallet_proofs WHERE session_id=sid AND actor=auth.uid() AND verified_at BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp();
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=p.wallet AND actor=auth.uid() AND active AND (expires_at IS NULL OR expires_at>clock_timestamp());
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM v4_ops_private.sessions s WHERE s.session_id=sid AND s.actor=auth.uid() AND s.wallet=p.wallet AND s.revision=m.revision AND s.expires_at>clock_timestamp()) THEN RETURN false;END IF;
 -- A refresh or repeated call cannot reset the hard deadline/idle clock.
 INSERT INTO v4_ops_private.fast_sessions(session_id,actor,wallet,revision,proof_at,last_active_at,hard_expires_at)
 VALUES(sid,auth.uid(),p.wallet,m.revision,p.verified_at,clock_timestamp(),p.verified_at+interval '12 hours')
 ON CONFLICT(session_id) DO NOTHING;
 PERFORM v4_ops_private.member_for_basic_session();
 RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_fast_session_status() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid; m v4_ops_private.members; f v4_ops_private.fast_sessions;
BEGIN
 sid:=v4_ops_private.formal_session();
 SELECT * INTO f FROM v4_ops_private.fast_sessions WHERE session_id=sid;
 IF NOT FOUND THEN RETURN jsonb_build_object('scoped',false,'verified',false);END IF;
 BEGIN m:=v4_ops_private.member_for_basic_session();EXCEPTION WHEN insufficient_privilege THEN RETURN jsonb_build_object('scoped',true,'verified',false);END;
 RETURN jsonb_build_object('scoped',true,'success',true,'verified',true,'network','-239','address',m.wallet,'expires_at',least(f.hard_expires_at,f.last_active_at+interval '30 minutes',coalesce(m.expires_at,'infinity'::timestamptz)),'recent_mfa',v4_ops_private.recent_native_totp());
END $fn$;
CREATE FUNCTION public.v4_ops_fast_session_touch() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;
BEGIN
 sid:=v4_ops_private.formal_session();
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions WHERE session_id=sid) THEN RETURN false;END IF;
 PERFORM v4_ops_private.member_for_basic_session();
 UPDATE v4_ops_private.fast_sessions SET last_active_at=clock_timestamp() WHERE session_id=sid AND actor=auth.uid() AND last_active_at<clock_timestamp()-interval '30 seconds';
 RETURN true;
END $fn$;
-- Explicit allowlist of ordinary read and nonfinancial task-note/create paths.
-- All other RPCs retain member_for_session, including reward review, payouts,
-- employee permissions, policy changes, task assignment/review, Bot dispatch.
DO $upgrade$
DECLARE sig text; body text; old_anchor text:='v4_ops_private.member_for_session()';
BEGIN
 FOREACH sig IN ARRAY ARRAY[
 'public.v4_ops_snapshot()','public.v4_ops_task_history(uuid)','public.v4_ops_task_note(uuid,bigint,text)','public.v4_ops_create_task(text,text,text,integer,timestamp with time zone)',
 'public.v4_ops_growth_report()','public.v4_ops_growth_snapshot()','public.v4_ops_growth_rewards_snapshot()','public.v4_ops_growth_credit_snapshot()','public.v4_ops_growth_credit_detail()','public.v4_ops_growth_payout_snapshot()','public.v4_ops_growth_notice_status()',
 'public.v4_ops_bot_status()','public.v4_ops_customer_bot_snapshot()','public.v4_ops_translation_snapshot()','public.v4_ops_bot_template_snapshot()','public.v4_ops_language_snapshot()','public.v4_ops_layout_snapshot()'
 ] LOOP
  body:=pg_get_functiondef(sig::regprocedure);
  IF (length(body)-length(replace(body,old_anchor,'')))/length(old_anchor)<>1 THEN RAISE EXCEPTION 'Unexpected ordinary RPC gate: %',sig;END IF;
  body:=replace(body,old_anchor,'v4_ops_private.member_for_basic_session()');
  IF sig='public.v4_ops_snapshot()' THEN
   IF position('w.verified_at+interval ''30 minutes''' IN body)=0 THEN RAISE EXCEPTION 'Unexpected snapshot deadline';END IF;
   body:=replace(body,
    '(SELECT least(s.expires_at,w.verified_at+interval ''30 minutes'',coalesce(m.expires_at,''infinity''::timestamptz)) FROM v4_ops_private.sessions s JOIN v4_ops_private.wallet_proofs w ON w.session_id=s.session_id AND w.actor=s.actor AND w.wallet=s.wallet WHERE s.session_id=v4_ops_private.auth_session() AND s.actor=auth.uid())',
    'coalesce((SELECT least(f.hard_expires_at,f.last_active_at+interval ''30 minutes'',coalesce(m.expires_at,''infinity''::timestamptz)) FROM v4_ops_private.fast_sessions f WHERE f.session_id=v4_ops_private.auth_session() AND f.actor=auth.uid()),(SELECT least(s.expires_at,w.verified_at+interval ''30 minutes'',coalesce(m.expires_at,''infinity''::timestamptz)) FROM v4_ops_private.sessions s JOIN v4_ops_private.wallet_proofs w ON w.session_id=s.session_id AND w.actor=s.actor AND w.wallet=s.wallet WHERE s.session_id=v4_ops_private.auth_session() AND s.actor=auth.uid()))');
   IF position('f.hard_expires_at' IN body)=0 THEN RAISE EXCEPTION 'Snapshot deadline not updated';END IF;
  END IF;
  EXECUTE body;
 END LOOP;
END $upgrade$;
REVOKE ALL ON FUNCTION v4_ops_private.recent_native_totp(),v4_ops_private.member_for_basic_session(),public.v4_ops_fast_session_start(),public.v4_ops_fast_session_status(),public.v4_ops_fast_session_touch() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_fast_session_start(),public.v4_ops_fast_session_status(),public.v4_ops_fast_session_touch() TO authenticated;
COMMIT;
