-- Forward-only review candidate after the four original W04 operations.
-- No live deployment, public checkout, order changes, grant renewal or relist.
BEGIN;
CREATE TABLE w04_official_private.listing_revision (
 asset_key text NOT NULL REFERENCES w04_official_private.official_catalog(asset_key) ON DELETE RESTRICT,
 version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
 operation text NOT NULL CHECK(operation IN ('reprice','delist')),
 price_mode text NOT NULL CHECK(price_mode IN ('fixed_gram','anchored_usdt')),
 price_units bigint NOT NULL CHECK(price_units BETWEEN 1 AND CASE price_mode WHEN 'fixed_gram' THEN 1000000000000000000 ELSE 1000000000000000 END),
 changed_by uuid NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(asset_key,version)
);
ALTER TABLE w04_official_private.listing_revision ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w04_official_private.listing_revision FROM PUBLIC,anon,authenticated,service_role,
 w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;

-- The original catalogue is the immutable initial version. Current state and
-- price use the last append-only revision, never overwrite an order snapshot.
CREATE FUNCTION w04_official_private.current_listing_revision(k text)
RETURNS TABLE(version bigint, sale_state text, price_mode text, price_units bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(r.version,p.version),
 CASE WHEN r.operation='delist' THEN 'delisted' ELSE 'listed' END,
 coalesce(r.price_mode,p.price_mode),coalesce(r.price_units,p.price_units)
 FROM w04_official_private.official_catalog p
 LEFT JOIN LATERAL (
  SELECT x.* FROM w04_official_private.listing_revision x
  WHERE x.asset_key=p.asset_key ORDER BY x.version DESC LIMIT 1
 ) r ON true WHERE p.asset_key=k
$$;

-- Preserve the existing readiness gate for first publication; explicitly
-- delisted assets fail it even if the old grant/proof is currently valid.
CREATE OR REPLACE FUNCTION w04_official_private.publication_ready(k text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM w04_official_private.approved_sale_right g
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
 OR (g.kind<>'gift' AND o.gift_slug IS NULL AND o.gift_title IS NULL AND c.media_ref IS NULL)))
$$;

-- Single-asset CAS. The existing stock gate also serializes fixed-domain
-- legacy inventory writers. No row in the original grant/hold/catalogue,
-- commercial, draft or order tables is updated by the lifecycle operation.
CREATE FUNCTION w04_official_private.change_published_listing(item jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;op text;v bigint;mode text;units bigint;a uuid;
 p w04_official_private.official_catalog;g w04_official_private.approved_sale_right;
 e w04_official_private.evidence;h w04_official_private.listing_hold;
 cur record;
BEGIN
 PERFORM w04_official_private.authorize(); a:=auth.uid();
 IF jsonb_typeof(item) IS DISTINCT FROM 'object'
 OR jsonb_typeof(item->'assetKey') IS DISTINCT FROM 'string'
 OR jsonb_typeof(item->'expectedVersion') IS DISTINCT FROM 'number'
 OR item->>'expectedVersion' !~ '^[1-9][0-9]{0,15}$'
 OR jsonb_typeof(item->'operation') IS DISTINCT FROM 'string'
 OR item->>'operation' NOT IN ('reprice','delist')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 k:=item->>'assetKey';v:=(item->>'expectedVersion')::bigint;op:=item->>'operation';
 IF v>=9007199254740991 OR item-ARRAY['assetKey','expectedVersion','operation','priceMode','priceUnits']<>'{}'::jsonb
 OR (op='delist' AND (item ? 'priceMode' OR item ? 'priceUnits'))
 OR (op='reprice' AND (jsonb_typeof(item->'priceMode') IS DISTINCT FROM 'string'
  OR item->>'priceMode' NOT IN ('fixed_gram','anchored_usdt')
  OR jsonb_typeof(item->'priceUnits') IS DISTINCT FROM 'string'
  OR item->>'priceUnits' !~ '^[1-9][0-9]{0,18}$'))
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF op='reprice' THEN
  mode:=item->>'priceMode';units:=(item->>'priceUnits')::bigint;
  IF units>(CASE mode WHEN 'fixed_gram' THEN 1000000000000000000 ELSE 1000000000000000 END) THEN
   RAISE EXCEPTION 'W04_METADATA_SHAPE';
  END IF;
 END IF;
 -- Delist is a stop-sale action even when an expired/revoked proof or a
 -- legacy stock conflict prevents repricing. It never releases inventory.
 IF op='reprice' THEN
  PERFORM w04_official_private.lock_admission(ARRAY[k]);
 ELSE
  IF k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$'
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 END IF;
 SELECT * INTO STRICT p FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 SELECT * INTO STRICT cur FROM w04_official_private.current_listing_revision(k);
 IF cur.version<>v OR cur.sale_state<>'listed' THEN RAISE EXCEPTION 'W04_LISTING_CAS_CONFLICT'; END IF;
 IF p.kind='bot' THEN RAISE EXCEPTION 'W04_BOT_HOLD'; END IF;
 IF op='reprice' THEN
  SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
  IF g.collection_address IS NOT NULL THEN
   PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
  END IF;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  PERFORM 1 FROM w04_official_private.drafts WHERE asset_key=k FOR SHARE;
  PERFORM 1 FROM w04_official_private.commercial WHERE asset_key=k FOR SHARE;
  SELECT * INTO STRICT h FROM w04_official_private.listing_hold WHERE asset_key=k FOR SHARE;
  PERFORM 1 FROM w04_official_private.ownership_observation WHERE asset_key=k FOR SHARE;
  IF h.phase<>'published' OR h.version<>p.version OR p.grant_id<>g.grant_id
   OR NOT w04_official_private.publication_ready(k) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  -- Local copy only; the actual evidence stays reserved.
  e.inventory_state:='available'; PERFORM w04_official_private.check_inventory(e);
 ELSE
  mode:=cur.price_mode;units:=cur.price_units;
 END IF;
 INSERT INTO w04_official_private.listing_revision(asset_key,version,operation,price_mode,price_units,changed_by)
 VALUES(k,v+1,op,mode,units,a);
 IF op='reprice' AND NOT w04_official_private.publication_ready(k) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
 PERFORM w04_official_private.authorize();
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN jsonb_build_object('assetKey',k,'version',v+1,'productId',p.product_id,
  'state',CASE op WHEN 'delist' THEN 'delisted' ELSE 'listed' END,'priceMode',mode,'priceUnits',units::text);
END $$;

-- Compatibility: keep the exact legacy read-listings response contract.
-- Explicit delisting maps to unavailable; the new management list distinguishes it.
CREATE OR REPLACE FUNCTION w04_official_private.read_publication_batch(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
 OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT jsonb_agg(jsonb_build_object('assetKey',x.k,'version',r.version,'productId',p.product_id,
 'state',CASE WHEN p.asset_key IS NULL THEN 'missing' WHEN w04_official_private.publication_ready(x.k) THEN 'listed' ELSE 'unavailable' END,
 'product',CASE WHEN p.asset_key IS NULL THEN NULL ELSE jsonb_build_object('id',p.product_id,'type',p.kind,'name',p.name,'description',p.description,
 'productMetadata',CASE WHEN p.kind='gift' AND p.media_ref ~ '^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$' THEN jsonb_build_object('telegram_url','https://t.me/nft/'||p.media_ref) ELSE '{}'::jsonb END,'priceMode',r.price_mode,'priceUnits',r.price_units::text,'currency','GRAM','deliveryMode','manual','checkoutEnabled',false) END)
 ORDER BY x.k) INTO result FROM unnest(keys) x(k) LEFT JOIN w04_official_private.official_catalog p ON p.asset_key=x.k LEFT JOIN LATERAL w04_official_private.current_listing_revision(x.k) r ON true;
 RETURN result;
END $$;

-- Keyset paging, one bounded query, no raw owner, reviewer, proof, grant IDs
-- or arbitrary client-selected columns. A draft and product share an asset key.
CREATE FUNCTION w04_official_private.list_admin_products(after_key text,page_size integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF page_size IS NULL OR page_size NOT BETWEEN 1 AND 50 OR (after_key IS NOT NULL AND
 after_key !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 WITH page AS MATERIALIZED (
  SELECT d.asset_key,d.version,d.identity,c.name,c.description,c.media_ref,c.price_mode,c.price_units,
   h.phase,p.product_id,p.kind,p.name AS published_name,p.description AS published_description,p.media_ref AS published_media
  FROM w04_official_private.drafts d
  LEFT JOIN w04_official_private.commercial c USING(asset_key)
  LEFT JOIN w04_official_private.listing_hold h USING(asset_key)
  LEFT JOIN w04_official_private.official_catalog p USING(asset_key)
  WHERE after_key IS NULL OR d.asset_key>after_key ORDER BY d.asset_key LIMIT page_size+1
 ), selected AS MATERIALIZED (SELECT * FROM page ORDER BY asset_key LIMIT page_size)
 SELECT jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object(
  'assetKey',s.asset_key,'kind',coalesce(s.kind,s.identity->>'kind'),
  'productId',s.product_id,'version',coalesce(r.version,s.version),
  'state',CASE WHEN s.product_id IS NOT NULL THEN
   CASE WHEN r.sale_state='delisted' THEN 'delisted' WHEN w04_official_private.publication_ready(s.asset_key) THEN 'listed' ELSE 'unavailable' END
   WHEN s.phase='held' OR s.phase='published' THEN 'held' ELSE 'draft' END,
  'name',coalesce(s.published_name,s.name),'description',coalesce(s.published_description,s.description),
  'priceMode',coalesce(r.price_mode,s.price_mode),'priceUnits',coalesce(r.price_units,s.price_units)::text,
  'productMetadata',CASE WHEN coalesce(s.kind,s.identity->>'kind')='gift' AND
   coalesce(s.published_media,s.media_ref) ~ '^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$'
   THEN jsonb_build_object('telegram_url','https://t.me/nft/'||coalesce(s.published_media,s.media_ref)) ELSE '{}'::jsonb END,
  'checkoutEnabled',false) ORDER BY s.asset_key),'[]'::jsonb),
  'nextCursor',CASE WHEN (SELECT count(*) FROM page)>page_size THEN max(s.asset_key) ELSE NULL END)
 INTO result FROM selected s LEFT JOIN LATERAL w04_official_private.current_listing_revision(s.asset_key) r ON true;
 PERFORM w04_official_private.authorize();
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION w04_official_private.current_listing_revision(text),
 w04_official_private.change_published_listing(jsonb),w04_official_private.list_admin_products(text,integer)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.change_published_listing(jsonb),w04_official_private.list_admin_products(text,integer)
 TO w04_official_draft_caller;
COMMIT;
