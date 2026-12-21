-- Review-only forward candidate, NOT a migration or deployment instruction.
-- Install only after separate target approval. No existing object is modified.
BEGIN;
DO $guard$ BEGIN
 IF to_regprocedure('public.v4_ops_legacy_root_access(boolean)') IS NULL
 OR to_regclass('public.products') IS NULL OR to_regclass('public.v4_offchain_channels') IS NULL
 OR to_regclass('v4_channel_admin_private.asset_intake') IS NULL
 OR to_regclass('v4_channel_admin_private.asset_manual_publication') IS NULL
 THEN RAISE EXCEPTION 'W04 required inventory/authorization unavailable'; END IF;
END $guard$;
CREATE ROLE w04_official_draft_caller NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
CREATE SCHEMA w04_official_private;
REVOKE ALL ON SCHEMA w04_official_private FROM PUBLIC,anon,authenticated,service_role;
-- Only a future separately approved verifier may populate/revoke this private
-- evidence. It records verified canonical identity AND independent sale right,
-- not user assertions. No evidence issuance API or grant in this candidate.
CREATE TABLE w04_official_private.evidence (
 asset_key text PRIMARY KEY,
 kind text NOT NULL,
 public_handle text UNIQUE,
 verification_ref text NOT NULL CHECK(length(verification_ref) BETWEEN 1 AND 256 AND verification_ref=btrim(verification_ref) AND verification_ref !~ '[[:cntrl:]]'),
 sale_right_ref text NOT NULL CHECK(length(sale_right_ref) BETWEEN 1 AND 256 AND sale_right_ref=btrim(sale_right_ref) AND sale_right_ref !~ '[[:cntrl:]]'),
 verified_until timestamptz NOT NULL,
 sale_right_until timestamptz NOT NULL,
 revoked_at timestamptz,
 inventory_state text NOT NULL CHECK(inventory_state IN ('available','reserved','sold','blocked')),
 CHECK(CASE WHEN kind IN ('username','phone_number','gift') THEN
    asset_key ~ '^ton:nft:(0|-1):[0-9a-f]{64}$' AND public_handle IS NULL
  WHEN kind IN ('channel','group') THEN
    CASE WHEN asset_key ~ '^telegram:chat:-[1-9][0-9]{0,18}$' THEN substring(asset_key FROM 15)::numeric >= -9223372036854775807 ELSE false END AND
    public_handle IS NOT NULL AND public_handle ~ '^@[a-z][a-z0-9_]{3,31}$'
  WHEN kind='bot' THEN
    CASE WHEN asset_key ~ '^telegram:user:[1-9][0-9]{0,18}$' THEN substring(asset_key FROM 15)::numeric <= 9223372036854775807 ELSE false END AND
    public_handle IS NOT NULL AND public_handle ~ '^@[a-z][a-z0-9_]{3,31}$'
  ELSE false END)
);
CREATE TABLE w04_official_private.drafts (
 asset_key text PRIMARY KEY REFERENCES w04_official_private.evidence(asset_key) ON UPDATE RESTRICT ON DELETE RESTRICT,
 identity jsonb NOT NULL, verification_ref text NOT NULL,sale_right_ref text NOT NULL,
 source text NOT NULL DEFAULT 'official' CHECK(source='official'),
 state text NOT NULL DEFAULT 'draft' CHECK(state='draft'),
 version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
 created_by uuid NOT NULL,last_saved_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE w04_official_private.evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA w04_official_private FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller;

-- Existing P3 target-bound sensitive root predicate locks native session/member
-- and checks actual authority. Never copy a source environment UID. No employee
-- grant in this slice; only root with fresh step-up may write drafts.
CREATE FUNCTION w04_official_private.authorize() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR auth.jwt()->>'role' IS DISTINCT FROM 'authenticated'
 OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false'
 OR (auth.jwt()->>'exp') IS NULL
 OR (auth.jwt()->>'exp')::numeric <= extract(epoch FROM clock_timestamp())
 OR public.v4_ops_legacy_root_access(true) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501';
 END IF;
 RETURN true;
END $$;
-- Raw and legacy friendly TON address occupancy compare by canonical bytes.
-- Treat unrecognized non-null legacy addresses as an unresolved inventory gate.
CREATE FUNCTION w04_official_private.legacy_nft_key(a text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
DECLARE b bytea; wc integer;
BEGIN
 IF a ~ '^(0|-1):[0-9a-fA-F]{64}$' THEN RETURN 'ton:nft:'||lower(a); END IF;
 IF a !~ '^[A-Za-z0-9+/_-]{48}$' THEN RETURN NULL; END IF;
 b:=decode(translate(a,'-_','+/'),'base64');
 IF length(b)<>36 OR get_byte(b,0) NOT IN (17,81,145,209) THEN RETURN NULL; END IF;
 wc:=get_byte(b,1);
 IF wc NOT IN (0,255) THEN RETURN NULL; END IF;
 RETURN 'ton:nft:'||CASE WHEN wc=255 THEN '-1' ELSE '0' END||':'||encode(substring(b FROM 3 FOR 32),'hex');
END $$;
CREATE FUNCTION w04_official_private.identity(e w04_official_private.evidence) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('kind',e.kind,'key',e.asset_key) ||
 CASE WHEN e.public_handle IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('publicHandle',e.public_handle) END
$$;
CREATE FUNCTION w04_official_private.check_inventory(e w04_official_private.evidence) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF e.revoked_at IS NOT NULL OR e.verified_until<=clock_timestamp() OR e.sale_right_until<=clock_timestamp()
 OR e.inventory_state<>'available' THEN RAISE EXCEPTION 'W04_EVIDENCE_OR_STOCK_CONFLICT'; END IF;
 IF e.public_handle IS NULL THEN
  IF EXISTS(SELECT 1 FROM public.products p WHERE p.nft_item_address IS NOT NULL
   AND (w04_official_private.legacy_nft_key(p.nft_item_address) IS NULL OR w04_official_private.legacy_nft_key(p.nft_item_address)=e.asset_key))
  OR EXISTS(SELECT 1 FROM public.products p WHERE p.nft_item_address IS NULL AND p.type::text IN ('username','number','phone_number','gift')
   AND coalesce(p.status::text,'') NOT IN ('sold','delisted'))
  THEN RAISE EXCEPTION 'W04_LEGACY_INVENTORY_CONFLICT'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.v4_offchain_channels c WHERE 'telegram:chat:'||c.chat_id=e.asset_key OR '@'||lower(c.username)=e.public_handle)
  OR EXISTS(SELECT 1 FROM v4_channel_admin_private.asset_intake i WHERE i.withdrawn_at IS NULL AND '@'||lower(i.username)=e.public_handle)
  -- Legacy published peer rows have no stable peer id: cannot prove uniqueness
  -- against a renamed peer. Fail closed until a reviewed mapping or withdrawal.
  OR EXISTS(SELECT 1 FROM v4_channel_admin_private.asset_manual_publication m JOIN v4_channel_admin_private.asset_intake i ON i.id=m.intake_id WHERE i.withdrawn_at IS NULL)
  THEN RAISE EXCEPTION 'W04_LEGACY_INVENTORY_CONFLICT'; END IF;
 END IF;
END $$;
-- Take read-compatible table locks only for the category in this short draft
-- transaction. NOWAIT fails rather than deadlocking/queuing legacy sellers.
-- They prevent concurrent legacy inserts/updates until commit, not future
-- sales. Publication must recheck/reserve via a shared inventory gate later.
CREATE FUNCTION w04_official_private.lock_inventory(keys text[]) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM unnest(keys) k WHERE k LIKE 'ton:nft:%') THEN
  LOCK TABLE public.products IN SHARE MODE NOWAIT;
 END IF;
 IF EXISTS(SELECT 1 FROM unnest(keys) k WHERE k LIKE 'telegram:%') THEN
  LOCK TABLE public.v4_offchain_channels,v4_channel_admin_private.asset_intake,v4_channel_admin_private.asset_manual_publication IN SHARE MODE NOWAIT;
 END IF;
END $$;
CREATE FUNCTION w04_official_private.snapshot(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE k text;e w04_official_private.evidence;d w04_official_private.drafts;
 raw jsonb; ev jsonb; evidence_rows jsonb:='[]'; draft_rows jsonb:='[]';
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT x) FROM unnest(keys) x)<>cardinality(keys) THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 PERFORM w04_official_private.lock_inventory(keys);
 FOR k IN SELECT x FROM unnest(keys) x ORDER BY x LOOP
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR SHARE;
  PERFORM w04_official_private.check_inventory(e);
  raw:=CASE WHEN e.public_handle IS NULL THEN jsonb_build_object('kind',e.kind,'nftItemAddress',substring(k FROM 9))
       ELSE jsonb_build_object('kind',e.kind,'peerId',substring(k FROM 15),'publicHandle',e.public_handle) END;
  ev:=jsonb_build_object('identity',raw,'verificationRef',e.verification_ref,'saleRightRef',e.sale_right_ref);
  evidence_rows:=evidence_rows||jsonb_build_array(ev);
  SELECT * INTO d FROM w04_official_private.drafts WHERE asset_key=k FOR UPDATE;
  IF FOUND THEN
   IF d.identity IS DISTINCT FROM w04_official_private.identity(e) OR d.verification_ref<>e.verification_ref
   OR d.sale_right_ref<>e.sale_right_ref OR d.source<>'official' OR d.state<>'draft' THEN RAISE EXCEPTION 'W04_DRAFT_STALE_EVIDENCE'; END IF;
   draft_rows:=draft_rows||jsonb_build_array(jsonb_build_object('evidence',ev,'version',d.version,'source',d.source,'state',d.state,'identityValid',true,'saleRightValid',true));
  END IF;
 END LOOP;
 RETURN jsonb_build_object('verifiedEvidence',evidence_rows,'currentRecords',draft_rows,'blockedIdentities','[]'::jsonb);
END $$;
CREATE FUNCTION w04_official_private.write_batch(changes jsonb,create_new boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item jsonb;k text; keys text[];e w04_official_private.evidence;expected bigint;next_version bigint;ack jsonb:='[]';a uuid;
BEGIN
 PERFORM w04_official_private.authorize(); a:=auth.uid();
 IF create_new IS NULL OR jsonb_typeof(changes) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 IF jsonb_array_length(changes) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT array_agg(x->'draft'->'identity'->>'key') INTO keys FROM jsonb_array_elements(changes) x;
 -- Independent DB caller check, even if the caller bypasses JS. Locks evidence,
 -- legacy occupancy and current versions again; no client supplied permission.
 PERFORM w04_official_private.snapshot(keys);
 FOR item IN SELECT value FROM jsonb_array_elements(changes) ORDER BY value->'draft'->'identity'->>'key' LOOP
  k:=item->'draft'->'identity'->>'key';
  SELECT * INTO STRICT e FROM w04_official_private.evidence WHERE asset_key=k FOR SHARE;
  PERFORM w04_official_private.check_inventory(e);
  IF item->'draft' IS DISTINCT FROM jsonb_build_object('source','official','state','draft','identity',w04_official_private.identity(e),
       'verificationRef',e.verification_ref,'saleRightRef',e.sale_right_ref)
  OR jsonb_typeof(item->'expectedVersion') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'version') IS DISTINCT FROM 'number'
  OR item->>'expectedVersion' !~ '^(0|[1-9][0-9]{0,15})$' OR item->>'version' !~ '^[1-9][0-9]{0,15}$'
  THEN RAISE EXCEPTION 'W04_DRAFT_MISMATCH'; END IF;
  expected:=(item->>'expectedVersion')::bigint; next_version:=(item->>'version')::bigint;
  IF expected>=9007199254740991 OR next_version<>expected+1 OR (create_new AND expected<>0) OR (NOT create_new AND expected<1)
  THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  IF create_new THEN
   INSERT INTO w04_official_private.drafts(asset_key,identity,verification_ref,sale_right_ref,version,created_by,last_saved_by)
   VALUES(k,w04_official_private.identity(e),e.verification_ref,e.sale_right_ref,next_version,a,a);
  ELSE
   UPDATE w04_official_private.drafts SET version=next_version,last_saved_by=a,updated_at=clock_timestamp()
   WHERE asset_key=k AND version=expected AND source='official' AND state='draft' AND identity=w04_official_private.identity(e)
    AND verification_ref=e.verification_ref AND sale_right_ref=e.sale_right_ref;
   IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_CAS_CONFLICT'; END IF;
  END IF;
  ack:=ack||jsonb_build_array(jsonb_build_object('key',k,'previousVersion',expected,'version',next_version));
 END LOOP;
 -- Recheck all rights/expiry and authority before returning ACK; a failure
 -- aborts the entire statement and the transaction, including earlier rows.
 PERFORM w04_official_private.snapshot(keys);
 IF auth.uid() IS DISTINCT FROM a THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN'; END IF;
 RETURN ack;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA w04_official_private FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller;
GRANT USAGE ON SCHEMA w04_official_private TO w04_official_draft_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.authorize(),w04_official_private.snapshot(text[]),w04_official_private.write_batch(jsonb,boolean) TO w04_official_draft_caller;
-- No login or membership for this closed role, no public RPC, no live grant.
COMMIT;
