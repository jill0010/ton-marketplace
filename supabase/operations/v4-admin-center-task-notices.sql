BEGIN;
-- Existing Admin Center upgrade. No policy, funding or business state is enabled by this file.
-- Ordinary source-backed open tasks use the existing private queue and binding.
ALTER TABLE v4_ops_private.bot_notices DROP CONSTRAINT bot_notices_kind_check;
ALTER TABLE v4_ops_private.bot_notices ADD CONSTRAINT bot_notices_kind_check CHECK(kind IN ('urgent','assignment','ordinary'));
CREATE OR REPLACE FUNCTION public.v4_ops_bot_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE n v4_ops_private.bot_notices;tid text;batch_lease uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes') THEN RETURN NULL;END IF;
 PERFORM v4_ops_private.sync_sources();
 -- Revocation, changed scope, binding or task version makes a pending notice ineligible.
 UPDATE v4_ops_private.bot_notices q SET status='suppressed',finished_at=clock_timestamp()
 WHERE q.status='pending' AND NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings b JOIN v4_ops_private.members m ON m.wallet=b.wallet
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision JOIN v4_ops_private.tasks t ON t.id=q.task_id WHERE b.binding_id=q.binding_id AND m.active AND m.actor=b.actor AND m.revision=b.member_revision
 AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision)) AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND t.revision=q.task_revision AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))) OR (q.kind='ordinary' AND m.is_root AND t.priority<>0 AND t.state='open' AND t.source_active IS TRUE AND t.source_ref LIKE 'auto:%')));
 INSERT INTO v4_ops_private.bot_notices(task_id,task_revision,binding_id,kind)
 SELECT t.id,t.revision,b.binding_id,CASE WHEN m.is_root AND t.priority=0 THEN 'urgent' WHEN t.state='open' THEN 'ordinary' ELSE 'assignment' END
 FROM v4_ops_private.tasks t JOIN v4_ops_private.members m ON m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision
 WHERE (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision)) AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false AND
 ((m.is_root AND t.priority=0) OR (t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))) OR (m.is_root AND t.priority<>0 AND t.state='open' AND t.source_active IS TRUE AND t.source_ref LIKE 'auto:%'))
 ON CONFLICT(task_id,task_revision,binding_id,kind) DO NOTHING;
 IF EXISTS(SELECT 1 FROM v4_ops_private.bot_notices WHERE attempted_at>clock_timestamp()-interval '60 seconds') THEN RETURN NULL;END IF;
 SELECT * INTO n FROM v4_ops_private.bot_notices WHERE status='pending'
 AND (kind<>'ordinary' OR NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_notices WHERE kind='ordinary' AND attempted_at>clock_timestamp()-interval '5 minutes'))
 ORDER BY CASE kind WHEN 'urgent' THEN 0 WHEN 'assignment' THEN 1 ELSE 2 END,created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT telegram_id INTO STRICT tid FROM v4_ops_private.bot_bindings WHERE binding_id=n.binding_id;
 -- Before the network call mark uncertain. Never automatically retry an ambiguous send.
 IF n.kind='ordinary' THEN
  batch_lease:=gen_random_uuid();
  UPDATE v4_ops_private.bot_notices SET status='uncertain',lease=batch_lease,attempted_at=clock_timestamp()
  WHERE id IN (SELECT q.id FROM v4_ops_private.bot_notices q WHERE q.status='pending' AND q.kind='ordinary' AND q.binding_id=n.binding_id ORDER BY q.created_at,q.id LIMIT 100);
  SELECT * INTO STRICT n FROM v4_ops_private.bot_notices WHERE id=n.id;
 ELSE
  UPDATE v4_ops_private.bot_notices SET status='uncertain',lease=gen_random_uuid(),attempted_at=clock_timestamp() WHERE id=n.id RETURNING * INTO n;
 END IF;
 RETURN jsonb_build_object('id',n.id,'lease',n.lease,'kind',n.kind,'chat_id',tid,'template',CASE WHEN n.kind='ordinary' THEN NULL ELSE (SELECT r.config FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.version=s.version WHERE s.kind='internal') END);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_authorize_send(p_id uuid,p_lease uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 RETURN EXISTS(SELECT 1 FROM v4_ops_private.bot_notices q JOIN v4_ops_private.bot_bindings b ON b.binding_id=q.binding_id JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision JOIN v4_ops_private.members m ON m.wallet=b.wallet
 JOIN v4_ops_private.tasks t ON t.id=q.task_id
 WHERE (q.id=p_id OR (q.kind='ordinary' AND EXISTS(SELECT 1 FROM v4_ops_private.bot_notices a WHERE a.id=p_id AND a.kind='ordinary' AND a.binding_id=q.binding_id AND a.lease=p_lease AND a.status='uncertain'))) AND q.lease=p_lease AND q.status='uncertain' AND q.attempted_at>clock_timestamp()-interval '1 minute'
 AND m.active AND m.actor=b.actor AND m.revision=b.member_revision AND (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision)) AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 AND t.revision=q.task_revision AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))) OR (q.kind='ordinary' AND m.is_root AND t.priority<>0 AND t.state='open' AND t.source_active IS TRUE AND t.source_ref LIKE 'auto:%'))
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes'));
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_bot_finish(p_id uuid,p_lease uuid,p_result text,p_message text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE anchor v4_ops_private.bot_notices;
BEGIN
 IF p_result NOT IN ('sent','failed','uncertain') OR (p_result='sent' AND (p_message IS NULL OR p_message !~ '^[1-9][0-9]{0,19}$')) THEN RAISE EXCEPTION 'INVALID_NOTICE_RESULT';END IF;
 SELECT * INTO anchor FROM v4_ops_private.bot_notices WHERE id=p_id AND lease=p_lease AND status='uncertain' FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 UPDATE v4_ops_private.bot_notices SET status=p_result,message_id=CASE WHEN p_result='sent' THEN p_message END,finished_at=clock_timestamp(),lease=NULL
 WHERE status='uncertain' AND lease=p_lease AND (id=p_id OR (anchor.kind='ordinary' AND kind='ordinary' AND binding_id=anchor.binding_id));RETURN FOUND;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_task_action(p_id uuid,p_revision bigint,p_action text,p_reason text,p_assignee text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;target v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.archived_at IS NOT NULL OR t.revision IS DISTINCT FROM p_revision OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'TASK_CONFLICT'; END IF;
 IF p_action='review' AND t.source_ref LIKE 'auto:%' AND (t.source_active IS DISTINCT FROM false OR EXISTS(SELECT 1 FROM v4_ops_private.attention_sources s WHERE s.module=t.module AND s.source_ref=t.source_ref)) THEN RAISE EXCEPTION 'SOURCE_REVIEW_REQUIRED' USING ERRCODE='42501';END IF;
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
-- Explicitly preserve the original service-only sending boundary.
REVOKE ALL ON FUNCTION public.v4_ops_bot_claim(),public.v4_ops_bot_authorize_send(uuid,uuid),public.v4_ops_bot_finish(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_bot_claim(),public.v4_ops_bot_authorize_send(uuid,uuid),public.v4_ops_bot_finish(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.v4_ops_task_action(uuid,bigint,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_task_action(uuid,bigint,text,text,text) TO authenticated;
COMMIT;
