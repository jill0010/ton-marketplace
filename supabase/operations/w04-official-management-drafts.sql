-- Forward review candidate, after all four original W04 files. No live SQL,
-- migration-ledger modification, public RPC, credentials or business opening.
-- Owner-confirmed separately saved drafts; old one-click upload remains intact.
BEGIN;
CREATE FUNCTION w04_official_private.save_admin_drafts(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE keys text[]; item jsonb; k text; kind_in text; meta jsonb; n text; m text;
 g w04_official_private.approved_sale_right; e w04_official_private.evidence;
 o w04_official_private.ownership_observation; a uuid; save_items jsonb:='[]'; result jsonb;
BEGIN
 PERFORM w04_official_private.authorize(); a:=auth.uid();
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF jsonb_array_length(items) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object'
   OR NOT (item ?& ARRAY['assetKey','kind','expectedVersion','metadata'])
   OR item-ARRAY['assetKey','kind','expectedVersion','metadata','identifier']<>'{}'::jsonb
   OR jsonb_typeof(item->'assetKey') IS DISTINCT FROM 'string'
   OR item->>'assetKey' !~ '^(ton:nft:0:[0-9a-f]{64}|telegram:chat:-[1-9][0-9]{0,18})$'
   OR jsonb_typeof(item->'kind') IS DISTINCT FROM 'string'
   OR item->>'kind' NOT IN ('username','phone_number','gift','channel','group')
   OR jsonb_typeof(item->'expectedVersion') IS DISTINCT FROM 'number'
   OR item->>'expectedVersion' !~ '^(0|[1-9][0-9]{0,15})$'
   OR (item ? 'identifier' AND jsonb_typeof(item->'identifier') IS DISTINCT FROM 'string')
   OR jsonb_typeof(item->'metadata') IS DISTINCT FROM 'object'
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
  IF (item->>'expectedVersion')::bigint>=9007199254740991 THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  meta:=item->'metadata';
  IF NOT (meta ?& ARRAY['description','priceMode','priceUnits'])
   OR meta-ARRAY['description','priceMode','priceUnits']<>'{}'::jsonb
   OR jsonb_typeof(meta->'description') IS DISTINCT FROM 'string'
   OR jsonb_typeof(meta->'priceMode') IS DISTINCT FROM 'string'
   OR jsonb_typeof(meta->'priceUnits') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'W04_METADATA_SHAPE'; END IF;
 END LOOP;
 SELECT array_agg(x->>'assetKey') INTO keys FROM jsonb_array_elements(items) x;
 PERFORM w04_official_private.lock_admission(keys);
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  k:=item->>'assetKey'; kind_in:=item->>'kind'; meta:=item->'metadata';
  SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
  IF g.collection_address IS NOT NULL THEN
   PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
  END IF;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  SELECT * INTO STRICT o FROM w04_official_private.ownership_observation WHERE asset_key=k FOR SHARE;
  IF g.kind<>kind_in OR g.reviewed_by IS NULL OR NOT w04_official_private.scope_valid(g)
   OR o.scope IS DISTINCT FROM w04_official_private.scope_json(g) OR o.observed_at IS NULL
   OR o.observed_at>clock_timestamp() OR o.observed_at<=clock_timestamp()-interval '5 minutes'
   OR e.kind<>g.kind OR e.public_handle IS DISTINCT FROM g.public_handle
   OR e.verification_ref<>g.verification_id::text OR e.sale_right_ref<>g.grant_id::text
   OR e.inventory_state<>'available' OR e.revoked_at IS NOT NULL
   OR e.verified_until<=clock_timestamp() OR e.sale_right_until<=clock_timestamp()
   OR EXISTS(SELECT 1 FROM w04_official_private.listing_hold WHERE asset_key=k)
   OR EXISTS(SELECT 1 FROM w04_official_private.official_catalog WHERE asset_key=k)
  THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  -- Provider/reviewer-derived presentation only. Do not trust client labels.
  m:=NULL;
  CASE kind_in
   WHEN 'username' THEN n:='@'||g.identifier;
   WHEN 'phone_number' THEN n:='+'||g.identifier;
   WHEN 'channel','group' THEN n:=g.public_handle;
   WHEN 'gift' THEN n:=o.gift_title;m:=o.gift_slug;
   ELSE RAISE EXCEPTION 'W04_BOT_HOLD';
  END CASE;
  IF n IS NULL OR (kind_in='gift' AND m IS NULL)
   OR (kind_in<>'gift' AND (o.gift_slug IS NOT NULL OR o.gift_title IS NOT NULL))
   OR (item ? 'identifier' AND item->>'identifier' IS DISTINCT FROM
    CASE kind_in WHEN 'username' THEN g.identifier WHEN 'phone_number' THEN g.identifier WHEN 'gift' THEN o.gift_slug ELSE g.public_handle END)
  THEN RAISE EXCEPTION 'W04_IDENTIFIER_HOLD'; END IF;
  save_items:=save_items||jsonb_build_array(jsonb_build_object('assetKey',k,'expectedVersion',item->'expectedVersion',
   'metadata',meta||jsonb_build_object('name',n,'mediaRef',m)));
 END LOOP;
 -- Existing internal CAS and inventory check; does NOT reserve or publish.
 result:=w04_official_private.save_commercial_batch(save_items);
 PERFORM w04_official_private.authorize();
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN result;
END $$;

-- Management-only exact-key draft state/readback. Expired drafts remain
-- readable for reconciliation, never become sale-authorized by being readable.
CREATE FUNCTION w04_official_private.read_admin_drafts(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
  OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
  OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:0:[0-9a-f]{64}|telegram:chat:-[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT jsonb_agg(jsonb_build_object('assetKey',x.k,'version',d.version,
  'state',CASE WHEN d.asset_key IS NULL THEN 'missing' WHEN p.asset_key IS NOT NULL THEN 'published'
    WHEN h.asset_key IS NOT NULL THEN 'held' ELSE 'draft' END,
  'productId',p.product_id,
  'metadata',CASE WHEN c.asset_key IS NULL OR h.asset_key IS NOT NULL THEN NULL ELSE jsonb_build_object(
   'kind',e.kind,'name',c.name,'description',c.description,'priceMode',c.price_mode,'priceUnits',c.price_units::text,
   'productMetadata',CASE WHEN e.kind='gift' THEN jsonb_build_object('telegram_url','https://t.me/nft/'||c.media_ref) ELSE '{}'::jsonb END) END)
  ORDER BY x.k) INTO result FROM unnest(keys) x(k)
 LEFT JOIN w04_official_private.drafts d ON d.asset_key=x.k
 LEFT JOIN w04_official_private.commercial c ON c.asset_key=d.asset_key
 LEFT JOIN w04_official_private.evidence e ON e.asset_key=d.asset_key
 LEFT JOIN w04_official_private.listing_hold h ON h.asset_key=d.asset_key
 LEFT JOIN w04_official_private.official_catalog p ON p.asset_key=d.asset_key;
 PERFORM w04_official_private.authorize();
 RETURN result;
END $$;

-- Separate publish from a saved draft. Reserve and insert immutable catalogue
-- within ONE transaction. Version advances by 2 (hold+publish); no exposed hold
-- or cancel API, no retry, no mutation of already published catalogue/holds.
CREATE FUNCTION w04_official_private.publish_admin_drafts(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE keys text[]; item jsonb; k text; v bigint; a uuid; publish_items jsonb:='[]'; result jsonb;
 g w04_official_private.approved_sale_right;
BEGIN
 PERFORM w04_official_private.authorize(); a:=auth.uid();
 keys:=w04_official_private.batch_keys(items,false);
 PERFORM w04_official_private.lock_admission(keys);
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  k:=item->>'assetKey';v:=(item->>'expectedVersion')::bigint;
  IF k !~ '^(ton:nft:0:[0-9a-f]{64}|telegram:chat:-[1-9][0-9]{0,18})$' OR v>9007199254740989
   OR EXISTS(SELECT 1 FROM w04_official_private.official_catalog WHERE asset_key=k)
   OR EXISTS(SELECT 1 FROM w04_official_private.listing_hold WHERE asset_key=k)
  THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  -- Follow the established grant -> collection -> evidence -> observation
  -- lock order before acquiring the draft/hold locks in the old routines.
  SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
  IF g.collection_address IS NOT NULL THEN
   PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
  END IF;
  PERFORM 1 FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  PERFORM 1 FROM w04_official_private.ownership_observation WHERE asset_key=k FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  publish_items:=publish_items||jsonb_build_array(jsonb_build_object('assetKey',k,'expectedVersion',v+1));
 END LOOP;
 PERFORM w04_official_private.change_listing_hold(items,true);
 result:=w04_official_private.publish_batch(publish_items);
 PERFORM w04_official_private.authorize();
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION w04_official_private.save_admin_drafts(jsonb),
 w04_official_private.read_admin_drafts(text[]),w04_official_private.publish_admin_drafts(jsonb)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_review_caller,w04_official_proof_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.save_admin_drafts(jsonb),
 w04_official_private.read_admin_drafts(text[]),w04_official_private.publish_admin_drafts(jsonb)
 TO w04_official_draft_caller;
COMMIT;
