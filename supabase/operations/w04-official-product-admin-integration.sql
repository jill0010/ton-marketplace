-- Review-only forward candidate after w04-official-product-publication.sql.
-- No real login, membership, route, publication or activation.
BEGIN;
CREATE ROLE w04_official_review_caller NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION;
GRANT USAGE ON SCHEMA w04_official_private TO w04_official_review_caller;
CREATE TABLE w04_official_private.admission_request (
 asset_key text PRIMARY KEY, kind text NOT NULL, requested_by uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(CASE WHEN kind IN ('username','phone_number','gift') THEN asset_key ~ '^ton:nft:0:[0-9a-f]{64}$'
 WHEN kind IN ('channel','group') THEN asset_key ~ '^telegram:chat:-[1-9][0-9]{0,18}$'
 WHEN kind='bot' THEN asset_key ~ '^telegram:user:[1-9][0-9]{0,18}$' ELSE false END)
);
-- Bounded private quarantine; reference generated from actual bytes, not URL.
CREATE TABLE w04_official_private.media_submission (
 asset_key text REFERENCES w04_official_private.admission_request(asset_key) ON DELETE RESTRICT,
 media_ref text NOT NULL, content_type text NOT NULL CHECK(content_type IN ('image/png','image/jpeg','image/webp')),
 content bytea NOT NULL CHECK(octet_length(content) BETWEEN 12 AND 262144),
 submitted_by uuid NOT NULL, submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(asset_key,media_ref), CHECK(media_ref='sha256_'||encode(sha256(content),'hex'))
);
ALTER TABLE w04_official_private.admission_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE w04_official_private.media_submission ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w04_official_private.admission_request,w04_official_private.media_submission
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
REVOKE ALL ON w04_official_private.approved_sale_right,w04_official_private.approved_media FROM w04_official_review_caller;
ALTER TABLE w04_official_private.approved_sale_right ADD COLUMN reviewed_by name, ADD COLUMN revocation_ref text;
ALTER TABLE w04_official_private.approved_media ADD COLUMN reviewed_by name, ADD COLUMN revocation_ref text;
CREATE UNIQUE INDEX w04_approved_handle_unique ON w04_official_private.approved_sale_right(public_handle) WHERE public_handle IS NOT NULL;
CREATE UNIQUE INDEX w04_approved_identifier_unique ON w04_official_private.approved_sale_right(kind,identifier) WHERE identifier IS NOT NULL;
CREATE FUNCTION w04_official_private.request_admission_batch(items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;k text;kind_in text;a uuid;existing text;acks jsonb:='[]';
BEGIN
 PERFORM w04_official_private.authorize();a:=auth.uid();
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR jsonb_array_length(items) NOT BETWEEN 1 AND 50
 OR (SELECT count(DISTINCT x->>'assetKey') FROM jsonb_array_elements(items) x)<>jsonb_array_length(items)
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(items) ORDER BY value->>'assetKey' LOOP
  IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR r-ARRAY['assetKey','kind']<>'{}'::jsonb
  OR jsonb_typeof(r->'assetKey') IS DISTINCT FROM 'string' OR jsonb_typeof(r->'kind') IS DISTINCT FROM 'string'
  THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
  k:=r->>'assetKey';kind_in:=r->>'kind';
  INSERT INTO w04_official_private.admission_request(asset_key,kind,requested_by) VALUES(k,kind_in,a)
   ON CONFLICT(asset_key) DO NOTHING;
  SELECT kind INTO STRICT existing FROM w04_official_private.admission_request WHERE asset_key=k FOR UPDATE;
  IF existing<>kind_in THEN RAISE EXCEPTION 'W04_ADMISSION_CONFLICT'; END IF;
  acks:=acks||jsonb_build_array(jsonb_build_object('assetKey',k,'kind',kind_in,'submitted',true));
 END LOOP;
 PERFORM w04_official_private.authorize(); RETURN acks;
END $$;
CREATE FUNCTION w04_official_private.submit_media(k text,mime text,encoded text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b bytea;ref text;existing_mime text;a uuid;kind_in text;
BEGIN
 PERFORM w04_official_private.authorize();a:=auth.uid();
 SELECT kind INTO STRICT kind_in FROM w04_official_private.admission_request WHERE asset_key=k FOR UPDATE;
 IF kind_in='bot' OR mime IS NULL OR mime NOT IN ('image/png','image/jpeg','image/webp') OR encoded IS NULL
 OR length(encoded) NOT BETWEEN 16 AND 349528 OR encoded !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RAISE EXCEPTION 'W04_MEDIA_HOLD'; END IF;
 b:=decode(encoded,'base64');
 IF octet_length(b) NOT BETWEEN 12 AND 262144 OR replace(encode(b,'base64'),chr(10),'')<>encoded
 OR NOT (CASE mime WHEN 'image/png' THEN substring(b FROM 1 FOR 8)=decode('89504e470d0a1a0a','hex')
 WHEN 'image/jpeg' THEN substring(b FROM 1 FOR 3)=decode('ffd8ff','hex') AND substring(b FROM octet_length(b)-1 FOR 2)=decode('ffd9','hex')
 WHEN 'image/webp' THEN substring(b FROM 1 FOR 4)=convert_to('RIFF','UTF8') AND substring(b FROM 9 FOR 4)=convert_to('WEBP','UTF8')
 ELSE false END) THEN RAISE EXCEPTION 'W04_MEDIA_HOLD'; END IF;
 ref:='sha256_'||encode(sha256(b),'hex');
 SELECT content_type INTO existing_mime FROM w04_official_private.media_submission WHERE asset_key=k AND media_ref=ref;
 IF FOUND THEN
  IF existing_mime<>mime THEN RAISE EXCEPTION 'W04_MEDIA_HOLD'; END IF;
 ELSE
  IF (SELECT count(*) FROM w04_official_private.media_submission WHERE asset_key=k)>=3 THEN RAISE EXCEPTION 'W04_MEDIA_LIMIT'; END IF;
  INSERT INTO w04_official_private.media_submission(asset_key,media_ref,content_type,content,submitted_by) VALUES(k,ref,mime,b,a);
 END IF;
 PERFORM w04_official_private.authorize();
 RETURN jsonb_build_object('assetKey',k,'mediaRef',ref,'submitted',true);
END $$;
CREATE FUNCTION w04_official_private.read_admission_batch(keys text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 PERFORM w04_official_private.authorize();
 IF keys IS NULL OR cardinality(keys) NOT BETWEEN 1 AND 50 OR array_position(keys,NULL) IS NOT NULL
 OR (SELECT count(DISTINCT k) FROM unnest(keys) k)<>cardinality(keys)
 OR EXISTS(SELECT 1 FROM unnest(keys) k WHERE k !~ '^(ton:nft:0:[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$')
 THEN RAISE EXCEPTION 'W04_BATCH_SHAPE'; END IF;
 SELECT jsonb_agg(jsonb_build_object('assetKey',x.k,'kind',q.kind,'state',CASE
  WHEN q.asset_key IS NULL THEN 'missing' WHEN q.kind='bot' THEN 'bot_hold'
  WHEN g.asset_key IS NULL THEN 'pending' WHEN g.reviewed_by IS NULL OR NOT w04_official_private.scope_valid(g) THEN 'unavailable'
  WHEN e.revoked_at IS NOT NULL OR e.inventory_state IN ('sold','blocked') THEN 'unavailable'
  WHEN e.verification_ref=g.verification_id::text AND e.sale_right_ref=g.grant_id::text
   AND e.verified_until>clock_timestamp() AND e.sale_right_until>clock_timestamp()
   AND o.scope=w04_official_private.scope_json(g) AND o.observed_at>clock_timestamp()-interval '5 minutes' AND o.observed_at<=clock_timestamp()
  THEN 'verified' ELSE 'approved' END,
  'media',coalesce((SELECT jsonb_agg(jsonb_build_object('mediaRef',s.media_ref,'contentType',s.content_type,
   'state',CASE WHEN m.media_ref IS NULL THEN 'pending' WHEN m.revoked_at IS NOT NULL OR m.expires_at<=clock_timestamp()
    OR NOT w04_official_private.scope_valid(g) THEN 'unavailable' ELSE 'approved' END) ORDER BY s.media_ref)
   FROM w04_official_private.media_submission s LEFT JOIN w04_official_private.approved_media m USING(asset_key,media_ref)
   WHERE s.asset_key=x.k),'[]'::jsonb)) ORDER BY x.k) INTO r
 FROM unnest(keys) x(k) LEFT JOIN w04_official_private.admission_request q ON q.asset_key=x.k
 LEFT JOIN w04_official_private.approved_sale_right g ON g.asset_key=x.k
 LEFT JOIN w04_official_private.evidence e ON e.asset_key=x.k
 LEFT JOIN w04_official_private.ownership_observation o ON o.asset_key=x.k;
 RETURN r;
END $$;

-- Separate trusted reviewer records an already independently reviewed decision.
-- Neither admin HTTP nor the provider verifier can invoke these functions.
CREATE FUNCTION w04_official_private.approve_admission(g jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q w04_official_private.admission_request; n w04_official_private.approved_sale_right; t timestamptz;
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
 t:=(g->>'expiresAt')::timestamptz;
 SELECT * INTO STRICT q FROM w04_official_private.admission_request WHERE asset_key=g->>'assetKey' FOR UPDATE;
 IF q.kind<>g->>'kind' OR q.kind='bot' OR NOT isfinite(t) OR t<=clock_timestamp() THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 IF EXISTS(SELECT 1 FROM w04_official_private.evidence WHERE asset_key=q.asset_key) THEN RAISE EXCEPTION 'W04_REVIEW_EXISTING_EVIDENCE'; END IF;
 IF g->>'collectionAddress' IS NOT NULL THEN
  PERFORM 1 FROM public.telegram_nft_collection_allowlist WHERE network='-239' AND collection_address=g->>'collectionAddress' FOR SHARE;
 END IF;
 INSERT INTO w04_official_private.approved_sale_right(asset_key,grant_id,verification_id,kind,public_handle,owner_subject,
 collection_address,identifier,owner_review_ref,sale_review_ref,expires_at,reviewed_by)
 VALUES(q.asset_key,gen_random_uuid(),gen_random_uuid(),q.kind,g->>'publicHandle',g->>'ownerSubject',g->>'collectionAddress',g->>'identifier',
 g->>'ownerReviewRef',g->>'saleReviewRef',t,session_user) RETURNING * INTO n;
 IF NOT w04_official_private.scope_valid(n) THEN RAISE EXCEPTION 'W04_REVIEW_HOLD'; END IF;
 RETURN jsonb_build_object('assetKey',n.asset_key,'grantId',n.grant_id,'state','approved');
END $$;
-- Exact private read for reviewer reconciliation, never routed to the admin.
CREATE FUNCTION w04_official_private.read_review_status(k text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q w04_official_private.admission_request; g w04_official_private.approved_sale_right;
BEGIN
 SELECT * INTO STRICT q FROM w04_official_private.admission_request WHERE asset_key=k;
 SELECT * INTO g FROM w04_official_private.approved_sale_right WHERE asset_key=k;
 RETURN jsonb_build_object('assetKey',q.asset_key,'kind',q.kind,'scope',CASE WHEN g.asset_key IS NULL THEN NULL ELSE w04_official_private.scope_json(g) END,
 'revoked',g.revoked_at IS NOT NULL,
 'media',coalesce((SELECT jsonb_agg(jsonb_build_object('mediaRef',s.media_ref,'contentType',s.content_type,'approved',m.media_ref IS NOT NULL,'revoked',m.revoked_at IS NOT NULL) ORDER BY s.media_ref)
 FROM w04_official_private.media_submission s LEFT JOIN w04_official_private.approved_media m USING(asset_key,media_ref) WHERE s.asset_key=k),'[]'::jsonb));
END $$;
CREATE FUNCTION w04_official_private.read_media_for_review(k text,ref text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s w04_official_private.media_submission;
BEGIN
 SELECT * INTO STRICT s FROM w04_official_private.media_submission WHERE asset_key=k AND media_ref=ref;
 RETURN jsonb_build_object('assetKey',s.asset_key,'mediaRef',s.media_ref,'contentType',s.content_type,'contentBase64',replace(encode(s.content,'base64'),chr(10),''));
END $$;
CREATE FUNCTION w04_official_private.approve_media(k text,ref text,expected_grant uuid,review_ref text,t timestamptz) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g w04_official_private.approved_sale_right; s w04_official_private.media_submission;
BEGIN
 SELECT * INTO STRICT g FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 SELECT * INTO STRICT s FROM w04_official_private.media_submission WHERE asset_key=k AND media_ref=ref FOR SHARE;
 IF g.reviewed_by IS NULL OR NOT w04_official_private.scope_valid(g) OR g.grant_id IS DISTINCT FROM expected_grant
 OR review_ref IS NULL OR review_ref !~ '^[A-Za-z0-9_-]{1,128}$' OR t IS NULL OR NOT isfinite(t) OR t<=clock_timestamp() OR t>g.expires_at
 THEN RAISE EXCEPTION 'W04_MEDIA_REVIEW_HOLD'; END IF;
 INSERT INTO w04_official_private.approved_media(asset_key,media_ref,review_ref,expires_at,reviewed_by)
 VALUES(k,s.media_ref,review_ref,t,session_user);
 RETURN jsonb_build_object('assetKey',k,'mediaRef',s.media_ref,'state','approved');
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
CREATE FUNCTION w04_official_private.revoke_media(k text,ref text,reason_ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF reason_ref IS NULL OR reason_ref !~ '^[A-Za-z0-9_-]{1,128}$' THEN RAISE EXCEPTION 'W04_REVIEW_SHAPE'; END IF;
 UPDATE w04_official_private.approved_media SET revoked_at=clock_timestamp(),revocation_ref=reason_ref
 WHERE asset_key=k AND media_ref=ref AND revoked_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_MEDIA_REVIEW_HOLD'; END IF;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION w04_official_private.publication_ready(k text) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM w04_official_private.approved_sale_right g
 JOIN w04_official_private.admission_request q USING(asset_key)
 JOIN w04_official_private.ownership_observation o USING(asset_key)
 JOIN w04_official_private.evidence e USING(asset_key)
 JOIN w04_official_private.drafts d USING(asset_key)
 JOIN w04_official_private.commercial c USING(asset_key)
 JOIN w04_official_private.listing_hold h USING(asset_key)
 WHERE g.asset_key=k AND g.reviewed_by IS NOT NULL AND q.kind=g.kind AND w04_official_private.scope_valid(g) AND o.scope=w04_official_private.scope_json(g)
 AND o.observed_at<=clock_timestamp() AND o.observed_at>clock_timestamp()-interval '5 minutes'
 AND e.revoked_at IS NULL AND e.verified_until>clock_timestamp() AND e.sale_right_until>clock_timestamp() AND e.inventory_state='reserved'
 AND e.kind=g.kind AND e.public_handle IS NOT DISTINCT FROM g.public_handle
 AND e.verification_ref=g.verification_id::text AND e.sale_right_ref=g.grant_id::text
 AND d.identity=w04_official_private.identity(e) AND d.verification_ref=e.verification_ref AND d.sale_right_ref=e.sale_right_ref
 AND c.draft_version=d.version AND h.version=d.version AND h.public_handle IS NOT DISTINCT FROM g.public_handle
 AND (g.kind<>'gift' OR c.media_ref IS NOT NULL)
 AND (c.media_ref IS NULL OR EXISTS(SELECT 1 FROM w04_official_private.approved_media m JOIN w04_official_private.media_submission s USING(asset_key,media_ref) WHERE m.asset_key=k AND m.media_ref=c.media_ref AND m.reviewed_by IS NOT NULL AND m.revoked_at IS NULL AND m.expires_at>clock_timestamp())))
$$;

REVOKE ALL ON FUNCTION w04_official_private.request_admission_batch(jsonb),w04_official_private.submit_media(text,text,text),
 w04_official_private.read_admission_batch(text[]),w04_official_private.approve_admission(jsonb),w04_official_private.read_review_status(text),w04_official_private.read_media_for_review(text,text),
 w04_official_private.approve_media(text,text,uuid,text,timestamptz),w04_official_private.revoke_admission(text,uuid,text),w04_official_private.revoke_media(text,text,text)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_proof_caller,w04_official_review_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.request_admission_batch(jsonb),w04_official_private.submit_media(text,text,text),
 w04_official_private.read_admission_batch(text[]) TO w04_official_draft_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.approve_admission(jsonb),w04_official_private.read_review_status(text),w04_official_private.read_media_for_review(text,text),
 w04_official_private.approve_media(text,text,uuid,text,timestamptz),w04_official_private.revoke_admission(text,uuid,text),w04_official_private.revoke_media(text,text,text)
 TO w04_official_review_caller;
COMMIT;
