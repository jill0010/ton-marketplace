BEGIN;
-- Read-only customer lookup. Existing root pilot and operational roles are unchanged.
CREATE TABLE IF NOT EXISTS v4_ops_private.customer_lookup_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),enabled boolean NOT NULL DEFAULT false,revision bigint NOT NULL DEFAULT 0);
INSERT INTO v4_ops_private.customer_lookup_policy(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS v4_ops_private.customer_lookup_quota(bucket timestamptz NOT NULL,subject text NOT NULL,used integer NOT NULL CHECK(used>0),PRIMARY KEY(bucket,subject));
ALTER TABLE v4_ops_private.customer_lookup_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.customer_lookup_quota ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_lookup_policy,v4_ops_private.customer_lookup_quota FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_lookup_policy() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN (SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.customer_lookup_policy p WHERE singleton);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_lookup_config(p_revision bigint,p_enabled boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR p_enabled IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 UPDATE v4_ops_private.customer_lookup_policy SET enabled=p_enabled,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'customer_lookup_policy','1',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_lookup_context(p_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' THEN RETURN NULL;END IF;
 c:=public.v4_ops_customer_poll_context(p_id);
 IF c IS NOT NULL THEN RETURN c||jsonb_build_object('lookup_access','pilot');END IF;
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_lookup_policy WHERE singleton AND enabled)
 OR NOT EXISTS(SELECT 1 FROM public.v4_telegram_identities i JOIN auth.sessions s ON s.id=i.session_id AND s.user_id=i.actor
 WHERE i.telegram_id=p_id AND i.verified_at BETWEEN clock_timestamp()-interval '12 hours' AND clock_timestamp() AND i.expires_at>clock_timestamp()) THEN RETURN NULL;END IF;
 RETURN (SELECT r.config||jsonb_build_object('lookup_access','customer') FROM v4_ops_private.bot_template_state s JOIN v4_ops_private.bot_template_releases r ON r.kind=s.kind AND r.version=s.version WHERE s.kind='customer');
END $fn$;
-- Reserve before provider I/O, serialize public requests and bound aggregate use.
-- Ten per verified user and thirty globally per UTC hour; no query contents stored.
CREATE OR REPLACE FUNCTION public.v4_ops_customer_lookup_reserve(p_id text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c jsonb; b timestamptz:=date_trunc('hour',clock_timestamp()); n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(481029);
 c:=public.v4_ops_customer_lookup_context(p_id);
 IF c IS NULL THEN RETURN false;END IF;
 IF c->>'lookup_access'='pilot' THEN RETURN true;END IF;
 DELETE FROM v4_ops_private.customer_lookup_quota WHERE bucket<b-interval '1 hour';
 IF coalesce((SELECT used FROM v4_ops_private.customer_lookup_quota WHERE bucket=b AND subject=p_id),0)>=10
 OR coalesce((SELECT used FROM v4_ops_private.customer_lookup_quota WHERE bucket=b AND subject='global'),0)>=30 THEN RETURN false;END IF;
 INSERT INTO v4_ops_private.customer_lookup_quota(bucket,subject,used) VALUES(b,p_id,1),(b,'global',1)
 ON CONFLICT(bucket,subject) DO UPDATE SET used=v4_ops_private.customer_lookup_quota.used+1;
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_index_lookup(p_id text,p_kind text,p_value text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rows jsonb;
BEGIN
 IF public.v4_ops_customer_lookup_context(p_id) IS NULL THEN RETURN NULL;END IF;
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

REVOKE ALL ON FUNCTION public.v4_ops_customer_lookup_policy(),public.v4_ops_customer_lookup_config(bigint,boolean,text),public.v4_ops_customer_lookup_context(text),public.v4_ops_customer_lookup_reserve(text),public.v4_ops_customer_index_lookup(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_lookup_policy(),public.v4_ops_customer_lookup_config(bigint,boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_lookup_context(text),public.v4_ops_customer_lookup_reserve(text),public.v4_ops_customer_index_lookup(text,text,text) TO service_role;
COMMIT;
