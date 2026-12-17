BEGIN;
-- Independent, default-off, privacy-minimal best-effort operational counters.
-- No identity, payload, link, money, transaction, or client click is stored.
CREATE TABLE v4_ops_private.customer_mini_app_metric_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE v4_ops_private.customer_mini_app_metrics(
 day date NOT NULL,
 event text NOT NULL CHECK(event IN ('page_read','browse','search','detail','listing_check','account','wallet','linked_assets','subscriptions','support','language','share_eligible','share_unavailable','invite_eligible','invite_unavailable')),
 requests bigint NOT NULL CHECK(requests BETWEEN 1 AND 1000000000000),
 PRIMARY KEY(day,event)
);
ALTER TABLE v4_ops_private.customer_mini_app_metric_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.customer_mini_app_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_mini_app_metric_policy,v4_ops_private.customer_mini_app_metrics FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO v4_ops_private.customer_mini_app_metric_policy(singleton) VALUES(true);

CREATE FUNCTION public.v4_ops_customer_mini_app_metric_record(p_event text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE d date:=(clock_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
 IF p_event IS NULL OR p_event NOT IN ('page_read','browse','search','detail','listing_check','account','wallet','linked_assets','subscriptions','support','language','share_eligible','share_unavailable','invite_eligible','invite_unavailable') THEN RAISE EXCEPTION 'MINI_APP_METRIC_INVALID';END IF;
 -- Only the service role receives EXECUTE; the Edge handler calls it after verification. The existing root trial is required.
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_mini_app_metric_policy WHERE singleton AND enabled)
 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_mini_app_release WHERE singleton AND mode='root')
 THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.customer_mini_app_metrics WHERE day<d-29;
 INSERT INTO v4_ops_private.customer_mini_app_metrics AS m(day,event,requests) VALUES(d,p_event,1)
 ON CONFLICT(day,event) DO UPDATE SET requests=least(m.requests+1,1000000000000);
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_customer_mini_app_metric_summary()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; d date:=(clock_timestamp() AT TIME ZONE 'UTC')::date;
BEGIN
 m:=v4_ops_private.member_for_basic_session();
 IF auth.uid() IS NULL OR m.is_root IS DISTINCT FROM true THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object(
 'enabled',EXISTS(SELECT 1 FROM v4_ops_private.customer_mini_app_metric_policy WHERE singleton AND enabled)
  AND EXISTS(SELECT 1 FROM v4_ops_private.customer_mini_app_release WHERE singleton AND mode='root'),
 'from',d-6,'through',d,'counts',
 coalesce((SELECT jsonb_object_agg(q.event,q.total::text) FROM (
  SELECT event,sum(requests) AS total FROM v4_ops_private.customer_mini_app_metrics WHERE day BETWEEN d-6 AND d GROUP BY event
 ) q),'{}'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_metric_record(text),public.v4_ops_customer_mini_app_metric_summary() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_metric_record(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_metric_summary() TO authenticated;
COMMIT;
