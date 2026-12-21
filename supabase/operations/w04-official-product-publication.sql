-- Review-only forward candidate after draft repository and admission.
-- No production deployment, login, exposed RPC, public catalog or checkout.
BEGIN;
CREATE ROLE w04_official_proof_caller NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
GRANT USAGE ON SCHEMA w04_official_private TO w04_official_proof_caller;
-- Separate legal review: neither the HTTP administrator nor the observer can
-- issue sale rights. Private reviewer intake/activation requires later approval.
CREATE TABLE w04_official_private.approved_sale_right (
 asset_key text PRIMARY KEY, grant_id uuid NOT NULL UNIQUE, verification_id uuid NOT NULL UNIQUE,
 kind text NOT NULL, public_handle text, owner_subject text NOT NULL,
 collection_address text, identifier text,
 owner_review_ref text NOT NULL CHECK(length(owner_review_ref) BETWEEN 1 AND 128),
 sale_review_ref text NOT NULL CHECK(length(sale_review_ref) BETWEEN 1 AND 128),
 expires_at timestamptz NOT NULL, revoked_at timestamptz,
 CHECK(CASE WHEN kind IN ('username','phone_number','gift') THEN
  asset_key ~ '^ton:nft:0:[0-9a-f]{64}$' AND public_handle IS NULL
  AND owner_subject ~ '^0:[0-9a-f]{64}$' AND owner_subject !~ '^0:0{64}$'
  AND collection_address IS NOT NULL AND collection_address ~ '^0:[0-9a-f]{64}$'
  AND CASE kind WHEN 'username' THEN identifier IS NOT NULL AND identifier ~ '^[a-z][a-z0-9_]{3,31}$'
                WHEN 'phone_number' THEN identifier IS NOT NULL AND identifier ~ '^888[0-9]{8}$'
                ELSE identifier IS NULL END
 WHEN kind IN ('channel','group','bot') THEN
  asset_key ~ CASE WHEN kind='bot' THEN '^telegram:user:[1-9][0-9]{0,18}$' ELSE '^telegram:chat:-[1-9][0-9]{0,18}$' END
  AND public_handle IS NOT NULL AND public_handle ~ '^@[a-z][a-z0-9_]{3,31}$'
  AND owner_subject ~ '^[1-9][0-9]{0,18}$' AND collection_address IS NULL AND identifier IS NULL
 ELSE false END)
);
CREATE TABLE w04_official_private.ownership_observation (
 asset_key text PRIMARY KEY REFERENCES w04_official_private.approved_sale_right(asset_key) ON DELETE RESTRICT,
 scope jsonb NOT NULL, attempt_id uuid NOT NULL UNIQUE, started_at timestamptz NOT NULL,
 source text CHECK(source IN ('ton_chain_direct','telegram_creator')), observed_at timestamptz,
 CHECK((source IS NULL)=(observed_at IS NULL))
);
CREATE TABLE w04_official_private.approved_media (
 asset_key text NOT NULL REFERENCES w04_official_private.approved_sale_right(asset_key) ON DELETE RESTRICT,
 media_ref text NOT NULL CHECK(media_ref ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
 review_ref text NOT NULL CHECK(length(review_ref) BETWEEN 1 AND 128),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, PRIMARY KEY(asset_key,media_ref)
);
ALTER TABLE w04_official_private.listing_hold ADD COLUMN phase text NOT NULL DEFAULT 'held' CHECK(phase IN ('held','published'));
CREATE TABLE w04_official_private.official_catalog (
 asset_key text PRIMARY KEY REFERENCES w04_official_private.listing_hold(asset_key) ON DELETE RESTRICT,
 product_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 kind text NOT NULL, version bigint NOT NULL,
 name text NOT NULL, description text NOT NULL, media_ref text,
 price_mode text NOT NULL, price_units bigint NOT NULL,
 grant_id uuid NOT NULL REFERENCES w04_official_private.approved_sale_right(grant_id) ON DELETE RESTRICT,
 published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE w04_official_private.approved_sale_right ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.ownership_observation ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.approved_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.official_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w04_official_private.approved_sale_right,w04_official_private.ownership_observation,
 w04_official_private.approved_media,w04_official_private.official_catalog
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller;

CREATE FUNCTION w04_official_private.scope_json(g w04_official_private.approved_sale_right) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('assetKey',g.asset_key,'grantId',g.grant_id,'verificationId',g.verification_id,
 'kind',g.kind,'publicHandle',g.public_handle,'ownerSubject',g.owner_subject,'collectionAddress',g.collection_address,'identifier',g.identifier,
 'expiresAt',extract(epoch FROM g.expires_at)::text,'ownerReviewRef',g.owner_review_ref,'saleReviewRef',g.sale_review_ref)
$$;
CREATE FUNCTION w04_official_private.scope_valid(g w04_official_private.approved_sale_right) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT g.asset_key IS NOT NULL AND g.kind<>'bot' AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
 AND (g.collection_address IS NULL OR EXISTS(SELECT 1 FROM public.telegram_nft_collection_allowlist a
 WHERE a.asset_type=g.kind AND a.network='-239' AND a.collection_address=g.collection_address AND a.enabled AND a.verified_at IS NOT NULL AND a.verified_at<=clock_timestamp()))
$$;
CREATE FUNCTION w04_official_private.proof_scope(k text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right; attempt uuid:=gen_random_uuid(); s jsonb;
BEGIN
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 IF NOT w04_official_private.scope_valid(g) THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 s:=w04_official_private.scope_json(g);
 -- Opening a new attempt invalidates previous positive evidence. A failed or
 -- interrupted provider check cannot leave an older proof usable; a late
 -- worker cannot overwrite a newer attempt. No inventory or grant renewal.
 UPDATE w04_official_private.evidence SET verified_until=least(verified_until,clock_timestamp()) WHERE asset_key=k;
 INSERT INTO w04_official_private.ownership_observation(asset_key,scope,attempt_id,started_at)
 VALUES(k,s,attempt,clock_timestamp()) ON CONFLICT(asset_key) DO UPDATE
 SET scope=excluded.scope,attempt_id=excluded.attempt_id,started_at=excluded.started_at,source=NULL,observed_at=NULL;
 RETURN s||jsonb_build_object('attemptId',attempt);
END $$;
-- Only the dedicated server verifier may record a provider observation.
-- Its scope is locked and compared again, preventing in-flight review drift.
CREATE FUNCTION w04_official_private.record_ownership(observation jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right; t timestamptz; src text; pending w04_official_private.ownership_observation;
BEGIN
 IF jsonb_typeof(observation) IS DISTINCT FROM 'object' OR observation-ARRAY['scope','source','observedAt']<>'{}'::jsonb
  OR jsonb_typeof(observation->'scope') IS DISTINCT FROM 'object' OR jsonb_typeof(observation->'observedAt') IS DISTINCT FROM 'string'
 THEN RAISE EXCEPTION 'W04_PROOF_SHAPE'; END IF;
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=observation->'scope'->>'assetKey' FOR SHARE;
 IF g.collection_address IS NOT NULL THEN
  PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g.collection_address FOR SHARE;
 END IF;
 t:=(observation->>'observedAt')::timestamptz;src:=observation->>'source';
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
 UPDATE w04_official_private.ownership_observation SET source=src,observed_at=t WHERE asset_key=g.asset_key;
 RETURN true;
END $$;

-- Keep published custody reserved; the older cancel path cannot release it.
CREATE FUNCTION w04_official_private.protect_published_hold() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.phase='published' THEN RAISE EXCEPTION 'W04_PUBLISHED_HOLD_LOCKED'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER w04_protect_published_hold BEFORE UPDATE OR DELETE ON w04_official_private.listing_hold
 FOR EACH ROW EXECUTE FUNCTION w04_official_private.protect_published_hold();

CREATE FUNCTION w04_official_private.publication_ready(k text) RETURNS boolean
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
 AND (g.kind<>'gift' OR c.media_ref IS NOT NULL)
 AND (c.media_ref IS NULL OR EXISTS(SELECT 1 FROM w04_official_private.approved_media m WHERE m.asset_key=k AND m.media_ref=c.media_ref AND m.revoked_at IS NULL AND m.expires_at>clock_timestamp())))
$$;

CREATE FUNCTION w04_official_private.publish_batch(items jsonb) RETURNS jsonb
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
  PERFORM 1 FROM w04_official_private.approved_media WHERE asset_key=k AND media_ref=c.media_ref FOR SHARE;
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
CREATE FUNCTION w04_official_private.read_publication_batch(keys text[]) RETURNS jsonb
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
 'mediaRef',p.media_ref,'priceMode',p.price_mode,'priceUnits',p.price_units::text,'currency','GRAM','deliveryMode','manual','checkoutEnabled',false) END)
 ORDER BY x.k) INTO result FROM unnest(keys) x(k) LEFT JOIN w04_official_private.official_catalog p ON p.asset_key=x.k;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION w04_official_private.read_commercial_batch(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
 OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT jsonb_agg(jsonb_build_object('assetKey',x.k,'version',d.version,
  'state',CASE WHEN d.asset_key IS NULL THEN 'missing' WHEN h.phase='published' THEN 'listed' WHEN h.asset_key IS NOT NULL THEN 'held' ELSE 'draft' END,
  'metadata',CASE WHEN c.asset_key IS NULL THEN NULL ELSE jsonb_build_object('name',c.name,'description',c.description,
   'mediaRef',c.media_ref,'priceMode',c.price_mode,'priceUnits',c.price_units::text,'draftVersion',c.draft_version) END)
  ORDER BY x.k) INTO result FROM unnest(keys) x(k)
 LEFT JOIN w04_official_private.drafts d ON d.asset_key=x.k
 LEFT JOIN w04_official_private.commercial c ON c.asset_key=d.asset_key
 LEFT JOIN w04_official_private.listing_hold h ON h.asset_key=d.asset_key;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION w04_official_private.scope_json(w04_official_private.approved_sale_right),
 w04_official_private.scope_valid(w04_official_private.approved_sale_right),w04_official_private.proof_scope(text),
 w04_official_private.record_ownership(jsonb),w04_official_private.protect_published_hold(),
 w04_official_private.publication_ready(text),w04_official_private.publish_batch(jsonb),w04_official_private.read_publication_batch(text[])
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.proof_scope(text),w04_official_private.record_ownership(jsonb) TO w04_official_proof_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.publish_batch(jsonb),w04_official_private.read_publication_batch(text[]) TO w04_official_draft_caller;
COMMIT;
