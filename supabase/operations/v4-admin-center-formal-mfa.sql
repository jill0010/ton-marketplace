BEGIN;
-- Upgrade only the never-activated workspace. Do not migrate or reassign existing actors.
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM v4_ops_private.root_config WHERE activated)
 OR EXISTS(SELECT 1 FROM v4_ops_private.members WHERE active OR actor IS NOT NULL)
 THEN RAISE EXCEPTION 'Active workspace requires reviewed identity migration'; END IF;
END $guard$;
CREATE TABLE v4_ops_private.wallet_challenges(
 session_id uuid PRIMARY KEY, actor uuid NOT NULL, payload text UNIQUE NOT NULL CHECK(payload ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL
);
CREATE TABLE v4_ops_private.wallet_proofs(
 session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 wallet_version text NOT NULL CHECK(length(wallet_version) BETWEEN 1 AND 16), verified_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.wallet_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.wallet_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.wallet_challenges,v4_ops_private.wallet_proofs FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION v4_ops_private.formal_session() RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'ADMIN_FORMAL_ACCOUNT_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN v4_ops_private.auth_session();
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_challenge() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid; p text; expiry timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.formal_session();
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_challenges WHERE session_id=sid AND issued_at>clock_timestamp()-interval '5 seconds')
 THEN RAISE EXCEPTION 'ADMIN_PROOF_RATE_LIMIT'; END IF;
 DELETE FROM v4_ops_private.wallet_challenges WHERE expires_at<=clock_timestamp();
 DELETE FROM v4_ops_private.wallet_proofs WHERE verified_at<=clock_timestamp()-interval '30 minutes';
 DELETE FROM v4_ops_private.sessions WHERE session_id=sid;
 DELETE FROM v4_ops_private.wallet_proofs WHERE session_id=sid;
 p:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 expiry:=clock_timestamp()+interval '5 minutes';
 INSERT INTO v4_ops_private.wallet_challenges(session_id,actor,payload,expires_at) VALUES(sid,auth.uid(),p,expiry)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,payload=excluded.payload,issued_at=clock_timestamp(),expires_at=excluded.expires_at;
 RETURN jsonb_build_object('success',true,'payload',p,'expiresAt',floor(extract(epoch FROM expiry)),'expiresIn',300);
END $fn$;
-- Called with the actual user bearer by the proof verifier. Never accept a caller-supplied actor/session as authority.
CREATE FUNCTION public.v4_ops_wallet_context(p_payload text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;
BEGIN
 sid:=v4_ops_private.formal_session();
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.wallet_challenges WHERE session_id=sid AND actor=auth.uid() AND payload=p_payload AND expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'ADMIN_PROOF_CHALLENGE_INVALID' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('actor',auth.uid(),'session',sid);
END $fn$;
-- Only the signature-verifying Edge Function may call this service-role RPC.
CREATE FUNCTION public.v4_ops_wallet_bind(p_actor uuid,p_session uuid,p_payload text,p_wallet text,p_version text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF p_wallet IS NULL OR p_wallet !~ '^0:[0-9a-f]{64}$' OR p_version IS NULL OR length(p_version) NOT BETWEEN 1 AND 16
 OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=p_session AND user_id=p_actor)
 OR NOT (
 EXISTS(SELECT 1 FROM v4_ops_private.root_config WHERE wallet=p_wallet AND NOT activated)
 OR EXISTS(SELECT 1 FROM v4_ops_private.members WHERE wallet=p_wallet AND (actor=p_actor AND active OR actor IS NULL AND NOT active AND EXISTS(SELECT 1 FROM v4_ops_private.invites i WHERE i.wallet=p_wallet AND i.revision=members.revision AND i.consumed_at IS NULL AND i.expires_at>clock_timestamp())) AND (expires_at IS NULL OR expires_at>clock_timestamp()))
 ) THEN RETURN false; END IF;
 DELETE FROM v4_ops_private.wallet_challenges WHERE session_id=p_session AND actor=p_actor AND payload=p_payload AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version) VALUES(p_session,p_actor,p_wallet,p_version)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,wallet=excluded.wallet,wallet_version=excluded.wallet_version,verified_at=clock_timestamp();
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION v4_ops_private.proved_wallet() RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sid uuid; w text;
BEGIN
 sid:=v4_ops_private.formal_session();
 SELECT wallet INTO w FROM v4_ops_private.wallet_proofs WHERE session_id=sid AND actor=auth.uid()
 AND verified_at BETWEEN clock_timestamp()-interval '30 minutes' AND clock_timestamp();
 IF w IS NULL THEN RAISE EXCEPTION 'ADMIN_FRESH_PROOF_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN w;
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid; p v4_ops_private.wallet_proofs;
BEGIN
 sid:=v4_ops_private.formal_session();
 SELECT * INTO p FROM v4_ops_private.wallet_proofs WHERE session_id=sid AND actor=auth.uid()
 AND verified_at BETWEEN clock_timestamp()-interval '30 minutes' AND clock_timestamp();
 IF NOT FOUND THEN RETURN jsonb_build_object('success',true,'verified',false); END IF;
 RETURN jsonb_build_object('success',true,'verified',true,'address',p.wallet,'network','-239','walletVersion',p.wallet_version);
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_clear() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.formal_session();
 DELETE FROM v4_ops_private.wallet_challenges WHERE session_id=sid AND actor=auth.uid();
 DELETE FROM v4_ops_private.wallet_proofs WHERE session_id=sid AND actor=auth.uid();
 DELETE FROM v4_ops_private.sessions WHERE session_id=sid AND actor=auth.uid();
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.formal_session(),v4_ops_private.proved_wallet() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v4_ops_wallet_challenge(),public.v4_ops_wallet_context(text),public.v4_ops_wallet_status(),public.v4_ops_wallet_clear(),public.v4_ops_wallet_bind(uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_challenge(),public.v4_ops_wallet_context(text),public.v4_ops_wallet_status(),public.v4_ops_wallet_clear() TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_bind(uuid,uuid,text,text,text) TO service_role;
COMMIT;
