BEGIN;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444446' THEN '{}'::jsonb END
$fixture$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','auctions','store'],public_share_enabled=true;
DO $test$ DECLARE t bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint+800; BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_launch(text,text,text,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_launch(text,text,text,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_launch(text,text,text,bigint)','EXECUTE')
 OR public.v4_ops_customer_mini_app_launch('444446','a0000000-0000-0000-0000-000000000031','2',t)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'launch default/grants';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET deep_link_enabled=true;
CREATE TABLE public.products(id uuid PRIMARY KEY,nft_item_address text,type text,version integer);
INSERT INTO public.products VALUES
 ('a0000000-0000-0000-0000-000000000031','0:'||repeat('a',64),'username',2),
 ('a0000000-0000-0000-0000-000000000032','0:'||repeat('b',64),'username',2),
 ('a0000000-0000-0000-0000-000000000033','0:'||repeat('c',64),'username',2),
 ('a0000000-0000-0000-0000-000000000034','0:'||repeat('d',64),'username',2),
 ('a0000000-0000-0000-0000-000000000036','0:'||repeat('e',64),'username',0);
CREATE OR REPLACE FUNCTION v4_ops_private.customer_watch_fixed(p_nft text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fixture$
 SELECT jsonb_build_object('id',id,'version',version,'name','@fixture','amount','5','at','2026-12-17T00:00:00Z','private','NEVER') FROM public.products WHERE nft_item_address=p_nft AND p_nft<>'0:'||repeat('d',64)
$fixture$;
CREATE OR REPLACE FUNCTION v4_ops_private.customer_watch_auction(p_nft text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_nft='0:'||repeat('c',64) THEN '{"id":"auction"}'::jsonb END
$fixture$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_market(p_filter text,p_product uuid,p_owner text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_product='a0000000-0000-0000-0000-000000000032' THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object('id',p_product,'kind','listing','amount','5')) END
$fixture$;
SET LOCAL ROLE service_role;
DO $test$ DECLARE t bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint+800; id text:='a0000000-0000-0000-0000-000000000031'; k text; r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_launch('444446',id,'2',t);
 IF r IS DISTINCT FROM jsonb_build_object('ready',true,'launch',jsonb_build_object('id',id,'version','2','name','@fixture','category','username','status','listed','amount','5','updated','2026-12-17T00:00:00Z')) THEN RAISE EXCEPTION 'exact launch %',r;END IF;
 FOREACH k IN ARRAY ARRAY['a0000000-0000-0000-0000-000000000032','a0000000-0000-0000-0000-000000000033','a0000000-0000-0000-0000-000000000034','a0000000-0000-0000-0000-000000000035','a0000000-0000-0000-0000-000000000036'] LOOP
  IF public.v4_ops_customer_mini_app_launch('444446',k,'2',t)<>'{"ready":true,"launch":null}'::jsonb THEN RAISE EXCEPTION 'unsafe launch';END IF;
 END LOOP;
 IF public.v4_ops_customer_mini_app_launch('444446',id,'1',t)<>'{"ready":true,"launch":null}'::jsonb
 OR public.v4_ops_customer_mini_app_launch('444446',id,'0',t)<>'{"rejected":true}'::jsonb
 OR public.v4_ops_customer_mini_app_launch('555557',id,'2',t)<>'{"denied":true}'::jsonb
 OR public.v4_ops_customer_mini_app_launch('444446',id,'2',t-900)<>'{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'old version/identity';END IF;
END $test$;
RESET ROLE;
UPDATE public.products SET version=3 WHERE id='a0000000-0000-0000-0000-000000000031';
SET LOCAL ROLE service_role;
DO $test$ DECLARE t bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint+800; BEGIN
 IF public.v4_ops_customer_mini_app_launch('444446','a0000000-0000-0000-0000-000000000031','2',t)<>'{"ready":true,"launch":null}'::jsonb THEN RAISE EXCEPTION 'relisted old link';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET public_share_enabled=false;
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_launch('444446','a0000000-0000-0000-0000-000000000031','3',floor(extract(epoch FROM clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'share pause';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET public_share_enabled=true,pages=ARRAY['assets'];
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_launch('444446','a0000000-0000-0000-0000-000000000031','3',floor(extract(epoch FROM clock_timestamp()))::bigint+800)<>'{"denied":true}'::jsonb THEN RAISE EXCEPTION 'page pause';END IF;END $test$;
ROLLBACK;
