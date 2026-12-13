BEGIN;
-- New operations workspace only. Existing legacy admin and money endpoints
-- retain their original authorization. Never seed an active root identity.
CREATE SCHEMA IF NOT EXISTS v4_ops_private;
REVOKE ALL ON SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE v4_ops_private.root_config(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 wallet text NOT NULL CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 activated boolean NOT NULL DEFAULT false
);
INSERT INTO v4_ops_private.root_config(wallet) VALUES('0:05da27ad0235cb30480a0de4e6da6fbcfcc2b0a5fc924906791801e6567e6f93');
CREATE TABLE v4_ops_private.members(
 wallet text PRIMARY KEY CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 actor uuid UNIQUE, is_root boolean NOT NULL DEFAULT false,
 display_name text NOT NULL CHECK(length(display_name) BETWEEN 1 AND 80),
 scopes text[] NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT false,
 expires_at timestamptz, revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 CHECK(NOT is_root OR expires_at IS NULL)
);
CREATE UNIQUE INDEX v4_ops_one_root ON v4_ops_private.members(is_root) WHERE is_root;
CREATE TABLE v4_ops_private.invites(
 token uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 wallet text NOT NULL REFERENCES v4_ops_private.members(wallet),
 revision bigint NOT NULL, expires_at timestamptz NOT NULL,
 consumed_at timestamptz
);
CREATE TABLE v4_ops_private.sessions(
 session_id uuid PRIMARY KEY, actor uuid NOT NULL,
 wallet text NOT NULL REFERENCES v4_ops_private.members(wallet),
 revision bigint NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE v4_ops_private.tasks(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 module text NOT NULL CHECK(module IN ('products','trades','channels','auctions','premium','ads','finance','support','bots','language','system')),
 source_ref text NOT NULL CHECK(length(source_ref) BETWEEN 1 AND 200),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 priority integer NOT NULL CHECK(priority BETWEEN 0 AND 3),
 due_at timestamptz,
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','claimed','reviewed')),
 assignee text REFERENCES v4_ops_private.members(wallet),
 revision bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(module,source_ref),CHECK((state='open')=(assignee IS NULL))
);
CREATE TABLE v4_ops_private.audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor uuid NOT NULL,wallet text,action text NOT NULL,
 target text NOT NULL,detail jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.root_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;

-- All RPCs use verified Auth claims, not caller-supplied actor or wallet.
-- Require a live Supabase session and recent server-verified TON Proof.
CREATE FUNCTION v4_ops_private.auth_session() RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sid uuid; actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR auth.jwt()->>'aal' IS DISTINCT FROM 'aal2'
 OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 THEN RAISE EXCEPTION 'ADMIN_MFA_REQUIRED' USING ERRCODE='42501'; END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=actor)
 THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501'; END IF;
 RETURN sid;
END $fn$;
CREATE FUNCTION v4_ops_private.proved_wallet() RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE w text;
BEGIN
 PERFORM v4_ops_private.auth_session();
 IF auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'ADMIN_WALLET_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT wallet_address INTO w FROM public.get_current_ton_wallet_identity(auth.uid())
 WHERE network='-239' AND verified_at BETWEEN clock_timestamp()-interval '30 minutes' AND clock_timestamp()
 AND proof_expires_at>clock_timestamp() AND wallet_address ~ '^0:[0-9a-f]{64}$';
 IF w IS NULL THEN RAISE EXCEPTION 'ADMIN_FRESH_PROOF_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN w;
END $fn$;
CREATE FUNCTION v4_ops_private.member_for_session() RETURNS v4_ops_private.members
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; sid uuid; w text;
BEGIN
 -- Serialize permission changes, session admission and task operations.
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.auth_session();w:=v4_ops_private.proved_wallet();
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=w AND actor=auth.uid() AND active
 AND (expires_at IS NULL OR expires_at>clock_timestamp());
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM v4_ops_private.sessions s WHERE s.session_id=sid AND s.actor=auth.uid()
 AND s.wallet=w AND s.revision=m.revision AND s.expires_at>clock_timestamp())
 THEN RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN m;
END $fn$;
CREATE FUNCTION v4_ops_private.log(p_wallet text,p_action text,p_target text,p_detail jsonb DEFAULT '{}')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 INSERT INTO v4_ops_private.audit(actor,wallet,action,target,detail) VALUES(auth.uid(),p_wallet,p_action,p_target,p_detail)
$fn$;

-- Existing trusted email administrator may issue a one-time root invitation
-- only before initial activation. The invited wallet must independently
-- prove control and MFA. Recovery after activation is not an implicit bypass.
CREATE FUNCTION public.v4_ops_root_invite() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c v4_ops_private.root_config; result uuid; rev bigint;
BEGIN
 PERFORM v4_ops_private.auth_session();
 IF auth.uid() IS DISTINCT FROM '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid
 OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'LEGACY_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT c FROM v4_ops_private.root_config WHERE singleton FOR UPDATE;
 IF c.activated THEN RAISE EXCEPTION 'ROOT_ALREADY_ACTIVATED'; END IF;
 INSERT INTO v4_ops_private.members(wallet,is_root,display_name) VALUES(c.wallet,true,'Super Admin')
 ON CONFLICT(wallet) DO UPDATE SET revision=v4_ops_private.members.revision+1 RETURNING revision INTO rev;
 UPDATE v4_ops_private.invites SET consumed_at=clock_timestamp() WHERE wallet=c.wallet AND consumed_at IS NULL;
 INSERT INTO v4_ops_private.invites(wallet,revision,expires_at) VALUES(c.wallet,rev,clock_timestamp()+interval '10 minutes') RETURNING token INTO result;
 PERFORM v4_ops_private.log(NULL,'root_invite',c.wallet);RETURN result;
END $fn$;
CREATE FUNCTION public.v4_ops_redeem(p_token uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE w text; i v4_ops_private.invites; m v4_ops_private.members; sid uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.auth_session();w:=v4_ops_private.proved_wallet();
 SELECT * INTO i FROM v4_ops_private.invites WHERE token=p_token AND wallet=w AND consumed_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_INVITE_INVALID' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT m FROM v4_ops_private.members WHERE wallet=w FOR UPDATE;
 IF m.revision<>i.revision OR m.actor IS NOT NULL OR m.active OR (m.expires_at IS NOT NULL AND m.expires_at<=clock_timestamp())
 THEN RAISE EXCEPTION 'ADMIN_INVITE_INVALID' USING ERRCODE='42501'; END IF;
 IF m.is_root THEN
  UPDATE v4_ops_private.root_config SET activated=true WHERE singleton AND wallet=w AND NOT activated;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROOT_ALREADY_ACTIVATED'; END IF;
 END IF;
 UPDATE v4_ops_private.members SET actor=auth.uid(),active=true WHERE wallet=w;
 UPDATE v4_ops_private.invites SET consumed_at=clock_timestamp() WHERE token=p_token;
 INSERT INTO v4_ops_private.sessions(session_id,actor,wallet,revision,expires_at) VALUES(sid,auth.uid(),w,m.revision,clock_timestamp()+interval '30 minutes')
 ON CONFLICT(session_id) DO UPDATE SET wallet=excluded.wallet,actor=excluded.actor,revision=excluded.revision,expires_at=excluded.expires_at;
 PERFORM v4_ops_private.log(w,'invite_redeemed',w);RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_open_session() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE w text; sid uuid; m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.auth_session();w:=v4_ops_private.proved_wallet();
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=w AND actor=auth.uid() AND active AND (expires_at IS NULL OR expires_at>clock_timestamp());
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 INSERT INTO v4_ops_private.sessions(session_id,actor,wallet,revision,expires_at) VALUES(sid,auth.uid(),w,m.revision,clock_timestamp()+interval '30 minutes')
 ON CONFLICT(session_id) DO UPDATE SET wallet=excluded.wallet,actor=excluded.actor,revision=excluded.revision,expires_at=excluded.expires_at;
 PERFORM v4_ops_private.log(w,'session_opened',w);RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_close_session() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;
BEGIN
 sid:=v4_ops_private.auth_session();
 DELETE FROM v4_ops_private.sessions WHERE session_id=sid AND actor=auth.uid();
 RETURN true;
END $fn$;

-- Employee grants are task-specific, never grants to existing financial
-- endpoints. Reissue explicitly invalidates the previous actor/session.
CREATE FUNCTION public.v4_ops_set_member(p_wallet text,p_name text,p_scopes text[],p_expires timestamptz,p_revision bigint,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; old v4_ops_private.members; rev bigint; result uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_wallet IS NULL OR p_wallet !~ '^0:[0-9a-f]{64}$' OR p_wallet=m.wallet OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80
 OR p_scopes IS NULL OR cardinality(p_scopes) NOT BETWEEN 1 AND 33 OR array_position(p_scopes,NULL) IS NOT NULL
 OR EXISTS(SELECT 1 FROM unnest(p_scopes) s WHERE s !~ '^(products|trades|channels|auctions|premium|ads|finance|support|bots|language|system):(read|claim|review)$')
 OR p_expires IS NULL OR p_expires<=clock_timestamp() OR p_expires>clock_timestamp()+interval '180 days'
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'INVALID_MEMBER_GRANT'; END IF;
 SELECT * INTO old FROM v4_ops_private.members WHERE wallet=p_wallet FOR UPDATE;
 IF FOUND THEN
  IF old.is_root OR old.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'MEMBER_REVISION_CONFLICT'; END IF;
  rev:=old.revision+1;
  UPDATE v4_ops_private.members SET actor=NULL,active=false,display_name=btrim(p_name),scopes=p_scopes,expires_at=p_expires,revision=rev WHERE wallet=p_wallet;
 ELSE
  IF p_revision IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'MEMBER_REVISION_CONFLICT'; END IF;
  rev:=1;
  INSERT INTO v4_ops_private.members(wallet,display_name,scopes,expires_at) VALUES(p_wallet,btrim(p_name),p_scopes,p_expires);
 END IF;
 DELETE FROM v4_ops_private.sessions WHERE wallet=p_wallet;
 UPDATE v4_ops_private.invites SET consumed_at=clock_timestamp() WHERE wallet=p_wallet AND consumed_at IS NULL;
 INSERT INTO v4_ops_private.invites(wallet,revision,expires_at) VALUES(p_wallet,rev,least(p_expires,clock_timestamp()+interval '10 minutes')) RETURNING token INTO result;
 PERFORM v4_ops_private.log(m.wallet,'member_invited',p_wallet,jsonb_build_object('revision',rev,'scopes',p_scopes,'reason',btrim(p_reason)));
 RETURN result;
END $fn$;
CREATE FUNCTION public.v4_ops_revoke_member(p_wallet text,p_revision bigint,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
 UPDATE v4_ops_private.members SET active=false,revision=revision+1 WHERE wallet=p_wallet AND NOT is_root AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_REVISION_CONFLICT'; END IF;
 DELETE FROM v4_ops_private.sessions WHERE wallet=p_wallet;
 UPDATE v4_ops_private.invites SET consumed_at=clock_timestamp() WHERE wallet=p_wallet AND consumed_at IS NULL;
 -- Keep claimed tasks assigned until root reviews the real business outcome.
 PERFORM v4_ops_private.log(m.wallet,'member_revoked',p_wallet,jsonb_build_object('reason',btrim(p_reason)));RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; result jsonb;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT jsonb_build_object('wallet',m.wallet,'root',m.is_root,'scopes',m.scopes,
 'tasks',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.priority,t.due_at NULLS LAST,t.created_at)
 FROM (SELECT * FROM v4_ops_private.tasks x WHERE m.is_root OR
 (x.module||':read'=ANY(m.scopes) AND (x.assignee=m.wallet OR x.state='open' AND x.module||':claim'=ANY(m.scopes)))
 ORDER BY priority,due_at NULLS LAST,created_at LIMIT 200)t),'[]'::jsonb),
 'members',CASE WHEN m.is_root THEN coalesce((SELECT jsonb_agg(jsonb_build_object('wallet',x.wallet,'name',x.display_name,'active',x.active,'scopes',x.scopes,'revision',x.revision,'expires_at',x.expires_at) ORDER BY x.display_name) FROM v4_ops_private.members x WHERE NOT x.is_root),'[]'::jsonb) ELSE '[]'::jsonb END)
 INTO result;
 RETURN result;
END $fn$;
CREATE FUNCTION public.v4_ops_create_task(p_module text,p_source_ref text,p_title text,p_priority integer,p_due timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; result uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority,due_at)
 VALUES(p_module,p_source_ref,p_title,p_priority,p_due)
 ON CONFLICT(module,source_ref) DO NOTHING RETURNING id INTO result;
 IF result IS NULL THEN SELECT id INTO STRICT result FROM v4_ops_private.tasks WHERE module=p_module AND source_ref=p_source_ref;
 ELSE PERFORM v4_ops_private.log(m.wallet,'task_created',result::text);END IF;
 RETURN result;
END $fn$;
CREATE FUNCTION public.v4_ops_task_action(p_id uuid,p_revision bigint,p_action text,p_reason text,p_assignee text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;target v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.revision IS DISTINCT FROM p_revision OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'TASK_CONFLICT'; END IF;
 IF p_action='claim' AND t.state='open' AND (m.is_root OR (t.module||':read'=ANY(m.scopes) AND t.module||':claim'=ANY(m.scopes))) THEN
  UPDATE v4_ops_private.tasks SET assignee=m.wallet,state='claimed',revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSIF p_action='review' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR (t.module||':read'=ANY(m.scopes) AND t.module||':review'=ANY(m.scopes))) THEN
  UPDATE v4_ops_private.tasks SET state='reviewed',revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSIF p_action='handoff' AND m.is_root AND t.state='claimed' THEN
  SELECT * INTO target FROM v4_ops_private.members WHERE wallet=p_assignee AND active AND (expires_at IS NULL OR expires_at>clock_timestamp());
  IF NOT FOUND OR (NOT target.is_root AND NOT (t.module||':read'=ANY(target.scopes) AND t.module||':claim'=ANY(target.scopes))) THEN RAISE EXCEPTION 'TARGET_NOT_AUTHORIZED'; END IF;
  UPDATE v4_ops_private.tasks SET assignee=p_assignee,revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSE RAISE EXCEPTION 'TASK_ACTION_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM v4_ops_private.log(m.wallet,'task_'||p_action,p_id::text,jsonb_build_object('before_state',t.state,'before_assignee',t.assignee,'revision',t.revision,'reason',btrim(p_reason),'target',p_assignee));
 RETURN true;
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v4_ops_root_invite(),public.v4_ops_redeem(uuid),public.v4_ops_open_session(),public.v4_ops_close_session(),public.v4_ops_set_member(text,text,text[],timestamptz,bigint,text),public.v4_ops_revoke_member(text,bigint,text),public.v4_ops_snapshot(),public.v4_ops_create_task(text,text,text,integer,timestamptz),public.v4_ops_task_action(uuid,bigint,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_root_invite(),public.v4_ops_redeem(uuid),public.v4_ops_open_session(),public.v4_ops_close_session(),public.v4_ops_set_member(text,text,text[],timestamptz,bigint,text),public.v4_ops_revoke_member(text,bigint,text),public.v4_ops_snapshot(),public.v4_ops_create_task(text,text,text,integer,timestamptz),public.v4_ops_task_action(uuid,bigint,text,text,text) TO authenticated;
COMMIT;
