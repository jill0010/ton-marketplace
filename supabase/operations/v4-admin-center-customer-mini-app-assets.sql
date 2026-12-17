BEGIN;
-- Third account batch: read only, independently closed by default.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN asset_management_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.v4_ops_customer_mini_app_assets(p_id text,p_session text,p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; v v4_ops_private.customer_mini_app_wallet;
 t timestamptz:=clock_timestamp(); bucket timestamptz:=date_trunc('minute',t);
 bound_wallet uuid; result jsonb; import_ok boolean:=false;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$'
 OR p_expires IS NULL OR p_expires<=extract(epoch from t) OR p_expires>extract(epoch from t)+930
 THEN RETURN '{"rejected":true}'::jsonb; END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR NOT policy.wallet_identity_enabled OR NOT policy.asset_management_enabled THEN RETURN '{"disabled":true}'::jsonb; END IF;
 IF NOT 'assets'=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb; END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 SELECT * INTO v FROM v4_ops_private.customer_mini_app_wallet WHERE telegram_id=p_id AND session_hash=p_session FOR SHARE;
 IF NOT FOUND OR v.wallet_raw IS NULL OR v.proof_expires_at<=clock_timestamp() THEN RETURN '{"ready":true,"state":"verify"}'::jsonb; END IF;
 -- The short Mini App proof does not create a durable website account binding.
 SELECT a.wallet_identity_id INTO bound_wallet FROM private.v4_offchain_wallet_accounts a
 JOIN private.wallet_identities i ON i.id=a.wallet_identity_id
 WHERE a.telegram_id=p_id AND i.network='-239' AND i.raw_address=v.wallet_raw FOR SHARE OF a,i;
 IF NOT FOUND THEN RETURN '{"ready":true,"state":"link"}'::jsonb; END IF;
 -- Reuse the original Bot gate. No new grant, no service role account mutation.
 IF to_regprocedure('public.v4_offchain_native_import_allowed(text)') IS NOT NULL AND to_regprocedure('public.v4_offchain_native_import_enabled()') IS NOT NULL THEN
  import_ok:=coalesce(public.v4_offchain_native_import_enabled(),false) AND coalesce(public.v4_offchain_native_import_allowed(p_id),false);
 END IF;
 WITH linked AS (
  SELECT a.telegram_id,a.username,a.display_name,row_number() OVER(ORDER BY (a.telegram_id=p_id) DESC,a.linked_at,a.telegram_id)::integer AS account_key
  FROM private.v4_offchain_wallet_accounts a WHERE a.wallet_identity_id=bound_wallet
  ORDER BY (a.telegram_id=p_id) DESC,a.linked_at,a.telegram_id LIMIT 51
 ), owned AS (
  SELECT c.chat_id,c.username,c.chat_type,c.state,c.price_nano,c.updated_at,a.account_key
  FROM public.v4_offchain_channels c JOIN linked a ON a.telegram_id=c.seller_telegram_id AND a.account_key<=50
  WHERE (c.payout_wallet IS NULL OR c.payout_wallet=v.wallet_raw) AND c.username ~ '^[A-Za-z0-9_]{1,64}$'
  AND c.chat_type IN ('channel','supergroup')
  ORDER BY c.updated_at DESC,c.chat_id LIMIT 201
 )
 SELECT jsonb_build_object('ready',true,'state','ready','proofExpiresAt',floor(extract(epoch from least(v.proof_expires_at,to_timestamp(p_expires))))::bigint,
  'importAllowed',import_ok,
  'accounts',coalesce((SELECT jsonb_agg(jsonb_build_object('key',a.account_key,'current',a.telegram_id=p_id,'username',left(a.username,64),'name',left(a.display_name,100)) ORDER BY a.account_key) FROM linked a WHERE a.account_key<=50),'[]'::jsonb),
  'assets',coalesce((SELECT jsonb_agg(jsonb_build_object('key',c.account_key,'name','@'||c.username,'category',c.chat_type,'status',c.state,'priceNano',c.price_nano::text) ORDER BY c.updated_at DESC,c.chat_id) FROM (SELECT * FROM owned ORDER BY updated_at DESC,chat_id LIMIT 200)c),'[]'::jsonb),
  'moreAccounts',EXISTS(SELECT 1 FROM linked WHERE account_key>50),
  'moreAssets',EXISTS(SELECT 1 FROM owned OFFSET 200 LIMIT 1)) INTO result;
 IF v.proof_expires_at<=clock_timestamp() OR to_timestamp(p_expires)<=clock_timestamp() THEN RETURN '{"ready":true,"state":"verify"}'::jsonb; END IF;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_assets(text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_assets(text,text,bigint) TO service_role;
COMMIT;
