-- REVIEW ONLY. Candidate native W04 authorization body. No live application,
-- grant, role creation, shared Auth or funds change. Original W04 SQL intact.
-- An approved target transaction must separately verify the exact preimage
-- and intended environment; this review file always rolls back.
BEGIN;
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p
  WHERE p.oid=pg_catalog.to_regprocedure('w04_official_private.authorize()')
   AND p.proowner='postgres'::regrole AND p.prosecdef AND p.provolatile='v'
   AND p.prorettype='boolean'::regtype AND p.proconfig=ARRAY['search_path=""']::text[] AND p.prolang=(SELECT oid FROM pg_catalog.pg_language WHERE lanname='plpgsql')
   AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex')='39c7968de0ee7a8157f71b07195df3b5e62ad36ffa4f446af9b69a90fd817578')
 THEN RAISE EXCEPTION 'W04_NATIVE_AUTHORIZATION_PREIMAGE_HOLD'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION w04_official_private.authorize() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb; sid uuid; uid_now uuid; a auth.sessions; m v4_ops_private.members; f v4_ops_private.fast_sessions;
BEGIN
 -- W04-only mandatory native factor and wallet binding. The original
 -- legacy sensitive-root predicate below remains necessary, never sufficient.
 PERFORM pg_catalog.pg_advisory_xact_lock(481027);
 c:=auth.jwt();
 IF pg_catalog.jsonb_typeof(c) IS DISTINCT FROM 'object'
 OR c->>'role' IS DISTINCT FROM 'authenticated' OR c->'is_anonymous' IS DISTINCT FROM 'false'::jsonb
 OR c->>'aal' IS DISTINCT FROM 'aal2'
 OR coalesce(c->>'sub','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR coalesce(c->>'session_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR pg_catalog.jsonb_typeof(c->'exp') IS DISTINCT FROM 'number'
 OR coalesce(c->>'exp','') !~ '^[0-9]{1,12}$'
 OR pg_catalog.jsonb_typeof(c->'amr') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF (c->>'exp')::numeric<=extract(epoch FROM pg_catalog.clock_timestamp()) OR NOT EXISTS(
  SELECT 1 FROM pg_catalog.jsonb_array_elements(c->'amr') x
  WHERE x->>'method'='totp' AND pg_catalog.jsonb_typeof(x->'timestamp')='number'
  AND CASE WHEN coalesce(x->>'timestamp','') ~ '^[0-9]{1,12}$' THEN (x->>'timestamp')::numeric BETWEEN 1 AND extract(epoch FROM pg_catalog.clock_timestamp()) ELSE false END
 ) THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 sid:=(c->>'session_id')::uuid; uid_now:=(c->>'sub')::uuid;
 IF auth.uid() IS DISTINCT FROM uid_now THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM auth.sessions n WHERE n.id=sid AND n.user_id=uid_now FOR SHARE;
 IF NOT FOUND OR a.aal::text IS DISTINCT FROM 'aal2' OR (a.not_after IS NOT NULL AND a.not_after<=pg_catalog.clock_timestamp()) OR a.factor_id IS NULL THEN
  RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.mfa_factors mf WHERE mf.id=a.factor_id AND mf.user_id=uid_now AND mf.factor_type::text='totp' AND mf.status::text='verified' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 SELECT * INTO f FROM v4_ops_private.fast_sessions n WHERE n.session_id=sid AND n.actor=uid_now AND n.wallet_only IS FALSE FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM v4_ops_private.fast_session_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 -- Do not adjust global wallet-login mode to obtain access.
 PERFORM 1 FROM v4_ops_private.wallet_step_policy WHERE singleton AND mode='wallet' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 m:=v4_ops_private.member_for_basic_session();
 IF m.actor IS DISTINCT FROM uid_now OR m.wallet IS DISTINCT FROM f.wallet OR m.revision IS DISTINCT FROM f.revision OR m.is_root IS DISTINCT FROM true OR m.active IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM v4_ops_private.wallet_proofs p WHERE p.session_id=sid AND p.actor=uid_now AND p.wallet=f.wallet AND p.verified_at=f.proof_at AND p.verified_at<=pg_catalog.clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM v4_ops_private.wallet_step_receipts r WHERE r.session_id=sid AND r.actor=uid_now AND r.wallet=f.wallet AND r.revision=f.revision AND r.mode='wallet' AND r.verified_at>=f.proof_at AND r.verified_at>pg_catalog.clock_timestamp()-interval '5 minutes' AND r.verified_at<=pg_catalog.clock_timestamp() FOR SHARE;
 IF NOT FOUND OR public.v4_ops_legacy_root_access(true) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'W04_DRAFT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 RETURN true;
END $$;
ROLLBACK;
