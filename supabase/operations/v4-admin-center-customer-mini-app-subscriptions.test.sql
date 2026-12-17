BEGIN;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444444' THEN '{}'::jsonb END
$fixture$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','auctions','store'];
INSERT INTO v4_ops_private.customer_watches(id,telegram_id,nft,label) VALUES
 ('a0000000-0000-0000-0000-000000000001','444444','0:'||repeat('a',64),'Own watch'),
 ('a0000000-0000-0000-0000-000000000002','555555','0:'||repeat('b',64),'FOREIGN watch');
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_subscriptions(text,text,text,uuid,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_subscriptions(text,text,text,uuid,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_subscriptions(text,text,text,uuid,bigint)','EXECUTE') THEN RAISE EXCEPTION 'subscription grants';END IF;
 IF public.v4_ops_customer_mini_app_subscriptions('444444','assets','read',NULL,t)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'default closed';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET subscriptions_enabled=true;
SET LOCAL ROLE service_role;
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; r jsonb; own uuid:='a0000000-0000-0000-0000-000000000001'; other_id uuid:='a0000000-0000-0000-0000-000000000002'; BEGIN
 IF public.v4_ops_customer_mini_app_subscriptions('555555','assets','read',NULL,t)<>'{"denied":true}'::jsonb OR public.v4_ops_customer_mini_app_subscriptions('444444','assets','read',NULL,t-900)<>'{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'identity gate';END IF;
 IF public.v4_ops_customer_mini_app_subscriptions('444444','assets','status',NULL,t)->'items'<>'[]'::jsonb THEN RAISE EXCEPTION 'capability privacy';END IF;
 r:=public.v4_ops_customer_mini_app_subscriptions('444444','assets','read',NULL,t);
 IF jsonb_array_length(r->'items')<>1 OR r::text LIKE '%FOREIGN%' OR r->'items'->0->>'enabled'<>'false' THEN RAISE EXCEPTION 'own list';END IF;
 FOREACH other_id IN ARRAY ARRAY['a0000000-0000-0000-0000-000000000002'::uuid] LOOP
  IF public.v4_ops_customer_mini_app_subscriptions('444444','assets','enable',other_id,t)->>'changed'<>'false' OR public.v4_ops_customer_mini_app_subscriptions('444444','assets','remove',other_id,t)->>'changed'<>'false' THEN RAISE EXCEPTION 'foreign mutation';END IF;
 END LOOP;
 r:=public.v4_ops_customer_mini_app_subscriptions('444444','assets','enable',own,t);
 IF r->>'changed'<>'true' OR r->'items'->0->>'enabled'<>'true' OR public.v4_ops_customer_watch_alert_list('444444')->0->>'enabled'<>'true' THEN RAISE EXCEPTION 'shared consent';END IF;
 r:=public.v4_ops_customer_mini_app_subscriptions('444444','assets','disable',own,t);
 IF r->>'changed'<>'true' OR r->'items'->0->>'enabled'<>'false' THEN RAISE EXCEPTION 'mute retains watch';END IF;
 r:=public.v4_ops_customer_mini_app_subscriptions('444444','assets','remove',own,t);
 IF r->>'changed'<>'true' OR r->'items'<>'[]'::jsonb OR jsonb_array_length(public.v4_ops_customer_watch_alert_list('555555'))<>1 THEN RAISE EXCEPTION 'unsubscribe isolation';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_subscriptions('444444','assets','read',NULL,floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"denied":true}'::jsonb THEN RAISE EXCEPTION 'page gate';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_subscriptions('444444','marketplace','read',NULL,floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'public gate';END IF;END $test$;
ROLLBACK;
