BEGIN;
-- Controlled customer Bot delivery; no private customer data or financial action.
CREATE TABLE v4_ops_private.customer_bot_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),channel_id text CHECK(channel_id ~ '^-[1-9][0-9]{5,19}$'),official_enabled boolean NOT NULL DEFAULT false,revision bigint NOT NULL DEFAULT 0,CHECK(NOT official_enabled OR channel_id IS NOT NULL));
INSERT INTO v4_ops_private.customer_bot_policy(singleton) VALUES(true);
CREATE TABLE v4_ops_private.customer_bot_outbox(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL UNIQUE,kind text NOT NULL CHECK(kind IN ('menu_preview','official_announcement')),actor uuid NOT NULL,wallet text NOT NULL,member_revision bigint NOT NULL,binding_id uuid NOT NULL,policy_revision bigint NOT NULL,chat_id text NOT NULL,body_en text NOT NULL,body_zh text NOT NULL,state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','uncertain','sent','failed','suppressed')),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),attempted_at timestamptz,finished_at timestamptz,lease uuid,message_id text);
CREATE INDEX v4_ops_customer_outbox_ready ON v4_ops_private.customer_bot_outbox(created_at) WHERE state='pending';
ALTER TABLE v4_ops_private.customer_bot_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.customer_bot_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_bot_policy,v4_ops_private.customer_bot_outbox FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_customer_bot_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('policy',(SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.customer_bot_policy p WHERE singleton),
 'recent',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC) FROM (SELECT id,kind,state,created_at,finished_at,message_id FROM v4_ops_private.customer_bot_outbox ORDER BY created_at DESC LIMIT 20)q),'[]'::jsonb));
END $fn$;
CREATE FUNCTION public.v4_ops_customer_bot_config(p_revision bigint,p_channel text,p_enabled boolean,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR p_enabled IS NULL OR (p_channel IS NOT NULL AND p_channel !~ '^-[1-9][0-9]{5,19}$') OR (p_enabled AND p_channel IS NULL) OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 UPDATE v4_ops_private.customer_bot_policy SET channel_id=p_channel,official_enabled=p_enabled,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'customer_bot_policy','1',jsonb_build_object('enabled',p_enabled,'channel_id',p_channel,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_customer_bot_enqueue(p_request uuid,p_kind text,p_en text,p_zh text,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;b v4_ops_private.bot_bindings;p v4_ops_private.customer_bot_policy;q v4_ops_private.customer_bot_outbox;c jsonb;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR p_request IS NULL OR p_kind NOT IN ('menu_preview','official_announcement') OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT x.* INTO b FROM v4_ops_private.bot_bindings x JOIN v4_ops_private.bot_expected_ids e USING(wallet) WHERE x.wallet=m.wallet AND x.actor=m.actor AND x.member_revision=m.revision AND x.telegram_id=e.telegram_id AND e.member_revision=m.revision AND EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision) LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_TELEGRAM_OIDC_REQUIRED';END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.customer_bot_policy WHERE singleton;
 SELECT * INTO q FROM v4_ops_private.customer_bot_outbox WHERE request_id=p_request;
 IF FOUND THEN
  IF q.actor=m.actor AND q.kind=p_kind AND q.wallet=m.wallet THEN RETURN q.id;END IF;
  RAISE EXCEPTION 'REQUEST_CONFLICT';
 END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE state='pending' AND created_at>clock_timestamp()-interval '10 minutes') OR EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE created_at>clock_timestamp()-interval '60 seconds') THEN RAISE EXCEPTION 'CUSTOMER_BOT_BUSY';END IF;
 IF p_kind='menu_preview' THEN
  SELECT r.config INTO STRICT c FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.kind=s.kind AND r.version=s.version WHERE s.kind='customer';
  p_en:=c->>'welcome_en';p_zh:=c->>'welcome_zh';
 ELSE
  IF NOT p.official_enabled OR p.channel_id IS NULL THEN RAISE EXCEPTION 'OFFICIAL_CHANNEL_DISABLED';END IF;
  IF p_en IS NULL OR p_zh IS NULL OR length(btrim(p_en)) NOT BETWEEN 5 AND 600 OR length(btrim(p_zh)) NOT BETWEEN 5 AND 600 OR p_en ~ '[[:cntrl:]<>]' OR p_zh ~ '[[:cntrl:]<>]' THEN RAISE EXCEPTION 'INVALID_ANNOUNCEMENT';END IF;
 END IF;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh)
 VALUES(p_request,p_kind,m.actor,m.wallet,m.revision,b.binding_id,p.revision,CASE WHEN p_kind='menu_preview' THEN b.telegram_id ELSE p.channel_id END,btrim(p_en),btrim(p_zh)) RETURNING * INTO q;
 PERFORM v4_ops_private.log(m.wallet,'customer_bot_enqueue',q.id::text,jsonb_build_object('kind',p_kind,'reason',btrim(p_reason)));
 RETURN q.id;
END $fn$;
CREATE FUNCTION v4_ops_private.customer_bot_eligible(q v4_ops_private.customer_bot_outbox) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM v4_ops_private.members m JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision JOIN v4_ops_private.bot_expected_ids e ON e.wallet=m.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=m.revision CROSS JOIN v4_ops_private.customer_bot_policy p
 WHERE EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision) AND m.wallet=q.wallet AND m.actor=q.actor AND m.is_root AND m.active AND m.revision=q.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND b.binding_id=q.binding_id AND p.singleton AND p.revision=q.policy_revision AND ((q.kind='menu_preview' AND q.chat_id=b.telegram_id) OR (q.kind='official_announcement' AND p.official_enabled AND q.chat_id=p.channel_id)))
$fn$;
CREATE FUNCTION public.v4_ops_customer_bot_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE q v4_ops_private.customer_bot_outbox;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='customer' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes') THEN RETURN NULL;END IF;
 UPDATE v4_ops_private.customer_bot_outbox x SET state='suppressed',finished_at=clock_timestamp() WHERE state='pending' AND (created_at<=clock_timestamp()-interval '10 minutes' OR NOT v4_ops_private.customer_bot_eligible(x));
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE attempted_at>clock_timestamp()-interval '60 seconds') THEN RETURN NULL;END IF;
 SELECT * INTO q FROM v4_ops_private.customer_bot_outbox WHERE state='pending' ORDER BY created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL;END IF;
 UPDATE v4_ops_private.customer_bot_outbox SET state='uncertain',lease=gen_random_uuid(),attempted_at=clock_timestamp() WHERE id=q.id RETURNING * INTO q;
 RETURN jsonb_build_object('id',q.id,'lease',q.lease,'kind',q.kind,'chat_id',q.chat_id,'body_en',q.body_en,'body_zh',q.body_zh);
END $fn$;
CREATE FUNCTION public.v4_ops_customer_bot_authorize(p_id uuid,p_lease uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 RETURN EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox q WHERE id=p_id AND lease=p_lease AND state='uncertain' AND attempted_at>clock_timestamp()-interval '1 minute' AND v4_ops_private.customer_bot_eligible(q));
END $fn$;
CREATE FUNCTION public.v4_ops_customer_bot_finish(p_id uuid,p_lease uuid,p_result text,p_message text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_result NOT IN ('sent','failed','uncertain') OR (p_result='sent' AND coalesce(p_message,'') !~ '^[1-9][0-9]{0,19}$') THEN RAISE EXCEPTION 'INVALID_NOTICE_RESULT';END IF;
 UPDATE v4_ops_private.customer_bot_outbox SET state=p_result,message_id=CASE WHEN p_result='sent' THEN p_message END,finished_at=clock_timestamp(),lease=NULL WHERE id=p_id AND lease=p_lease AND state='uncertain';
 RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_bot_snapshot(),public.v4_ops_customer_bot_config(bigint,text,boolean,text),public.v4_ops_customer_bot_enqueue(uuid,text,text,text,text),v4_ops_private.customer_bot_eligible(v4_ops_private.customer_bot_outbox),public.v4_ops_customer_bot_claim(),public.v4_ops_customer_bot_authorize(uuid,uuid),public.v4_ops_customer_bot_finish(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_bot_snapshot(),public.v4_ops_customer_bot_config(bigint,text,boolean,text),public.v4_ops_customer_bot_enqueue(uuid,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_bot_claim(),public.v4_ops_customer_bot_authorize(uuid,uuid),public.v4_ops_customer_bot_finish(uuid,uuid,text,text) TO service_role;
COMMIT;
