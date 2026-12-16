BEGIN;
-- The existing watch row is private to the Telegram sender. Old read-only watches do not opt in.
CREATE TABLE v4_ops_private.customer_watch_alert_state(
 watch_id uuid PRIMARY KEY REFERENCES v4_ops_private.customer_watches(id) ON DELETE CASCADE,
 consent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 next_scan timestamptz NOT NULL DEFAULT clock_timestamp(),
 fixed jsonb, fixed_present boolean NOT NULL DEFAULT false, auction jsonb
);
CREATE TABLE v4_ops_private.customer_watch_alert_outbox(
 event_key text PRIMARY KEY, watch_id uuid NOT NULL, telegram_id text NOT NULL,
 consent_at timestamptz NOT NULL, kind text NOT NULL CHECK(kind IN ('price','relisted','auction','highest_bid','ending_soon')),
 target uuid NOT NULL, label text NOT NULL, amount text NOT NULL, previous_amount text,
 basis jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','uncertain','sent','failed','suppressed')),
 attempted_at timestamptz, lease uuid, message_id text
);
CREATE INDEX customer_watch_scan ON v4_ops_private.customer_watch_alert_state(next_scan);
CREATE INDEX customer_watch_pending ON v4_ops_private.customer_watch_alert_outbox(created_at) WHERE status='pending';
CREATE INDEX customer_watch_attempt_time ON v4_ops_private.customer_watch_alert_outbox(attempted_at) WHERE attempted_at IS NOT NULL;
CREATE INDEX customer_watch_attempts ON v4_ops_private.customer_watch_alert_outbox(telegram_id,attempted_at DESC) WHERE attempted_at IS NOT NULL;
ALTER TABLE v4_ops_private.customer_watch_alert_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.customer_watch_alert_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_watch_alert_state,v4_ops_private.customer_watch_alert_outbox FROM PUBLIC,anon,authenticated,service_role;

-- Project the latest admitted manual listing, or an existing verified escrow publication.
-- A changed manual price must match the newest immutable admission, and expiry is checked.
CREATE FUNCTION v4_ops_private.customer_watch_fixed(p_nft text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE item jsonb; n integer;
BEGIN
 IF to_regclass('public.products') IS NULL OR to_regclass('public.v4_manual_listing_versions') IS NULL THEN RETURN NULL;END IF;
 SELECT count(*) INTO n FROM public.products p WHERE p.nft_item_address=p_nft AND p.status='listed';
 IF n<>1 THEN RETURN NULL;END IF;
 SELECT jsonb_build_object('id',p.id,'name',btrim(p.name::text),'version',v.version,'amount',trim_scale(v.price_nano/1000000000)::text,
  'at',v.admitted_at,'expiry',CASE WHEN v.duration_seconds>0 THEN floor(extract(epoch FROM v.admitted_at))+v.duration_seconds END)
 INTO item FROM public.products p JOIN LATERAL (
  SELECT a.* FROM public.v4_manual_listing_versions a WHERE a.product_id=p.id ORDER BY a.version DESC LIMIT 1
 ) v ON true
 WHERE p.nft_item_address=p_nft AND p.status='listed' AND p.delivery_mode='manual' AND p.listing_kind='fixed_price'
 AND p.currency IN ('TON','GRAM') AND v.currency='GRAM' AND p.price*1000000000=v.price_nano AND v.nft_address=p_nft
 AND v.price_nano>0 AND v.admitted_at<=clock_timestamp()
 AND (v.duration_seconds=0 OR floor(extract(epoch FROM v.admitted_at))+v.duration_seconds>extract(epoch FROM clock_timestamp()))
 AND p.type::text IN ('username','number','phone_number','gift') AND length(btrim(p.name::text)) BETWEEN 1 AND 100 AND p.name::text !~ '[[:cntrl:]]';
 IF item IS NOT NULL THEN RETURN item;END IF;
 SELECT jsonb_build_object('id',p.id,'name',btrim(p.name::text),'version',0,'amount',trim_scale(p.price)::text,'at',p.created_at)
 INTO item FROM public.products p
 WHERE p.nft_item_address=p_nft AND p.status='listed' AND p.delivery_mode='escrow' AND p.listing_kind='fixed_price'
 AND p.currency IN ('TON','GRAM') AND p.price>0 AND p.price*1000000000=trunc(p.price*1000000000)
 AND p.chain_status='escrowed'
 AND p.marketplace_contract_address='0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5'
 AND p.product_metadata->>'v3_mainnet_marketplace_address'='EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg'
 AND p.marketplace_product_id>0 AND p.marketplace_product_id=trunc(p.marketplace_product_id)
 AND p.marketplace_query_id>0 AND p.marketplace_query_id=trunc(p.marketplace_query_id)
 AND p.escrow_id>0 AND p.escrow_id=trunc(p.escrow_id)
 AND p.product_metadata->>'v3_mainnet_product_id'=p.marketplace_product_id::text
 AND p.seller_wallet_raw ~ '^0:[0-9a-f]{64}$' AND p.created_at<=clock_timestamp()
 AND p.chain_verified_at BETWEEN p.created_at-interval '5 minutes' AND p.created_at+interval '5 minutes'
 AND p.type::text IN ('username','number','phone_number','gift') AND length(btrim(p.name::text)) BETWEEN 1 AND 100 AND p.name::text !~ '[[:cntrl:]]';
 RETURN item;
END $fn$;

-- Trusted mainnet auction projection. No payer/seller data returned. Stale or held auctions are silent.
CREATE FUNCTION v4_ops_private.customer_watch_auction(p_nft text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE item jsonb;
BEGIN
 IF to_regclass('public.v4_nft_auctions') IS NULL OR to_regclass('public.v4_nft_auction_bids') IS NULL THEN RETURN NULL;END IF;
 SELECT jsonb_build_object('id',a.id,'name',btrim(a.title),'amount',trim_scale(coalesce(a.highest_nano,a.opening_nano)::numeric/1000000000)::text,
  'state',a.state,'ends',a.ends_at,'bid',b.bid_id,'accepted',b.accepted_at)
 INTO item FROM public.v4_nft_auctions a LEFT JOIN LATERAL (
  SELECT x.bid_id,x.accepted_at FROM public.v4_nft_auction_bids x WHERE x.auction_ref=a.id AND x.state='leading'
  AND x.principal_nano=a.highest_nano AND x.accepted_at<=a.observed_at ORDER BY x.accepted_at DESC,x.bid_id LIMIT 1
 ) b ON true
 WHERE a.nft_address=p_nft AND a.network_global_id=-239 AND a.public_visible AND NOT a.operations_hold
 AND a.observed_at BETWEEN extract(epoch FROM clock_timestamp())-120 AND extract(epoch FROM clock_timestamp())
 AND (a.state='waiting_bid' OR (a.state='active' AND a.ends_at>extract(epoch FROM clock_timestamp()) AND b.bid_id IS NOT NULL))
 AND length(btrim(a.title)) BETWEEN 1 AND 100 AND a.title !~ '[[:cntrl:]]';
 RETURN item;
END $fn$;

-- Deep link is a request for a current candidate, never a consent or identity assertion.
CREATE FUNCTION public.v4_ops_customer_watch_target(p_source text,p_item uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE nft text; item jsonb;
BEGIN
 IF p_source='product' AND to_regclass('public.products') IS NOT NULL THEN
  SELECT p.nft_item_address INTO nft FROM public.products p WHERE p.id=p_item;
  item:=v4_ops_private.customer_watch_fixed(nft);
  -- A verified sale may be followed for relisting; its historical price is never a current quote.
  IF item->>'id' IS DISTINCT FROM p_item::text AND to_regclass('public.v4_trade_order_ledger') IS NOT NULL THEN
   SELECT jsonb_build_object('id',p.id,'name',btrim(p.name::text),'amount',trim_scale(l.verified_sale_nano/1000000000)::text,'sold',true)
   INTO item FROM public.products p JOIN public.v4_trade_order_ledger l ON l.listing_ref=p.id::text AND l.asset_key='ton:-239:'||p.nft_item_address
   WHERE p.id=p_item AND p.status='sold' AND p.type::text IN ('username','number','phone_number','gift')
    AND length(btrim(p.name::text)) BETWEEN 1 AND 100 AND p.name::text !~ '[[:cntrl:]]'
    AND l.source='fixed' AND l.network_global_id=-239 AND l.accounting_state='verified_mainnet_sale' AND l.currency='GRAM' AND l.verified_sale_nano>0
   ORDER BY l.evidence_observed_at DESC LIMIT 1;
  END IF;
 ELSIF p_source='auction' AND to_regclass('public.v4_nft_auctions') IS NOT NULL AND to_regclass('public.v4_nft_auction_bids') IS NOT NULL THEN
  SELECT a.nft_address INTO nft FROM public.v4_nft_auctions a WHERE a.id=p_item;
  item:=v4_ops_private.customer_watch_auction(nft);
 ELSE RETURN NULL;END IF;
 IF nft IS NULL OR nft !~ '^0:[0-9a-f]{64}$' OR item->>'id' IS DISTINCT FROM p_item::text THEN RETURN NULL;END IF;
 RETURN item||jsonb_build_object('source',p_source,'fingerprint',encode(sha256(convert_to(nft,'UTF8')),'hex'));
END $fn$;

CREATE FUNCTION public.v4_ops_customer_watch_alert_list(p_id text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT coalesce(jsonb_agg(jsonb_build_object('watch',w.id,'name',w.label,'enabled',s.watch_id IS NOT NULL) ORDER BY w.created_at DESC,w.id),'[]'::jsonb)
 FROM v4_ops_private.customer_watches w LEFT JOIN v4_ops_private.customer_watch_alert_state s ON s.watch_id=w.id
 WHERE w.telegram_id=p_id
$fn$;

-- Enable from an offered candidate or an existing owned watch. Disable without removing the watch.
CREATE FUNCTION public.v4_ops_customer_watch_alert_set(p_id text,p_enable boolean,p_source text,p_item uuid,p_fingerprint text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE w v4_ops_private.customer_watches; item jsonb; nft_raw text; fresh_fixed jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR p_enable IS NULL OR p_item IS NULL THEN RETURN false;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('customer-watch:'||p_id,0));
 IF p_source='watch' THEN
  SELECT * INTO w FROM v4_ops_private.customer_watches WHERE id=p_item AND telegram_id=p_id;
  IF NOT FOUND THEN RETURN false;END IF;
 ELSE
  IF NOT p_enable THEN RETURN false;END IF;
  item:=public.v4_ops_customer_watch_target(p_source,p_item);
  IF item IS NULL OR p_fingerprint IS NULL OR item->>'fingerprint' IS DISTINCT FROM p_fingerprint THEN RETURN false;END IF;
  IF p_source='product' THEN SELECT nft_item_address INTO nft_raw FROM public.products WHERE id=p_item;
  ELSIF p_source='auction' THEN SELECT nft_address INTO nft_raw FROM public.v4_nft_auctions WHERE id=p_item;
  ELSE RETURN false;END IF;
  IF nft_raw IS NULL OR encode(sha256(convert_to(nft_raw,'UTF8')),'hex') IS DISTINCT FROM p_fingerprint THEN RETURN false;END IF;
  SELECT * INTO w FROM v4_ops_private.customer_watches WHERE telegram_id=p_id AND nft=nft_raw;
  IF NOT FOUND THEN
   IF (SELECT count(*) FROM v4_ops_private.customer_watches WHERE telegram_id=p_id)>=10 THEN RETURN false;END IF;
   INSERT INTO v4_ops_private.customer_watches(telegram_id,nft,label) VALUES(p_id,nft_raw,item->>'name') RETURNING * INTO w;
  END IF;
 END IF;
 IF NOT p_enable THEN DELETE FROM v4_ops_private.customer_watch_alert_state WHERE watch_id=w.id;RETURN true;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_state WHERE watch_id=w.id) THEN RETURN true;END IF;
 fresh_fixed:=v4_ops_private.customer_watch_fixed(w.nft);
 INSERT INTO v4_ops_private.customer_watch_alert_state(watch_id,fixed,fixed_present,auction)
 VALUES(w.id,fresh_fixed,fresh_fixed IS NOT NULL,v4_ops_private.customer_watch_auction(w.nft));
 RETURN true;
END $fn$;

-- A bounded incremental scan; durable event keys prevent duplicate delivery across restarts.
CREATE FUNCTION v4_ops_private.customer_watch_enqueue(p_watch uuid,p_id text,p_consent timestamptz,p_kind text,p_basis jsonb,p_suffix text,p_old text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 INSERT INTO v4_ops_private.customer_watch_alert_outbox(event_key,watch_id,telegram_id,consent_at,kind,target,label,amount,previous_amount,basis)
 VALUES(p_id||':'||p_kind||':'||(p_basis->>'id')||':'||p_suffix,p_watch,p_id,p_consent,p_kind,
 (p_basis->>'id')::uuid,p_basis->>'name',p_basis->>'amount',p_old,p_basis)
 ON CONFLICT(event_key) DO NOTHING
$fn$;

CREATE FUNCTION public.v4_ops_customer_watch_scan() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE r record; f jsonb; a jsonb; present boolean; n integer:=0; epoch_now numeric:=extract(epoch FROM clock_timestamp());
BEGIN
 IF NOT pg_try_advisory_xact_lock(74210923) THEN RETURN 0;END IF;
 FOR r IN SELECT s.*,w.nft,w.telegram_id FROM v4_ops_private.customer_watch_alert_state s
 JOIN v4_ops_private.customer_watches w ON w.id=s.watch_id
 WHERE s.next_scan<=clock_timestamp() ORDER BY s.next_scan,s.watch_id LIMIT 100 FOR UPDATE OF s SKIP LOCKED
 LOOP
  f:=v4_ops_private.customer_watch_fixed(r.nft);
  present:=f IS NOT NULL;
  -- Missing evidence or a temporarily inconsistent price is not a delisting.
  IF NOT present AND to_regclass('public.products') IS NOT NULL THEN
   SELECT EXISTS(SELECT 1 FROM public.products p WHERE p.nft_item_address=r.nft AND p.status='listed') INTO present;
  END IF;
  a:=v4_ops_private.customer_watch_auction(r.nft);
  IF f IS NOT NULL AND (f->>'at')::timestamptz>=r.consent_at THEN
   IF r.fixed IS NULL OR f->>'id' IS DISTINCT FROM r.fixed->>'id' OR
    (f->>'version' IS DISTINCT FROM r.fixed->>'version' AND (NOT r.fixed_present OR (r.fixed->>'expiry')::numeric<=extract(epoch FROM (f->>'at')::timestamptz))) THEN
    PERFORM v4_ops_private.customer_watch_enqueue(r.watch_id,r.telegram_id,r.consent_at,'relisted',f,f->>'version');
   ELSIF (f->>'version')::integer>0 AND (f->>'version')::integer>(r.fixed->>'version')::integer AND f->>'amount' IS DISTINCT FROM r.fixed->>'amount' THEN
    PERFORM v4_ops_private.customer_watch_enqueue(r.watch_id,r.telegram_id,r.consent_at,'price',f,f->>'version',r.fixed->>'amount');
   END IF;
  END IF;
  IF a IS NOT NULL THEN
   IF a->>'id' IS DISTINCT FROM r.auction->>'id' THEN
    PERFORM v4_ops_private.customer_watch_enqueue(r.watch_id,r.telegram_id,r.consent_at,'auction',a,'1');
   END IF;
   IF a->>'bid' IS NOT NULL AND a->>'bid' IS DISTINCT FROM r.auction->>'bid'
   AND (a->>'accepted')::numeric>=extract(epoch FROM r.consent_at) THEN
    PERFORM v4_ops_private.customer_watch_enqueue(r.watch_id,r.telegram_id,r.consent_at,'highest_bid',a,a->>'bid');
   END IF;
   IF a->>'state'='active' AND (a->>'ends')::numeric BETWEEN epoch_now AND epoch_now+3600 THEN
    PERFORM v4_ops_private.customer_watch_enqueue(r.watch_id,r.telegram_id,r.consent_at,'ending_soon',a,a->>'ends');
   END IF;
  END IF;
  UPDATE v4_ops_private.customer_watch_alert_state SET next_scan=clock_timestamp()+interval '30 seconds',
   fixed=coalesce(f,r.fixed),fixed_present=present,auction=coalesce(a,r.auction) WHERE watch_id=r.watch_id;
  n:=n+1;
 END LOOP;
 RETURN n;
END $fn$;

-- Return false for an obsolete lease, consent, changed price/bid/deadline, expired listing, or hidden auction.
-- A legacy wallet alert already queued/attempted for the same Telegram user and auction takes precedence.
CREATE FUNCTION v4_ops_private.customer_watch_event_current(o v4_ops_private.customer_watch_alert_outbox) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE nft_raw text; item jsonb; covered boolean;
BEGIN
 SELECT w.nft INTO nft_raw FROM v4_ops_private.customer_watches w JOIN v4_ops_private.customer_watch_alert_state s ON s.watch_id=w.id
 WHERE w.id=o.watch_id AND w.telegram_id=o.telegram_id AND s.consent_at=o.consent_at;
 IF NOT FOUND OR o.created_at<clock_timestamp()-interval '6 hours' THEN RETURN false;END IF;
 IF o.kind IN ('price','relisted') THEN
  item:=v4_ops_private.customer_watch_fixed(nft_raw);
  RETURN item IS NOT NULL AND item->>'id'=o.target::text AND item->>'version'=o.basis->>'version' AND item->>'amount'=o.amount;
 END IF;
 item:=v4_ops_private.customer_watch_auction(nft_raw);
 IF item IS NULL OR item->>'id' IS DISTINCT FROM o.target::text THEN RETURN false;END IF;
 IF o.kind='highest_bid' AND (item->>'bid' IS DISTINCT FROM o.basis->>'bid' OR item->>'amount' IS DISTINCT FROM o.amount) THEN RETURN false;END IF;
 IF o.kind='ending_soon' AND (item->>'ends' IS DISTINCT FROM o.basis->>'ends' OR item->>'state'<>'active') THEN RETURN false;END IF;
 IF o.kind='auction' AND (item->>'state' IS DISTINCT FROM o.basis->>'state' OR item->>'amount' IS DISTINCT FROM o.amount) THEN RETURN false;END IF;
 IF to_regclass('public.v4_auction_alert_outbox') IS NOT NULL AND o.kind IN ('highest_bid','ending_soon') THEN
  SELECT EXISTS(SELECT 1 FROM public.v4_auction_alert_outbox x WHERE x.telegram_id=o.telegram_id AND x.auction_ref=o.target
   AND x.kind=o.kind AND x.status IN ('uncertain','sent')
   AND (CASE WHEN o.kind='highest_bid' THEN x.amount_nano::numeric/1000000000=o.amount::numeric ELSE x.deadline=(o.basis->>'ends')::bigint END)) INTO covered;
  IF covered THEN RETURN false;END IF;
 END IF;
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_customer_watch_claim() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE r v4_ops_private.customer_watch_alert_outbox; blocked boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(74210922); -- shared with the existing auction customer sender
 PERFORM pg_advisory_xact_lock(74210923);
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox WHERE attempted_at>clock_timestamp()-interval '2 seconds') THEN RETURN NULL;END IF;
 IF to_regclass('public.v4_auction_alert_outbox') IS NOT NULL THEN
  SELECT EXISTS(SELECT 1 FROM public.v4_auction_alert_outbox WHERE attempted_at>clock_timestamp()-interval '2 seconds') INTO blocked;
  IF blocked THEN RETURN NULL;END IF;
 END IF;
 -- Expire abandoned queue entries even if a customer is throttled or has muted alerts.
 UPDATE v4_ops_private.customer_watch_alert_outbox o SET status='suppressed' WHERE o.event_key IN (
  SELECT x.event_key FROM v4_ops_private.customer_watch_alert_outbox x WHERE x.status='pending' AND
   (x.created_at<clock_timestamp()-interval '6 hours' OR NOT EXISTS(
    SELECT 1 FROM v4_ops_private.customer_watch_alert_state s WHERE s.watch_id=x.watch_id AND s.consent_at=x.consent_at))
  ORDER BY x.created_at LIMIT 100
 );
 -- Bounded stale cleanup. Limit ten attempts per recipient per rolling day, one per minute.
 FOR r IN SELECT o.* FROM v4_ops_private.customer_watch_alert_outbox o WHERE o.status='pending'
 AND NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox x WHERE x.telegram_id=o.telegram_id AND x.attempted_at>clock_timestamp()-interval '60 seconds')
 AND (SELECT count(*) FROM v4_ops_private.customer_watch_alert_outbox x WHERE x.telegram_id=o.telegram_id AND x.attempted_at>clock_timestamp()-interval '24 hours')<10
 ORDER BY o.created_at,o.event_key LIMIT 30 FOR UPDATE SKIP LOCKED
 LOOP
  IF to_regclass('public.v4_auction_alert_outbox') IS NOT NULL THEN
   SELECT EXISTS(SELECT 1 FROM public.v4_auction_alert_outbox WHERE telegram_id=r.telegram_id AND attempted_at>clock_timestamp()-interval '60 seconds') INTO blocked;
   IF blocked THEN CONTINUE;END IF;
  END IF;
  IF v4_ops_private.customer_watch_event_current(r) IS NOT TRUE THEN
   UPDATE v4_ops_private.customer_watch_alert_outbox SET status='suppressed' WHERE event_key=r.event_key;CONTINUE;
  END IF;
  UPDATE v4_ops_private.customer_watch_alert_outbox SET status='uncertain',attempted_at=clock_timestamp(),lease=gen_random_uuid()
   WHERE event_key=r.event_key RETURNING * INTO r;
  RETURN jsonb_build_object('key',r.event_key,'lease',r.lease,'chat_id',r.telegram_id,'kind',r.kind,
   'id',r.target,'name',r.label,'amount',r.amount,'previous',r.previous_amount,'ends',r.basis->'ends');
 END LOOP;
 RETURN NULL;
END $fn$;
CREATE FUNCTION public.v4_ops_customer_watch_authorize(p_key text,p_lease uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM v4_ops_private.customer_watch_alert_outbox o WHERE o.event_key=p_key AND o.lease=p_lease
 AND o.status='uncertain' AND o.attempted_at>clock_timestamp()-interval '30 seconds' AND v4_ops_private.customer_watch_event_current(o))
$fn$;
CREATE FUNCTION public.v4_ops_customer_watch_finish(p_key text,p_lease uuid,p_result text,p_message text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_result IS NULL OR p_result NOT IN ('sent','failed','uncertain','suppressed') OR
 (p_result='sent' AND coalesce(p_message,'') !~ '^[1-9][0-9]{0,19}$') THEN RETURN false;END IF;
 UPDATE v4_ops_private.customer_watch_alert_outbox SET status=p_result,message_id=CASE WHEN p_result='sent' THEN p_message END,lease=NULL
 WHERE event_key=p_key AND lease=p_lease AND status='uncertain';
 RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.customer_watch_fixed(text),v4_ops_private.customer_watch_auction(text),
 v4_ops_private.customer_watch_enqueue(uuid,text,timestamptz,text,jsonb,text,text),v4_ops_private.customer_watch_event_current(v4_ops_private.customer_watch_alert_outbox) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v4_ops_customer_watch_target(text,uuid),public.v4_ops_customer_watch_alert_list(text),
 public.v4_ops_customer_watch_alert_set(text,boolean,text,uuid,text),public.v4_ops_customer_watch_scan(),public.v4_ops_customer_watch_claim(),
 public.v4_ops_customer_watch_authorize(text,uuid),public.v4_ops_customer_watch_finish(text,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_watch_target(text,uuid),public.v4_ops_customer_watch_alert_list(text),
 public.v4_ops_customer_watch_alert_set(text,boolean,text,uuid,text),public.v4_ops_customer_watch_scan(),public.v4_ops_customer_watch_claim(),
 public.v4_ops_customer_watch_authorize(text,uuid),public.v4_ops_customer_watch_finish(text,uuid,text,text) TO service_role;
-- Install after the existing optional legacy auction alert schema. Both claimers use the same lock.
DO $upgrade$
BEGIN
 IF to_regprocedure('public.v4_auction_claim_customer_alert()') IS NOT NULL THEN
 EXECUTE $ddl$
create or replace function public.v4_auction_claim_customer_alert()
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.v4_auction_alert_outbox;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 update public.v4_auction_alert_outbox o set status='suppressed' where o.status='pending' and (
 exists(select 1 from v4_ops_private.customer_watch_alert_outbox x
  where x.telegram_id=o.telegram_id and x.target=o.auction_ref and x.kind=o.kind and x.status in ('uncertain','sent')
   and (case when o.kind='highest_bid' then x.amount::numeric=o.amount_nano::numeric/1000000000 else (x.basis->>'ends')::bigint=o.deadline end))
 or not exists(select 1 from public.v4_auction_alert_preferences p join public.v4_telegram_identities t on t.session_id=p.session_id and t.actor=p.actor and t.telegram_id=p.telegram_id
 join public.v4_auction_subscriptions w on w.wallet=p.wallet and w.auction_ref=o.auction_ref
 where p.wallet=o.wallet and p.actor=o.actor and p.session_id=o.session_id and p.telegram_id=o.telegram_id and p.consent_at=o.consent_at and t.expires_at>clock_timestamp())
 or not exists(select 1 from public.v4_nft_auctions a where a.id=o.auction_ref and a.network_global_id=-239 and a.public_visible and not a.operations_hold and (
 (o.kind='highest_bid' and a.state='active' and a.highest_nano=o.amount_nano) or
 (o.kind='ending_soon' and a.state='active' and a.ends_at=o.deadline and a.ends_at>extract(epoch from clock_timestamp())) or
 (o.kind='sold' and a.state='settled' and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='settled' and b.receipt_hash is not null and b.principal_nano=a.highest_nano)))));
 if exists(select 1 from public.v4_auction_alert_outbox where attempted_at>clock_timestamp()-interval '2 seconds')
 or exists(select 1 from v4_ops_private.customer_watch_alert_outbox where attempted_at>clock_timestamp()-interval '2 seconds') then return null;end if;
 select o.* into r from public.v4_auction_alert_outbox o join public.v4_nft_auctions a on a.id=o.auction_ref
 where o.status='pending' and o.available_at<=clock_timestamp() and o.attempts<5 and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())
 and not exists(select 1 from public.v4_auction_alert_outbox x where x.telegram_id=o.telegram_id and x.attempted_at>clock_timestamp()-interval '60 seconds')
 and not exists(select 1 from v4_ops_private.customer_watch_alert_outbox x where x.telegram_id=o.telegram_id and x.attempted_at>clock_timestamp()-interval '60 seconds')
 order by o.created_at,o.event_key limit 1 for update of o skip locked;
 if not found then return null;end if;
 update public.v4_auction_alert_outbox set status='uncertain',attempted_at=clock_timestamp(),attempts=attempts+1,lease=gen_random_uuid() where event_key=r.event_key returning * into r;
 return to_jsonb(r);
end $$;
$ddl$;
 REVOKE ALL ON FUNCTION public.v4_auction_claim_customer_alert() FROM PUBLIC,anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION public.v4_auction_claim_customer_alert() TO service_role;
 END IF;
END $upgrade$;
COMMIT;
