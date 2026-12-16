BEGIN;
DO $test$
BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_release(text,text,integer)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_release(text,text,integer)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_release(text,text,integer)','EXECUTE') THEN RAISE EXCEPTION 'release RPC role isolation';END IF;
 IF has_table_privilege('anon','v4_ops_private.customer_mini_app_release','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('authenticated','v4_ops_private.customer_mini_app_release','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('service_role','v4_ops_private.customer_mini_app_release','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'direct release table access';END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='v4_ops_private.customer_mini_app_release'::regclass) THEN RAISE EXCEPTION 'release RLS';END IF;
END $test$;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_release('777777','assets',0)<>jsonb_build_object('disabled',true) THEN RAISE EXCEPTION 'not disabled by default';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_release('777777','assets',0)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'ordinary customer entered pilot';END IF;
END $test$;
RESET ROLE;
-- Transaction-local test double captures the delegated flags; the real projection
-- and real root rejection were separately exercised above and in mini-app.test.sql.
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app(p_id text,p_page text,p_offset integer,p_public boolean,p_lookup boolean)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT jsonb_build_object('ready',true,'rows','[]'::jsonb,'more',false,'p_public',p_public,'p_lookup',p_lookup)
$fn$;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['orders','assets','assets'];
DO $test$
DECLARE r jsonb;
BEGIN
 r:=public.v4_ops_customer_mini_app_release('777777','assets',0);
 IF r->'pages'<> '["assets","orders"]'::jsonb OR r->>'p_public'<>'false' OR r->>'p_lookup'<>'false' THEN RAISE EXCEPTION 'root mode/allowlist not authoritative: %',r;END IF;
 IF public.v4_ops_customer_mini_app_release('777777','marketplace',0)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'disallowed page';END IF;
 UPDATE v4_ops_private.customer_mini_app_release SET mode='verified';
 r:=public.v4_ops_customer_mini_app_release('777777','orders',0);
 IF r->>'p_public'<>'false' OR r->>'p_lookup'<>'true' THEN RAISE EXCEPTION 'verified mode';END IF;
 UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
 r:=public.v4_ops_customer_mini_app_release('777777','orders',0);
 IF r->>'p_public'<>'true' OR r->>'p_lookup'<>'false' THEN RAISE EXCEPTION 'public mode';END IF;
 DELETE FROM v4_ops_private.customer_mini_app_release;
 IF public.v4_ops_customer_mini_app_release('777777','assets',0)<>jsonb_build_object('disabled',true) THEN RAISE EXCEPTION 'missing policy fails open';END IF;
END $test$;
ROLLBACK;
