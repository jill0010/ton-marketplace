BEGIN;
-- Apply after the existing task-notices and customer-dispatch upgrades.
CREATE TABLE IF NOT EXISTS v4_ops_private.support_tickets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), telegram_id text NOT NULL CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 category text NOT NULL CHECK(category IN ('trade','premium','ads','account','other')), task_id uuid UNIQUE NOT NULL REFERENCES v4_ops_private.tasks(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), response text, responded_at timestamptz
);
CREATE INDEX IF NOT EXISTS support_tickets_customer ON v4_ops_private.support_tickets(telegram_id,created_at DESC);
ALTER TABLE v4_ops_private.support_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.support_tickets FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.v4_ops_support_bot(p_id text,p_category text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE t v4_ops_private.support_tickets; task v4_ops_private.tasks; k uuid; tid uuid;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR (p_category IS NOT NULL AND p_category NOT IN ('trade','premium','ads','account','other')) THEN RETURN NULL;END IF;
 PERFORM pg_advisory_xact_lock(481031);
 IF p_category IS NOT NULL THEN
  SELECT x.* INTO t FROM v4_ops_private.support_tickets x JOIN v4_ops_private.tasks y ON y.id=x.task_id WHERE x.telegram_id=p_id AND y.state<>'reviewed' ORDER BY x.created_at DESC LIMIT 1;
  IF NOT FOUND THEN
   IF (SELECT count(*) FROM v4_ops_private.support_tickets WHERE telegram_id=p_id AND created_at>clock_timestamp()-interval '24 hours')>=3
    OR (SELECT count(*) FROM v4_ops_private.support_tickets WHERE created_at>clock_timestamp()-interval '1 hour')>=30 THEN RETURN jsonb_build_object('state','rate_limited');END IF;
   k:=gen_random_uuid();
   INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority) VALUES('support','bot-support:'||k::text,'Customer support · '||p_category,1) RETURNING id INTO tid;
   INSERT INTO v4_ops_private.support_tickets(id,telegram_id,category,task_id) VALUES(k,p_id,p_category,tid) RETURNING * INTO t;
  END IF;
 ELSE
  SELECT * INTO t FROM v4_ops_private.support_tickets WHERE telegram_id=p_id ORDER BY created_at DESC,id DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL;END IF;
 END IF;
 SELECT * INTO STRICT task FROM v4_ops_private.tasks WHERE id=t.task_id;
 RETURN jsonb_build_object('id',t.id,'category',t.category,'state',task.state,'response',t.response);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_support_detail(p_task uuid,p_revision bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; t v4_ops_private.tasks; x v4_ops_private.support_tickets;
BEGIN
 m:=v4_ops_private.member_for_session();
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_task;
 IF NOT FOUND OR t.module<>'support' OR t.state<>'claimed' OR t.assignee IS DISTINCT FROM m.wallet OR t.revision IS DISTINCT FROM p_revision OR (NOT m.is_root AND NOT ('support:read'=ANY(m.scopes))) THEN RAISE EXCEPTION 'SUPPORT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT x FROM v4_ops_private.support_tickets WHERE task_id=t.id;
 RETURN jsonb_build_object('id',x.id,'category',x.category,'created_at',x.created_at);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_support_resolve(p_task uuid,p_revision bigint,p_response text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; t v4_ops_private.tasks;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF p_response IS NULL OR length(btrim(p_response)) NOT BETWEEN 5 AND 300 OR p_response ~ '[[:cntrl:]<>]' OR p_response ~* '(https?://|www\.|t\.me/)' THEN RAISE EXCEPTION 'INVALID_SUPPORT_RESPONSE';END IF;
 SELECT * INTO t FROM v4_ops_private.tasks WHERE id=p_task FOR UPDATE;
 IF NOT FOUND OR t.module<>'support' OR t.state<>'claimed' OR t.assignee IS DISTINCT FROM m.wallet OR t.revision IS DISTINCT FROM p_revision OR (NOT m.is_root AND NOT ('support:read'=ANY(m.scopes) AND 'support:review'=ANY(m.scopes))) THEN RAISE EXCEPTION 'SUPPORT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 UPDATE v4_ops_private.support_tickets SET response=btrim(p_response),responded_at=clock_timestamp() WHERE task_id=t.id AND response IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUPPORT_TICKET_CHANGED';END IF;
 PERFORM public.v4_ops_task_action(p_task,p_revision,'review','Customer support response recorded',NULL);
 RETURN true;
END $fn$;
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
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))) OR (q.kind='ordinary' AND m.is_root AND t.priority<>0 AND t.state='open' AND ((t.source_active IS TRUE AND t.source_ref LIKE 'auto:%') OR (t.module='support' AND t.source_active IS NULL AND t.source_ref LIKE 'bot-support:%')))));
 INSERT INTO v4_ops_private.bot_notices(task_id,task_revision,binding_id,kind)
 SELECT t.id,t.revision,b.binding_id,CASE WHEN m.is_root AND t.priority=0 THEN 'urgent' WHEN t.state='open' THEN 'ordinary' ELSE 'assignment' END
 FROM v4_ops_private.tasks t JOIN v4_ops_private.members m ON m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision
 JOIN v4_ops_private.bot_expected_ids e ON e.wallet=b.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=b.member_revision
 WHERE (NOT m.is_root OR EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision)) AND t.archived_at IS NULL AND t.state<>'reviewed' AND t.source_active IS DISTINCT FROM false AND
 ((m.is_root AND t.priority=0) OR (t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))) OR (m.is_root AND t.priority<>0 AND t.state='open' AND ((t.source_active IS TRUE AND t.source_ref LIKE 'auto:%') OR (t.module='support' AND t.source_active IS NULL AND t.source_ref LIKE 'bot-support:%'))))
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
 AND ((q.kind='urgent' AND m.is_root AND t.priority=0) OR (q.kind='assignment' AND t.state='claimed' AND t.assignee=m.wallet AND (m.is_root OR t.module||':read'=ANY(m.scopes))) OR (q.kind='ordinary' AND m.is_root AND t.priority<>0 AND t.state='open' AND ((t.source_active IS TRUE AND t.source_ref LIKE 'auto:%') OR (t.module='support' AND t.source_active IS NULL AND t.source_ref LIKE 'bot-support:%'))))
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE singleton AND internal_enabled)
 AND EXISTS(SELECT 1 FROM v4_ops_private.bot_health WHERE kind='internal' AND healthy AND checked_at>clock_timestamp()-interval '2 minutes'));
END $fn$;

-- Automatic public announcements use the existing channel policy, root binding,
-- and customer outbox. No transaction / settlement writes.
CREATE TABLE IF NOT EXISTS v4_ops_private.trade_broadcast_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),enabled boolean NOT NULL DEFAULT false,enabled_at timestamptz,revision bigint NOT NULL DEFAULT 0);
INSERT INTO v4_ops_private.trade_broadcast_policy(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS v4_ops_private.trade_broadcast_events(event_key text PRIMARY KEY,outbox_id uuid UNIQUE NOT NULL REFERENCES v4_ops_private.customer_bot_outbox(id),policy_revision bigint NOT NULL);
ALTER TABLE v4_ops_private.trade_broadcast_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.trade_broadcast_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.trade_broadcast_policy,v4_ops_private.trade_broadcast_events FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_policy() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN m:=v4_ops_private.member_for_session();IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN (SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.trade_broadcast_policy p WHERE singleton);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_config(p_revision bigint,p_enabled boolean,p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN m:=v4_ops_private.member_for_session();IF NOT m.is_root OR p_enabled IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(481027);
 UPDATE v4_ops_private.trade_broadcast_policy SET enabled=p_enabled,enabled_at=CASE WHEN p_enabled THEN clock_timestamp() END,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'trade_broadcast_policy','1',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));RETURN true;
END $fn$;
-- Resolve only explicit verified fixed sales and first admitted manual listings,
-- not price edits, expired listings, auctions, or unverified off-chain settlements.
CREATE OR REPLACE FUNCTION v4_ops_private.trade_broadcast_candidates(p_since timestamptz) RETURNS TABLE(event_key text,product_id uuid,amount_nano numeric,event_at timestamptz,kind text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF to_regclass('public.v4_trade_order_ledger') IS NULL OR to_regclass('public.v4_manual_listing_versions') IS NULL OR to_regclass('public.products') IS NULL THEN RETURN;END IF;
 RETURN QUERY EXECUTE $q$
 SELECT 'fixed-sale:'||l.source_order_id,p.id,l.verified_sale_nano,l.evidence_observed_at,'sale'::text
 FROM public.v4_trade_order_ledger l JOIN public.products p ON p.id::text=l.listing_ref
 WHERE l.source='fixed' AND l.network_global_id=-239 AND l.accounting_state='verified_mainnet_sale' AND l.currency='GRAM' AND l.verified_sale_nano>0 AND l.evidence_observed_at>=$1
 UNION ALL
 SELECT 'manual-listing:'||v.product_id::text,p.id,v.price_nano,v.admitted_at,'listing'::text
 FROM public.v4_manual_listing_versions v JOIN public.products p ON p.id=v.product_id
 WHERE v.version=1 AND v.currency='GRAM' AND p.status='listed' AND p.delivery_mode='manual' AND p.listing_kind='fixed_price' AND p.currency IN ('TON','GRAM') AND p.price*1000000000=v.price_nano AND p.nft_item_address IS NOT DISTINCT FROM v.nft_address AND v.admitted_at>=$1
 AND NOT EXISTS(SELECT 1 FROM public.v4_manual_listing_versions later WHERE later.product_id=v.product_id AND later.version>v.version)
 $q$ USING p_since;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_tick() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.trade_broadcast_policy;c v4_ops_private.customer_bot_policy;m v4_ops_private.members;b v4_ops_private.bot_bindings;e record;q uuid;amount text;en text;zh text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 SELECT * INTO STRICT c FROM v4_ops_private.customer_bot_policy WHERE singleton;
 IF NOT p.enabled OR NOT c.official_enabled OR c.channel_id IS NULL THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE state='pending' AND created_at>clock_timestamp()-interval '10 minutes') THEN RETURN false;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE is_root AND active AND (expires_at IS NULL OR expires_at>clock_timestamp()) LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO b FROM v4_ops_private.bot_bindings x JOIN v4_ops_private.bot_expected_ids z ON z.wallet=x.wallet AND z.telegram_id=x.telegram_id AND z.member_revision=x.member_revision WHERE x.wallet=m.wallet AND x.actor=m.actor AND x.member_revision=m.revision AND EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=z.wallet AND pin.telegram_id=z.telegram_id AND pin.member_revision=z.member_revision);
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO e FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '1 hour')) x WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_events y WHERE y.event_key=x.event_key) ORDER BY x.event_at,x.event_key LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 amount:=trim_scale(e.amount_nano/1000000000)::text;
 en:=CASE e.kind WHEN 'sale' THEN 'Verified mainnet sale: ' ELSE 'New marketplace listing: ' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 zh:=CASE e.kind WHEN 'sale' THEN '主网真实成交已核验：' ELSE '商城新商品上架：' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh)
 VALUES(gen_random_uuid(),'official_announcement',m.actor,m.wallet,m.revision,b.binding_id,c.revision,c.channel_id,en,zh) RETURNING id INTO q;
 INSERT INTO v4_ops_private.trade_broadcast_events VALUES(e.event_key,q,p.revision);
 RETURN true;
END $fn$;
-- Additional send-time check; regular manual announcements are unaffected.
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_authorize(p_id uuid,p_runtime boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE e v4_ops_private.trade_broadcast_events;p v4_ops_private.trade_broadcast_policy;
BEGIN
 SELECT * INTO e FROM v4_ops_private.trade_broadcast_events WHERE outbox_id=p_id;
 IF NOT FOUND THEN RETURN true;END IF;
 IF p_runtime IS DISTINCT FROM true THEN RETURN false;END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 RETURN p.enabled AND p.revision=e.policy_revision AND EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '1 hour')) x WHERE x.event_key=e.event_key);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_support_bot(text,text),public.v4_ops_support_detail(uuid,bigint),public.v4_ops_support_resolve(uuid,bigint,text),public.v4_ops_trade_broadcast_policy(),public.v4_ops_trade_broadcast_config(bigint,boolean,text),v4_ops_private.trade_broadcast_candidates(timestamptz),public.v4_ops_trade_broadcast_tick(),public.v4_ops_trade_broadcast_authorize(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_support_bot(text,text),public.v4_ops_trade_broadcast_tick(),public.v4_ops_trade_broadcast_authorize(uuid,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_support_detail(uuid,bigint),public.v4_ops_support_resolve(uuid,bigint,text),public.v4_ops_trade_broadcast_policy(),public.v4_ops_trade_broadcast_config(bigint,boolean,text) TO authenticated;
COMMIT;
