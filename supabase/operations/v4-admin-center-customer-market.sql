BEGIN;
-- Service-only reads of sent, still-authorized fixed-price events. No new publisher.
CREATE TABLE v4_ops_private.customer_watches(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 telegram_id text NOT NULL CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 nft text NOT NULL CHECK(nft ~ '^0:[0-9a-f]{64}$'),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(telegram_id,nft)
);
ALTER TABLE v4_ops_private.customer_watches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_watches FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION v4_ops_private.customer_market_rows()
RETURNS TABLE(product uuid,nft text,label text,category text,event_kind text,amount text,observed timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.trade_broadcast_policy;
BEGIN
 SELECT * INTO STRICT policy FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 IF NOT policy.enabled OR policy.enabled_at IS NULL OR to_regclass('public.products') IS NULL THEN RETURN;END IF;
 RETURN QUERY
 SELECT p.id,p.nft_item_address::text,btrim(p.name::text),p.type::text,c.kind,trim_scale(c.amount_nano/1000000000)::text,c.event_at
 FROM v4_ops_private.trade_broadcast_candidates(greatest(policy.enabled_at,now()-interval '7 days')) c
 JOIN v4_ops_private.trade_broadcast_events e ON e.event_key=c.event_key AND e.policy_revision=policy.revision
 JOIN v4_ops_private.customer_bot_outbox o ON o.id=e.outbox_id AND o.kind='official_announcement' AND o.state='sent'
 AND o.message_id ~ '^[1-9][0-9]{0,19}$' AND o.finished_at IS NOT NULL
 JOIN v4_ops_private.customer_bot_policy b ON b.singleton AND b.official_enabled AND b.channel_id=o.chat_id AND b.revision=o.policy_revision
 JOIN public.products p ON p.id=c.product_id
 WHERE p.nft_item_address ~ '^0:[0-9a-f]{64}$' AND p.type::text IN ('username','number','phone_number','gift')
 AND length(btrim(p.name::text)) BETWEEN 1 AND 100 AND p.name::text !~ '[[:cntrl:]]'
 AND c.amount_nano>0 AND c.event_at<=clock_timestamp()
 AND (c.event_key NOT LIKE 'manual-listing:%' OR EXISTS(
  SELECT 1 FROM public.v4_manual_listing_versions v WHERE v.product_id=p.id AND v.version=1
  AND (v.duration_seconds=0 OR floor(extract(epoch FROM v.admitted_at))+v.duration_seconds>extract(epoch FROM clock_timestamp()))
 ));
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.customer_market_rows() FROM PUBLIC,anon,authenticated,service_role;

-- With p_owner set, return only that sender's watch list, including removable stale entries.
CREATE FUNCTION public.v4_ops_customer_market(p_filter text,p_product uuid,p_owner text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;
BEGIN
 IF p_owner IS NOT NULL THEN
  IF p_owner !~ '^[1-9][0-9]{0,19}$' THEN RAISE EXCEPTION 'INVALID_OWNER';END IF;
  IF NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_watches WHERE telegram_id=p_owner) THEN RETURN '[]'::jsonb;END IF;
  WITH events AS MATERIALIZED (SELECT * FROM v4_ops_private.customer_market_rows())
  SELECT jsonb_agg(jsonb_build_object('watch',w.id,'name',coalesce(r.label,w.label),'id',r.product,
     'kind',r.event_kind,'amount',r.amount,'at',r.observed) ORDER BY w.created_at DESC,w.id)
  INTO result FROM v4_ops_private.customer_watches w LEFT JOIN LATERAL (
   SELECT * FROM events a WHERE a.nft=w.nft ORDER BY a.observed DESC,a.product LIMIT 1
  ) r ON true WHERE w.telegram_id=p_owner;
 ELSE
  IF p_filter IS NULL OR length(p_filter)>64 THEN RETURN '[]'::jsonb;END IF;
  SELECT jsonb_agg(jsonb_build_object('id',r.product,'name',r.label,'kind',r.event_kind,'amount',r.amount,
     'at',r.observed,'fingerprint',encode(sha256(convert_to(r.nft,'UTF8')),'hex')) ORDER BY r.observed DESC,r.product)
  INTO result FROM (
   SELECT * FROM v4_ops_private.customer_market_rows() a WHERE (p_product IS NULL OR a.product=p_product)
   AND (p_filter='' OR p_filter=a.event_kind OR p_filter=a.category OR
    (left(p_filter,1)='@' AND a.category='username' AND lower(ltrim(a.label,'@'))=substr(p_filter,2)) OR
    (left(p_filter,4)='+888' AND a.category IN ('number','phone_number') AND regexp_replace(a.label,'[^0-9]','','g')=substr(p_filter,2)))
   ORDER BY a.observed DESC,a.product LIMIT 5
  ) r;
 END IF;
 RETURN coalesce(result,'[]'::jsonb);
END $fn$;

CREATE FUNCTION public.v4_ops_customer_watch(p_id text,p_add boolean,p_item uuid,p_fingerprint text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE item record;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR p_add IS NULL OR p_item IS NULL THEN RETURN false;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('customer-watch:'||p_id,0));
 IF NOT p_add THEN
  DELETE FROM v4_ops_private.customer_watches WHERE telegram_id=p_id AND id=p_item;
  RETURN FOUND;
 END IF;
 SELECT * INTO item FROM v4_ops_private.customer_market_rows() r WHERE r.product=p_item
 AND encode(sha256(convert_to(r.nft,'UTF8')),'hex')=p_fingerprint ORDER BY r.observed DESC LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watches WHERE telegram_id=p_id AND nft=item.nft) THEN RETURN true;END IF;
 IF (SELECT count(*) FROM v4_ops_private.customer_watches WHERE telegram_id=p_id)>=10 THEN RETURN false;END IF;
 INSERT INTO v4_ops_private.customer_watches(telegram_id,nft,label) VALUES(p_id,item.nft,item.label);
 RETURN true;
END $fn$;

-- Only return an existing code. Recheck the web grant, session and current proof on every request.
CREATE FUNCTION public.v4_ops_customer_invite(p_id text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_policy WHERE singleton AND capture_enabled)
 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_campaigns WHERE state='active' AND beneficiary='inviter'
   AND event_kind<>'premium_paid' AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp()) THEN RETURN NULL;END IF;
 RETURN (
 SELECT r.code FROM v4_ops_private.growth_referrers r
 JOIN v4_ops_private.growth_bot_read_grants g USING(telegram_id,wallet)
 JOIN auth.sessions s ON s.id=g.session_id AND s.user_id=g.actor
 JOIN public.v4_telegram_identities t ON t.session_id=s.id AND t.actor=s.user_id AND t.telegram_id=g.telegram_id
 WHERE g.telegram_id=p_id AND g.expires_at>clock_timestamp() AND t.verified_at<=clock_timestamp() AND t.expires_at>clock_timestamp()
 AND EXISTS(SELECT 1 FROM public.get_current_ton_wallet_identity(g.actor) p WHERE p.wallet_address=g.wallet
 AND p.network='-239' AND p.verified_at<=clock_timestamp() AND p.proof_expires_at>clock_timestamp()) LIMIT 1
 );
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_market(text,uuid,text),public.v4_ops_customer_watch(text,boolean,uuid,text),public.v4_ops_customer_invite(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_market(text,uuid,text),public.v4_ops_customer_watch(text,boolean,uuid,text),public.v4_ops_customer_invite(text) TO service_role;
COMMIT;
