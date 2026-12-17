BEGIN;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444446' THEN '{}'::jsonb END
$fixture$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','auctions','store'];
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_experience(text,text,text,text,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_experience(text,text,text,text,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_experience(text,text,text,text,bigint)','EXECUTE') THEN RAISE EXCEPTION 'experience grants';END IF;
 IF public.v4_ops_customer_mini_app_experience('444446','assets','language_read',NULL,t)<>'{"disabled":true}'::jsonb
 OR public.v4_ops_customer_mini_app_experience('444446','marketplace','share_check','a0000000-0000-0000-0000-000000000031',t)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'default closed';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET language_settings_enabled=true;
SET LOCAL ROLE service_role;
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; k text; r jsonb; BEGIN
 PERFORM public.v4_ops_customer_bot_language_set('555557','ja');
 IF public.v4_ops_customer_mini_app_experience('444446','assets','language_read',NULL,t)<> '{"ready":true,"language":"en"}'::jsonb
 OR public.v4_ops_customer_mini_app_experience('555557','assets','language_read',NULL,t)<>'{"denied":true}'::jsonb
 OR public.v4_ops_customer_mini_app_experience('555557','assets','language_set','ar',t)<>'{"denied":true}'::jsonb
 OR public.v4_ops_customer_mini_app_experience('444446','assets','language_set','de',t)<>'{"rejected":true}'::jsonb
 OR public.v4_ops_customer_mini_app_experience('444446','assets','language_set','zh',t-900)<>'{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'language identity gate';END IF;
 FOREACH k IN ARRAY ARRAY['en','zh','zh-TW','ru','es','ja','fr','ar'] LOOP
  r:=public.v4_ops_customer_mini_app_experience('444446','assets','language_set',k,t);
  IF r->>'language' IS DISTINCT FROM k
  OR public.v4_ops_customer_bot_language('444446') IS DISTINCT FROM k THEN RAISE EXCEPTION 'shared language';END IF;
 END LOOP;
 PERFORM public.v4_ops_customer_bot_language_set('444446','zh-TW');
 IF public.v4_ops_customer_mini_app_experience('444446','assets','language_read',NULL,t)->>'language'<>'zh-TW'
 OR public.v4_ops_customer_bot_language('555557')<>'ja' THEN RAISE EXCEPTION 'Bot readback/foreign preference';END IF;
 IF public.v4_ops_customer_mini_app_experience('444446','marketplace','share_check','a0000000-0000-0000-0000-000000000031',t)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'independent share gate';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET public_share_enabled=true;
-- Isolated fixtures exercise the new orchestration, while authoritative listing
-- and market-source qualification are covered by their existing regression suites.
CREATE TABLE public.products(id uuid PRIMARY KEY,nft_item_address text);
INSERT INTO public.products VALUES ('a0000000-0000-0000-0000-000000000031','0:'||repeat('a',64)),('a0000000-0000-0000-0000-000000000032','0:'||repeat('b',64)),('a0000000-0000-0000-0000-000000000033','0:'||repeat('c',64)),('a0000000-0000-0000-0000-000000000034','0:'||repeat('d',64)),('a0000000-0000-0000-0000-000000000036','0:'||repeat('e',64));
CREATE OR REPLACE FUNCTION v4_ops_private.customer_watch_fixed(p_nft text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fixture$
 SELECT jsonb_build_object('id',id,'amount','5') FROM public.products WHERE nft_item_address=p_nft AND p_nft<>'0:'||repeat('d',64)
$fixture$;
CREATE OR REPLACE FUNCTION v4_ops_private.customer_watch_auction(p_nft text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_nft='0:'||repeat('c',64) THEN '{"id":"auction"}'::jsonb END
$fixture$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_market(p_filter text,p_product uuid,p_owner text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_product='a0000000-0000-0000-0000-000000000032' THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('id',p_product,'kind','listing','amount',CASE WHEN p_product='a0000000-0000-0000-0000-000000000036' THEN '4' ELSE '5' END,'ignored','PRIVATE')) END
$fixture$;
SET LOCAL ROLE service_role;
DO $test$ DECLARE t bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; k text; BEGIN
 IF public.v4_ops_customer_mini_app_experience('444446','marketplace','share_check','a0000000-0000-0000-0000-000000000031',t)<>'{"ready":true,"shareable":true}'::jsonb THEN RAISE EXCEPTION 'public share';END IF;
 FOREACH k IN ARRAY ARRAY['a0000000-0000-0000-0000-000000000032','a0000000-0000-0000-0000-000000000033','a0000000-0000-0000-0000-000000000034','a0000000-0000-0000-0000-000000000035','a0000000-0000-0000-0000-000000000036'] LOOP
  IF public.v4_ops_customer_mini_app_experience('444446','marketplace','share_check',k,t)<>'{"ready":true,"shareable":false}'::jsonb THEN RAISE EXCEPTION 'unsafe share';END IF;
 END LOOP;
 IF public.v4_ops_customer_mini_app_experience('555557','marketplace','share_check','a0000000-0000-0000-0000-000000000031',t)<>'{"denied":true}'::jsonb
 OR public.v4_ops_customer_mini_app_experience('444446','orders','share_check','a0000000-0000-0000-0000-000000000031',t)<>'{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'share identity/page';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_experience('444446','assets','language_read',NULL,floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"denied":true}'::jsonb THEN RAISE EXCEPTION 'page gate';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_experience('444446','marketplace','language_read',NULL,floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'public gate';END IF;END $test$;
ROLLBACK;
