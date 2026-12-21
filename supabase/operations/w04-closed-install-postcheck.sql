-- Reuse unchanged inside the transaction and on a separate read-only connection.
-- Valid only for a newly installed, not yet activated W04 schema.
DO $w04_post$
DECLARE ns oid; own oid; callers oid[]; tbl text; n bigint;
BEGIN
 SELECT oid,nspowner INTO STRICT ns,own FROM pg_namespace WHERE nspname='w04_official_private';
 SELECT array_agg(oid ORDER BY rolname) INTO callers FROM pg_roles WHERE rolname IN
 ('w04_official_draft_caller','w04_official_proof_caller','w04_official_review_caller');
 IF cardinality(callers) IS DISTINCT FROM 3 OR EXISTS(SELECT 1 FROM pg_roles WHERE oid=ANY(callers)
  AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('w04_official_draft_backend','w04_official_proof_backend','w04_official_review_backend'))
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=ANY(callers) OR
  (roleid=ANY(callers) AND NOT(member=own AND admin_option AND NOT inherit_option AND NOT set_option))) THEN
  RAISE EXCEPTION 'W04_POST_ROLE_PATH';
 END IF;
 IF (SELECT count(*) FROM pg_namespace s CROSS JOIN LATERAL aclexplode(coalesce(s.nspacl,acldefault('n',s.nspowner))) a
  WHERE s.oid=ns AND a.grantee=ANY(callers) AND a.privilege_type='USAGE' AND NOT a.is_grantable AND a.grantor=own)<>3
 OR EXISTS(SELECT 1 FROM pg_namespace s CROSS JOIN LATERAL aclexplode(coalesce(s.nspacl,acldefault('n',s.nspowner))) a
  WHERE s.oid=ns AND a.grantee<>own AND NOT(a.grantee=ANY(callers) AND a.privilege_type='USAGE' AND NOT a.is_grantable AND a.grantor=own)) THEN
  RAISE EXCEPTION 'W04_POST_SCHEMA_ACL';
 END IF;
 IF (SELECT array_agg(relname::text ORDER BY relname) FROM pg_class WHERE relnamespace=ns AND relkind='r') IS DISTINCT FROM
  ARRAY['approved_media','approved_sale_right','commercial','drafts','evidence','inventory_epoch','listing_hold','official_catalog','ownership_observation']
 OR EXISTS(SELECT 1 FROM pg_class WHERE relnamespace=ns AND relkind='r' AND (NOT relrowsecurity OR relowner<>own))
 OR EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON p.polrelid=c.oid WHERE c.relnamespace=ns)
 OR EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  WHERE c.relnamespace=ns AND c.relkind='r' AND a.grantee<>own)
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_attribute b ON b.attrelid=c.oid CROSS JOIN LATERAL aclexplode(b.attacl) a
  WHERE c.relnamespace=ns AND a.grantee<>own) THEN
  RAISE EXCEPTION 'W04_POST_TABLE_ACL';
 END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace=ns)<>28
 OR EXISTS(SELECT 1 FROM pg_proc WHERE pronamespace=ns AND (proowner<>own OR NOT coalesce(proconfig @> ARRAY['search_path=""'],false))) THEN
  RAISE EXCEPTION 'W04_POST_FUNCTIONS';
 END IF;
 IF EXISTS(WITH expected(role_name,fn) AS (VALUES
  ('w04_official_draft_caller','authorize()'),('w04_official_draft_caller','read_publication_batch(text[])'),
  ('w04_official_draft_caller','upload_and_publish_batch(jsonb)'),('w04_official_draft_caller','resolve_upload_identifiers(jsonb)'),
  ('w04_official_proof_caller','proof_scope(text)'),('w04_official_proof_caller','record_ownership(jsonb)'),('w04_official_proof_caller','proof_scope_for_upload(text)'),
  ('w04_official_review_caller','approve_admission(jsonb)'),('w04_official_review_caller','read_review_status(text)'),('w04_official_review_caller','revoke_admission(text,uuid,text)')),
  want AS (SELECT r.oid AS grantee,to_regprocedure('w04_official_private.'||e.fn)::oid AS f FROM expected e JOIN pg_roles r ON r.rolname=e.role_name),
  actual AS (SELECT a.grantee,p.oid AS f FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.pronamespace=ns AND a.grantee<>own AND a.privilege_type='EXECUTE' AND NOT a.is_grantable AND a.grantor=own)
  SELECT 1 FROM ((SELECT * FROM want EXCEPT SELECT * FROM actual) UNION ALL (SELECT * FROM actual EXCEPT SELECT * FROM want)) difference)
 OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.pronamespace=ns AND a.grantee<>own AND (a.is_grantable OR a.grantor<>own OR a.privilege_type<>'EXECUTE')) THEN
  RAISE EXCEPTION 'W04_POST_FUNCTION_ACL';
 END IF;
 IF (SELECT count(*) FROM pg_index i JOIN pg_class c ON i.indexrelid=c.oid WHERE c.relnamespace=ns AND i.indisunique AND i.indisvalid AND i.indisready)<>17
 OR (SELECT count(*) FROM pg_class WHERE relnamespace=ns AND relkind='i')<>17 THEN
  RAISE EXCEPTION 'W04_POST_INDEX';
 END IF;
 IF (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND left(tgname,4)='w04_')<>5 OR EXISTS(
  SELECT 1 FROM (VALUES
   ('public.products','w04_protect_official_nft','protect_legacy_inventory()',21),
   ('public.v4_offchain_channels','w04_protect_official_peer','protect_legacy_inventory()',21),
   ('v4_channel_admin_private.asset_intake','w04_protect_official_intake','protect_legacy_inventory()',21),
   ('v4_channel_admin_private.asset_manual_publication','w04_protect_official_manual','protect_legacy_inventory()',21),
   ('w04_official_private.listing_hold','w04_protect_published_hold','protect_published_hold()',27)
  ) req(rel,tg,fn,typ) WHERE NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=to_regclass(req.rel) AND t.tgname=req.tg
   AND t.tgfoid=to_regprocedure('w04_official_private.'||req.fn) AND t.tgtype=req.typ AND t.tgenabled='O' AND NOT t.tgisinternal
   AND t.tgattr::text='' AND t.tgqual IS NULL AND t.tgnargs=0)) THEN
  RAISE EXCEPTION 'W04_POST_TRIGGER';
 END IF;
 IF (SELECT array_agg(domain ORDER BY domain) FROM w04_official_private.inventory_epoch) IS DISTINCT FROM ARRAY['nft','peer']
 OR EXISTS(SELECT 1 FROM w04_official_private.inventory_epoch WHERE marker) THEN
  RAISE EXCEPTION 'W04_POST_SEED';
 END IF;
 FOREACH tbl IN ARRAY ARRAY['approved_media','approved_sale_right','commercial','drafts','evidence','listing_hold','official_catalog','ownership_observation'] LOOP
  EXECUTE format('SELECT count(*) FROM w04_official_private.%I',tbl) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'W04_POST_NOT_EMPTY'; END IF;
 END LOOP;
END $w04_post$;
