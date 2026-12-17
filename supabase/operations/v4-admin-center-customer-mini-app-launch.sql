BEGIN;
-- This receiver is not public launch authorization or a link publisher.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN deep_link_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.v4_ops_customer_mini_app_launch(p_id text,p_item text,p_version text,p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; t timestamptz:=clock_timestamp(); bucket timestamptz:=date_trunc('minute',t); item jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$'
 OR p_item IS NULL OR p_item !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 OR p_version IS NULL OR p_version !~ '^[1-9][0-9]{0,9}$'
 OR p_expires IS NULL OR p_expires<=extract(epoch FROM t) OR p_expires>extract(epoch FROM t)+930 THEN RETURN '{"rejected":true}'::jsonb;END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR NOT policy.deep_link_enabled OR NOT policy.public_share_enabled THEN RETURN '{"disabled":true}'::jsonb;END IF;
 IF NOT 'marketplace'=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 -- Use the existing versioned fixed-price mainnet projection. Only positive
 -- admitted versions qualify: legacy escrow v0 cannot be bound unambiguously.
 IF to_regclass('public.products') IS NOT NULL THEN
  SELECT jsonb_build_object('id',p.id,'version',p_version,'name',f.item->>'name','category',p.type::text,'status','listed','amount',f.item->>'amount','updated',f.item->>'at')
  INTO item FROM public.products p
  CROSS JOIN LATERAL (SELECT v4_ops_private.customer_watch_fixed(p.nft_item_address) AS item) f
  WHERE p.id=p_item::uuid AND p.nft_item_address ~ '^0:[0-9a-f]{64}$'
   AND f.item->>'id'=p_item AND f.item->>'version'=p_version
   AND v4_ops_private.customer_watch_auction(p.nft_item_address) IS NULL
   AND p.type::text IN ('username','number','phone_number','gift')
   AND EXISTS(SELECT 1 FROM jsonb_array_elements(public.v4_ops_customer_market('',p.id,NULL)) x
     WHERE x->>'id'=p_item AND x->>'kind'='listing' AND x->>'amount'=f.item->>'amount');
 END IF;
 IF p_expires<=extract(epoch FROM clock_timestamp()) THEN RETURN '{"rejected":true}'::jsonb;END IF;
 RETURN jsonb_build_object('ready',true,'launch',item);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_launch(text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_launch(text,text,text,bigint) TO service_role;
COMMIT;
