BEGIN;
-- Independent root-pilot presentation/explicit public sharing; no funds, reward or dispatch authority.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN language_settings_enabled boolean NOT NULL DEFAULT false, ADD COLUMN public_share_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.v4_ops_customer_mini_app_experience(p_id text,p_page text,p_action text,p_value text,p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; t timestamptz:=clock_timestamp(); bucket timestamptz:=date_trunc('minute',t); lang text; nft text; fixed_item jsonb; shareable boolean:=false;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','auctions','assets','orders','store')
 OR p_action IS NULL OR p_action NOT IN ('language_read','language_set','share_check')
 OR (p_action='language_read' AND p_value IS NOT NULL)
 OR (p_action='language_set' AND (p_value IS NULL OR p_value NOT IN ('en','zh','zh-TW','ru','es','ja','fr','ar')))
 OR (p_action='share_check' AND (p_page<>'marketplace' OR p_value IS NULL OR p_value !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'))
 OR p_expires IS NULL OR p_expires<=extract(epoch from t) OR p_expires>extract(epoch from t)+930 THEN RETURN '{"rejected":true}'::jsonb;END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR (p_action='share_check' AND NOT policy.public_share_enabled) OR (p_action<>'share_check' AND NOT policy.language_settings_enabled) THEN RETURN '{"disabled":true}'::jsonb;END IF;
 IF NOT p_page=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 IF p_expires<=extract(epoch from clock_timestamp()) THEN RETURN '{"rejected":true}'::jsonb;END IF;
 IF p_action='language_set' THEN
  lang:=public.v4_ops_customer_bot_language_set(p_id,p_value);
  IF lang IS DISTINCT FROM p_value THEN RAISE EXCEPTION 'LANGUAGE_UNAVAILABLE';END IF;
  RETURN jsonb_build_object('ready',true,'language',lang);
 ELSIF p_action='language_read' THEN
  RETURN jsonb_build_object('ready',true,'language',coalesce(public.v4_ops_customer_bot_language(p_id),'en'));
 END IF;
 -- Only already-public, currently verified fixed-price NFT listings with a matching
 -- public market announcement. Never return price, private owner, or an arbitrary URL.
 IF to_regclass('public.products') IS NOT NULL THEN
  SELECT p.nft_item_address INTO nft FROM public.products p WHERE p.id=p_value::uuid;
  IF nft ~ '^0:[0-9a-f]{64}$' THEN
   fixed_item:=v4_ops_private.customer_watch_fixed(nft);
   IF fixed_item->>'id'=p_value AND v4_ops_private.customer_watch_auction(nft) IS NULL THEN
    SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(public.v4_ops_customer_market('',p_value::uuid,NULL)) x
     WHERE x->>'id'=p_value AND x->>'kind'='listing' AND x->>'amount'=fixed_item->>'amount') INTO shareable;
   END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('ready',true,'shareable',shareable);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_experience(text,text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_experience(text,text,text,text,bigint) TO service_role;
COMMIT;
