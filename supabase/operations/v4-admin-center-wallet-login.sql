BEGIN;
-- Passwordless admission is additive. Existing formal account, MFA, wallet
-- proof, member revision and recovery rules remain authoritative.
CREATE TABLE v4_ops_private.wallet_login_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
INSERT INTO v4_ops_private.wallet_login_policy DEFAULT VALUES;
CREATE TABLE v4_ops_private.wallet_login_challenges(
 session_id uuid PRIMARY KEY, actor uuid NOT NULL,
 payload text NOT NULL UNIQUE CHECK(payload ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL
);
CREATE TABLE v4_ops_private.wallet_login_attempts(
 wallet text PRIMARY KEY,last_attempt timestamptz NOT NULL
);
CREATE TABLE v4_ops_private.wallet_login_tickets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requester_session uuid NOT NULL,requester_actor uuid NOT NULL,
 actor uuid NOT NULL,wallet text NOT NULL,member_revision bigint NOT NULL,wallet_version text NOT NULL,
 expires_at timestamptz NOT NULL
);
ALTER TABLE v4_ops_private.wallet_login_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.wallet_login_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.wallet_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.wallet_login_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.wallet_login_policy,v4_ops_private.wallet_login_challenges,v4_ops_private.wallet_login_attempts,v4_ops_private.wallet_login_tickets FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION v4_ops_private.wallet_login_requester() RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sid uuid;
BEGIN
 IF auth.uid() IS NULL OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true'
 OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN RAISE EXCEPTION 'WALLET_LOGIN_REQUESTER_REQUIRED' USING ERRCODE='42501';END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RAISE EXCEPTION 'WALLET_LOGIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 RETURN sid;
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_login_challenge() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;p text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.wallet_login_requester();
 PERFORM 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RAISE EXCEPTION 'WALLET_LOGIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'WALLET_LOGIN_DISABLED';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_challenges WHERE session_id=sid AND issued_at>clock_timestamp()-interval '5 seconds') THEN RAISE EXCEPTION 'WALLET_LOGIN_RATE_LIMIT';END IF;
 DELETE FROM v4_ops_private.wallet_login_challenges WHERE expires_at<=clock_timestamp();
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE expires_at<=clock_timestamp();
 p:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 INSERT INTO v4_ops_private.wallet_login_challenges(session_id,actor,payload,expires_at) VALUES(sid,auth.uid(),p,clock_timestamp()+interval '5 minutes')
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,payload=excluded.payload,issued_at=clock_timestamp(),expires_at=excluded.expires_at;
 RETURN jsonb_build_object('success',true,'payload',p);
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_login_context(p_payload text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;
BEGIN
 sid:=v4_ops_private.wallet_login_requester();
 IF NOT (SELECT enabled FROM v4_ops_private.wallet_login_policy WHERE singleton) OR NOT EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_challenges WHERE session_id=sid AND actor=auth.uid() AND payload=p_payload AND expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'WALLET_LOGIN_CHALLENGE_INVALID' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('actor',auth.uid(),'session',sid);
END $fn$;
-- Only the signature-verifying server may consume a challenge. No user
-- identifiers, tokens or email addresses are returned to the requester.
CREATE FUNCTION public.v4_ops_wallet_login_consume(p_actor uuid,p_session uuid,p_payload text,p_wallet text,p_version text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t uuid;deadline timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 PERFORM 1 FROM auth.sessions n WHERE n.id=p_session AND n.user_id=p_actor FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=p_session AND n.user_id=p_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN NULL;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 DELETE FROM v4_ops_private.wallet_login_challenges WHERE session_id=p_session AND actor=p_actor AND payload=p_payload AND expires_at>clock_timestamp() RETURNING expires_at INTO deadline;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF p_wallet IS NULL OR p_version IS NULL OR length(p_version) NOT BETWEEN 1 AND 16 THEN RETURN NULL;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=p_wallet AND active AND actor IS NOT NULL FOR SHARE;
 IF NOT FOUND OR (m.expires_at IS NOT NULL AND m.expires_at<=clock_timestamp()) OR deadline<=clock_timestamp() OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=p_session AND n.user_id=p_actor AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_attempts WHERE wallet=m.wallet AND last_attempt>clock_timestamp()-interval '30 seconds') THEN RETURN NULL;END IF;
 INSERT INTO v4_ops_private.wallet_login_attempts(wallet,last_attempt) VALUES(m.wallet,clock_timestamp()) ON CONFLICT(wallet) DO UPDATE SET last_attempt=excluded.last_attempt;
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE wallet=m.wallet;
 INSERT INTO v4_ops_private.wallet_login_tickets(requester_session,requester_actor,actor,wallet,member_revision,wallet_version,expires_at)
 VALUES(p_session,p_actor,m.actor,m.wallet,m.revision,p_version,clock_timestamp()+interval '2 minutes') RETURNING id INTO t;
 RETURN jsonb_build_object('ticket',t,'actor',m.actor);
END $fn$;
-- Requires the real native AAL2 Auth bearer from the server-side MFA
-- verification, plus a single-use server-only handoff ticket.
CREATE FUNCTION public.v4_ops_wallet_login_bind(p_ticket uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;t v4_ops_private.wallet_login_tickets;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'ADMIN_MFA_REQUIRED' USING ERRCODE='42501';END IF;
 sid:=v4_ops_private.formal_session();
 PERFORM 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions n WHERE n.id=sid AND n.user_id=auth.uid() AND (n.not_after IS NULL OR n.not_after>clock_timestamp())) THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_login_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.wallet_login_tickets WHERE id=p_ticket AND actor=auth.uid() AND expires_at>clock_timestamp()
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
REVOKE ALL ON FUNCTION v4_ops_private.wallet_login_requester(),public.v4_ops_wallet_login_challenge(),public.v4_ops_wallet_login_context(text),public.v4_ops_wallet_login_consume(uuid,uuid,text,text,text),public.v4_ops_wallet_login_bind(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_login_challenge(),public.v4_ops_wallet_login_context(text),public.v4_ops_wallet_login_bind(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_login_consume(uuid,uuid,text,text,text) TO service_role;
COMMIT;
