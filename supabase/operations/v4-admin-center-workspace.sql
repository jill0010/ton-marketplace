BEGIN;
-- Operational workflow only. No legacy role, funds or delivery capability.
CREATE FUNCTION v4_ops_private.task_visible(m v4_ops_private.members,t v4_ops_private.tasks) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT m.is_root OR (t.module||':read'=ANY(m.scopes) AND (t.assignee=m.wallet OR t.module||':audit'=ANY(m.scopes) OR (t.state='open' AND t.source_active IS DISTINCT FROM false AND t.module||':claim'=ANY(m.scopes))))
$fn$;
CREATE FUNCTION public.v4_ops_task_history(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;result jsonb;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id;
 IF NOT FOUND OR NOT v4_ops_private.task_visible(m,t) OR (NOT m.is_root AND t.assignee IS DISTINCT FROM m.wallet AND NOT(t.module||':audit'=ANY(m.scopes))) THEN RAISE EXCEPTION 'TASK_HISTORY_DENIED' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id DESC),'[]'::jsonb) INTO result FROM
 (SELECT id,wallet,action,created_at,detail FROM v4_ops_private.audit WHERE target=t.id::text AND action IN ('task_created','task_claim','task_review','task_handoff','task_assign','task_release','task_note') ORDER BY id DESC LIMIT 50) a;
 RETURN result;
END $fn$;
CREATE FUNCTION public.v4_ops_task_note(p_id uuid,p_revision bigint,p_note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.revision IS DISTINCT FROM p_revision OR t.state<>'claimed' OR (NOT m.is_root AND (t.assignee IS DISTINCT FROM m.wallet OR NOT(t.module||':read'=ANY(m.scopes) AND t.module||':review'=ANY(m.scopes)))) THEN RAISE EXCEPTION 'TASK_NOTE_DENIED' USING ERRCODE='42501';END IF;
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
 IF NOT FOUND OR t.revision IS DISTINCT FROM p_revision OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'TASK_CONFLICT'; END IF;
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
REVOKE ALL ON FUNCTION v4_ops_private.task_visible(v4_ops_private.members,v4_ops_private.tasks),public.v4_ops_task_history(uuid),public.v4_ops_task_note(uuid,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_task_history(uuid),public.v4_ops_task_note(uuid,bigint,text) TO authenticated;
COMMIT;
