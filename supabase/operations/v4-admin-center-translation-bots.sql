BEGIN;
-- Dynamic translation is private, exact-source-bound and not a commercial release.
CREATE TABLE v4_ops_private.translation_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),enabled boolean NOT NULL DEFAULT false,revision bigint NOT NULL DEFAULT 0);
INSERT INTO v4_ops_private.translation_policy(singleton) VALUES(true);
CREATE TABLE v4_ops_private.translation_jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),campaign_id uuid NOT NULL,source_version integer NOT NULL,
 source_title text NOT NULL,source_description text NOT NULL,lang text NOT NULL CHECK(lang IN ('en','zh','zh-TW','ru','ar','ja','fr','es')),
 glossary_version integer NOT NULL DEFAULT 1 CHECK(glossary_version=1),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','manual','uncertain','failed','review','approved','stale')),
 revision bigint NOT NULL DEFAULT 1,lease uuid,translated_title text,translated_description text,
 provider text,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(campaign_id,source_version,source_title,source_description,lang,glossary_version)
);
CREATE TABLE v4_ops_private.translation_usage(
 job_id uuid PRIMARY KEY REFERENCES v4_ops_private.translation_jobs(id),
 charged_units integer NOT NULL CHECK(charged_units BETWEEN 1 AND 1000),
 reserved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.translation_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.translation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.translation_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.translation_policy,v4_ops_private.translation_jobs,v4_ops_private.translation_usage FROM PUBLIC,anon,authenticated,service_role;
-- Machine path is deliberately conservative. Protected content is sent to
-- human review instead of risking alteration or disclosure to a provider.
CREATE FUNCTION v4_ops_private.machine_safe(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $fn$
 SELECT p IS NOT NULL AND length(p)<=260 AND p !~ '[[:cntrl:]<>@0-9{}+%$€£¥]' AND p !~* '(https?://|www\.|[.][a-z]{2,}|Telegram|Premium|TON|GRAM|USDT|USDC|Freegment|NFT|Plush Pepe|Durov|Precious Peach|mnemonic|password|private key|seed phrase|token)'
 AND p !~ U&'[\202A-\202E\2066-\2069]'
$fn$;
CREATE FUNCTION v4_ops_private.current_translation(p v4_ops_private.translation_jobs) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.ads_campaigns c WHERE c.id=p.campaign_id AND c.moderation_version=p.source_version
 AND c.title=p.source_title AND c.description=p.source_description AND c.status IN ('pending','approved'))
$fn$;
CREATE FUNCTION public.v4_ops_translation_policy(p_revision bigint,p_enabled boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR p_enabled IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 UPDATE v4_ops_private.translation_policy SET enabled=p_enabled,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'translation_policy','1',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_translation_enqueue(p_campaign uuid,p_lang text,p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c public.ads_campaigns;j uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR p_lang IS NULL OR p_lang NOT IN ('en','zh','zh-TW','ru','ar','ja','fr','es') OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.ads_campaigns WHERE id=p_campaign AND status IN ('pending','approved') FOR SHARE;
 IF NOT FOUND OR c.moderation_version IS NULL OR c.title IS NULL OR c.description IS NULL OR length(c.title)>80 OR length(c.description)>180 THEN RAISE EXCEPTION 'CAMPAIGN_UNAVAILABLE';END IF;
 INSERT INTO v4_ops_private.translation_jobs(campaign_id,source_version,source_title,source_description,lang,state)
 VALUES(c.id,c.moderation_version,c.title,c.description,p_lang,CASE WHEN v4_ops_private.machine_safe(c.title) AND v4_ops_private.machine_safe(c.description) THEN 'queued' ELSE 'manual' END)
 ON CONFLICT(campaign_id,source_version,source_title,source_description,lang,glossary_version) DO NOTHING RETURNING id INTO j;
 IF j IS NULL THEN SELECT id INTO STRICT j FROM v4_ops_private.translation_jobs WHERE campaign_id=c.id AND source_version=c.moderation_version AND source_title=c.title AND source_description=c.description AND lang=p_lang AND glossary_version=1;END IF;
 PERFORM v4_ops_private.log(m.wallet,'translation_enqueue',j::text,jsonb_build_object('campaign',c.id,'lang',p_lang,'reason',btrim(p_reason)));RETURN j;
END $fn$;
CREATE FUNCTION public.v4_ops_translation_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('language:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'LANGUAGE_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('policy',(SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.translation_policy p WHERE singleton),
 'reserved_32d',(SELECT coalesce(sum(charged_units),0) FROM v4_ops_private.translation_usage WHERE reserved_at>clock_timestamp()-interval '32 days'),
 'limit',1800000,'jobs',coalesce((SELECT jsonb_agg(to_jsonb(j)-'lease' || jsonb_build_object('current',v4_ops_private.current_translation(j)) ORDER BY j.updated_at DESC) FROM v4_ops_private.translation_jobs j WHERE j.id IN (SELECT x.id FROM v4_ops_private.translation_jobs x ORDER BY x.updated_at DESC,x.id LIMIT 50)),'[]'::jsonb));
END $fn$;
-- Atomic quota reservation is intentionally not refunded after uncertain errors.
-- Dedicated F0 resource required; 32-day rolling window covers subscription months.
CREATE FUNCTION public.v4_translation_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE j v4_ops_private.translation_jobs;units integer;used bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.translation_policy WHERE singleton AND enabled) THEN RETURN NULL;END IF;
 UPDATE v4_ops_private.translation_jobs t SET state='stale',revision=revision+1,updated_at=clock_timestamp() WHERE state IN ('queued','manual','review','approved') AND NOT v4_ops_private.current_translation(t);
 IF EXISTS(SELECT 1 FROM v4_ops_private.translation_usage WHERE reserved_at>clock_timestamp()-interval '10 seconds') THEN RETURN NULL;END IF;
 SELECT * INTO j FROM v4_ops_private.translation_jobs WHERE state='queued' ORDER BY created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF NOT v4_ops_private.machine_safe(j.source_title) OR NOT v4_ops_private.machine_safe(j.source_description) THEN UPDATE v4_ops_private.translation_jobs SET state='manual',revision=revision+1 WHERE id=j.id;RETURN NULL;END IF;
 -- UTF-8 bytes are a conservative upper bound on Unicode character units.
 units:=octet_length(j.source_title)+octet_length(j.source_description);
 SELECT coalesce(sum(charged_units),0) INTO used FROM v4_ops_private.translation_usage WHERE reserved_at>clock_timestamp()-interval '32 days';
 IF units NOT BETWEEN 1 AND 1000 THEN UPDATE v4_ops_private.translation_jobs SET state='manual',revision=revision+1,updated_at=clock_timestamp() WHERE id=j.id;RETURN NULL;END IF;
 IF used+units>1800000 THEN RETURN NULL;END IF;
 INSERT INTO v4_ops_private.translation_usage(job_id,charged_units) VALUES(j.id,units);
 UPDATE v4_ops_private.translation_jobs SET state='uncertain',lease=gen_random_uuid(),provider='azure_f0',revision=revision+1,updated_at=clock_timestamp() WHERE id=j.id RETURNING * INTO j;
 RETURN jsonb_build_object('id',j.id,'lease',j.lease,'lang',j.lang,'title',j.source_title,'description',j.source_description);
END $fn$;
CREATE FUNCTION public.v4_translation_finish(p_id uuid,p_lease uuid,p_title text,p_description text,p_failed boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE j v4_ops_private.translation_jobs;next_state text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO j FROM v4_ops_private.translation_jobs WHERE id=p_id AND lease=p_lease AND state='uncertain' FOR UPDATE;
 IF NOT FOUND THEN RETURN false;END IF;
 next_state:=CASE WHEN NOT v4_ops_private.current_translation(j) THEN 'stale' WHEN p_failed IS DISTINCT FROM false THEN 'failed'
 WHEN p_title IS NULL OR length(p_title) NOT BETWEEN 1 AND 200 OR p_description IS NULL OR length(p_description)>500
 OR NOT v4_ops_private.machine_safe(p_title) OR NOT v4_ops_private.machine_safe(p_description) THEN 'manual' ELSE 'review' END;
 UPDATE v4_ops_private.translation_jobs SET state=next_state,lease=NULL,revision=revision+1,updated_at=clock_timestamp(),
 translated_title=CASE WHEN next_state='review' THEN p_title END,translated_description=CASE WHEN next_state='review' THEN p_description END WHERE id=j.id;
 RETURN true;
END $fn$;
-- Exact protected token multiset, plain text only. Review is not Ads approval.
CREATE FUNCTION v4_ops_private.translation_tokens(p text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path='' AS $fn$
 SELECT coalesce(array_agg(x[1] ORDER BY x[1]),ARRAY[]::text[]) FROM regexp_matches(p,'(https?://[^[:space:]]+|@[A-Za-z0-9_]+|[0-9]+([.,][0-9]+)*|Telegram|Premium|TON Proof|TON|GRAM|USDT|USDC|Freegment|NFT|Plush Pepe|Durov''s Cap|Precious Peach|[%$€£¥+])','g') x
$fn$;
CREATE FUNCTION public.v4_ops_translation_review(p_id uuid,p_revision bigint,p_title text,p_description text,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;j v4_ops_private.translation_jobs;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO j FROM v4_ops_private.translation_jobs WHERE id=p_id AND revision=p_revision FOR UPDATE;
 IF NOT FOUND OR j.state NOT IN ('manual','review','failed','approved') OR NOT v4_ops_private.current_translation(j) THEN RAISE EXCEPTION 'TRANSLATION_CHANGED';END IF;
 IF p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 1 AND 200 OR p_description IS NULL OR length(p_description)>500
 OR concat(p_title,p_description) ~ '[[:cntrl:]<>]' OR concat(p_title,p_description) ~ U&'[\202A-\202E\2066-\2069]'
 OR v4_ops_private.translation_tokens(j.source_title) IS DISTINCT FROM v4_ops_private.translation_tokens(p_title)
 OR v4_ops_private.translation_tokens(j.source_description) IS DISTINCT FROM v4_ops_private.translation_tokens(p_description)
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_TRANSLATION';END IF;
 UPDATE v4_ops_private.translation_jobs SET translated_title=p_title,translated_description=p_description,state='approved',revision=revision+1,updated_at=clock_timestamp(),lease=NULL WHERE id=j.id;
 PERFORM v4_ops_private.log(m.wallet,'translation_review',j.id::text,jsonb_build_object('lang',j.lang,'before_title',j.translated_title,'before_description',j.translated_description,'reason',btrim(p_reason)));RETURN true;
END $fn$;
-- Private, service-only read for later Ads integration. No public exposure.
CREATE FUNCTION public.v4_reviewed_campaign_translation(p_campaign uuid,p_lang text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT jsonb_build_object('title',j.translated_title,'description',j.translated_description,'source_version',j.source_version,'translation_id',j.id)
 FROM v4_ops_private.translation_jobs j WHERE j.campaign_id=p_campaign AND j.lang=p_lang AND j.state='approved' AND v4_ops_private.current_translation(j)
 ORDER BY j.updated_at DESC LIMIT 1
$fn$;

-- Independent Bot text drafts/releases, fixed destinations and no arbitrary callbacks.
CREATE FUNCTION v4_ops_private.valid_bot_template(p_kind text,p jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $fn$
DECLARE k text;v text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN false;END IF;
 IF p_kind='internal' THEN
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>4 OR NOT(p ?& ARRAY['urgent_en','urgent_zh','assignment_en','assignment_zh']) THEN RETURN false;END IF;
 ELSIF p_kind='customer' THEN
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>2 OR NOT(p ?& ARRAY['welcome_en','welcome_zh']) THEN RETURN false;END IF;
 ELSE RETURN false;END IF;
 FOR k,v IN SELECT key,value FROM jsonb_each_text(p) LOOP
 IF jsonb_typeof(p->k) IS DISTINCT FROM 'string' OR v IS NULL OR length(btrim(v)) NOT BETWEEN 10 AND 160 OR position('Freegment' IN v)=0
 OR v ~ '[[:cntrl:]<>@0-9{}]' OR v ~* '(https?://|www\.|[.][a-z]{2,})' OR v ~ U&'[\202A-\202E\2066-\2069]' THEN RETURN false;END IF;
 END LOOP;RETURN true;
END $fn$;
CREATE TABLE v4_ops_private.bot_template_releases(version bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,kind text NOT NULL,config jsonb NOT NULL CHECK(v4_ops_private.valid_bot_template(kind,config)),actor uuid,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(kind,version));
CREATE TABLE v4_ops_private.bot_template_state(kind text PRIMARY KEY,version bigint NOT NULL,revision bigint NOT NULL DEFAULT 0,draft jsonb NOT NULL CHECK(v4_ops_private.valid_bot_template(kind,draft)),FOREIGN KEY(kind,version) REFERENCES v4_ops_private.bot_template_releases(kind,version));
ALTER TABLE v4_ops_private.bot_template_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.bot_template_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.bot_template_releases,v4_ops_private.bot_template_state FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO v4_ops_private.bot_template_releases(kind,config,reason) VALUES('internal','{"urgent_en":"Urgent Freegment operations task","urgent_zh":"Freegment 紧急待办","assignment_en":"Freegment assigned task","assignment_zh":"Freegment 已分配待办"}','Baseline'),('customer','{"welcome_en":"Welcome to Freegment","welcome_zh":"欢迎使用 Freegment"}','Baseline');
INSERT INTO v4_ops_private.bot_template_state(kind,version,draft) SELECT kind,version,config FROM v4_ops_private.bot_template_releases;
CREATE FUNCTION public.v4_ops_bot_template_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('bots:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'BOT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN (SELECT jsonb_agg(jsonb_build_object('kind',s.kind,'revision',s.revision,'version',s.version,'draft',s.draft,'published',r.config,'versions',(SELECT jsonb_agg(to_jsonb(h) ORDER BY h.version DESC) FROM (SELECT version,reason FROM v4_ops_private.bot_template_releases WHERE kind=s.kind ORDER BY version DESC LIMIT 30) h))) FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.kind=s.kind AND r.version=s.version);
END $fn$;
CREATE FUNCTION public.v4_ops_bot_template_save(p_kind text,p_revision bigint,p_config jsonb,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('bots:read'=ANY(m.scopes) AND 'bots:review'=ANY(m.scopes)) THEN RAISE EXCEPTION 'BOT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF NOT v4_ops_private.valid_bot_template(p_kind,p_config) OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_BOT_TEMPLATE';END IF;
 UPDATE v4_ops_private.bot_template_state SET draft=p_config,revision=revision+1 WHERE kind=p_kind AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'BOT_TEMPLATE_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'bot_template_draft',p_kind,jsonb_build_object('reason',btrim(p_reason),'config',p_config));RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_bot_template_publish(p_kind text,p_revision bigint,p_reason text,p_restore bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c jsonb;v bigint;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT draft INTO c FROM v4_ops_private.bot_template_state WHERE kind=p_kind AND revision=p_revision FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'BOT_TEMPLATE_CHANGED';END IF;
 IF p_restore IS NOT NULL THEN SELECT config INTO STRICT c FROM v4_ops_private.bot_template_releases WHERE kind=p_kind AND version=p_restore;END IF;
 INSERT INTO v4_ops_private.bot_template_releases(kind,config,actor,reason) VALUES(p_kind,c,auth.uid(),btrim(p_reason)) RETURNING version INTO v;
 UPDATE v4_ops_private.bot_template_state SET draft=c,version=v,revision=revision+1 WHERE kind=p_kind;
 PERFORM v4_ops_private.log(m.wallet,'bot_template_publish',p_kind,jsonb_build_object('version',v,'restored_from',p_restore,'reason',btrim(p_reason)));RETURN v;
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
 RETURN jsonb_build_object('id',n.id,'lease',n.lease,'kind',n.kind,'chat_id',tid,'template',(SELECT r.config FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.version=s.version WHERE s.kind='internal'));
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.machine_safe(text),v4_ops_private.current_translation(v4_ops_private.translation_jobs),v4_ops_private.translation_tokens(text),v4_ops_private.valid_bot_template(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v4_ops_translation_policy(bigint,boolean,text),public.v4_ops_translation_enqueue(uuid,text,text),public.v4_ops_translation_snapshot(),public.v4_translation_claim(),public.v4_translation_finish(uuid,uuid,text,text,boolean),public.v4_ops_translation_review(uuid,bigint,text,text,text),public.v4_reviewed_campaign_translation(uuid,text),public.v4_ops_bot_template_snapshot(),public.v4_ops_bot_template_save(text,bigint,jsonb,text),public.v4_ops_bot_template_publish(text,bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_translation_policy(bigint,boolean,text),public.v4_ops_translation_enqueue(uuid,text,text),public.v4_ops_translation_snapshot(),public.v4_ops_translation_review(uuid,bigint,text,text,text),public.v4_ops_bot_template_snapshot(),public.v4_ops_bot_template_save(text,bigint,jsonb,text),public.v4_ops_bot_template_publish(text,bigint,text,bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_translation_claim(),public.v4_translation_finish(uuid,uuid,text,text,boolean),public.v4_reviewed_campaign_translation(uuid,text) TO service_role;
COMMIT;
