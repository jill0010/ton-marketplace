-- Target delta only. This is not the target identity/recovery/authorization gate.
DO $w04_pre$ BEGIN
 IF current_setting('server_version_num')::integer < 160000 THEN
  RAISE EXCEPTION 'W04_PRE_VERSION';
 END IF;
 IF to_regnamespace('w04_official_private') IS NOT NULL OR EXISTS(
  SELECT 1 FROM pg_roles WHERE rolname IN ('w04_official_draft_caller','w04_official_proof_caller','w04_official_review_caller',
   'w04_official_draft_backend','w04_official_proof_backend','w04_official_review_backend'))
 OR EXISTS(SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND left(tgname,4)='w04_') THEN
  RAISE EXCEPTION 'W04_PRE_NOT_FRESH';
 END IF;
 IF to_regprocedure('public.v4_ops_legacy_root_access(boolean)') IS NULL OR to_regprocedure('auth.uid()') IS NULL
 OR to_regprocedure('auth.jwt()') IS NULL OR to_regclass('public.products') IS NULL
 OR to_regclass('public.v4_offchain_channels') IS NULL OR to_regclass('v4_channel_admin_private.asset_intake') IS NULL
 OR to_regclass('v4_channel_admin_private.asset_manual_publication') IS NULL OR to_regclass('public.telegram_nft_collection_allowlist') IS NULL THEN
  RAISE EXCEPTION 'W04_PRE_DEPENDENCY';
 END IF;
 IF EXISTS(SELECT 1 FROM (VALUES
  ('public.products','nft_item_address'),('public.products','type'),('public.products','status'),
  ('public.v4_offchain_channels','chat_id'),('public.v4_offchain_channels','username'),('public.v4_offchain_channels','state'),
  ('v4_channel_admin_private.asset_intake','id'),('v4_channel_admin_private.asset_intake','username'),('v4_channel_admin_private.asset_intake','withdrawn_at'),
  ('v4_channel_admin_private.asset_manual_publication','intake_id'),
  ('public.telegram_nft_collection_allowlist','asset_type'),('public.telegram_nft_collection_allowlist','network'),
  ('public.telegram_nft_collection_allowlist','collection_address'),('public.telegram_nft_collection_allowlist','enabled'),('public.telegram_nft_collection_allowlist','verified_at')
 ) req(rel,col) WHERE NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass(req.rel) AND a.attname=req.col AND a.attnum>0 AND NOT a.attisdropped)) THEN
  RAISE EXCEPTION 'W04_PRE_COLUMNS';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole))
 OR NOT has_database_privilege(current_user,current_database(),'CREATE')
 OR NOT has_table_privilege(current_user,'public.products','TRIGGER')
 OR NOT has_table_privilege(current_user,'public.v4_offchain_channels','TRIGGER')
 OR NOT has_table_privilege(current_user,'v4_channel_admin_private.asset_intake','TRIGGER')
 OR NOT has_table_privilege(current_user,'v4_channel_admin_private.asset_manual_publication','TRIGGER') THEN
  RAISE EXCEPTION 'W04_PRE_INSTALLER';
 END IF;
END $w04_pre$;
