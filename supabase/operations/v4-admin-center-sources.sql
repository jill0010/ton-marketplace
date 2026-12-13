BEGIN;
-- Requires all named source schemas to be installed; fail on schema mismatch.
-- Polling never writes to the source tables or grants access to legacy APIs.
ALTER TABLE v4_ops_private.tasks ADD COLUMN source_active boolean,
 ADD COLUMN source_state text, ADD COLUMN source_seen_at timestamptz;
CREATE TABLE v4_ops_private.source_sync(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),last_success_at timestamptz);
INSERT INTO v4_ops_private.source_sync(singleton) VALUES(true);
ALTER TABLE v4_ops_private.source_sync ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.source_sync FROM PUBLIC,anon,authenticated,service_role;

-- Only fixed labels and object references: no buyer details, ad text, credentials,
-- payment instructions or Telegram IDs. Keep source-local keys distinct.
CREATE VIEW v4_ops_private.attention_sources AS
SELECT 'premium'::text AS module,'auto:premium:'||id::text AS source_ref,
 CASE WHEN status IN ('paid','processing') THEN 'Premium delivery review'
 WHEN status='payment_detected' THEN 'Premium payment confirmation review'
 ELSE 'Premium exception or refund review' END AS title,
 CASE WHEN status='exception' THEN 0 ELSE 1 END AS priority,
 NULL::timestamptz AS due_at,status::text AS source_state
FROM public.premium_orders WHERE status IN ('paid','processing','payment_detected','exception','refund_requested','refund_processing','refund_approved')
UNION ALL
SELECT 'trades','auto:manual:'||id::text,'Manual product order review',
 CASE WHEN status='manual_review' THEN 0 ELSE 1 END,NULL::timestamptz,status
FROM public.manual_product_orders WHERE status IN ('payment_confirmed','delivery_pending','manual_review')
UNION ALL
SELECT 'trades','auto:fixed:'||id::text,'Mainnet custody or settlement exception',0,NULL::timestamptz,
 concat_ws('/',payment_state,nft_delivery_state,reserve_state,settlement_state)
FROM public.marketplace_v3_mainnet_orders WHERE network_global_id=-239
 AND ('manual_review' IN (payment_state,nft_delivery_state,reserve_state,settlement_state) OR nft_delivery_state='bounced')
UNION ALL
SELECT 'products','auto:nft-conflict:'||asset_raw,'NFT listing identity conflict',0,NULL::timestamptz,
 concat_ws('/',fixed_count,auction_count,pending_request_count)
FROM public.v4_nft_listing_conflicts
UNION ALL
SELECT 'channels','auto:channel:'||order_id::text,'Channel delivery or cancellation review',
 CASE WHEN state='disputed' THEN 0 ELSE 1 END,NULL::timestamptz,
 concat_ws('/',CASE WHEN network_global_id=-3 THEN 'testnet' ELSE 'mainnet' END,state,observation)
FROM public.v4_offchain_delivery
WHERE state IN ('disputed','delivery_review','refund_review','cancel_review')
 OR (state='awaiting_delivery' AND (observed_at IS NULL OR observed_at<now()-interval '5 minutes' OR observation IN ('unknown','other_owner')))
UNION ALL
SELECT 'auctions','auto:auction-request:'||id::text,'Auction listing deployment review',2,NULL::timestamptz,state
FROM public.v4_auction_listing_requests WHERE state='awaiting_deployment'
UNION ALL
SELECT 'auctions','auto:auction:'||id::text,'Mainnet auction exception',
 CASE WHEN state='quarantined' THEN 0 ELSE 1 END,NULL::timestamptz,concat_ws('/',state,operations_hold)
FROM public.v4_nft_auctions WHERE network_global_id=-239 AND (state='quarantined' OR operations_hold AND state NOT IN ('settled','cancelled'))
UNION ALL
SELECT 'ads','auto:campaign:'||id::text,'Campaign moderation review',2,moderation_due_at,
 concat_ws('/',status,moderation_version,moderation_local)
FROM public.ads_campaigns WHERE status='pending'
UNION ALL
SELECT 'ads','auto:appeal:'||id::text,'Campaign appeal review',2,NULL::timestamptz,state
FROM public.ads_appeals WHERE state='open'
UNION ALL
SELECT 'ads','auto:penalty-appeal:'||id::text,'Account penalty appeal review',2,NULL::timestamptz,state
FROM public.ads_account_penalty_appeals WHERE state='open';
REVOKE ALL ON v4_ops_private.attention_sources FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION v4_ops_private.sync_sources() RETURNS timestamptz
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE t timestamptz; s record; old v4_ops_private.tasks; uid uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT last_success_at INTO t FROM v4_ops_private.source_sync WHERE singleton FOR UPDATE;
 IF t IS NOT NULL AND t>clock_timestamp()-interval '60 seconds' THEN RETURN t;END IF;
 t:=clock_timestamp();
 -- A successful scan changes the attention flag, never business completion.
 -- Retain the assignee on claimed tasks, including removed/changed sources.
 FOR s IN SELECT * FROM v4_ops_private.attention_sources LOOP
  SELECT * INTO old FROM v4_ops_private.tasks WHERE module=s.module AND source_ref=s.source_ref FOR UPDATE;
  IF NOT FOUND THEN
   INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority,due_at,source_active,source_state,source_seen_at)
   VALUES(s.module,s.source_ref,s.title,s.priority,s.due_at,true,s.source_state,t);
  ELSIF old.source_active IS NULL THEN
   -- Old manual records cannot be silently converted to automated tasks.
   RAISE EXCEPTION 'AUTO_SOURCE_COLLISION';
  ELSIF old.source_active IS DISTINCT FROM true OR old.source_state IS DISTINCT FROM s.source_state OR old.priority IS DISTINCT FROM s.priority OR old.due_at IS DISTINCT FROM s.due_at THEN
   -- A new source condition invalidates an old review; do not reassign a live claim.
   UPDATE v4_ops_private.tasks SET title=s.title,priority=s.priority,due_at=s.due_at,source_active=true,source_state=s.source_state,source_seen_at=t,
    state=CASE WHEN old.state='reviewed' THEN 'open' ELSE old.state END,
    assignee=CASE WHEN old.state='reviewed' THEN NULL ELSE old.assignee END,
    revision=revision+1,updated_at=t WHERE id=old.id;
  ELSE
   UPDATE v4_ops_private.tasks SET source_seen_at=t WHERE id=old.id;
  END IF;
 END LOOP;
 UPDATE v4_ops_private.tasks SET source_active=false,revision=revision+1,updated_at=t
 WHERE source_active=true AND source_seen_at<t;
 UPDATE v4_ops_private.source_sync SET last_success_at=t WHERE singleton;
 RETURN t;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.sync_sources() FROM PUBLIC,anon,authenticated,service_role;

-- Service-only optional worker entry; no browser may invoke it directly.
CREATE FUNCTION public.v4_ops_sync_sources() RETURNS timestamptz
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$ SELECT v4_ops_private.sync_sources() $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_sync_sources() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_sync_sources() TO service_role;

CREATE OR REPLACE FUNCTION public.v4_ops_set_member(p_wallet text,p_name text,p_scopes text[],p_expires timestamptz,p_revision bigint,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; old v4_ops_private.members; rev bigint; result uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_wallet IS NULL OR p_wallet !~ '^0:[0-9a-f]{64}$' OR p_wallet=m.wallet OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80
 OR p_scopes IS NULL OR cardinality(p_scopes) NOT BETWEEN 1 AND 44 OR array_position(p_scopes,NULL) IS NOT NULL
 OR EXISTS(SELECT 1 FROM unnest(p_scopes) s WHERE s !~ '^(products|trades|channels|auctions|premium|ads|finance|support|bots|language|system):(read|claim|review|audit)$')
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
CREATE OR REPLACE FUNCTION public.v4_ops_create_task(p_module text,p_source_ref text,p_title text,p_priority integer,p_due timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; result uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_source_ref IS NULL OR p_source_ref LIKE 'auto:%' THEN RAISE EXCEPTION 'RESERVED_SOURCE_REFERENCE'; END IF;
 INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority,due_at)
 VALUES(p_module,p_source_ref,p_title,p_priority,p_due)
 ON CONFLICT(module,source_ref) DO NOTHING RETURNING id INTO result;
 IF result IS NULL THEN SELECT id INTO STRICT result FROM v4_ops_private.tasks WHERE module=p_module AND source_ref=p_source_ref;
 ELSE PERFORM v4_ops_private.log(m.wallet,'task_created',result::text);END IF;
 RETURN result;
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
 ELSIF p_action='handoff' AND m.is_root AND t.state='claimed' THEN
  SELECT * INTO target FROM v4_ops_private.members WHERE wallet=p_assignee AND active AND (expires_at IS NULL OR expires_at>clock_timestamp());
  IF NOT FOUND OR (NOT target.is_root AND NOT (t.module||':read'=ANY(target.scopes) AND t.module||':claim'=ANY(target.scopes))) THEN RAISE EXCEPTION 'TARGET_NOT_AUTHORIZED'; END IF;
  UPDATE v4_ops_private.tasks SET assignee=p_assignee,revision=revision+1,updated_at=clock_timestamp() WHERE id=p_id;
 ELSE RAISE EXCEPTION 'TASK_ACTION_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM v4_ops_private.log(m.wallet,'task_'||p_action,p_id::text,jsonb_build_object('before_state',t.state,'before_assignee',t.assignee,'revision',t.revision,'reason',btrim(p_reason),'target',p_assignee));
 RETURN true;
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
 SELECT * FROM v4_ops_private.tasks x WHERE m.is_root OR
 (x.module||':read'=ANY(m.scopes) AND (x.assignee=m.wallet OR x.module||':audit'=ANY(m.scopes)
 OR x.state='open' AND x.module||':claim'=ANY(m.scopes) AND x.source_active IS DISTINCT FROM false))
 )
 SELECT jsonb_build_object('wallet',m.wallet,'root',m.is_root,'scopes',m.scopes,
 'source_synced_at',seen,'source_degraded',degraded,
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
COMMIT;
