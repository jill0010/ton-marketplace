BEGIN;
-- Root-only operational controls over the existing release singleton.
-- Pausing is deliberately one-way here. Recovery stays with the reviewed
-- deployment/operator process; no RPC can widen a page, feature or audience.
CREATE FUNCTION v4_ops_private.customer_mini_app_admin_projection(p v4_ops_private.customer_mini_app_release)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT jsonb_build_object(
  'mode',p.mode,'pages',p.pages,'updatedAt',p.updated_at,
  'version',md5(to_jsonb(p)::text),
  'features',jsonb_build_object('wallet',p.wallet_identity_enabled,'assets',p.asset_management_enabled,
    'subscriptions',p.subscriptions_enabled,'support',p.support_enabled,
    'language',p.language_settings_enabled,'publicShare',p.public_share_enabled,'invite',p.invite_share_enabled),
  'recent',coalesce((SELECT jsonb_agg(to_jsonb(q)-'sort_id' ORDER BY q.sort_id DESC) FROM (
    SELECT id AS sort_id,id::text AS id,target,created_at,detail->>'reason' AS reason
    FROM v4_ops_private.audit WHERE action='customer_mini_app_pause' ORDER BY id DESC LIMIT 20
  ) q),'[]'::jsonb))
$fn$;

CREATE FUNCTION public.v4_ops_customer_mini_app_admin_state()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; p v4_ops_private.customer_mini_app_release;
BEGIN
 m:=v4_ops_private.member_for_basic_session();
 IF auth.uid() IS NULL OR m.is_root IS DISTINCT FROM true THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.customer_mini_app_release WHERE singleton;
 RETURN v4_ops_private.customer_mini_app_admin_projection(p);
END $fn$;

CREATE FUNCTION public.v4_ops_customer_mini_app_admin_pause(p_version text,p_target text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; p v4_ops_private.customer_mini_app_release; before_mode text; page_key text;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF auth.uid() IS NULL OR m.is_root IS DISTINCT FROM true THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_version IS NULL OR p_version !~ '^[0-9a-f]{32}$' OR p_target IS NULL OR p_target NOT IN
   ('all','page:marketplace','page:assets','page:orders','page:auctions','page:store',
    'feature:wallet','feature:assets','feature:subscriptions','feature:support','feature:language','feature:publicShare','feature:invite')
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 300 OR p_reason ~ '[[:cntrl:]<>]' OR p_reason ~* 'https?://'
 THEN RAISE EXCEPTION 'MINI_APP_PAUSE_INVALID';END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR UPDATE;
 -- Compare the complete current singleton, not just timestamps written by this RPC.
 IF md5(to_jsonb(p)::text) IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'MINI_APP_POLICY_CHANGED';END IF;
 IF p.mode<>'root' THEN RAISE EXCEPTION 'MINI_APP_ROOT_PILOT_REQUIRED';END IF;
 before_mode:=p.mode;
 IF p_target='all' THEN
  p.mode:='disabled';
 ELSIF p_target LIKE 'page:%' THEN
  page_key:=split_part(p_target,':',2);
  IF NOT page_key=ANY(p.pages) THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;
  IF cardinality(p.pages)<=1 THEN RAISE EXCEPTION 'MINI_APP_LAST_PAGE';END IF;
  p.pages:=array_remove(p.pages,page_key);
 ELSE
  CASE p_target
   WHEN 'feature:wallet' THEN IF NOT p.wallet_identity_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.wallet_identity_enabled:=false;
   WHEN 'feature:assets' THEN IF NOT p.asset_management_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.asset_management_enabled:=false;
   WHEN 'feature:subscriptions' THEN IF NOT p.subscriptions_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.subscriptions_enabled:=false;
   WHEN 'feature:support' THEN IF NOT p.support_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.support_enabled:=false;
   WHEN 'feature:language' THEN IF NOT p.language_settings_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.language_settings_enabled:=false;
   WHEN 'feature:publicShare' THEN IF NOT p.public_share_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.public_share_enabled:=false;
   WHEN 'feature:invite' THEN IF NOT p.invite_share_enabled THEN RAISE EXCEPTION 'MINI_APP_ALREADY_PAUSED';END IF;p.invite_share_enabled:=false;
   ELSE RAISE EXCEPTION 'MINI_APP_PAUSE_INVALID';
  END CASE;
 END IF;
 UPDATE v4_ops_private.customer_mini_app_release SET mode=p.mode,pages=p.pages,
  updated_at=clock_timestamp(),reason='Root Mini App emergency pause',
  wallet_identity_enabled=p.wallet_identity_enabled,asset_management_enabled=p.asset_management_enabled,
  subscriptions_enabled=p.subscriptions_enabled,support_enabled=p.support_enabled,language_settings_enabled=p.language_settings_enabled,
  public_share_enabled=p.public_share_enabled,invite_share_enabled=p.invite_share_enabled
 WHERE singleton RETURNING * INTO p;
 PERFORM v4_ops_private.log(m.wallet,'customer_mini_app_pause',p_target,
  jsonb_build_object('reason',btrim(p_reason),'beforeMode',before_mode,'afterMode',p.mode));
 RETURN v4_ops_private.customer_mini_app_admin_projection(p);
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.customer_mini_app_admin_projection(v4_ops_private.customer_mini_app_release),public.v4_ops_customer_mini_app_admin_state(),public.v4_ops_customer_mini_app_admin_pause(text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_admin_state(),public.v4_ops_customer_mini_app_admin_pause(text,text,text) TO authenticated;
COMMIT;
