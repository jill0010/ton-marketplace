BEGIN;
-- First employee admission requires the exact live invitation AND a freshly
-- verified wallet challenge. It never changes the root or existing scopes.
CREATE TABLE v4_ops_private.employee_activation_tickets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 requester_session uuid NOT NULL,requester_actor uuid NOT NULL,
 wallet text NOT NULL REFERENCES v4_ops_private.members(wallet),
 invitation uuid NOT NULL REFERENCES v4_ops_private.invites(token),
 member_revision bigint NOT NULL,wallet_version text NOT NULL,
 account_email text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL
);
ALTER TABLE v4_ops_private.employee_activation_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.employee_activation_tickets FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_employee_activation_reserve(p_actor uuid,p_session uuid,p_payload text,p_wallet text,p_version text,p_invite uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;i v4_ops_private.invites;t uuid;alias text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false)
 OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=p_session AND user_id=p_actor) THEN RETURN NULL;END IF;
 DELETE FROM v4_ops_private.wallet_login_challenges WHERE session_id=p_session AND actor=p_actor AND payload=p_payload AND wallet_only AND expires_at>clock_timestamp();
 IF NOT FOUND OR p_version IS NULL OR length(p_version) NOT BETWEEN 1 AND 16 THEN RETURN NULL;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=p_wallet AND NOT is_root AND NOT active AND actor IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO i FROM v4_ops_private.invites WHERE token=p_invite AND wallet=m.wallet AND revision=m.revision AND consumed_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_login_attempts WHERE wallet=m.wallet AND last_attempt>clock_timestamp()-interval '30 seconds') THEN RETURN NULL;END IF;
 INSERT INTO v4_ops_private.wallet_login_attempts(wallet,last_attempt) VALUES(m.wallet,clock_timestamp()) ON CONFLICT(wallet) DO UPDATE SET last_attempt=excluded.last_attempt;
 DELETE FROM v4_ops_private.employee_activation_tickets WHERE expires_at<=clock_timestamp() OR wallet=m.wallet;
 -- A random, non-routable internal Auth identifier, never an employee email.
 alias:='employee-'||gen_random_uuid()::text||'@wallet.freegment.invalid';
 INSERT INTO v4_ops_private.employee_activation_tickets(requester_session,requester_actor,wallet,invitation,member_revision,wallet_version,account_email,expires_at)
 VALUES(p_session,p_actor,m.wallet,i.token,m.revision,p_version,alias,least(i.expires_at,m.expires_at,clock_timestamp()+interval '2 minutes')) RETURNING id INTO t;
 RETURN jsonb_build_object('ticket',t,'account_email',alias);
END $fn$;
CREATE FUNCTION public.v4_ops_employee_activation_bind(p_ticket uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;t v4_ops_private.employee_activation_tickets;m v4_ops_private.members;i v4_ops_private.invites;n timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF auth.uid() IS NULL OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal1'
 OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR NOT coalesce((SELECT enabled AND wallet_only FROM v4_ops_private.wallet_login_policy WHERE singleton) AND (SELECT enabled FROM v4_ops_private.fast_session_policy WHERE singleton) AND (SELECT mode='wallet' FROM v4_ops_private.wallet_step_policy WHERE singleton),false) THEN RETURN false;END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=sid AND user_id=auth.uid()) OR EXISTS(SELECT 1 FROM v4_ops_private.members WHERE actor=auth.uid())
 OR EXISTS(SELECT 1 FROM v4_ops_private.sessions WHERE session_id=sid) OR EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions WHERE session_id=sid) OR EXISTS(SELECT 1 FROM v4_ops_private.wallet_proofs WHERE session_id=sid) THEN RETURN false;END IF;
 SELECT * INTO t FROM v4_ops_private.employee_activation_tickets WHERE id=p_ticket AND account_email=auth.jwt()->>'email' AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=t.requester_session AND user_id=t.requester_actor) THEN RETURN false;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=t.wallet AND NOT is_root AND NOT active AND actor IS NULL AND revision=t.member_revision AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT * INTO i FROM v4_ops_private.invites WHERE token=t.invitation AND wallet=m.wallet AND revision=m.revision AND consumed_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 n:=clock_timestamp();
 UPDATE v4_ops_private.members SET actor=auth.uid(),active=true WHERE wallet=m.wallet;
 UPDATE v4_ops_private.invites SET consumed_at=n WHERE token=i.token;
 DELETE FROM v4_ops_private.employee_activation_tickets WHERE wallet=m.wallet;
 INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version,verified_at) VALUES(sid,auth.uid(),m.wallet,t.wallet_version,n);
 INSERT INTO v4_ops_private.sessions(session_id,actor,wallet,revision,expires_at) VALUES(sid,auth.uid(),m.wallet,m.revision,n+interval '30 minutes');
 INSERT INTO v4_ops_private.fast_sessions(session_id,actor,wallet,revision,proof_at,last_active_at,hard_expires_at,wallet_only) VALUES(sid,auth.uid(),m.wallet,m.revision,n,n,n+interval '12 hours',true);
 PERFORM v4_ops_private.log(m.wallet,'invite_redeemed',m.wallet);
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_employee_activation_reserve(uuid,uuid,text,text,text,uuid),public.v4_ops_employee_activation_bind(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_employee_activation_reserve(uuid,uuid,text,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_employee_activation_bind(uuid) TO authenticated;
COMMIT;
