BEGIN;
-- Independent root pilot; share the existing customer Bot support queue without new financial authority.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN support_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.v4_ops_customer_mini_app_support(p_id text,p_page text,p_action text,p_category text,p_issue text,p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; t timestamptz:=clock_timestamp(); bucket timestamptz:=date_trunc('minute',t); ticket jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','auctions','assets','orders','store')
 OR p_action IS NULL OR p_action NOT IN ('status','read','submit')
 OR (p_action IN ('status','read') AND (p_category IS NOT NULL OR p_issue IS NOT NULL))
 OR (p_action='submit' AND (p_category IS NULL OR p_issue IS NULL OR NOT (
  (p_category='trade' AND p_issue IN ('order','delivery','refund','other')) OR
  (p_category='premium' AND p_issue IN ('payment','delivery','other')) OR
  (p_category='ads' AND p_issue IN ('deposit','review','display','other')) OR
  (p_category='account' AND p_issue IN ('login','identity','assets','other')) OR
  (p_category='other' AND p_issue='general'))))
 OR p_expires IS NULL OR p_expires<=extract(epoch from t) OR p_expires>extract(epoch from t)+930 THEN RETURN '{"rejected":true}'::jsonb;END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR NOT policy.support_enabled THEN RETURN '{"disabled":true}'::jsonb;END IF;
 IF NOT p_page=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 IF p_action='status' THEN RETURN '{"ready":true,"ticket":null}'::jsonb;END IF;
 -- Serialize with existing Bot support creation; preserve shared quotas and existing open ticket.
 PERFORM pg_advisory_xact_lock(481031);
 IF p_expires<=extract(epoch from clock_timestamp()) THEN RETURN '{"rejected":true}'::jsonb;END IF;
 ticket:=public.v4_ops_support_bot_v2(p_id,p_category,p_issue);
 IF ticket->>'state'='rate_limited' THEN RETURN '{"limited":true}'::jsonb;END IF;
 IF p_action='submit' AND ticket IS NULL THEN RAISE EXCEPTION 'SUPPORT_UNAVAILABLE';END IF;
 RETURN jsonb_build_object('ready',true,'ticket',ticket);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_support(text,text,text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_support(text,text,text,text,text,bigint) TO service_role;
COMMIT;
