BEGIN;
-- Only a current root's verified stable Telegram ID may enter the initial private-chat pilot.
CREATE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR NOT EXISTS(
  SELECT 1 FROM v4_ops_private.members m JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision
  JOIN v4_ops_private.bot_expected_ids e ON e.wallet=m.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=m.revision
  WHERE EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision) AND m.is_root AND m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND b.telegram_id=p_id
 ) THEN RETURN NULL;END IF;
 RETURN (SELECT r.config FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.kind=s.kind AND r.version=s.version WHERE s.kind='customer');
END $fn$;
CREATE FUNCTION public.v4_ops_customer_index_lookup(p_id text,p_kind text,p_value text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rows jsonb;
BEGIN
 IF public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN NULL;END IF;
 IF p_value IS NULL OR p_kind IS NULL OR NOT (
 (p_kind='username' AND p_value ~ '^[a-z0-9_]{4,32}$') OR
 (p_kind='phone_number' AND p_value ~ '^888[0-9]{8}$') OR
 (p_kind='nft_address' AND p_value ~ '^0:[0-9a-f]{64}$')
 ) THEN RAISE EXCEPTION 'INVALID_LOOKUP';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO rows FROM (
 SELECT n.asset_type,n.normalized_identifier,lower(n.nft_address) AS nft_address,n.synced_at
 FROM public.telegram_nft_items n JOIN public.telegram_nft_collection_allowlist a ON a.collection_address=n.collection_address AND a.asset_type=n.asset_type
 WHERE a.enabled AND a.network::text='-239' AND lower(n.nft_address) ~ '^0:[0-9a-f]{64}$'
 AND ((p_kind='nft_address' AND n.nft_address IN (p_value,'0:'||upper(substring(p_value from 3)))) OR (p_kind IN ('username','phone_number') AND n.asset_type=p_kind AND n.normalized_identifier=p_value))
 ORDER BY n.synced_at DESC,n.nft_address LIMIT 2
 )x;
 RETURN rows;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_poll_context(text),public.v4_ops_customer_index_lookup(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_poll_context(text),public.v4_ops_customer_index_lookup(text,text,text) TO service_role;
COMMIT;
