BEGIN;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444445' THEN '{}'::jsonb END
$fixture$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','auctions','store'];
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_support(text,text,text,text,text,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_support(text,text,text,text,text,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_support(text,text,text,text,text,bigint)','EXECUTE') THEN RAISE EXCEPTION 'support grants';END IF;
 IF public.v4_ops_customer_mini_app_support('444445','assets','read',NULL,NULL,t)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'default closed';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET support_enabled=true;
SET LOCAL ROLE service_role;
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; r jsonb; own jsonb; foreign_ticket jsonb; BEGIN
 foreign_ticket:=public.v4_ops_support_bot_v2('555556','account','login');
 IF foreign_ticket->>'id' IS NULL THEN RAISE EXCEPTION 'foreign fixture';END IF;
 IF public.v4_ops_customer_mini_app_support('555556','assets','read',NULL,NULL,t)<>'{"denied":true}'::jsonb
 OR public.v4_ops_customer_mini_app_support('444445','assets','read',NULL,NULL,t-900)<>'{"rejected":true}'::jsonb
 OR public.v4_ops_customer_mini_app_support('444445','assets','submit','ads','refund',t)<>'{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'identity/pair gate';END IF;
 IF public.v4_ops_customer_mini_app_support('444445','assets','read',NULL,NULL,t)<>'{"ready":true,"ticket":null}'::jsonb THEN RAISE EXCEPTION 'foreign ticket leaked';END IF;
 own:=public.v4_ops_customer_mini_app_support('444445','assets','submit','trade','delivery',t)->'ticket';
 IF own->>'id' IS NULL OR own->>'category'<>'trade' OR own->>'issue'<>'delivery' OR own->>'state'<>'open' THEN RAISE EXCEPTION 'support creation';END IF;
 IF own IS DISTINCT FROM public.v4_ops_support_bot_v2('444445',NULL,NULL) THEN RAISE EXCEPTION 'shared Bot ticket';END IF;
 r:=public.v4_ops_customer_mini_app_support('444445','assets','submit','account','login',t);
 IF r->'ticket' IS DISTINCT FROM own THEN RAISE EXCEPTION 'active ticket reuse';END IF;
 IF public.v4_ops_customer_mini_app_support('444445','assets','status',NULL,NULL,t)<>'{"ready":true,"ticket":null}'::jsonb THEN RAISE EXCEPTION 'status privacy';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM v4_ops_private.support_tickets x JOIN v4_ops_private.tasks y ON y.id=x.task_id WHERE x.telegram_id='444445' AND y.module='support' AND y.source_ref='bot-support:'||x.id::text)<>1 THEN RAISE EXCEPTION 'single Admin Center task';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_support('444445','assets','read',NULL,NULL,floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"denied":true}'::jsonb THEN RAISE EXCEPTION 'page gate';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_support('444445','marketplace','read',NULL,NULL,floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'public gate';END IF;END $test$;
ROLLBACK;
