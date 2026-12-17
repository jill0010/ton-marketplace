BEGIN;
-- Formal-admin Telegram OIDC is isolated from customer identity and transaction APIs.
CREATE TABLE v4_ops_private.bot_expected_ids(
 wallet text PRIMARY KEY REFERENCES v4_ops_private.members(wallet), telegram_id text NOT NULL UNIQUE CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 member_revision bigint NOT NULL, updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Independent provisioning only by the reviewed database owner procedure.
-- No application/service-role write API and no username bootstrap.
CREATE TABLE v4_ops_private.bot_root_identity_pin(
 wallet text PRIMARY KEY REFERENCES v4_ops_private.members(wallet),
 telegram_id text NOT NULL UNIQUE CHECK(telegram_id ~ '^[1-9][0-9]{0,19}
 session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL, member_revision bigint NOT NULL,
 state text UNIQUE NOT NULL CHECK(state ~ '^[A-Za-z0-9_-]{43}$'),verifier text NOT NULL CHECK(verifier ~ '^[A-Za-z0-9_-]{43}$'),nonce text NOT NULL CHECK(nonce ~ '^[A-Za-z0-9_-]{43}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '5 minutes',claimed_at timestamptz
);
ALTER TABLE v4_ops_private.bot_expected_ids ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.bot_oidc_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.bot_expected_ids,v4_ops_private.bot_oidc_challenges FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_bot_expect_id(p_wallet text,p_revision bigint,p_id text,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE root v4_ops_private.members;m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 root:=v4_ops_private.member_for_session();
 IF NOT root.is_root OR p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=p_wallet AND NOT is_root AND active AND revision=p_revision AND (expires_at IS NULL OR expires_at>clock_timestamp());
 IF NOT FOUND THEN RAISE EXCEPTION 'TARGET_NOT_AUTHORIZED';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids WHERE telegram_id=p_id AND wallet<>p_wallet) OR EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings WHERE telegram_id=p_id AND wallet<>p_wallet) THEN RAISE EXCEPTION 'TELEGRAM_ID_ALREADY_ASSIGNED';END IF;
 DELETE FROM v4_ops_private.bot_bindings WHERE wallet=p_wallet;
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE wallet=p_wallet;
 INSERT INTO v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision) VALUES(p_wallet,p_id,p_revision)
 ON CONFLICT(wallet) DO UPDATE SET telegram_id=excluded.telegram_id,member_revision=excluded.member_revision,updated_at=clock_timestamp();
 PERFORM v4_ops_private.log(root.wallet,'bot_expected_id',p_wallet,jsonb_build_object('reason',btrim(p_reason),'revision',p_revision));
 RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_identity_context() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 RETURN jsonb_build_object('actor',m.actor,'session',v4_ops_private.formal_session(),'wallet',m.wallet,'revision',m.revision::text);
END $fn$;
CREATE FUNCTION v4_ops_private.bot_oidc_live(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE root_member boolean;
BEGIN
 -- Callers hold the existing advisory transaction lock. Hold native session,
 -- member, workspace and proof rows through the binding commit. Revocation
 -- that commits before these locks are acquired must be observed and denied.
 PERFORM 1 FROM auth.sessions a WHERE a.id=p_session AND a.user_id=p_actor FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT m.is_root INTO root_member FROM v4_ops_private.members m WHERE m.wallet=p_wallet AND m.actor=p_actor AND m.revision=p_revision FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.sessions s WHERE s.session_id=p_session AND s.actor=p_actor AND s.wallet=p_wallet AND s.revision=p_revision FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_proofs w WHERE w.session_id=p_session AND w.actor=p_actor AND w.wallet=p_wallet FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.bot_expected_ids e WHERE e.wallet=p_wallet AND e.member_revision=p_revision FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 IF root_member THEN
  PERFORM 1 FROM v4_ops_private.bot_root_identity_pin p JOIN v4_ops_private.bot_expected_ids e ON e.wallet=p.wallet AND e.telegram_id=p.telegram_id AND e.member_revision=p.member_revision
  WHERE p.wallet=p_wallet AND p.member_revision=p_revision FOR SHARE OF p;
  IF NOT FOUND THEN RETURN false;END IF;
 END IF;
 -- Evaluate expiry after lock acquisition, not before a possible wait.
 RETURN EXISTS(SELECT 1 FROM v4_ops_private.members m JOIN v4_ops_private.sessions s ON s.wallet=m.wallet AND s.actor=m.actor AND s.revision=m.revision
 JOIN auth.sessions a ON a.id=s.session_id AND a.user_id=s.actor
 JOIN v4_ops_private.wallet_proofs w ON w.session_id=s.session_id AND w.actor=s.actor AND w.wallet=s.wallet
 WHERE m.wallet=p_wallet AND m.actor=p_actor AND m.active AND m.revision=p_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 AND (a.not_after IS NULL OR a.not_after>clock_timestamp())
 AND s.session_id=p_session AND s.expires_at>clock_timestamp() AND w.verified_at BETWEEN clock_timestamp()-interval '30 minutes' AND clock_timestamp()
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids e WHERE e.wallet=m.wallet AND e.member_revision=m.revision
 AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin p WHERE p.wallet=e.wallet AND p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision))));
END $fn$;
CREATE FUNCTION public.v4_ops_bot_oidc_start(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint,p_state text,p_verifier text,p_nonce text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE expires_at<=clock_timestamp();
 INSERT INTO v4_ops_private.bot_oidc_challenges(session_id,actor,wallet,member_revision,state,verifier,nonce) VALUES(p_session,p_actor,p_wallet,p_revision,p_state,p_verifier,p_nonce)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,wallet=excluded.wallet,member_revision=excluded.member_revision,state=excluded.state,verifier=excluded.verifier,nonce=excluded.nonce,created_at=clock_timestamp(),expires_at=clock_timestamp()+interval '5 minutes',claimed_at=NULL
 WHERE v4_ops_private.bot_oidc_challenges.created_at<=clock_timestamp()-interval '10 seconds';
 RETURN FOUND;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_oidc_claim(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint,p_state text) RETURNS TABLE(verifier text,nonce text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN;END IF;
 RETURN QUERY UPDATE v4_ops_private.bot_oidc_challenges c SET claimed_at=clock_timestamp()
 WHERE c.session_id=p_session AND c.actor=p_actor AND c.wallet=p_wallet AND c.member_revision=p_revision AND c.state=p_state AND c.claimed_at IS NULL AND c.expires_at>clock_timestamp()
 RETURNING c.verifier,c.nonce;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_oidc_finish(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint,p_state text,p_id text,p_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;e v4_ops_private.bot_expected_ids;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN false;END IF;
 SELECT * INTO STRICT m FROM v4_ops_private.members WHERE wallet=p_wallet;
 SELECT * INTO e FROM v4_ops_private.bot_expected_ids WHERE wallet=p_wallet;
 -- The OIDC username is deliberately ignored; only the preprovisioned
 -- numeric identity and exact member revision can authorize binding.
 IF e.telegram_id IS DISTINCT FROM p_id OR e.member_revision IS DISTINCT FROM p_revision THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE session_id=p_session AND actor=p_actor AND wallet=p_wallet AND member_revision=p_revision AND state=p_state AND claimed_at IS NOT NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN false;END IF;
 IF NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN false;END IF;
 INSERT INTO v4_ops_private.bot_bindings(wallet,actor,member_revision,telegram_id) VALUES(p_wallet,p_actor,p_revision,p_id)
 ON CONFLICT(wallet) DO UPDATE SET actor=excluded.actor,member_revision=excluded.member_revision,telegram_id=excluded.telegram_id,binding_id=gen_random_uuid(),created_at=clock_timestamp()
 WHERE (v4_ops_private.bot_bindings.actor,v4_ops_private.bot_bindings.member_revision,v4_ops_private.bot_bindings.telegram_id) IS DISTINCT FROM (excluded.actor,excluded.member_revision,excluded.telegram_id);
 INSERT INTO v4_ops_private.audit(actor,wallet,action,target,detail) VALUES(p_actor,p_wallet,'bot_bind','internal',jsonb_build_object('revision',p_revision,'method','formal_oidc'));
 RETURN true;
END $fn$;
-- Disable the old anonymous-era identity path, including already issued JWTs.
CREATE OR REPLACE FUNCTION public.v4_ops_bot_bind() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN RAISE EXCEPTION 'ADMIN_TELEGRAM_OIDC_REQUIRED' USING ERRCODE='42501';END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_unbind() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 m:=v4_ops_private.member_for_session();
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE wallet=m.wallet;
 DELETE FROM v4_ops_private.bot_bindings WHERE wallet=m.wallet;
 PERFORM v4_ops_private.log(m.wallet,'bot_unbind','internal');RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 RETURN jsonb_build_object('bound',EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings b JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision WHERE b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin p WHERE p.wallet=e.wallet AND p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision))),
 'can_bind',EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids e WHERE e.wallet=m.wallet AND e.member_revision=m.revision AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin p WHERE p.wallet=e.wallet AND p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision))),
 'policy',(SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.bot_policy p WHERE singleton),
 'health',CASE WHEN m.is_root OR 'bots:read'=ANY(m.scopes) THEN coalesce((SELECT jsonb_agg(to_jsonb(h)) FROM v4_ops_private.bot_health h),'[]'::jsonb) ELSE '[]'::jsonb END);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE n v4_ops_private.bot_notices;tid text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes') THEN RETURN NULL;END IF;
 PERFORM v4_ops_private.sync_sources();
 -- Revocation, changed scope, binding or task version makes a pending notice ineligible.
 UPDATE v4_ops_private.bot_notices q SET status='suppressed',finished_at=clock_timestamp()
 WHERE q.status='pending' AND NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings b JOIN v4_ops_private.members m ON m.wallet=b.wallet
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision JOIN v4_ops_private.tasks t ON t.id=q.task_id WHERE b.binding_id=q.binding_id AND m.active AND m.actor=b.actor AND m.revision=b.member_revision
 AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin p WHERE p.wallet=e.wallet AND p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision)) AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND t.revision=q.task_revision AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes)))));
 INSERT INTO v4_ops_private.bot_notices(task_id,task_revision,binding_id,kind)
 SELECT t.id,t.revision,b.binding_id,CASE WHEN m.is_root AND t.priority=0 THEN 'urgent' ELSE 'assignment' END
 FROM v4_ops_private.tasks t JOIN v4_ops_private.members m ON m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision
 WHERE (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin p WHERE p.wallet=e.wallet AND p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision)) AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false AND
 ((m.is_root AND t.priority=0) OR (t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))))
 ON CONFLICT(task_id,task_revision,binding_id,kind) DO NOTHING;
 IF EXISTS(SELECT 1 FROM v4_ops_private.bot_notices WHERE attempted_at>clock_timestamp()-interval '60 seconds') THEN RETURN NULL;END IF;
 SELECT * INTO n FROM v4_ops_private.bot_notices WHERE status='pending' ORDER BY (kind='urgent') DESC,created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT telegram_id INTO STRICT tid FROM v4_ops_private.bot_bindings WHERE binding_id=n.binding_id;
 -- Before the network call mark uncertain. Never automatically retry an ambiguous send.
 UPDATE v4_ops_private.bot_notices SET status='uncertain',lease=gen_random_uuid(),attempted_at=clock_timestamp() WHERE id=n.id RETURNING * INTO n;
 RETURN jsonb_build_object('id',n.id,'lease',n.lease,'kind',n.kind,'chat_id',tid,'template',(SELECT r.config FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.version=s.version WHERE s.kind='internal'));
END $fn$;

CREATE FUNCTION public.v4_ops_bot_authorize_send(p_id uuid,p_lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 RETURN EXISTS(SELECT 1 FROM v4_ops_private.bot_notices q JOIN v4_ops_private.bot_bindings b ON b.binding_id=q.binding_id JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision JOIN v4_ops_private.members m ON m.wallet=b.wallet
 JOIN v4_ops_private.tasks t ON t.id=q.task_id
 WHERE q.id=p_id AND q.lease=p_lease AND q.status='uncertain' AND q.attempted_at>clock_timestamp()-interval '1 minute'
 AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin p WHERE p.wallet=e.wallet AND p.telegram_id=e.telegram_id AND p.member_revision=e.member_revision)) AND m.active AND m.actor=b.actor AND m.revision=b.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 AND t.revision=q.task_revision AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))))
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes'));
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_bot_expect_id(text,bigint,text,text),public.v4_ops_bot_identity_context(),v4_ops_private.bot_oidc_live(uuid,uuid,text,bigint),public.v4_ops_bot_oidc_start(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_oidc_claim(uuid,uuid,text,bigint,text),public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_authorize_send(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_bot_expect_id(text,bigint,text,text),public.v4_ops_bot_identity_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_bot_oidc_start(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_oidc_claim(uuid,uuid,text,bigint,text),public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_authorize_send(uuid,uuid) TO service_role;
COMMIT;
),
 member_revision bigint NOT NULL
);
ALTER TABLE v4_ops_private.bot_root_identity_pin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.bot_root_identity_pin FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE v4_ops_private.bot_oidc_challenges(
 session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL, member_revision bigint NOT NULL,
 state text UNIQUE NOT NULL CHECK(state ~ '^[A-Za-z0-9_-]{43}$'),verifier text NOT NULL CHECK(verifier ~ '^[A-Za-z0-9_-]{43}$'),nonce text NOT NULL CHECK(nonce ~ '^[A-Za-z0-9_-]{43}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '5 minutes',claimed_at timestamptz
);
ALTER TABLE v4_ops_private.bot_expected_ids ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.bot_oidc_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.bot_expected_ids,v4_ops_private.bot_oidc_challenges FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_bot_expect_id(p_wallet text,p_revision bigint,p_id text,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE root v4_ops_private.members;m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 root:=v4_ops_private.member_for_session();
 IF NOT root.is_root OR p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=p_wallet AND NOT is_root AND active AND revision=p_revision AND (expires_at IS NULL OR expires_at>clock_timestamp());
 IF NOT FOUND THEN RAISE EXCEPTION 'TARGET_NOT_AUTHORIZED';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids WHERE telegram_id=p_id AND wallet<>p_wallet) OR EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings WHERE telegram_id=p_id AND wallet<>p_wallet) THEN RAISE EXCEPTION 'TELEGRAM_ID_ALREADY_ASSIGNED';END IF;
 DELETE FROM v4_ops_private.bot_bindings WHERE wallet=p_wallet;
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE wallet=p_wallet;
 INSERT INTO v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision) VALUES(p_wallet,p_id,p_revision)
 ON CONFLICT(wallet) DO UPDATE SET telegram_id=excluded.telegram_id,member_revision=excluded.member_revision,updated_at=clock_timestamp();
 PERFORM v4_ops_private.log(root.wallet,'bot_expected_id',p_wallet,jsonb_build_object('reason',btrim(p_reason),'revision',p_revision));
 RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_identity_context() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 RETURN jsonb_build_object('actor',m.actor,'session',v4_ops_private.formal_session(),'wallet',m.wallet,'revision',m.revision::text);
END $fn$;
CREATE FUNCTION v4_ops_private.bot_oidc_live(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE root_member boolean;
BEGIN
 -- Callers hold the existing advisory transaction lock. Hold native session,
 -- member, workspace and proof rows through the binding commit. Revocation
 -- that commits before these locks are acquired must be observed and denied.
 PERFORM 1 FROM auth.sessions a WHERE a.id=p_session AND a.user_id=p_actor FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT m.is_root INTO root_member FROM v4_ops_private.members m WHERE m.wallet=p_wallet AND m.actor=p_actor AND m.revision=p_revision FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.sessions s WHERE s.session_id=p_session AND s.actor=p_actor AND s.wallet=p_wallet AND s.revision=p_revision FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_proofs w WHERE w.session_id=p_session AND w.actor=p_actor AND w.wallet=p_wallet FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 IF NOT root_member THEN
  PERFORM 1 FROM v4_ops_private.bot_expected_ids e WHERE e.wallet=p_wallet AND e.member_revision=p_revision FOR SHARE;
  IF NOT FOUND THEN RETURN false;END IF;
 END IF;
 -- Evaluate expiry after lock acquisition, not before a possible wait.
 RETURN EXISTS(SELECT 1 FROM v4_ops_private.members m JOIN v4_ops_private.sessions s ON s.wallet=m.wallet AND s.actor=m.actor AND s.revision=m.revision
 JOIN auth.sessions a ON a.id=s.session_id AND a.user_id=s.actor
 JOIN v4_ops_private.wallet_proofs w ON w.session_id=s.session_id AND w.actor=s.actor AND w.wallet=s.wallet
 WHERE m.wallet=p_wallet AND m.actor=p_actor AND m.active AND m.revision=p_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 AND (a.not_after IS NULL OR a.not_after>clock_timestamp())
 AND s.session_id=p_session AND s.expires_at>clock_timestamp() AND w.verified_at BETWEEN clock_timestamp()-interval '30 minutes' AND clock_timestamp()
 AND (m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids e WHERE e.wallet=m.wallet AND e.member_revision=m.revision)));
END $fn$;
CREATE FUNCTION public.v4_ops_bot_oidc_start(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint,p_state text,p_verifier text,p_nonce text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE expires_at<=clock_timestamp();
 INSERT INTO v4_ops_private.bot_oidc_challenges(session_id,actor,wallet,member_revision,state,verifier,nonce) VALUES(p_session,p_actor,p_wallet,p_revision,p_state,p_verifier,p_nonce)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,wallet=excluded.wallet,member_revision=excluded.member_revision,state=excluded.state,verifier=excluded.verifier,nonce=excluded.nonce,created_at=clock_timestamp(),expires_at=clock_timestamp()+interval '5 minutes',claimed_at=NULL
 WHERE v4_ops_private.bot_oidc_challenges.created_at<=clock_timestamp()-interval '10 seconds';
 RETURN FOUND;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_oidc_claim(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint,p_state text) RETURNS TABLE(verifier text,nonce text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN;END IF;
 RETURN QUERY UPDATE v4_ops_private.bot_oidc_challenges c SET claimed_at=clock_timestamp()
 WHERE c.session_id=p_session AND c.actor=p_actor AND c.wallet=p_wallet AND c.member_revision=p_revision AND c.state=p_state AND c.claimed_at IS NULL AND c.expires_at>clock_timestamp()
 RETURNING c.verifier,c.nonce;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_oidc_finish(p_actor uuid,p_session uuid,p_wallet text,p_revision bigint,p_state text,p_id text,p_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;e v4_ops_private.bot_expected_ids;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN false;END IF;
 SELECT * INTO STRICT m FROM v4_ops_private.members WHERE wallet=p_wallet;
 SELECT * INTO e FROM v4_ops_private.bot_expected_ids WHERE wallet=p_wallet;
 IF m.is_root AND e.wallet IS NULL THEN
  -- Username is only an initial account-selection check, never a permission credential.
  IF lower(p_username) IS DISTINCT FROM 'svipi' OR EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids WHERE telegram_id=p_id) OR EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings WHERE telegram_id=p_id AND wallet<>p_wallet) THEN RETURN false;END IF;
 ELSIF e.telegram_id IS DISTINCT FROM p_id OR e.member_revision IS DISTINCT FROM p_revision THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE session_id=p_session AND actor=p_actor AND wallet=p_wallet AND member_revision=p_revision AND state=p_state AND claimed_at IS NOT NULL AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN false;END IF;
 IF NOT v4_ops_private.bot_oidc_live(p_actor,p_session,p_wallet,p_revision) THEN RETURN false;END IF;
 IF m.is_root AND e.wallet IS NULL THEN INSERT INTO v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision) VALUES(p_wallet,p_id,p_revision);END IF;
 INSERT INTO v4_ops_private.bot_bindings(wallet,actor,member_revision,telegram_id) VALUES(p_wallet,p_actor,p_revision,p_id)
 ON CONFLICT(wallet) DO UPDATE SET actor=excluded.actor,member_revision=excluded.member_revision,telegram_id=excluded.telegram_id,binding_id=gen_random_uuid(),created_at=clock_timestamp()
 WHERE (v4_ops_private.bot_bindings.actor,v4_ops_private.bot_bindings.member_revision,v4_ops_private.bot_bindings.telegram_id) IS DISTINCT FROM (excluded.actor,excluded.member_revision,excluded.telegram_id);
 INSERT INTO v4_ops_private.audit(actor,wallet,action,target,detail) VALUES(p_actor,p_wallet,'bot_bind','internal',jsonb_build_object('revision',p_revision,'method','formal_oidc'));
 RETURN true;
END $fn$;
-- Disable the old anonymous-era identity path, including already issued JWTs.
CREATE OR REPLACE FUNCTION public.v4_ops_bot_bind() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN RAISE EXCEPTION 'ADMIN_TELEGRAM_OIDC_REQUIRED' USING ERRCODE='42501';END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_unbind() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 m:=v4_ops_private.member_for_session();
 DELETE FROM v4_ops_private.bot_oidc_challenges WHERE wallet=m.wallet;
 DELETE FROM v4_ops_private.bot_bindings WHERE wallet=m.wallet;
 PERFORM v4_ops_private.log(m.wallet,'bot_unbind','internal');RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 RETURN jsonb_build_object('bound',EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings b JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision WHERE b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision),
 'can_bind',m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_expected_ids e WHERE e.wallet=m.wallet AND e.member_revision=m.revision),
 'policy',(SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.bot_policy p WHERE singleton),
 'health',CASE WHEN m.is_root OR 'bots:read'=ANY(m.scopes) THEN coalesce((SELECT jsonb_agg(to_jsonb(h)) FROM v4_ops_private.bot_health h),'[]'::jsonb) ELSE '[]'::jsonb END);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE n v4_ops_private.bot_notices;tid text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes') THEN RETURN NULL;END IF;
 PERFORM v4_ops_private.sync_sources();
 -- Revocation, changed scope, binding or task version makes a pending notice ineligible.
 UPDATE v4_ops_private.bot_notices q SET status='suppressed',finished_at=clock_timestamp()
 WHERE q.status='pending' AND NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings b JOIN v4_ops_private.members m ON m.wallet=b.wallet
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision JOIN v4_ops_private.tasks t ON t.id=q.task_id WHERE b.binding_id=q.binding_id AND m.active AND m.actor=b.actor AND m.revision=b.member_revision
 AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND t.revision=q.task_revision AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes)))));
 INSERT INTO v4_ops_private.bot_notices(task_id,task_revision,binding_id,kind)
 SELECT t.id,t.revision,b.binding_id,CASE WHEN m.is_root AND t.priority=0 THEN 'urgent' ELSE 'assignment' END
 FROM v4_ops_private.tasks t JOIN v4_ops_private.members m ON m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision
 WHERE t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false AND
 ((m.is_root AND t.priority=0) OR (t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))))
 ON CONFLICT(task_id,task_revision,binding_id,kind) DO NOTHING;
 IF EXISTS(SELECT 1 FROM v4_ops_private.bot_notices WHERE attempted_at>clock_timestamp()-interval '60 seconds') THEN RETURN NULL;END IF;
 SELECT * INTO n FROM v4_ops_private.bot_notices WHERE status='pending' ORDER BY (kind='urgent') DESC,created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT telegram_id INTO STRICT tid FROM v4_ops_private.bot_bindings WHERE binding_id=n.binding_id;
 -- Before the network call mark uncertain. Never automatically retry an ambiguous send.
 UPDATE v4_ops_private.bot_notices SET status='uncertain',lease=gen_random_uuid(),attempted_at=clock_timestamp() WHERE id=n.id RETURNING * INTO n;
 RETURN jsonb_build_object('id',n.id,'lease',n.lease,'kind',n.kind,'chat_id',tid,'template',(SELECT r.config FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.version=s.version WHERE s.kind='internal'));
END $fn$;

CREATE FUNCTION public.v4_ops_bot_authorize_send(p_id uuid,p_lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 RETURN EXISTS(SELECT 1 FROM v4_ops_private.bot_notices q JOIN v4_ops_private.bot_bindings b ON b.binding_id=q.binding_id JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision JOIN v4_ops_private.members m ON m.wallet=b.wallet
 JOIN v4_ops_private.tasks t ON t.id=q.task_id
 WHERE q.id=p_id AND q.lease=p_lease AND q.status='uncertain' AND q.attempted_at>clock_timestamp()-interval '1 minute'
 AND m.active AND m.actor=b.actor AND m.revision=b.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 AND t.revision=q.task_revision AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))))
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes'));
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_bot_expect_id(text,bigint,text,text),public.v4_ops_bot_identity_context(),v4_ops_private.bot_oidc_live(uuid,uuid,text,bigint),public.v4_ops_bot_oidc_start(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_oidc_claim(uuid,uuid,text,bigint,text),public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_authorize_send(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_bot_expect_id(text,bigint,text,text),public.v4_ops_bot_identity_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_bot_oidc_start(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_oidc_claim(uuid,uuid,text,bigint,text),public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text),public.v4_ops_bot_authorize_send(uuid,uuid) TO service_role;
COMMIT;
