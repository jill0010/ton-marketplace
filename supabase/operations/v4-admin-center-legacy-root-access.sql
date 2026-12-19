BEGIN;
-- Root legacy compatibility. A wallet-only AAL1 session must pass the existing
-- server-bound root admission and recent-signature checks. Native AAL2 remains
-- available for existing login/recovery. Do not forge an AAL2 claim.
CREATE FUNCTION public.v4_ops_legacy_root_access(p_sensitive boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;m v4_ops_private.members;
BEGIN
 IF p_sensitive IS NULL OR auth.uid() IS DISTINCT FROM '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid OR auth.jwt()->>'is_anonymous' IS DISTINCT FROM 'false' THEN RETURN false;END IF;
 -- Sensitive writes share the existing admin mutation gate and retain native
 -- and root member row locks. Reads do not take transaction write-path locks.
 IF p_sensitive THEN PERFORM pg_catalog.pg_advisory_xact_lock(481027);END IF;
 sid:=v4_ops_private.formal_session();
 IF p_sensitive THEN
  PERFORM 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=auth.uid() FOR SHARE;
  IF NOT FOUND THEN RETURN false;END IF;
  PERFORM 1 FROM v4_ops_private.members x WHERE x.actor=auth.uid() AND x.is_root AND x.active AND (x.expires_at IS NULL OR x.expires_at>clock_timestamp()) FOR SHARE;
  IF NOT FOUND THEN RETURN false;END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=auth.uid() AND (s.not_after IS NULL OR s.not_after>clock_timestamp())) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f WHERE f.session_id=sid AND f.wallet_only) THEN
  RETURN public.v4_ops_legacy_wallet_admission(p_sensitive);
 END IF;
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' OR NOT EXISTS(SELECT 1 FROM v4_ops_private.members x WHERE x.actor=auth.uid() AND x.is_root AND x.active AND (x.expires_at IS NULL OR x.expires_at>clock_timestamp())) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f WHERE f.session_id=sid) THEN
  IF p_sensitive THEN m:=v4_ops_private.member_for_session();ELSE m:=v4_ops_private.member_for_basic_session();END IF;
  RETURN m.is_root AND m.actor=auth.uid();
 END IF;
 RETURN true;
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_legacy_root_access(boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_legacy_root_access(boolean) TO authenticated;
COMMIT;
