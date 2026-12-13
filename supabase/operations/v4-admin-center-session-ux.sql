BEGIN;
-- Additive UX update. Existing member grants, native MFA and proof lifetime unchanged.
ALTER TABLE v4_ops_private.tasks ADD COLUMN archived_at timestamptz, ADD COLUMN archive_reason text,
 ADD CONSTRAINT v4_ops_archive_pair CHECK((archived_at IS NULL)=(archive_reason IS NULL));
CREATE FUNCTION public.v4_ops_ui_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM v4_ops_private.formal_session();
 RETURN jsonb_build_object('needs_root_invite',auth.uid()='0744f173-3f36-438f-b265-9cb3be95ad78'::uuid AND EXISTS(SELECT 1 FROM v4_ops_private.root_config WHERE singleton AND NOT activated));
END $fn$;
CREATE FUNCTION public.v4_ops_resume_session() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid; w text; m v4_ops_private.members;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.formal_session();w:=v4_ops_private.proved_wallet();
 SELECT * INTO m FROM v4_ops_private.members WHERE wallet=w AND actor=auth.uid() AND active AND (expires_at IS NULL OR expires_at>clock_timestamp());
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.sessions s WHERE s.session_id=sid AND s.actor=auth.uid() AND s.wallet=w AND s.revision=m.revision AND s.expires_at>clock_timestamp()) THEN RETURN true; END IF;
 RETURN public.v4_ops_open_session();
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; result jsonb; seen timestamptz; degraded boolean:=false;
BEGIN
 m:=v4_ops_private.member_for_session();
 BEGIN
  seen:=v4_ops_private.sync_sources();
 EXCEPTION WHEN OTHERS THEN
  -- Failed scan rolls back completely. Do not report stale data as current.
  degraded:=true;
  SELECT last_success_at INTO seen FROM v4_ops_private.source_sync WHERE singleton;
 END;
 WITH visible AS MATERIALIZED (
 SELECT * FROM v4_ops_private.tasks x WHERE x.archived_at IS NULL AND (m.is_root OR
 (x.module||':read'=ANY(m.scopes) AND (x.assignee=m.wallet OR x.module||':audit'=ANY(m.scopes)
 OR x.state='open' AND x.module||':claim'=ANY(m.scopes) AND x.source_active IS DISTINCT FROM false)))
 )
 SELECT jsonb_build_object('wallet',m.wallet,'root',m.is_root,'scopes',m.scopes,
 'source_synced_at',seen,'source_degraded',degraded,
 'session_expires_at',(SELECT least(s.expires_at,w.verified_at+interval '30 minutes',coalesce(m.expires_at,'infinity'::timestamptz)) FROM v4_ops_private.sessions s JOIN v4_ops_private.wallet_proofs w ON w.session_id=s.session_id AND w.actor=s.actor AND w.wallet=s.wallet WHERE s.session_id=v4_ops_private.auth_session() AND s.actor=auth.uid()),
 'archived_tests',CASE WHEN m.is_root THEN coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.archived_at DESC) FROM (SELECT * FROM v4_ops_private.tasks WHERE archived_at IS NOT NULL ORDER BY archived_at DESC LIMIT 20)a),'[]'::jsonb) ELSE '[]'::jsonb END,
 'counts',(SELECT jsonb_build_object('open',count(*) FILTER(WHERE state='open' AND source_active IS DISTINCT FROM false),
 'claimed',count(*) FILTER(WHERE state='claimed' AND assignee=m.wallet),
 'reviewed',count(*) FILTER(WHERE state='reviewed'),
 'urgent',count(*) FILTER(WHERE priority=0 AND state<>'reviewed' AND source_active IS DISTINCT FROM false),
 'total',count(*)) FROM visible),
 'tasks',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY (t.source_active IS NOT FALSE) DESC,(t.state<>'reviewed') DESC,t.priority,t.due_at NULLS LAST,t.created_at)
 FROM (SELECT * FROM visible ORDER BY (source_active IS NOT FALSE) DESC,(state<>'reviewed') DESC,priority,due_at NULLS LAST,created_at LIMIT 200)t),'[]'::jsonb),
 'members',CASE WHEN m.is_root THEN coalesce((SELECT jsonb_agg(jsonb_build_object('wallet',x.wallet,'name',x.display_name,'active',x.active,'scopes',x.scopes,'revision',x.revision,'expires_at',x.expires_at) ORDER BY x.display_name) FROM v4_ops_private.members x WHERE NOT x.is_root),'[]'::jsonb) ELSE '[]'::jsonb END)
 INTO result;
 RETURN result;
END $fn$;

CREATE OR REPLACE FUNCTION public.v4_ops_task_note(p_id uuid,p_revision bigint,p_note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.archived_at IS NOT NULL OR t.revision IS DISTINCT FROM p_revision OR t.state<>'claimed' OR (NOT m.is_root AND (t.assignee IS DISTINCT FROM m.wallet OR NOT(t.module||':read'=ANY(m.scopes) AND t.module||':review'=ANY(m.scopes)))) THEN RAISE EXCEPTION 'TASK_NOTE_DENIED' USING ERRCODE='42501';END IF;
 IF p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 5 AND 500 OR p_note ~ '[[:cntrl:]<>]' THEN RAISE EXCEPTION 'INVALID_NOTE';END IF;
 UPDATE v4_ops_private.tasks SET revision=revision+1,updated_at=clock_timestamp() WHERE id=t.id;
 PERFORM v4_ops_private.log(m.wallet,'task_note',t.id::text,jsonb_build_object('reason',btrim(p_note),'revision',t.revision));
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_task_action(p_id uuid,p_revision bigint,p_action text,p_reason text,p_assignee text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;target v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.archived_at IS NOT NULL OR t.revision IS DISTINCT FROM p_revision OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'TASK_CONFLICT'; END IF;
 IF p_action='claim' AND t.state='open' AND t.source_active IS DISTINCT FROM false AND (m.is_root OR (t.module||':read'=ANY(m.scopes) AND t.module||':claim'=ANY(m.scopes))) THEN
  UPDATE v4_ops_private.tasks SET assignee=m.wallet,state='claimed',revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSIF p_action='review' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR (t.module||':read'=ANY(m.scopes) AND t.module||':review'=ANY(m.scopes))) THEN
  UPDATE v4_ops_private.tasks SET state='reviewed',revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSIF p_action='release' AND m.is_root AND t.state='claimed' THEN
  UPDATE v4_ops_private.tasks SET state='open',assignee=NULL,revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSIF m.is_root AND ((p_action='handoff' AND t.state='claimed') OR (p_action='assign' AND t.state='open' AND t.source_active IS DISTINCT FROM false)) THEN
  SELECT * INTO target FROM v4_ops_private.members WHERE wallet=p_assignee AND active AND (expires_at IS NULL OR expires_at>clock_timestamp());
  IF NOT FOUND OR (NOT target.is_root AND NOT (t.module||':read'=ANY(target.scopes) AND t.module||':claim'=ANY(target.scopes))) THEN RAISE EXCEPTION 'TARGET_NOT_AUTHORIZED'; END IF;
  UPDATE v4_ops_private.tasks SET assignee=p_assignee,state='claimed',revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSE RAISE EXCEPTION 'TASK_ACTION_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM v4_ops_private.log(m.wallet,'task_'||p_action,p_id::text,jsonb_build_object('before_state',t.state,'before_assignee',t.assignee,'revision',t.revision,'reason',btrim(p_reason),'target',p_assignee));
 RETURN true;
END $fn$;

REVOKE ALL ON FUNCTION public.v4_ops_ui_status(),public.v4_ops_resume_session() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_ui_status(),public.v4_ops_resume_session() TO authenticated;
COMMIT;
