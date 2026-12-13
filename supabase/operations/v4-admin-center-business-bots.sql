BEGIN;
-- Scoped operational actions only. All original money/fulfillment APIs remain intact.
CREATE FUNCTION v4_ops_private.owned_task(p_id uuid,p_revision bigint,p_write boolean)
RETURNS v4_ops_private.tasks LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;t v4_ops_private.tasks;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR t.revision IS DISTINCT FROM p_revision OR t.state<>'claimed' OR t.assignee IS DISTINCT FROM m.wallet
 OR t.source_active IS DISTINCT FROM true OR (NOT m.is_root AND
 (NOT (t.module||':read'=ANY(m.scopes)) OR (p_write AND NOT (t.module||':review'=ANY(m.scopes)))))
 THEN RAISE EXCEPTION 'OWNED_TASK_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN t;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.owned_task(uuid,bigint,boolean) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.v4_ops_business_detail(p_id uuid,p_revision bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE t v4_ops_private.tasks;o public.premium_orders;c public.ads_campaigns;oid uuid;
BEGIN
 t:=v4_ops_private.owned_task(p_id,p_revision,false);
 IF t.module='premium' AND t.source_ref ~ '^auto:premium:[0-9a-f-]{36}$' THEN
  oid:=split_part(t.source_ref,':',3)::uuid;
  SELECT * INTO o FROM public.premium_orders WHERE id=oid;
  IF NOT FOUND OR o.status NOT IN ('paid','processing') OR o.status IS DISTINCT FROM t.source_state
  OR EXISTS(SELECT 1 FROM public.v4_premium_refunds r WHERE r.order_id=o.id AND r.state IN ('requested','approved','manually_recorded'))
  THEN RAISE EXCEPTION 'PREMIUM_REVIEW_UNAVAILABLE';END IF;
  IF o.payment_method IN ('USDT_ETH','USDT_TON','USDT_POL','USDT_BSC','USDT_TRX','USDC_ETH','USDC_Base','USDC_POL')
   OR EXISTS(SELECT 1 FROM public.v4_premium_stablecoin_invoices i WHERE i.id=o.id) THEN
   IF NOT public.v4_premium_has_verified_receipt(o.id) THEN RAISE EXCEPTION 'PAYMENT_REVIEW_REQUIRED';END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM public.premium_payments p WHERE p.order_id=o.id AND p.chain_status='confirmed' AND p.admin_confirmed)
   THEN RAISE EXCEPTION 'PAYMENT_REVIEW_REQUIRED';END IF;
  RETURN jsonb_build_object('kind','premium','recipient',o.recipient_username,'plan',o.plan_name,'status',o.status);
 ELSIF t.module='ads' AND t.source_ref ~ '^auto:campaign:[0-9a-f-]{36}$' THEN
  SELECT * INTO c FROM public.ads_campaigns WHERE id=split_part(t.source_ref,':',3)::uuid;
  IF NOT FOUND OR c.status<>'pending' OR concat_ws('/',c.status,c.moderation_version,c.moderation_local) IS DISTINCT FROM t.source_state
   THEN RAISE EXCEPTION 'CAMPAIGN_CHANGED';END IF;
  RETURN jsonb_build_object('kind','ads','title',c.title,'description',c.description,'target_url',c.target_url,'version',c.moderation_version,'status',c.status);
 END IF;
 RAISE EXCEPTION 'BUSINESS_ADAPTER_UNAVAILABLE';
END $fn$;

CREATE TABLE v4_ops_private.bot_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),internal_enabled boolean NOT NULL DEFAULT false,staff_ads_reject boolean NOT NULL DEFAULT false,revision bigint NOT NULL DEFAULT 0);
INSERT INTO v4_ops_private.bot_policy(singleton) VALUES(true);
CREATE TABLE v4_ops_private.bot_bindings(wallet text PRIMARY KEY REFERENCES v4_ops_private.members(wallet),actor uuid NOT NULL,member_revision bigint NOT NULL,telegram_id text NOT NULL UNIQUE CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),binding_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE v4_ops_private.bot_health(kind text PRIMARY KEY CHECK(kind IN ('internal','customer')),healthy boolean NOT NULL,checked_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE v4_ops_private.bot_notices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),task_id uuid NOT NULL REFERENCES v4_ops_private.tasks(id),task_revision bigint NOT NULL,binding_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('urgent','assignment')),status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','uncertain','sent','failed','suppressed')),lease uuid,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),attempted_at timestamptz,finished_at timestamptz,message_id text,UNIQUE(task_id,task_revision,binding_id,kind));
ALTER TABLE v4_ops_private.bot_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.bot_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.bot_health ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.bot_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.bot_policy,v4_ops_private.bot_bindings,v4_ops_private.bot_health,v4_ops_private.bot_notices FROM PUBLIC,anon,authenticated,service_role;

-- Reject a pending campaign through the existing moderation procedure (and
-- its existing triggers). Approval still requires the original media gates.
CREATE FUNCTION public.v4_ops_reject_campaign(p_id uuid,p_revision bigint,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE t v4_ops_private.tasks;m v4_ops_private.members;c public.ads_campaigns;
BEGIN
 t:=v4_ops_private.owned_task(p_id,p_revision,true);m:=v4_ops_private.member_for_session();
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND staff_ads_reject)
 OR t.module<>'ads' OR t.source_ref !~ '^auto:campaign:[0-9a-f-]{36}$'
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'CAMPAIGN_REVIEW_DENIED' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.ads_campaigns WHERE id=split_part(t.source_ref,':',3)::uuid FOR UPDATE;
 IF NOT FOUND OR c.status<>'pending' OR concat_ws('/',c.status,c.moderation_version,c.moderation_local) IS DISTINCT FROM t.source_state THEN RAISE EXCEPTION 'CAMPAIGN_CHANGED';END IF;
 PERFORM public.ads_review_campaign(auth.uid(),c.id,'rejected');
 UPDATE v4_ops_private.tasks SET state='reviewed',source_active=false,revision=revision+1,updated_at=clock_timestamp() WHERE id=t.id;
 PERFORM v4_ops_private.log(m.wallet,'campaign_rejected',c.id::text,jsonb_build_object('task',t.id,'version',c.moderation_version,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_config(p_revision bigint,p_enabled boolean,p_staff_reject boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR p_enabled IS NULL OR p_staff_reject IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 UPDATE v4_ops_private.bot_policy SET internal_enabled=p_enabled,staff_ads_reject=p_staff_reject,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'ops_policy','1',jsonb_build_object('internal_enabled',p_enabled,'staff_ads_reject',p_staff_reject,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
-- Explicit opt-in after existing official Telegram login, never a supplied
-- username or chat ID. Worker additionally requires a private chat.
CREATE FUNCTION public.v4_ops_bot_bind() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;sid uuid;tid text;
BEGIN
 m:=v4_ops_private.member_for_session();sid:=v4_ops_private.auth_session();
 SELECT telegram_id INTO tid FROM public.v4_telegram_identities WHERE actor=auth.uid() AND session_id=sid
 AND verified_at BETWEEN clock_timestamp()-interval '12 hours' AND clock_timestamp() AND expires_at>clock_timestamp();
 IF tid IS NULL THEN RAISE EXCEPTION 'VERIFIED_TELEGRAM_LOGIN_REQUIRED';END IF;
 INSERT INTO v4_ops_private.bot_bindings(wallet,actor,member_revision,telegram_id) VALUES(m.wallet,auth.uid(),m.revision,tid)
 ON CONFLICT(wallet) DO UPDATE SET actor=excluded.actor,member_revision=excluded.member_revision,telegram_id=excluded.telegram_id,binding_id=gen_random_uuid(),created_at=clock_timestamp()
 WHERE (v4_ops_private.bot_bindings.actor,v4_ops_private.bot_bindings.member_revision,v4_ops_private.bot_bindings.telegram_id) IS DISTINCT FROM (excluded.actor,excluded.member_revision,excluded.telegram_id);
 PERFORM v4_ops_private.log(m.wallet,'bot_bind','internal');RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_unbind() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 DELETE FROM v4_ops_private.bot_bindings WHERE wallet=m.wallet;
 PERFORM v4_ops_private.log(m.wallet,'bot_unbind','internal');RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 RETURN jsonb_build_object('bound',EXISTS(SELECT 1 FROM v4_ops_private.bot_bindings b WHERE b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision),
 'policy',(SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.bot_policy p WHERE singleton),
 'health',CASE WHEN m.is_root OR 'bots:read'=ANY(m.scopes) THEN coalesce((SELECT jsonb_agg(to_jsonb(h)) FROM v4_ops_private.bot_health h),'[]'::jsonb) ELSE '[]'::jsonb END);
END $fn$;
CREATE FUNCTION public.v4_ops_bot_health(p_kind text,p_healthy boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 INSERT INTO v4_ops_private.bot_health(kind,healthy) VALUES(p_kind,p_healthy)
 ON CONFLICT(kind) DO UPDATE SET healthy=excluded.healthy,checked_at=clock_timestamp();RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_claim() RETURNS jsonb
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
 JOIN v4_ops_private.tasks t ON t.id=q.task_id WHERE b.binding_id=q.binding_id AND m.active AND m.actor=b.actor AND m.revision=b.member_revision
 AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND t.revision=q.task_revision AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes)))));
 INSERT INTO v4_ops_private.bot_notices(task_id,task_revision,binding_id,kind)
 SELECT t.id,t.revision,b.binding_id,CASE WHEN m.is_root AND t.priority=0 THEN 'urgent' ELSE 'assignment' END
 FROM v4_ops_private.tasks t JOIN v4_ops_private.members m ON m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision
 WHERE t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false AND
 ((m.is_root AND t.priority=0) OR (t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))))
 ON CONFLICT(task_id,task_revision,binding_id,kind) DO NOTHING;
 IF EXISTS(SELECT 1 FROM v4_ops_private.bot_notices WHERE attempted_at>clock_timestamp()-interval '60 seconds') THEN RETURN NULL;END IF;
 SELECT * INTO n FROM v4_ops_private.bot_notices WHERE status='pending' ORDER BY (kind='urgent') DESC,created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT telegram_id INTO STRICT tid FROM v4_ops_private.bot_bindings WHERE binding_id=n.binding_id;
 -- Before the network call mark uncertain. Never automatically retry an ambiguous send.
 UPDATE v4_ops_private.bot_notices SET status='uncertain',lease=gen_random_uuid(),attempted_at=clock_timestamp() WHERE id=n.id RETURNING * INTO n;
 RETURN jsonb_build_object('id',n.id,'lease',n.lease,'kind',n.kind,'chat_id',tid);
END $fn$;
CREATE FUNCTION public.v4_ops_bot_finish(p_id uuid,p_lease uuid,p_result text,p_message text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_result NOT IN ('sent','failed','uncertain') OR (p_result='sent' AND (p_message IS NULL OR p_message !~ '^[1-9][0-9]{0,19}$')) THEN RAISE EXCEPTION 'INVALID_NOTICE_RESULT';END IF;
 UPDATE v4_ops_private.bot_notices SET status=p_result,message_id=CASE WHEN p_result='sent' THEN p_message END,finished_at=clock_timestamp(),lease=NULL WHERE id=p_id AND lease=p_lease AND status='uncertain';RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_business_detail(uuid,bigint),public.v4_ops_reject_campaign(uuid,bigint,text),public.v4_ops_bot_config(bigint,boolean,boolean,text),public.v4_ops_bot_bind(),public.v4_ops_bot_unbind(),public.v4_ops_bot_status(),public.v4_ops_bot_health(text,boolean),public.v4_ops_bot_claim(),public.v4_ops_bot_finish(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_business_detail(uuid,bigint),public.v4_ops_reject_campaign(uuid,bigint,text),public.v4_ops_bot_config(bigint,boolean,boolean,text),public.v4_ops_bot_bind(),public.v4_ops_bot_unbind(),public.v4_ops_bot_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_bot_health(text,boolean),public.v4_ops_bot_claim(),public.v4_ops_bot_finish(uuid,uuid,text,text) TO service_role;
COMMIT;
