-- Review-only forward candidate after w04-official-draft-repository.sql.
-- No public catalog, payment, order, actual deployment or permission activation.
BEGIN;
CREATE TABLE w04_official_private.commercial (
 asset_key text PRIMARY KEY REFERENCES w04_official_private.drafts(asset_key) ON DELETE RESTRICT,
 draft_version bigint NOT NULL CHECK(draft_version BETWEEN 1 AND 9007199254740991),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 255 AND name=btrim(name) AND name !~ '[[:cntrl:]]'),
 description text NOT NULL CHECK(length(description)<=4000 AND replace(replace(description,chr(10),''),chr(9),'') !~ '[[:cntrl:]]'),
 media_ref text CHECK(media_ref ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
 price_mode text NOT NULL CHECK(price_mode IN ('fixed_gram','anchored_usdt')),
 price_units bigint NOT NULL CHECK(price_units BETWEEN 1 AND CASE price_mode WHEN 'fixed_gram' THEN 1000000000000000000 ELSE 1000000000000000 END)
);
-- Holds are private pre-publication inventory, not public listings. Once a
-- later publisher exists, the held->published transition must close cancel.
CREATE TABLE w04_official_private.listing_hold (
 asset_key text PRIMARY KEY REFERENCES w04_official_private.drafts(asset_key) ON DELETE RESTRICT,
 public_handle text UNIQUE,
 version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
 reserved_by uuid NOT NULL, reserved_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- A real row UPDATE (not only an advisory lock) protects transactions with an
-- old REPEATABLE READ snapshot too: PostgreSQL aborts a stale writer. No legacy
-- inventory row or paid order is changed by this synchronization record.
CREATE TABLE w04_official_private.inventory_epoch (
 domain text PRIMARY KEY CHECK(domain IN ('nft','peer')), marker boolean NOT NULL DEFAULT false
);
INSERT INTO w04_official_private.inventory_epoch(domain) VALUES('nft'),('peer');
ALTER TABLE w04_official_private.commercial ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.listing_hold ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.inventory_epoch ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w04_official_private.commercial,w04_official_private.listing_hold,w04_official_private.inventory_epoch
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller;

CREATE FUNCTION w04_official_private.touch_inventory(p_domain text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 UPDATE w04_official_private.inventory_epoch SET marker=NOT marker WHERE domain=p_domain;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_INVENTORY_GATE_MISSING'; END IF;
END $$;
CREATE FUNCTION w04_official_private.lock_admission(keys text[]) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
 OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 -- Same table-lock order as #77. NOWAIT means no bidirectional seller wait.
 PERFORM w04_official_private.lock_inventory(keys);
 -- Do not reserve if the fixed guard set is absent, disabled or replaced.
 IF current_setting('session_replication_role')<>'origin' OR (
  SELECT count(*) FROM pg_catalog.pg_trigger t
  JOIN (VALUES ('public.products'::regclass,'w04_protect_official_nft'),
       ('public.v4_offchain_channels'::regclass,'w04_protect_official_peer'),
       ('v4_channel_admin_private.asset_intake'::regclass,'w04_protect_official_intake'),
       ('v4_channel_admin_private.asset_manual_publication'::regclass,'w04_protect_official_manual')) x(rel,nm)
   ON t.tgrelid=x.rel AND t.tgname=x.nm
  WHERE t.tgfoid='w04_official_private.protect_legacy_inventory()'::regprocedure
   AND t.tgenabled IN ('O','A') AND t.tgtype=21 AND t.tgattr::text='' AND t.tgqual IS NULL
 )<>4 THEN RAISE EXCEPTION 'W04_INVENTORY_GUARD_MISSING'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(keys) k WHERE k LIKE 'ton:nft:%') THEN PERFORM w04_official_private.touch_inventory('nft'); END IF;
 IF EXISTS(SELECT 1 FROM unnest(keys) k WHERE k LIKE 'telegram:%') THEN PERFORM w04_official_private.touch_inventory('peer'); END IF;
END $$;

-- Use AFTER triggers to examine final row values even if a BEFORE trigger
-- rewrote identity. No direct seller route is changed. Ordinary unrelated
-- writes pass; unresolved identity fails only while the corresponding domain
-- has an official hold. Existing ordinary seller lifecycle stays authoritative.
CREATE FUNCTION w04_official_private.protect_legacy_inventory() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text; h text; domain text; unknown_key boolean:=false;
BEGIN
 IF TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='products' THEN
  IF TG_OP='UPDATE' THEN
   IF ROW(NEW.nft_item_address,NEW.type,NEW.status) IS NOT DISTINCT FROM ROW(OLD.nft_item_address,OLD.type,OLD.status) THEN RETURN NEW; END IF;
  END IF;
  domain:='nft';
  IF NEW.nft_item_address IS NOT NULL THEN
   k:=w04_official_private.legacy_nft_key(NEW.nft_item_address);
   unknown_key:=k IS NULL;
  ELSIF NEW.type::text IN ('username','number','phone_number','gift') AND coalesce(NEW.status::text,'') NOT IN ('sold','delisted') THEN
   unknown_key:=true;
  ELSE RETURN NEW; END IF;
 ELSIF TG_TABLE_SCHEMA='public' AND TG_TABLE_NAME='v4_offchain_channels' THEN
  IF TG_OP='UPDATE' THEN
   IF ROW(NEW.chat_id,NEW.username) IS NOT DISTINCT FROM ROW(OLD.chat_id,OLD.username) THEN RETURN NEW; END IF;
  END IF;
  domain:='peer';k:='telegram:chat:'||NEW.chat_id;h:='@'||lower(NEW.username);
  unknown_key:=k IS NULL OR h IS NULL OR k !~ '^telegram:chat:-[1-9][0-9]{0,18}$' OR h !~ '^@[a-z0-9_]{1,32}$';
 ELSIF TG_TABLE_SCHEMA='v4_channel_admin_private' AND TG_TABLE_NAME='asset_intake' THEN
  IF TG_OP='UPDATE' THEN
   IF ROW(NEW.id,NEW.username,NEW.withdrawn_at) IS NOT DISTINCT FROM ROW(OLD.id,OLD.username,OLD.withdrawn_at) THEN RETURN NEW; END IF;
  END IF;
  IF NEW.withdrawn_at IS NOT NULL THEN RETURN NEW; END IF;
  domain:='peer';h:='@'||lower(NEW.username);
  -- Legacy manual publication has no stable peer identity, even if renamed.
  unknown_key:=h IS NULL OR h !~ '^@[a-z0-9_]{1,32}$' OR EXISTS
   (SELECT 1 FROM v4_channel_admin_private.asset_manual_publication m WHERE m.intake_id=NEW.id);
 ELSIF TG_TABLE_SCHEMA='v4_channel_admin_private' AND TG_TABLE_NAME='asset_manual_publication' THEN
  IF TG_OP='UPDATE' THEN
   IF NEW.intake_id IS NOT DISTINCT FROM OLD.intake_id THEN RETURN NEW; END IF;
  END IF;
  domain:='peer';unknown_key:=true;
 ELSE RAISE EXCEPTION 'W04_UNKNOWN_GUARD_TARGET'; END IF;
 PERFORM w04_official_private.touch_inventory(domain);
 IF EXISTS(SELECT 1 FROM w04_official_private.listing_hold x
  WHERE x.asset_key=k OR x.public_handle=h OR
   (unknown_key AND ((domain='nft' AND x.asset_key LIKE 'ton:nft:%') OR (domain='peer' AND x.asset_key LIKE 'telegram:%'))))
 THEN RAISE EXCEPTION 'W04_OFFICIAL_INVENTORY_OCCUPIED' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER w04_protect_official_nft AFTER INSERT OR UPDATE ON public.products
 FOR EACH ROW EXECUTE FUNCTION w04_official_private.protect_legacy_inventory();
CREATE TRIGGER w04_protect_official_peer AFTER INSERT OR UPDATE ON public.v4_offchain_channels
 FOR EACH ROW EXECUTE FUNCTION w04_official_private.protect_legacy_inventory();
CREATE TRIGGER w04_protect_official_intake AFTER INSERT OR UPDATE ON v4_channel_admin_private.asset_intake
 FOR EACH ROW EXECUTE FUNCTION w04_official_private.protect_legacy_inventory();
CREATE TRIGGER w04_protect_official_manual AFTER INSERT OR UPDATE ON v4_channel_admin_private.asset_manual_publication
 FOR EACH ROW EXECUTE FUNCTION w04_official_private.protect_legacy_inventory();

CREATE FUNCTION w04_official_private.batch_keys(items jsonb,commercial boolean) RETURNS text[]
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE item jsonb;keys text[];
BEGIN
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR commercial IS NULL THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF jsonb_array_length(items) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR jsonb_typeof(item->'assetKey') IS DISTINCT FROM 'string'
   OR jsonb_typeof(item->'expectedVersion') IS DISTINCT FROM 'number'
   OR item->>'expectedVersion' !~ '^(0|[1-9][0-9]{0,15})$'
   OR (NOT commercial AND item->>'expectedVersion'='0')
   OR (commercial AND (item-ARRAY['assetKey','expectedVersion','metadata']<>'{}'::jsonb OR jsonb_typeof(item->'metadata') IS DISTINCT FROM 'object'))
   OR (NOT commercial AND item-ARRAY['assetKey','expectedVersion']<>'{}'::jsonb)
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
  IF (item->>'expectedVersion')::bigint>=9007199254740991 THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
 END LOOP;
 SELECT array_agg(x->>'assetKey') INTO keys FROM jsonb_array_elements(items) x;
 RETURN keys;
END $$;

-- All identities/rights are read from the trusted private evidence table.
-- The external API can never submit a draft's proof references, actor or state.
CREATE FUNCTION w04_official_private.save_commercial_batch(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE keys text[]; item jsonb;meta jsonb;k text;expected bigint;v bigint;units bigint;e w04_official_private.evidence;acks jsonb:='[]';
BEGIN
 PERFORM w04_official_private.authorize();
 keys:=w04_official_private.batch_keys(items,true);
 PERFORM w04_official_private.lock_admission(keys);
 PERFORM w04_official_private.snapshot(keys);
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  k:=item->>'assetKey'; expected:=(item->>'expectedVersion')::bigint; v:=expected+1;meta:=item->'metadata';
  IF meta-ARRAY['name','description','mediaRef','priceMode','priceUnits']<>'{}'::jsonb
  OR jsonb_typeof(meta->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(meta->'description') IS DISTINCT FROM 'string'
  OR coalesce(jsonb_typeof(meta->'mediaRef'),'missing') NOT IN ('string','null')
  OR jsonb_typeof(meta->'priceMode') IS DISTINCT FROM 'string' OR jsonb_typeof(meta->'priceUnits') IS DISTINCT FROM 'string'
  OR meta->>'priceUnits' !~ '^[1-9][0-9]{0,18}$'
  THEN RAISE EXCEPTION 'W04_METADATA_SHAPE'; END IF;
  units:=(meta->>'priceUnits')::bigint;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR SHARE;
  IF EXISTS(SELECT 1 FROM w04_official_private.listing_hold WHERE asset_key=k) THEN RAISE EXCEPTION 'W04_OFFICIAL_INVENTORY_OCCUPIED'; END IF;
  PERFORM w04_official_private.write_batch(jsonb_build_array(jsonb_build_object(
   'draft',jsonb_build_object('source','official','state','draft','identity',w04_official_private.identity(e),
    'verificationRef',e.verification_ref,'saleRightRef',e.sale_right_ref),'expectedVersion',expected,'version',v)),expected=0);
  INSERT INTO w04_official_private.commercial(asset_key,draft_version,name,description,media_ref,price_mode,price_units)
   VALUES(k,v,meta->>'name',meta->>'description',meta->>'mediaRef',meta->>'priceMode',units)
   ON CONFLICT(asset_key) DO UPDATE SET draft_version=excluded.draft_version,name=excluded.name,description=excluded.description,
    media_ref=excluded.media_ref,price_mode=excluded.price_mode,price_units=excluded.price_units;
  acks:=acks||jsonb_build_array(jsonb_build_object('assetKey',k,'version',v,'state','draft'));
 END LOOP;
 PERFORM w04_official_private.snapshot(keys);
 RETURN acks;
END $$;

-- Reserve/cancel a PRIVATE hold only, no public product/status/order writes.
-- A single version CAS on the draft protects metadata and admission together.
CREATE FUNCTION w04_official_private.change_listing_hold(items jsonb,hold boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE keys text[]; item jsonb;k text;expected bigint;v bigint;e w04_official_private.evidence;d w04_official_private.drafts;
 c w04_official_private.commercial;h w04_official_private.listing_hold;acks jsonb:='[]';a uuid;
BEGIN
 PERFORM w04_official_private.authorize();a:=auth.uid();
 IF hold IS NULL THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 keys:=w04_official_private.batch_keys(items,false);
 PERFORM w04_official_private.lock_admission(keys);
 IF hold THEN PERFORM w04_official_private.snapshot(keys); END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  k:=item->>'assetKey'; expected:=(item->>'expectedVersion')::bigint; v:=expected+1;
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
  SELECT * INTO STRICT d FROM w04_official_private.drafts WHERE asset_key=k FOR UPDATE;
  SELECT * INTO STRICT c FROM w04_official_private.commercial WHERE asset_key=k FOR UPDATE;
  SELECT * INTO h FROM w04_official_private.listing_hold WHERE asset_key=k FOR UPDATE;
  IF d.version<>expected OR c.draft_version<>expected OR d.source<>'official' OR d.state<>'draft' THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  IF hold THEN
   IF h.asset_key IS NOT NULL THEN RAISE EXCEPTION 'W04_OFFICIAL_INVENTORY_OCCUPIED'; END IF;
   PERFORM w04_official_private.check_inventory(e);
   IF d.identity IS DISTINCT FROM w04_official_private.identity(e) OR d.verification_ref<>e.verification_ref OR d.sale_right_ref<>e.sale_right_ref
   THEN RAISE EXCEPTION 'W04_DRAFT_STALE_EVIDENCE'; END IF;
   INSERT INTO w04_official_private.listing_hold(asset_key,public_handle,version,reserved_by) VALUES(k,e.public_handle,v,a);
   UPDATE w04_official_private.evidence SET inventory_state='reserved' WHERE asset_key=k AND inventory_state='available';
   IF NOT FOUND THEN RAISE EXCEPTION 'W04_EVIDENCE_OR_STOCK_CONFLICT'; END IF;
  ELSE
   IF h.asset_key IS NULL OR h.version<>expected OR e.inventory_state<>'reserved' THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
   DELETE FROM w04_official_private.listing_hold WHERE asset_key=k AND version=expected;
   UPDATE w04_official_private.evidence SET inventory_state=CASE WHEN revoked_at IS NULL AND verified_until>clock_timestamp()
    AND sale_right_until>clock_timestamp() THEN 'available' ELSE 'blocked' END WHERE asset_key=k AND inventory_state='reserved';
  END IF;
  UPDATE w04_official_private.drafts SET version=v,last_saved_by=a,updated_at=clock_timestamp() WHERE asset_key=k AND version=expected;
  IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  UPDATE w04_official_private.commercial SET draft_version=v WHERE asset_key=k AND draft_version=expected;
  IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  acks:=acks||jsonb_build_array(jsonb_build_object('assetKey',k,'version',v,'state',CASE WHEN hold THEN 'held' ELSE 'draft' END));
 END LOOP;
 -- Check all rights again before the transaction returns its ACK.
 IF hold AND EXISTS(SELECT 1 FROM w04_official_private.evidence WHERE asset_key=ANY(keys)
  AND (revoked_at IS NOT NULL OR verified_until<=clock_timestamp() OR sale_right_until<=clock_timestamp() OR inventory_state<>'reserved'))
 THEN RAISE EXCEPTION 'W04_EVIDENCE_OR_STOCK_CONFLICT'; END IF;
 PERFORM w04_official_private.authorize();
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN acks;
END $$;
-- Exact-key read for trusted edits and unknown-COMMIT reconciliation.
-- No raw proof refs, actor identifiers, public metadata exposure or automatic retry.
CREATE FUNCTION w04_official_private.read_commercial_batch(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
 OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT jsonb_agg(jsonb_build_object('assetKey',x.k,'version',d.version,
  'state',CASE WHEN d.asset_key IS NULL THEN 'missing' WHEN h.asset_key IS NOT NULL THEN 'held' ELSE 'draft' END,
  'metadata',CASE WHEN c.asset_key IS NULL THEN NULL ELSE jsonb_build_object('name',c.name,'description',c.description,
   'mediaRef',c.media_ref,'priceMode',c.price_mode,'priceUnits',c.price_units::text,'draftVersion',c.draft_version) END)
  ORDER BY x.k) INTO result FROM unnest(keys) x(k)
 LEFT JOIN w04_official_private.drafts d ON d.asset_key=x.k
 LEFT JOIN w04_official_private.commercial c ON c.asset_key=d.asset_key
 LEFT JOIN w04_official_private.listing_hold h ON h.asset_key=d.asset_key;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION w04_official_private.touch_inventory(text),w04_official_private.lock_admission(text[]),
 w04_official_private.protect_legacy_inventory(),w04_official_private.batch_keys(jsonb,boolean),
 w04_official_private.save_commercial_batch(jsonb),w04_official_private.change_listing_hold(jsonb,boolean),w04_official_private.read_commercial_batch(text[])
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.save_commercial_batch(jsonb),w04_official_private.change_listing_hold(jsonb,boolean),w04_official_private.read_commercial_batch(text[]) TO w04_official_draft_caller;
-- No real role binding, grants to public API users, publication flag or payment.
COMMIT;
