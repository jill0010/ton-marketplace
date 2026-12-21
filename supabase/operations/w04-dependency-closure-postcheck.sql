-- Run after the unchanged W04 postcheck, also on a new READ ONLY connection
-- with SET LOCAL search_path='pg_catalog'. Only valid before business activation.
DO $w04_dep_post$
DECLARE
 own oid; ns oid; shape text; rel text; n bigint;
 names constant text[]:=ARRAY['public.telegram_nft_collection_allowlist','public.v4_offchain_channels',
  'v4_channel_admin_private.asset_intake','v4_channel_admin_private.asset_manual_publication'];
BEGIN
 IF current_setting('server_version_num')::int/10000<>17 OR current_setting('search_path')<>'pg_catalog' THEN
  RAISE EXCEPTION 'W04_DEP_POST_CONTEXT';
 END IF;
 SELECT nspowner INTO STRICT own FROM pg_namespace WHERE nspname='w04_official_private';
 SELECT oid INTO STRICT ns FROM pg_namespace WHERE nspname='v4_channel_admin_private' AND nspowner=own;
 IF EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
  WHERE n.oid=ns AND a.grantee<>own AND a.privilege_type='CREATE') THEN
  RAISE EXCEPTION 'W04_DEP_POST_NAMESPACE_ACL';
 END IF;
 IF (SELECT count(*) FROM pg_class c WHERE c.oid IN(SELECT to_regclass(x) FROM unnest(names) x)
  AND c.relkind='r' AND c.relpersistence='p' AND c.relowner=own AND c.relrowsecurity AND NOT c.relforcerowsecurity)<>4
 OR EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid IN(SELECT to_regclass(x) FROM unnest(names) x))
 OR EXISTS(SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
  WHERE c.oid IN(SELECT to_regclass(x) FROM unnest(names) x) AND a.grantee<>own)
 OR EXISTS(SELECT 1 FROM pg_attribute b CROSS JOIN LATERAL aclexplode(b.attacl) a
  WHERE b.attrelid IN(SELECT to_regclass(x) FROM unnest(names) x) AND a.grantee<>own) THEN
  RAISE EXCEPTION 'W04_DEP_POST_TABLE_ACL';
 END IF;
 -- The unchanged W04 postcheck binds all five exact guards including targets.
 -- On these new dependencies no preexisting legacy business triggers may be added.
 IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid IN(SELECT to_regclass(x) FROM unnest(names) x) AND NOT t.tgisinternal)<>3
 OR EXISTS(SELECT 1 FROM pg_inherits i WHERE i.inhrelid IN(SELECT to_regclass(x) FROM unnest(names) x)
 OR i.inhparent IN(SELECT to_regclass(x) FROM unnest(names) x)) THEN
  RAISE EXCEPTION 'W04_DEP_POST_EXTRA_TRIGGER_OR_INHERITANCE';
 END IF;
 -- Pin the exact PG17 source-derived columns/defaults/constraints/indexes.
 -- No OIDs, row values, role names, external data or private definitions emitted.
 WITH r AS (SELECT x rel,to_regclass(x) oid FROM unnest(names) x),
 entries AS (
  SELECT jsonb_build_array('column',r.rel,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),
    a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid)) payload
  FROM r JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum
  UNION ALL SELECT jsonb_build_array('constraint',r.rel,k.conname,k.contype,pg_get_constraintdef(k.oid),
    k.convalidated,k.condeferrable,k.condeferred) FROM r JOIN pg_constraint k ON k.conrelid=r.oid
  UNION ALL SELECT jsonb_build_array('index',r.rel,c.relname,pg_get_indexdef(i.indexrelid),
    i.indisunique,i.indisprimary,i.indisvalid,i.indisready,i.indislive)
  FROM r JOIN pg_index i ON i.indrelid=r.oid JOIN pg_class c ON c.oid=i.indexrelid
 ) SELECT encode(sha256(convert_to(string_agg(payload::text,E'\n' ORDER BY payload::text COLLATE "C"),'UTF8')),'hex')
 INTO shape FROM entries;
 IF shape IS DISTINCT FROM 'fafe5507ef2f7a32bed35d60867663f50efcdefb4365d2a4f6c8c266042959fa' THEN
  RAISE EXCEPTION 'W04_DEP_POST_SHAPE';
 END IF;
 FOREACH rel IN ARRAY names LOOP
  EXECUTE format('SELECT count(*) FROM %s',to_regclass(rel)) INTO n;
  IF n<>0 THEN RAISE EXCEPTION 'W04_DEP_POST_NOT_EMPTY'; END IF;
 END LOOP;
END $w04_dep_post$;
