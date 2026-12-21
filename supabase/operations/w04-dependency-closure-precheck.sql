-- Review-only W04 Staging dependency branch. No migration ledger replay.
-- All four relations must be absent; do not patch a partial/older deployment.
DO $w04_dep_pre$
DECLARE ns oid; own oid:=current_user::regrole::oid;
BEGIN
 IF current_setting('server_version_num')::int/10000<>17
 OR current_setting('search_path')<>'pg_catalog'
 OR NOT has_database_privilege(current_user,current_database(),'CREATE')
 OR NOT has_schema_privilege(current_user,'public','CREATE')
 OR NOT has_schema_privilege(current_user,'public','USAGE') THEN
  RAISE EXCEPTION 'W04_DEP_INSTALL_CONTEXT';
 END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY[
  'public.telegram_nft_collection_allowlist','public.v4_offchain_channels',
  'v4_channel_admin_private.asset_intake','v4_channel_admin_private.asset_manual_publication'
 ]) rel WHERE to_regclass(rel) IS NOT NULL) THEN
  RAISE EXCEPTION 'W04_DEP_NOT_FRESH';
 END IF;
 IF to_regclass('public.products') IS NULL
 OR to_regprocedure('public.v4_ops_legacy_root_access(boolean)') IS NULL
 OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('auth.jwt()') IS NULL THEN
  RAISE EXCEPTION 'W04_DEP_EXISTING_PREREQUISITE';
 END IF;
 -- Never change ACL or ownership on an existing legacy namespace. Only an
 -- installer-owned namespace without delegated CREATE can be reused.
 SELECT oid INTO ns FROM pg_namespace WHERE nspname='v4_channel_admin_private';
 IF ns IS NULL THEN
  EXECUTE 'CREATE SCHEMA v4_channel_admin_private';
  EXECUTE 'REVOKE ALL ON SCHEMA v4_channel_admin_private FROM PUBLIC,anon,authenticated,service_role';
  SELECT oid INTO STRICT ns FROM pg_namespace WHERE nspname='v4_channel_admin_private';
  IF EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
    WHERE n.oid=ns AND a.grantee<>own) THEN
   RAISE EXCEPTION 'W04_DEP_NEW_NAMESPACE_ACL';
  END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_namespace n WHERE n.oid=ns AND n.nspowner=own)
 OR EXISTS(SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a
  WHERE n.oid=ns AND a.grantee<>own AND a.privilege_type='CREATE') THEN
  RAISE EXCEPTION 'W04_DEP_NAMESPACE_OWNER_OR_CREATE';
 END IF;
END $w04_dep_pre$;
