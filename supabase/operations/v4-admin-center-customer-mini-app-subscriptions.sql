BEGIN;
-- Independent root pilot for managing the existing Bot watches. No new notification or financial authority.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN subscriptions_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.v4_ops_customer_mini_app_subscriptions(p_id text,p_page text,p_action text,p_item uuid,p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; t timestamptz:=clock_timestamp(); bucket timestamptz:=date_trunc('minute',t); changed boolean:=NULL; items jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','auctions','assets','orders','store')
 OR p_action IS NULL OR p_action NOT IN ('status','read','enable','disable','remove')
 OR ((p_action IN ('status','read')) IS DISTINCT FROM (p_item IS NULL))
 OR p_expires IS NULL OR p_expires<=extract(epoch from t) OR p_expires>extract(epoch from t)+930 THEN RETURN '{"rejected":true}'::jsonb;END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR NOT policy.subscriptions_enabled THEN RETURN '{"disabled":true}'::jsonb;END IF;
 IF NOT p_page=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 IF p_action='status' THEN RETURN '{"ready":true,"items":[],"changed":null}'::jsonb;END IF;
 -- Serialize with the Bot's own consent and deletion operations; never take a caller-supplied owner.
 PERFORM pg_advisory_xact_lock(hashtextextended('customer-watch:'||p_id,0));
 IF p_expires<=extract(epoch from clock_timestamp()) THEN RETURN '{"rejected":true}'::jsonb;END IF;
 IF p_action IN ('enable','disable') THEN
  changed:=public.v4_ops_customer_watch_alert_set(p_id,p_action='enable','watch',p_item,NULL);
 ELSIF p_action='remove' THEN
  changed:=public.v4_ops_customer_watch(p_id,false,p_item,NULL);
 END IF;
 items:=public.v4_ops_customer_watch_alert_list(p_id);
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR jsonb_array_length(items)>10 THEN RAISE EXCEPTION 'INVALID_SUBSCRIPTION_LIST';END IF;
 RETURN jsonb_build_object('ready',true,'items',items,'changed',changed);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_subscriptions(text,text,text,uuid,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_subscriptions(text,text,text,uuid,bigint) TO service_role;
COMMIT;
