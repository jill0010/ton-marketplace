BEGIN;
-- All fixture rows and the narrow Bot gate double are rolled back.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE private.wallet_identities(id uuid PRIMARY KEY,network text,raw_address text);
CREATE TABLE private.v4_offchain_wallet_accounts(telegram_id text PRIMARY KEY,wallet_identity_id uuid,username text,display_name text,linked_at timestamptz);
CREATE TABLE public.v4_offchain_channels(chat_id text PRIMARY KEY,seller_telegram_id text,username text,title text,chat_type text,state text,price_nano bigint,payout_wallet text,checked_at timestamptz,updated_at timestamptz);
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444444' THEN '{}'::jsonb END
$fixture$;
CREATE FUNCTION public.v4_offchain_native_import_enabled() RETURNS boolean LANGUAGE sql AS $fixture$ SELECT current_setting('test.asset_import',true)='yes' $fixture$;
CREATE FUNCTION public.v4_offchain_native_import_allowed(p_id text) RETURNS boolean LANGUAGE sql AS $fixture$ SELECT p_id='444444' AND current_setting('test.asset_allowed',true)='yes' $fixture$;
INSERT INTO private.wallet_identities VALUES
 ('a0000000-0000-0000-0000-000000000001','-239','0:'||repeat('a',64)),
 ('a0000000-0000-0000-0000-000000000002','-239','0:'||repeat('b',64));
INSERT INTO private.v4_offchain_wallet_accounts VALUES
 ('444444','a0000000-0000-0000-0000-000000000001','root_fixture','Current',now()),
 ('555555','a0000000-0000-0000-0000-000000000001','second_fixture','Second',now()),
 ('666666','a0000000-0000-0000-0000-000000000002','FOREIGN','FOREIGN',now());
INSERT INTO public.v4_offchain_channels VALUES
 ('-1001','444444','OwnChannel','Own','channel','listed',1000000000,'0:'||repeat('a',64),now(),now()),
 ('-1002','555555','OwnGroup','Group','supergroup','draft',NULL,NULL,now(),now()),
 ('-1003','555555','FOREIGN_PAYOUT','Foreign payout','channel','listed',1000000000,'0:'||repeat('b',64),now(),now()),
 ('-1004','666666','FOREIGN_ACCOUNT','Foreign account','channel','draft',NULL,NULL,now(),now());
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',wallet_identity_enabled=true,asset_management_enabled=false;
DELETE FROM v4_ops_private.customer_mini_app_limits WHERE telegram_id IN ('444444','666666');
DO $test$ BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_assets(text,text,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_assets(text,text,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_assets(text,text,bigint)','EXECUTE') THEN RAISE EXCEPTION 'asset access isolation';END IF;
 IF public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'default closed';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET asset_management_enabled=true;
SET LOCAL ROLE service_role;
DO $test$ DECLARE ts bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF public.v4_ops_customer_mini_app_assets('666666',repeat('a',64),ts)<>'{"denied":true}'::jsonb OR public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),ts)<>'{"ready":true,"state":"verify"}'::jsonb THEN RAISE EXCEPTION 'root and proof';END IF;
END $test$;
RESET ROLE;
INSERT INTO v4_ops_private.customer_mini_app_wallet(telegram_id,session_hash,wallet_raw,proof_expires_at) VALUES('444444',repeat('a',64),'0:'||repeat('b',64),clock_timestamp()+interval '5 minutes');
SET LOCAL ROLE service_role;
DO $test$ DECLARE ts bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),ts)<>'{"ready":true,"state":"link"}'::jsonb THEN RAISE EXCEPTION 'mismatched permanent link';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_wallet SET wallet_raw='0:'||repeat('a',64);
SET LOCAL ROLE service_role;
DO $test$ DECLARE ts bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; r jsonb; BEGIN
 IF public.v4_ops_customer_mini_app_assets('444444',repeat('b',64),ts)<>'{"ready":true,"state":"verify"}'::jsonb THEN RAISE EXCEPTION 'session isolation';END IF;
 r:=public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),ts);
 IF r->>'state'<>'ready' OR jsonb_array_length(r->'accounts')<>2 OR jsonb_array_length(r->'assets')<>2 OR r::text LIKE '%FOREIGN%' OR r->>'importAllowed'<>'false'
 OR r::text LIKE '%444444%' OR r::text LIKE '%555555%' THEN RAISE EXCEPTION 'read isolation: %',r;END IF;
 PERFORM set_config('test.asset_import','yes',true);
 r:=public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),ts);
 IF r->>'importAllowed'<>'false' THEN RAISE EXCEPTION 'independent website gate';END IF;
 PERFORM set_config('test.asset_allowed','yes',true);
 r:=public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),ts);
 IF r->>'importAllowed'<>'true' THEN RAISE EXCEPTION 'existing gate not reused';END IF;
END $test$;
RESET ROLE;
INSERT INTO public.v4_offchain_channels
 SELECT '-'||(2000+n)::text,'444444','Extra'||n,'Extra','channel','draft',NULL,NULL,now(),now() FROM generate_series(1,201)n;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800);
 IF jsonb_array_length(r->'assets')<>200 OR r->>'moreAssets'<>'true' THEN RAISE EXCEPTION 'bounded snapshot';END IF;
END $test$;
INSERT INTO private.v4_offchain_wallet_accounts SELECT '7'||n::text,'a0000000-0000-0000-0000-000000000001','extra'||n,NULL,now() FROM generate_series(1,51)n;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800);
 IF jsonb_array_length(r->'accounts')<>50 OR r->>'moreAccounts'<>'true' OR r->'accounts'->0->>'current'<>'true' THEN RAISE EXCEPTION 'bounded accounts';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"denied":true}'::jsonb THEN RAISE EXCEPTION 'page gate';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace','assets','orders','auctions','store'];
UPDATE v4_ops_private.customer_mini_app_wallet SET proof_expires_at=clock_timestamp()-interval '1 second';
DO $test$ DECLARE ts bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),ts)<>'{"ready":true,"state":"verify"}'::jsonb THEN RAISE EXCEPTION 'expired proof';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_assets('444444',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'public mode forbidden';END IF;
END $test$;
ROLLBACK;
