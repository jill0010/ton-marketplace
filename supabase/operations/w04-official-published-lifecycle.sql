-- Forward-only W04 candidate after management drafts and published revisions.
-- Separate review/proof/root paths; no role activation, public RPC or funds.
BEGIN;
CREATE TABLE w04_official_private.published_sale_grant (
 grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 asset_key text NOT NULL REFERENCES w04_official_private.official_catalog(asset_key) ON DELETE RESTRICT,
 expected_version bigint NOT NULL CHECK(expected_version BETWEEN 1 AND 9007199254740990),
 verification_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 owner_review_ref text NOT NULL CHECK(owner_review_ref ~ '^[A-Za-z0-9_-]{1,128}$'),
 sale_review_ref text NOT NULL CHECK(sale_review_ref ~ '^[A-Za-z0-9_-]{1,128}$' AND sale_review_ref<>owner_review_ref),
 expires_at timestamptz NOT NULL CHECK(isfinite(expires_at)),
 reviewed_by name NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revoked_at timestamptz, revocation_ref text,
 UNIQUE(asset_key,grant_id),
 CHECK((revoked_at IS NULL)=(revocation_ref IS NULL))
);
-- Even REPEATABLE READ cannot issue ambiguous parallel grants. An expired
-- unconsumed grant may be explicitly revoked by review before replacement.
CREATE UNIQUE INDEX w04_published_grant_version ON w04_official_private.published_sale_grant(asset_key,expected_version)
 WHERE revoked_at IS NULL;
CREATE TABLE w04_official_private.published_grant_observation (
 grant_id uuid PRIMARY KEY REFERENCES w04_official_private.published_sale_grant(grant_id) ON DELETE RESTRICT,
 listing_version bigint NOT NULL, scope jsonb NOT NULL,
 attempt_id uuid NOT NULL UNIQUE, started_at timestamptz NOT NULL,
 source text CHECK(source IN ('ton_chain_direct','telegram_creator')), observed_at timestamptz,
 gift_slug text, gift_title text,
 CHECK((source IS NULL)=(observed_at IS NULL)),
 CHECK((gift_slug IS NULL)=(gift_title IS NULL))
);
ALTER TABLE w04_official_private.published_sale_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.published_grant_observation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w04_official_private.published_sale_grant,w04_official_private.published_grant_observation
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
ALTER TABLE w04_official_private.listing_revision DROP CONSTRAINT listing_revision_operation_check,
 ADD CONSTRAINT listing_revision_operation_check CHECK(operation IN ('reprice','delist','renew','relist')),
 ADD COLUMN sale_grant_id uuid,
 ADD CONSTRAINT listing_revision_new_grant CHECK((operation IN ('renew','relist'))=(sale_grant_id IS NOT NULL)),
 ADD CONSTRAINT listing_revision_grant_asset FOREIGN KEY(asset_key,sale_grant_id)
 REFERENCES w04_official_private.published_sale_grant(asset_key,grant_id) ON DELETE RESTRICT,
 ADD CONSTRAINT listing_revision_grant_once UNIQUE(sale_grant_id);

-- Price/version follow latest revision. Only explicit state transitions
-- determine whether an asset is delisted: renewal never silently relists.
CREATE OR REPLACE FUNCTION w04_official_private.current_listing_revision(k text)
RETURNS TABLE(version bigint,sale_state text,price_mode text,price_units bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(r.version,p.version),
 CASE WHEN s.operation='delist' THEN 'delisted' ELSE 'listed' END,
 coalesce(r.price_mode,p.price_mode),coalesce(r.price_units,p.price_units)
 FROM w04_official_private.official_catalog p
 LEFT JOIN LATERAL (SELECT x.* FROM w04_official_private.listing_revision x
 WHERE x.asset_key=p.asset_key ORDER BY x.version DESC LIMIT 1) r ON true
 LEFT JOIN LATERAL (SELECT x.operation FROM w04_official_private.listing_revision x
 WHERE x.asset_key=p.asset_key AND x.operation IN ('delist','relist') ORDER BY x.version DESC LIMIT 1) s ON true
 WHERE p.asset_key=k
$$;
CREATE FUNCTION w04_official_private.active_published_grant(k text) RETURNS uuid
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT sale_grant_id FROM w04_official_private.listing_revision
 WHERE asset_key=k AND sale_grant_id IS NOT NULL ORDER BY version DESC LIMIT 1
$$;

-- Copy the original immutable asset scope, not the original legal approval.
-- The existing scope_valid/scope_json and provider contract are reused.
-- A hard asset revocation is not cleared by a new legal approval.
CREATE FUNCTION w04_official_private.published_grant_scope(id uuid)
RETURNS w04_official_private.approved_sale_right
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right;n w04_official_private.published_sale_grant;
BEGIN
 SELECT * INTO STRICT n FROM w04_official_private.published_sale_grant WHERE grant_id=id;
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=n.asset_key;
 g.grant_id:=n.grant_id;g.verification_id:=n.verification_id;g.owner_review_ref:=n.owner_review_ref;
 g.sale_review_ref:=n.sale_review_ref;g.expires_at:=n.expires_at;
 IF g.reviewed_by IS NOT NULL THEN g.reviewed_by:=n.reviewed_by; END IF;
 g.revocation_ref:=coalesce(g.revocation_ref,n.revocation_ref);g.revoked_at:=coalesce(g.revoked_at,n.revoked_at);
 RETURN g;
END $$;

-- Same catalogue row serializes review issuance, revocation, proof and root
-- mutation. Current version CAS and the existing stock epoch also guard
-- stale snapshots; no change is made to original grant or evidence rows.
CREATE FUNCTION w04_official_private.approve_published_sale_right(item jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;v bigint;t timestamptz;p w04_official_private.official_catalog;
 g w04_official_private.approved_sale_right;e w04_official_private.evidence;
 n w04_official_private.published_sale_grant;cur record;
BEGIN
 IF jsonb_typeof(item) IS DISTINCT FROM 'object'
 OR item-ARRAY['assetKey','expectedVersion','ownerReviewRef','saleReviewRef','expiresAt']<>'{}'::jsonb
 OR jsonb_typeof(item->'assetKey') IS DISTINCT FROM 'string'
 OR jsonb_typeof(item->'expectedVersion') IS DISTINCT FROM 'number'
 OR item->>'expectedVersion' !~ '^[1-9][0-9]{0,15}$'
 OR jsonb_typeof(item->'ownerReviewRef') IS DISTINCT FROM 'string'
 OR jsonb_typeof(item->'saleReviewRef') IS DISTINCT FROM 'string'
 OR item->>'ownerReviewRef' !~ '^[A-Za-z0-9_-]{1,128}$'
 OR item->>'saleReviewRef' !~ '^[A-Za-z0-9_-]{1,128}$'
 OR item->>'ownerReviewRef'=item->>'saleReviewRef'
 OR jsonb_typeof(item->'expiresAt') IS DISTINCT FROM 'string'
 THEN RAISE EXCEPTION 'W04_REVIEW_SHAPE'; END IF;
 k:=item->>'assetKey';v:=(item->>'expectedVersion')::bigint;t:=(item->>'expiresAt')::timestamptz;
 IF NOT isfinite(t) OR t<=clock_timestamp() OR v>=9007199254740991 THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 SELECT * INTO STRICT p FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 SELECT * INTO STRICT cur FROM w04_official_private.current_listing_revision(k);
 IF cur.version<>v THEN RAISE EXCEPTION 'W04_LISTING_CAS_CONFLICT'; END IF;
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR SHARE;
 IF p.kind='bot' OR g.reviewed_by IS NULL OR g.revoked_at IS NOT NULL OR e.revoked_at IS NOT NULL OR e.inventory_state<>'reserved'
 OR p.grant_id<>g.grant_id OR p.kind<>g.kind
 OR item->>'ownerReviewRef' IN (g.owner_review_ref,g.sale_review_ref)
 OR item->>'saleReviewRef' IN (g.owner_review_ref,g.sale_review_ref)
 OR EXISTS(SELECT 1 FROM w04_official_private.published_sale_grant x WHERE x.asset_key=k AND
  (x.owner_review_ref IN (item->>'ownerReviewRef',item->>'saleReviewRef') OR x.sale_review_ref IN (item->>'ownerReviewRef',item->>'saleReviewRef')))
 OR EXISTS(SELECT 1 FROM w04_official_private.published_sale_grant x WHERE x.asset_key=k AND x.expected_version=v
  AND x.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 -- Independent reviewer may approve a new effective term, no fixed duration.
 INSERT INTO w04_official_private.published_sale_grant(asset_key,expected_version,owner_review_ref,sale_review_ref,expires_at,reviewed_by)
 VALUES(k,v,item->>'ownerReviewRef',item->>'saleReviewRef',t,session_user) RETURNING * INTO n;
 IF NOT w04_official_private.scope_valid(w04_official_private.published_grant_scope(n.grant_id)) THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 RETURN jsonb_build_object('assetKey',k,'grantId',n.grant_id,'state','approved');
END $$;
CREATE FUNCTION w04_official_private.revoke_published_sale_right(k text,id uuid,reason_ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF reason_ref IS NULL OR reason_ref !~ '^[A-Za-z0-9_-]{1,128}$' THEN RAISE EXCEPTION 'W04_REVIEW_SHAPE'; END IF;
 PERFORM 1 FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 UPDATE w04_official_private.published_sale_grant SET revoked_at=clock_timestamp(),revocation_ref=reason_ref
 WHERE asset_key=k AND grant_id=id AND revoked_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 RETURN true;
END $$;
CREATE FUNCTION w04_official_private.pending_published_grant(k text,v bigint) RETURNS uuid
LANGUAGE plpgsql VOLATILE SET search_path='' AS $$
DECLARE id uuid;
BEGIN
 SELECT grant_id INTO id FROM w04_official_private.published_sale_grant
 WHERE asset_key=k AND expected_version=v AND revoked_at IS NULL AND expires_at>clock_timestamp();
 IF id IS NULL THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 RETURN id;
END $$;

-- Independent provider opens a scoped single-use attempt, then records its
-- latest observation. A failed refresh invalidates that grant's old proof.
-- pending=true is for renew/relist, false refreshes the current renewed grant.
CREATE FUNCTION w04_official_private.published_proof_scope(k text,v bigint,pending boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right;cur record;id uuid;attempt uuid:=gen_random_uuid();s jsonb;
BEGIN
 PERFORM 1 FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 SELECT * INTO STRICT cur FROM w04_official_private.current_listing_revision(k);
 IF v IS NULL OR cur.version<>v OR pending IS NULL THEN RAISE EXCEPTION 'W04_LISTING_CAS_CONFLICT'; END IF;
 id:=CASE WHEN pending THEN w04_official_private.pending_published_grant(k,v) ELSE w04_official_private.active_published_grant(k) END;
 IF id IS NULL THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 PERFORM 1 FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 PERFORM 1 FROM w04_official_private.published_sale_grant WHERE grant_id=id FOR SHARE;
 g:=w04_official_private.published_grant_scope(id);
 IF NOT w04_official_private.scope_valid(g) OR g.reviewed_by IS NULL OR NOT EXISTS(
  SELECT 1 FROM w04_official_private.evidence e WHERE e.asset_key=k AND e.revoked_at IS NULL AND e.inventory_state='reserved')
 THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 s:=w04_official_private.scope_json(g);
 INSERT INTO w04_official_private.published_grant_observation(grant_id,listing_version,scope,attempt_id,started_at)
 VALUES(id,v,s,attempt,clock_timestamp()) ON CONFLICT(grant_id) DO UPDATE
 SET listing_version=excluded.listing_version,scope=excluded.scope,attempt_id=excluded.attempt_id,started_at=excluded.started_at,
 source=NULL,observed_at=NULL,gift_slug=NULL,gift_title=NULL;
 RETURN s||jsonb_build_object('attemptId',attempt);
END $$;
CREATE FUNCTION w04_official_private.record_published_ownership(observation jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;id uuid;t timestamptz;src text;g w04_official_private.approved_sale_right;
 p w04_official_private.official_catalog;n w04_official_private.published_sale_grant;
 o w04_official_private.published_grant_observation;cur record;
BEGIN
 IF jsonb_typeof(observation) IS DISTINCT FROM 'object'
 OR observation-ARRAY['scope','source','observedAt','giftSlug','giftTitle']<>'{}'::jsonb
 OR jsonb_typeof(observation->'scope') IS DISTINCT FROM 'object'
 OR jsonb_typeof(observation->'observedAt') IS DISTINCT FROM 'string'
 THEN RAISE EXCEPTION 'W04_PROOF_SHAPE'; END IF;
 k:=observation->'scope'->>'assetKey';id:=(observation->'scope'->>'grantId')::uuid;
 t:=(observation->>'observedAt')::timestamptz;src:=observation->>'source';
 SELECT * INTO STRICT p FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 SELECT * INTO STRICT cur FROM w04_official_private.current_listing_revision(k);
 PERFORM 1 FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 SELECT * INTO STRICT n FROM w04_official_private.published_sale_grant WHERE grant_id=id AND asset_key=k FOR SHARE;
 g:=w04_official_private.published_grant_scope(id);
 IF g.collection_address IS NOT NULL THEN
  PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
 END IF;
 SELECT * INTO STRICT o FROM w04_official_private.published_grant_observation WHERE grant_id=id FOR UPDATE;
 IF NOT w04_official_private.scope_valid(g) OR g.reviewed_by IS NULL OR o.listing_version<>cur.version
 OR (id IS DISTINCT FROM w04_official_private.active_published_grant(k) AND n.expected_version<>cur.version)
 OR (observation->'scope')-'attemptId' IS DISTINCT FROM w04_official_private.scope_json(g)
 OR o.scope IS DISTINCT FROM w04_official_private.scope_json(g)
 OR o.attempt_id::text IS DISTINCT FROM observation->'scope'->>'attemptId' OR o.observed_at IS NOT NULL
 OR t IS NULL OR NOT isfinite(t) OR t<o.started_at OR t>clock_timestamp() OR t<clock_timestamp()-interval '2 minutes'
 OR src IS DISTINCT FROM (CASE WHEN g.collection_address IS NULL THEN 'telegram_creator' ELSE 'ton_chain_direct' END)
 THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 IF (g.kind='gift' AND (observation->>'giftSlug' IS DISTINCT FROM p.media_ref OR observation->>'giftTitle' IS DISTINCT FROM p.name
  OR jsonb_typeof(observation->'giftSlug') IS DISTINCT FROM 'string' OR jsonb_typeof(observation->'giftTitle') IS DISTINCT FROM 'string'))
 OR (g.kind<>'gift' AND (observation ? 'giftSlug' OR observation ? 'giftTitle'))
 THEN RAISE EXCEPTION 'W04_GIFT_PRESENTATION_HOLD'; END IF;
 UPDATE w04_official_private.published_grant_observation SET source=src,observed_at=t,
 gift_slug=observation->>'giftSlug',gift_title=observation->>'giftTitle' WHERE grant_id=id;
 RETURN true;
END $$;

-- Current authorization is derived only from an applied revision, never
-- from a pending grant. Keep original evidence as the inventory/identity
-- anchor; its old legal expiry is not the new authorization's expiry.
CREATE FUNCTION w04_official_private.published_grant_ready(k text,id uuid) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM w04_official_private.official_catalog p
 JOIN w04_official_private.approved_sale_right g USING(asset_key)
 JOIN w04_official_private.evidence e USING(asset_key)
 JOIN w04_official_private.drafts d USING(asset_key)
 JOIN w04_official_private.commercial c USING(asset_key)
 JOIN w04_official_private.listing_hold h USING(asset_key)
 JOIN w04_official_private.published_sale_grant n USING(asset_key)
 JOIN w04_official_private.published_grant_observation o ON o.grant_id=n.grant_id
 WHERE p.asset_key=k AND n.grant_id=id AND n.revoked_at IS NULL AND n.expires_at>clock_timestamp()
 AND g.revoked_at IS NULL AND g.reviewed_by IS NOT NULL AND g.kind<>'bot'
 AND (g.collection_address IS NULL OR EXISTS(SELECT 1 FROM public.telegram_nft_collection_allowlist a
 WHERE a.asset_type=g.kind AND a.network='-239' AND a.collection_address=g.collection_address AND a.enabled AND a.verified_at IS NOT NULL AND a.verified_at<=clock_timestamp()))
 AND o.scope=w04_official_private.scope_json(w04_official_private.published_grant_scope(n.grant_id))
 AND o.source=CASE WHEN g.collection_address IS NULL THEN 'telegram_creator' ELSE 'ton_chain_direct' END
 AND o.observed_at>=o.started_at AND o.observed_at<=clock_timestamp() AND o.observed_at>clock_timestamp()-interval '5 minutes'
 AND e.revoked_at IS NULL AND e.inventory_state='reserved'
 AND e.kind=g.kind AND e.public_handle IS NOT DISTINCT FROM g.public_handle
 AND e.verification_ref=g.verification_id::text AND e.sale_right_ref=g.grant_id::text
 AND d.identity=w04_official_private.identity(e) AND d.verification_ref=e.verification_ref AND d.sale_right_ref=e.sale_right_ref
 AND c.draft_version=d.version AND h.version=d.version AND h.version=p.version AND h.phase='published'
 AND h.public_handle IS NOT DISTINCT FROM g.public_handle AND p.grant_id=g.grant_id AND p.kind=g.kind
 AND ((g.kind='gift' AND o.gift_slug=p.media_ref AND o.gift_title=p.name AND c.media_ref=p.media_ref AND c.name=p.name)
 OR (g.kind<>'gift' AND o.gift_slug IS NULL AND o.gift_title IS NULL AND c.media_ref IS NULL)))
$$;
CREATE OR REPLACE FUNCTION w04_official_private.publication_ready(k text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT CASE WHEN w04_official_private.active_published_grant(k) IS NOT NULL THEN
 NOT EXISTS(SELECT 1 FROM w04_official_private.current_listing_revision(k) r WHERE r.sale_state='delisted')
 AND w04_official_private.published_grant_ready(k,w04_official_private.active_published_grant(k))
 ELSE EXISTS(SELECT 1 FROM w04_official_private.approved_sale_right g
 JOIN w04_official_private.ownership_observation o USING(asset_key)
 JOIN w04_official_private.evidence e USING(asset_key)
 JOIN w04_official_private.drafts d USING(asset_key)
 JOIN w04_official_private.commercial c USING(asset_key)
 JOIN w04_official_private.listing_hold h USING(asset_key)
 WHERE g.asset_key=k AND NOT EXISTS(SELECT 1 FROM w04_official_private.current_listing_revision(k) r WHERE r.sale_state='delisted') AND w04_official_private.scope_valid(g) AND o.scope=w04_official_private.scope_json(g)
 AND o.observed_at<=clock_timestamp() AND o.observed_at>clock_timestamp()-interval '5 minutes'
 AND e.revoked_at IS NULL AND e.verified_until>clock_timestamp() AND e.sale_right_until>clock_timestamp() AND e.inventory_state='reserved'
 AND e.kind=g.kind AND e.public_handle IS NOT DISTINCT FROM g.public_handle
 AND e.verification_ref=g.verification_id::text AND e.sale_right_ref=g.grant_id::text
 AND d.identity=w04_official_private.identity(e) AND d.verification_ref=e.verification_ref AND d.sale_right_ref=e.sale_right_ref
 AND c.draft_version=d.version AND h.version=d.version AND h.public_handle IS NOT DISTINCT FROM g.public_handle
 AND g.reviewed_by IS NOT NULL
 AND ((g.kind='gift' AND o.gift_slug IS NOT NULL AND o.gift_title IS NOT NULL AND c.media_ref=o.gift_slug AND c.name=o.gift_title)
 OR (g.kind<>'gift' AND o.gift_slug IS NULL AND o.gift_title IS NULL AND c.media_ref IS NULL))) END
$$;

CREATE OR REPLACE FUNCTION w04_official_private.change_published_listing(item jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;op text;v bigint;mode text;units bigint;a uuid;
 p w04_official_private.official_catalog;g w04_official_private.approved_sale_right;
 e w04_official_private.evidence;h w04_official_private.listing_hold;
 cur record;id uuid;stock_grant uuid;next_state text;
BEGIN
 PERFORM w04_official_private.authorize(); a:=auth.uid();
 IF jsonb_typeof(item) IS DISTINCT FROM 'object'
 OR jsonb_typeof(item->'assetKey') IS DISTINCT FROM 'string'
 OR jsonb_typeof(item->'expectedVersion') IS DISTINCT FROM 'number'
 OR item->>'expectedVersion' !~ '^[1-9][0-9]{0,15}$'
 OR jsonb_typeof(item->'operation') IS DISTINCT FROM 'string'
 OR item->>'operation' NOT IN ('reprice','delist','renew','relist')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 k:=item->>'assetKey';v:=(item->>'expectedVersion')::bigint;op:=item->>'operation';
 IF v>=9007199254740991 OR item-ARRAY['assetKey','expectedVersion','operation','priceMode','priceUnits']<>'{}'::jsonb
 OR (op<>'reprice' AND (item ? 'priceMode' OR item ? 'priceUnits'))
 OR (op='reprice' AND (jsonb_typeof(item->'priceMode') IS DISTINCT FROM 'string'
  OR item->>'priceMode' NOT IN ('fixed_gram','anchored_usdt')
  OR jsonb_typeof(item->'priceUnits') IS DISTINCT FROM 'string'
  OR item->>'priceUnits' !~ '^[1-9][0-9]{0,18}$'))
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF op='reprice' THEN
  mode:=item->>'priceMode';
  IF (item->>'priceUnits')::numeric>1000000000000000000 THEN RAISE EXCEPTION 'W04_METADATA_SHAPE'; END IF;
  units:=(item->>'priceUnits')::bigint;
  IF units>(CASE mode WHEN 'fixed_gram' THEN 1000000000000000000 ELSE 1000000000000000 END) THEN
   RAISE EXCEPTION 'W04_METADATA_SHAPE';
  END IF;
 END IF;
 -- Delist is a stop-sale action even when an expired/revoked proof or a
 -- legacy stock conflict prevents repricing. It never releases inventory.
 IF op<>'delist' THEN
  PERFORM w04_official_private.lock_admission(ARRAY[k]);
 ELSE
  IF k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$'
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 END IF;
 SELECT * INTO STRICT p FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 SELECT * INTO STRICT cur FROM w04_official_private.current_listing_revision(k);
 IF cur.version<>v OR (op IN ('reprice','delist') AND cur.sale_state<>'listed') OR (op='relist' AND cur.sale_state<>'delisted') THEN RAISE EXCEPTION 'W04_LISTING_CAS_CONFLICT'; END IF;
 IF p.kind='bot' THEN RAISE EXCEPTION 'W04_BOT_HOLD'; END IF;
 next_state:=CASE WHEN op='delist' THEN 'delisted' WHEN op='relist' THEN 'listed' ELSE cur.sale_state END;
 IF op<>'delist' THEN
  SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
  IF g.collection_address IS NOT NULL THEN
   PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
  END IF;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  PERFORM 1 FROM w04_official_private.drafts WHERE asset_key=k FOR SHARE;
  PERFORM 1 FROM w04_official_private.commercial WHERE asset_key=k FOR SHARE;
  SELECT * INTO STRICT h FROM w04_official_private.listing_hold WHERE asset_key=k FOR SHARE;
  PERFORM 1 FROM w04_official_private.ownership_observation WHERE asset_key=k FOR SHARE;
  IF h.phase<>'published' OR h.version<>p.version OR p.grant_id<>g.grant_id THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  IF op IN ('renew','relist') THEN
   id:=w04_official_private.pending_published_grant(k,v);
   PERFORM 1 FROM w04_official_private.published_sale_grant WHERE grant_id=id FOR SHARE;
   PERFORM 1 FROM w04_official_private.published_grant_observation WHERE grant_id=id FOR SHARE;
   IF NOT w04_official_private.published_grant_ready(k,id) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
   mode:=cur.price_mode;units:=cur.price_units;
  ELSE
   PERFORM 1 FROM w04_official_private.published_sale_grant WHERE grant_id=w04_official_private.active_published_grant(k) FOR SHARE;
   PERFORM 1 FROM w04_official_private.published_grant_observation WHERE grant_id=w04_official_private.active_published_grant(k) FOR SHARE;
   IF NOT w04_official_private.publication_ready(k) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
   IF mode=cur.price_mode AND units=cur.price_units THEN RAISE EXCEPTION 'W04_LISTING_CAS_CONFLICT'; END IF;
  END IF;
  -- check_inventory also checks evidence expiry. For a new effective
  -- grant use only the independently validated new expiry/proof on a local
  -- copy, preserving the original reserved evidence and historical refs.
  stock_grant:=coalesce(id,w04_official_private.active_published_grant(k));
  IF stock_grant IS NOT NULL THEN
   SELECT n.expires_at,least(n.expires_at,o.observed_at+interval '5 minutes')
    INTO STRICT e.sale_right_until,e.verified_until
    FROM w04_official_private.published_sale_grant n
    JOIN w04_official_private.published_grant_observation o USING(grant_id) WHERE n.grant_id=stock_grant;
  END IF;
  e.inventory_state:='available'; PERFORM w04_official_private.check_inventory(e);
 ELSE
  mode:=cur.price_mode;units:=cur.price_units;
 END IF;
 INSERT INTO w04_official_private.listing_revision(asset_key,version,operation,price_mode,price_units,changed_by,sale_grant_id)
 VALUES(k,v+1,op,mode,units,a,id);
 IF (op='reprice' AND NOT w04_official_private.publication_ready(k)) OR (op IN ('renew','relist') AND NOT w04_official_private.published_grant_ready(k,id)) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
 PERFORM w04_official_private.authorize();
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN jsonb_build_object('assetKey',k,'version',v+1,'productId',p.product_id,
  'state',next_state,'priceMode',mode,'priceUnits',units::text);
END $$;


-- Default-deny all new functions; re-use the original three NOLOGIN roles.
REVOKE ALL ON FUNCTION w04_official_private.active_published_grant(text),
 w04_official_private.published_grant_scope(uuid),w04_official_private.pending_published_grant(text,bigint),
 w04_official_private.published_grant_ready(text,uuid),
 w04_official_private.approve_published_sale_right(jsonb),w04_official_private.revoke_published_sale_right(text,uuid,text),
 w04_official_private.published_proof_scope(text,bigint,boolean),w04_official_private.record_published_ownership(jsonb)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.approve_published_sale_right(jsonb),
 w04_official_private.revoke_published_sale_right(text,uuid,text) TO w04_official_review_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.published_proof_scope(text,bigint,boolean),
 w04_official_private.record_published_ownership(jsonb) TO w04_official_proof_caller;
COMMIT;
