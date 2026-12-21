-- Review-only forward candidate after w04-official-product-publication.sql.
-- Owner-approved scope correction: one upload transaction, no manual media,
-- no administrator draft/hold/second publish. Prior W04 backing tables are
-- reused internally; no historical migration rewrite or actual installation.
BEGIN;
CREATE ROLE w04_official_review_caller NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
GRANT USAGE ON SCHEMA w04_official_private TO w04_official_review_caller;
REVOKE ALL ON w04_official_private.approved_sale_right,w04_official_private.approved_media FROM w04_official_review_caller;
ALTER TABLE w04_official_private.approved_sale_right ADD COLUMN reviewed_by name, ADD COLUMN revocation_ref text;
CREATE UNIQUE INDEX w04_approved_handle_unique ON w04_official_private.approved_sale_right(public_handle) WHERE public_handle IS NOT NULL;
CREATE UNIQUE INDEX w04_approved_identifier_unique ON w04_official_private.approved_sale_right(kind,identifier) WHERE identifier IS NOT NULL;
-- Only provider-derived canonical gift presentation is stored, never bytes,
-- arbitrary URLs, uploader-supplied media, or a separate media approval.
ALTER TABLE w04_official_private.ownership_observation
 ADD COLUMN gift_slug text CHECK(gift_slug ~ '^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$'),
 ADD COLUMN gift_title text CHECK(gift_title ~ '^[A-Za-z][A-Za-z0-9 ''’-]{0,100} #[0-9]{1,12}$'),
 ADD CONSTRAINT w04_gift_presentation_pair CHECK((gift_slug IS NULL)=(gift_title IS NULL));

-- Private reviewer records independent, already reviewed asset scope and legal
-- sale right. No separate admin application or approval HTTP action.
CREATE FUNCTION w04_official_private.approve_admission(g jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n w04_official_private.approved_sale_right; t timestamptz;k text;kind_in text;
BEGIN
 IF jsonb_typeof(g) IS DISTINCT FROM 'object' OR g-ARRAY['assetKey','kind','publicHandle','ownerSubject','collectionAddress','identifier','ownerReviewRef','saleReviewRef','expiresAt']<>'{}'::jsonb
 OR NOT (g ?& ARRAY['assetKey','kind','publicHandle','ownerSubject','collectionAddress','identifier','ownerReviewRef','saleReviewRef','expiresAt'])
 OR jsonb_typeof(g->'assetKey') IS DISTINCT FROM 'string' OR jsonb_typeof(g->'kind') IS DISTINCT FROM 'string'
 OR jsonb_typeof(g->'ownerSubject') IS DISTINCT FROM 'string'
 OR coalesce(jsonb_typeof(g->'publicHandle'),'missing') NOT IN ('string','null')
 OR coalesce(jsonb_typeof(g->'collectionAddress'),'missing') NOT IN ('string','null')
 OR coalesce(jsonb_typeof(g->'identifier'),'missing') NOT IN ('string','null')
 OR jsonb_typeof(g->'ownerReviewRef') IS DISTINCT FROM 'string' OR jsonb_typeof(g->'saleReviewRef') IS DISTINCT FROM 'string'
 OR g->>'ownerReviewRef' !~ '^[A-Za-z0-9_-]{1,128}$' OR g->>'saleReviewRef' !~ '^[A-Za-z0-9_-]{1,128}$'
 OR g->>'ownerReviewRef'=g->>'saleReviewRef'
 OR jsonb_typeof(g->'expiresAt') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'W04_REVIEW_SHAPE'; END IF;
 t:=(g->>'expiresAt')::timestamptz;k:=g->>'assetKey';kind_in:=g->>'kind';
 IF kind_in NOT IN ('username','phone_number','gift','channel','group') OR NOT isfinite(t) OR t<=clock_timestamp()
 THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 IF EXISTS(SELECT 1 FROM w04_official_private.evidence WHERE asset_key=k) THEN RAISE EXCEPTION 'W04_REVIEW_EXISTING_EVIDENCE'; END IF;
 IF g->>'collectionAddress' IS NOT NULL THEN
  PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g->>'collectionAddress' FOR SHARE;
 END IF;
 INSERT INTO w04_official_private.approved_sale_right(asset_key,grant_id,verification_id,kind,public_handle,owner_subject,
 collection_address,identifier,owner_review_ref,sale_review_ref,expires_at,reviewed_by)
 VALUES(k,gen_random_uuid(),gen_random_uuid(),kind_in,g->>'publicHandle',g->>'ownerSubject',g->>'collectionAddress',g->>'identifier',
 g->>'ownerReviewRef',g->>'saleReviewRef',t,session_user) RETURNING * INTO n;
 IF NOT w04_official_private.scope_valid(n) THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 RETURN jsonb_build_object('assetKey',n.asset_key,'grantId',n.grant_id,'state','approved');
END $$;
-- Private exact read, including for unknown-COMMIT reconciliation. No media.
CREATE FUNCTION w04_official_private.read_review_status(k text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right;
BEGIN
 SELECT * INTO g FROM w04_official_private.approved_sale_right WHERE asset_key=k;
 RETURN jsonb_build_object('assetKey',k,'kind',g.kind,'scope',CASE WHEN g.asset_key IS NULL THEN NULL ELSE w04_official_private.scope_json(g) END,
 'revoked',g.revoked_at IS NOT NULL);
END $$;
CREATE FUNCTION w04_official_private.revoke_admission(k text,expected_grant uuid,reason_ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF reason_ref IS NULL OR reason_ref !~ '^[A-Za-z0-9_-]{1,128}$' THEN RAISE EXCEPTION 'W04_REVIEW_SHAPE'; END IF;
 UPDATE w04_official_private.approved_sale_right SET revoked_at=clock_timestamp(),revocation_ref=reason_ref
 WHERE asset_key=k AND grant_id=expected_grant AND revoked_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 UPDATE w04_official_private.evidence SET revoked_at=coalesce(revoked_at,clock_timestamp()),verified_until=least(verified_until,clock_timestamp()),
 inventory_state=CASE WHEN inventory_state='available' THEN 'blocked' ELSE inventory_state END WHERE asset_key=k;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION w04_official_private.proof_scope(k text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right; attempt uuid:=gen_random_uuid(); s jsonb;
BEGIN
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 IF g.reviewed_by IS NULL OR NOT w04_official_private.scope_valid(g) THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 s:=w04_official_private.scope_json(g);
 -- Opening a new attempt invalidates previous positive evidence. A failed or
 -- interrupted provider check cannot leave an older proof usable; a late
 -- worker cannot overwrite a newer attempt. No inventory or grant renewal.
 UPDATE w04_official_private.evidence SET verified_until=least(verified_until,clock_timestamp()) WHERE asset_key=k;
 INSERT INTO w04_official_private.ownership_observation(asset_key,scope,attempt_id,started_at)
 VALUES(k,s,attempt,clock_timestamp()) ON CONFLICT(asset_key) DO UPDATE
 SET scope=excluded.scope,attempt_id=excluded.attempt_id,started_at=excluded.started_at,source=NULL,observed_at=NULL,gift_slug=NULL,gift_title=NULL;
 RETURN s||jsonb_build_object('attemptId',attempt);
END $$;
-- Only the dedicated server verifier may record a provider observation.
-- Its scope is locked and compared again, preventing in-flight review drift.
CREATE OR REPLACE FUNCTION w04_official_private.record_ownership(observation jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right; t timestamptz; src text; pending w04_official_private.ownership_observation;
BEGIN
 IF jsonb_typeof(observation) IS DISTINCT FROM 'object' OR observation-ARRAY['scope','source','observedAt','giftSlug','giftTitle']<>'{}'::jsonb
  OR jsonb_typeof(observation->'scope') IS DISTINCT FROM 'object' OR jsonb_typeof(observation->'observedAt') IS DISTINCT FROM 'string'
 THEN RAISE EXCEPTION 'W04_PROOF_SHAPE'; END IF;
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=observation->'scope'->>'assetKey' FOR SHARE;
 IF g.collection_address IS NOT NULL THEN
  PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
 END IF;
 t:=(observation->>'observedAt')::timestamptz;src:=observation->>'source';
 IF g.reviewed_by IS NULL THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 IF g.kind='gift' THEN
  IF jsonb_typeof(observation->'giftSlug') IS DISTINCT FROM 'string' OR jsonb_typeof(observation->'giftTitle') IS DISTINCT FROM 'string'
  OR observation->>'giftTitle' !~ '^[A-Za-z][A-Za-z0-9 ''’-]{0,100} #[0-9]{1,12}$'
  OR observation->>'giftSlug' !~ '^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$'
  OR observation->>'giftSlug' <> regexp_replace(lower(split_part(observation->>'giftTitle',' #',1)),'[^a-z0-9]','','g')||'-'||split_part(observation->>'giftTitle',' #',2)
  THEN RAISE EXCEPTION 'W04_GIFT_PRESENTATION_HOLD'; END IF;
 ELSIF observation ? 'giftSlug' OR observation ? 'giftTitle' THEN RAISE EXCEPTION 'W04_GIFT_PRESENTATION_HOLD'; END IF;

 IF NOT w04_official_private.scope_valid(g) OR (observation->'scope')-'attemptId' IS DISTINCT FROM w04_official_private.scope_json(g)
 OR src IS DISTINCT FROM (CASE WHEN g.collection_address IS NULL THEN 'telegram_creator' ELSE 'ton_chain_direct' END)
 OR t>clock_timestamp() OR t<clock_timestamp()-interval '2 minutes' THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 -- Serialize refreshes by evidence key. Never replace an existing grant,
 -- clear revocation or restore sold/blocked stock.
 INSERT INTO w04_official_private.evidence(asset_key,kind,public_handle,verification_ref,sale_right_ref,verified_until,sale_right_until,inventory_state)
 VALUES(g.asset_key,g.kind,g.public_handle,g.verification_id::text,g.grant_id::text,least(g.expires_at,t+interval '5 minutes'),g.expires_at,'available')
 ON CONFLICT(asset_key) DO UPDATE SET verified_until=excluded.verified_until,sale_right_until=excluded.sale_right_until
 WHERE evidence.kind=excluded.kind AND evidence.public_handle IS NOT DISTINCT FROM excluded.public_handle
 AND evidence.verification_ref=excluded.verification_ref AND evidence.sale_right_ref=excluded.sale_right_ref AND evidence.revoked_at IS NULL
 AND evidence.inventory_state IN ('available','reserved');
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_PROOF_EVIDENCE_HOLD'; END IF;
 SELECT * INTO STRICT pending FROM w04_official_private.ownership_observation WHERE asset_key=g.asset_key FOR UPDATE;
 IF pending.observed_at IS NOT NULL OR pending.attempt_id::text IS DISTINCT FROM observation->'scope'->>'attemptId'
 OR pending.scope IS DISTINCT FROM w04_official_private.scope_json(g) OR t<pending.started_at
 THEN RAISE EXCEPTION 'W04_PROOF_STALE'; END IF;
 UPDATE w04_official_private.ownership_observation SET source=src,observed_at=t,gift_slug=observation->>'giftSlug',gift_title=observation->>'giftTitle' WHERE asset_key=g.asset_key;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION w04_official_private.publication_ready(k text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM w04_official_private.approved_sale_right g
 JOIN w04_official_private.ownership_observation o USING(asset_key)
 JOIN w04_official_private.evidence e USING(asset_key)
 JOIN w04_official_private.drafts d USING(asset_key)
 JOIN w04_official_private.commercial c USING(asset_key)
 JOIN w04_official_private.listing_hold h USING(asset_key)
 WHERE g.asset_key=k AND w04_official_private.scope_valid(g) AND o.scope=w04_official_private.scope_json(g)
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

CREATE OR REPLACE FUNCTION w04_official_private.publish_batch(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE keys text[]; item jsonb;k text;v bigint;e w04_official_private.evidence;
 c w04_official_private.commercial;g w04_official_private.approved_sale_right;h w04_official_private.listing_hold; p uuid; a uuid;acks jsonb:='[]';
BEGIN
 PERFORM w04_official_private.authorize();a:=auth.uid();
 keys:=w04_official_private.batch_keys(items,false);
 PERFORM w04_official_private.lock_admission(keys);
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  k:=item->>'assetKey';v:=(item->>'expectedVersion')::bigint;
  SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
  IF g.collection_address IS NOT NULL THEN
   PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
  END IF;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  PERFORM 1 FROM w04_official_private.drafts WHERE asset_key=k AND version=v FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  SELECT * INTO STRICT c FROM w04_official_private.commercial WHERE asset_key=k FOR UPDATE;
  SELECT * INTO STRICT h FROM w04_official_private.listing_hold WHERE asset_key=k FOR UPDATE;
  PERFORM 1 FROM w04_official_private.ownership_observation WHERE asset_key=k FOR SHARE;
  IF h.phase<>'held' OR h.version<>v OR NOT w04_official_private.publication_ready(k) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  -- Reuse the existing inventory check on a local copy, never release stock.
  e.inventory_state:='available'; PERFORM w04_official_private.check_inventory(e);
  INSERT INTO w04_official_private.official_catalog(asset_key,kind,version,name,description,media_ref,price_mode,price_units,grant_id)
   VALUES(k,g.kind,v+1,c.name,c.description,c.media_ref,c.price_mode,c.price_units,g.grant_id) RETURNING product_id INTO p;
  UPDATE w04_official_private.drafts SET version=v+1,last_saved_by=a,updated_at=clock_timestamp() WHERE asset_key=k AND version=v;
  UPDATE w04_official_private.commercial SET draft_version=v+1 WHERE asset_key=k AND draft_version=v;
  UPDATE w04_official_private.listing_hold SET version=v+1,phase='published' WHERE asset_key=k AND version=v;
  acks:=acks||jsonb_build_array(jsonb_build_object('assetKey',k,'version',v+1,'state','listed','productId',p));
 END LOOP;
 IF EXISTS(SELECT 1 FROM unnest(keys) q WHERE NOT w04_official_private.publication_ready(q)) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
 PERFORM w04_official_private.authorize();
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN acks;
END $$;
-- Read only the immutable publication projection; revoked/stale proof never
-- makes an asset purchasable or releases it into ordinary seller inventory.
CREATE OR REPLACE FUNCTION w04_official_private.read_publication_batch(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
 OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT jsonb_agg(jsonb_build_object('assetKey',x.k,'version',p.version,'productId',p.product_id,
 'state',CASE WHEN p.asset_key IS NULL THEN 'missing' WHEN w04_official_private.publication_ready(x.k) THEN 'listed' ELSE 'unavailable' END,
 'product',CASE WHEN p.asset_key IS NULL THEN NULL ELSE jsonb_build_object('id',p.product_id,'type',p.kind,'name',p.name,'description',p.description,
 'productMetadata',CASE WHEN p.kind='gift' AND p.media_ref ~ '^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$' THEN jsonb_build_object('telegram_url','https://t.me/nft/'||p.media_ref) ELSE '{}'::jsonb END,'priceMode',p.price_mode,'priceUnits',p.price_units::text,'currency','GRAM','deliveryMode','manual','checkoutEnabled',false) END)
 ORDER BY x.k) INTO result FROM unnest(keys) x(k) LEFT JOIN w04_official_private.official_catalog p ON p.asset_key=x.k;
 RETURN result;
END $$;
-- The only root upload mutation. The three existing storage steps stay
-- private and share the caller's single transaction; none is independently
-- callable by the admin role after this forward candidate.
CREATE FUNCTION w04_official_private.upload_and_publish_batch(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE keys text[];item jsonb;k text;meta jsonb;g w04_official_private.approved_sale_right;
 e w04_official_private.evidence;o w04_official_private.ownership_observation;
 n text;m text;save_items jsonb:='[]';hold_items jsonb:='[]';publish_items jsonb:='[]';
BEGIN
 PERFORM w04_official_private.authorize();
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF jsonb_array_length(items) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR NOT (item ?& ARRAY['assetKey','kind','metadata'])
  OR item-ARRAY['assetKey','kind','metadata','identifier']<>'{}'::jsonb
  OR (item ? 'identifier' AND jsonb_typeof(item->'identifier') IS DISTINCT FROM 'string')
  OR jsonb_typeof(item->'assetKey') IS DISTINCT FROM 'string'
  OR item->>'assetKey' !~ '^(ton:nft:0:[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$'
  OR jsonb_typeof(item->'kind') IS DISTINCT FROM 'string'
  OR item->>'kind' NOT IN ('username','phone_number','gift','channel','group','bot')
  OR jsonb_typeof(item->'metadata') IS DISTINCT FROM 'object'
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
  IF item->>'kind'='bot' THEN RAISE EXCEPTION 'W04_BOT_HOLD'; END IF;
  meta:=item->'metadata';
  IF NOT (meta ?& ARRAY['description','priceMode','priceUnits']) OR meta-ARRAY['description','priceMode','priceUnits']<>'{}'::jsonb
  OR jsonb_typeof(meta->'description') IS DISTINCT FROM 'string'
  OR jsonb_typeof(meta->'priceMode') IS DISTINCT FROM 'string' OR jsonb_typeof(meta->'priceUnits') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'W04_METADATA_SHAPE'; END IF;
 END LOOP;
 SELECT array_agg(x->>'assetKey') INTO keys FROM jsonb_array_elements(items) x;
 IF (SELECT count(DISTINCT k0) FROM unnest(keys) k0)<>cardinality(keys) THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 PERFORM w04_official_private.lock_admission(keys);
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  k:=item->>'assetKey';meta:=item->'metadata';
  SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
  IF g.collection_address IS NOT NULL THEN
   PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
  END IF;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  SELECT * INTO STRICT o FROM w04_official_private.ownership_observation WHERE asset_key=k FOR SHARE;
  IF g.reviewed_by IS NULL OR g.kind IS DISTINCT FROM item->>'kind' OR NOT w04_official_private.scope_valid(g)
   OR o.scope IS DISTINCT FROM w04_official_private.scope_json(g) OR o.observed_at IS NULL
   OR o.observed_at>clock_timestamp() OR o.observed_at<=clock_timestamp()-interval '5 minutes'
   OR e.revoked_at IS NOT NULL OR e.verified_until<=clock_timestamp() OR e.sale_right_until<=clock_timestamp()
   OR e.inventory_state<>'available'
  THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  m:=NULL;
  CASE g.kind
   WHEN 'username' THEN n:='@'||g.identifier;
   WHEN 'phone_number' THEN n:='+'||g.identifier;
   WHEN 'channel','group' THEN n:=g.public_handle;
   WHEN 'gift' THEN n:=o.gift_title;m:=o.gift_slug;
   ELSE RAISE EXCEPTION 'W04_PUBLICATION_HOLD';
  END CASE;
  -- A human-friendly locator is not authority. Bind it to the current
  -- independently reviewed/observed identity while holding the same locks
  -- as publication; a stale or mismatched alias rolls back the whole batch.
  IF item ? 'identifier' AND item->>'identifier' IS DISTINCT FROM
   (CASE g.kind WHEN 'username' THEN g.identifier WHEN 'phone_number' THEN g.identifier
     WHEN 'gift' THEN o.gift_slug ELSE g.public_handle END)
  THEN RAISE EXCEPTION 'W04_IDENTIFIER_HOLD'; END IF;
  IF n IS NULL OR (g.kind='gift' AND m IS NULL) THEN RAISE EXCEPTION 'W04_PUBLICATION_HOLD'; END IF;
  save_items:=save_items||jsonb_build_array(jsonb_build_object('assetKey',k,'expectedVersion',0,'metadata',
    meta||jsonb_build_object('name',n,'mediaRef',m)));
  hold_items:=hold_items||jsonb_build_array(jsonb_build_object('assetKey',k,'expectedVersion',1));
  publish_items:=publish_items||jsonb_build_array(jsonb_build_object('assetKey',k,'expectedVersion',2));
 END LOOP;
 PERFORM w04_official_private.save_commercial_batch(save_items);
 PERFORM w04_official_private.change_listing_hold(hold_items,true);
 RETURN w04_official_private.publish_batch(publish_items);
END $$;
REVOKE ALL ON FUNCTION w04_official_private.approve_admission(jsonb),w04_official_private.read_review_status(text),
 w04_official_private.revoke_admission(text,uuid,text),w04_official_private.upload_and_publish_batch(jsonb)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.approve_admission(jsonb),w04_official_private.read_review_status(text),
 w04_official_private.revoke_admission(text,uuid,text) TO w04_official_review_caller;
REVOKE EXECUTE ON FUNCTION w04_official_private.snapshot(text[]),w04_official_private.write_batch(jsonb,boolean),
 w04_official_private.save_commercial_batch(jsonb),w04_official_private.read_commercial_batch(text[]),
 w04_official_private.change_listing_hold(jsonb,boolean),w04_official_private.publish_batch(jsonb)
 FROM w04_official_draft_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.upload_and_publish_batch(jsonb) TO w04_official_draft_caller;
-- Only the upload verifier may open this restricted attempt. Lock the
-- same evidence row as publication BEFORE checking inventory; an uploader
-- racing a previously committed listing must not invalidate its proof.
CREATE FUNCTION w04_official_private.proof_scope_for_upload(k text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right;e w04_official_private.evidence;
BEGIN
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 IF g.reviewed_by IS NULL OR NOT w04_official_private.scope_valid(g) THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 SELECT * INTO e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
 IF (FOUND AND (e.inventory_state<>'available' OR e.revoked_at IS NOT NULL))
 OR EXISTS(SELECT 1 FROM w04_official_private.official_catalog WHERE asset_key=k)
 OR EXISTS(SELECT 1 FROM w04_official_private.listing_hold WHERE asset_key=k)
 THEN RAISE EXCEPTION 'W04_UPLOAD_ALREADY_OCCUPIED'; END IF;
 RETURN w04_official_private.proof_scope(k);
END $$;
REVOKE ALL ON FUNCTION w04_official_private.proof_scope_for_upload(text)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_review_caller,w04_official_proof_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.proof_scope_for_upload(text) TO w04_official_proof_caller;
-- Exact, root-authorized lookup, not a catalogue search or proof issuance.
-- Return only canonical keys; gift observations are just locator hints and
-- will be freshly verified before the existing atomic upload transaction.
CREATE FUNCTION w04_official_private.resolve_upload_identifiers(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item jsonb; k text; ident text; matches text[]; acks jsonb:='[]';
BEGIN
 PERFORM w04_official_private.authorize();
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF jsonb_array_length(items) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item-ARRAY['kind','identifier']<>'{}'::jsonb
   OR jsonb_typeof(item->'kind') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'identifier') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
  k:=item->>'kind';ident:=item->>'identifier';
  IF NOT (CASE k WHEN 'username' THEN ident ~ '^[a-z][a-z0-9_]{3,31}$'
   WHEN 'phone_number' THEN ident ~ '^888[0-9]{8}$'
   WHEN 'channel' THEN ident ~ '^@[a-z][a-z0-9_]{3,31}$'
   WHEN 'group' THEN ident ~ '^@[a-z][a-z0-9_]{3,31}$'
   WHEN 'gift' THEN ident ~ '^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$' ELSE false END)
  THEN RAISE EXCEPTION 'W04_IDENTIFIER_HOLD'; END IF;
  SELECT array_agg(x.asset_key) INTO matches FROM (
   SELECT g.asset_key FROM w04_official_private.approved_sale_right g
   LEFT JOIN w04_official_private.ownership_observation o USING(asset_key)
   WHERE g.kind=k AND g.reviewed_by IS NOT NULL AND w04_official_private.scope_valid(g)
   AND (CASE k WHEN 'username' THEN g.identifier=ident WHEN 'phone_number' THEN g.identifier=ident
     WHEN 'gift' THEN o.gift_slug=ident AND o.observed_at IS NOT NULL AND o.scope=w04_official_private.scope_json(g)
     ELSE g.public_handle=ident END)
   LIMIT 2
  ) x;
  IF coalesce(cardinality(matches),0)>1 THEN RAISE EXCEPTION 'W04_IDENTIFIER_HOLD'; END IF;
  acks:=acks||jsonb_build_array(jsonb_build_object('kind',k,'identifier',ident,'assetKey',matches[1]));
 END LOOP;
 PERFORM w04_official_private.authorize();
 RETURN acks;
END $$;
REVOKE ALL ON FUNCTION w04_official_private.resolve_upload_identifiers(jsonb)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.resolve_upload_identifiers(jsonb) TO w04_official_draft_caller;
COMMIT;
