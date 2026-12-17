BEGIN;
-- Isolated fixture: use actual root policy rejection, then a narrow transaction
-- local test double for the current root binding. Existing Bot suite tests it.
DO $test$ BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_wallet(text,text,text,bigint,text,text,text,bigint)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_wallet(text,text,text,bigint,text,text,text,bigint)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_wallet(text,text,text,bigint,text,text,text,bigint)','EXECUTE')
 OR has_table_privilege('service_role','v4_ops_private.customer_mini_app_wallet','SELECT,INSERT,UPDATE,DELETE')
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='v4_ops_private.customer_mini_app_wallet'::regclass) THEN RAISE EXCEPTION 'wallet access isolation';END IF;
 IF public.v4_ops_customer_mini_app_wallet('444444','marketplace',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800,'status',NULL,NULL,NULL) <> '{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'default not disabled';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',wallet_identity_enabled=true;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_wallet('444444','marketplace',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800,'status',NULL,NULL,NULL) <> '{"denied":true}'::jsonb THEN RAISE EXCEPTION 'non-root access';END IF;
END $test$;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id IN ('444444','555555') THEN '{}'::jsonb END
$fixture$;
-- CI's Ads tables are intentionally skeletal. Extend inside this rolled-back
-- transaction using the actual production schema's read-only columns.
ALTER TABLE public.ads_campaigns ADD COLUMN IF NOT EXISTS wallet_raw text,ADD COLUMN IF NOT EXISTS title text,ADD COLUMN IF NOT EXISTS created_at timestamptz;
CREATE TABLE public.ads_coupons(wallet_raw text,remaining_nano bigint,expires_at timestamptz);
CREATE TABLE public.ads_daily_stats(campaign_id uuid,day date,impressions bigint,valid_clicks bigint,spend_nano bigint);
INSERT INTO public.ads_accounts(wallet_raw,paid_nano,gift_nano) VALUES('0:'||repeat('c',64),1000000001,2),('0:'||repeat('d',64),999999,88888);
INSERT INTO public.ads_campaigns(id,wallet_raw,title,status,created_at) VALUES
 ('b0000000-0000-0000-0000-000000000001','0:'||repeat('c',64),'Own campaign','approved',now()),
 ('b0000000-0000-0000-0000-000000000002','0:'||repeat('d',64),'FOREIGN','approved',now());
INSERT INTO public.ads_daily_stats VALUES
 ('b0000000-0000-0000-0000-000000000001',current_date,14,3,8),
 ('b0000000-0000-0000-0000-000000000001',current_date-31,999,999,999),
 ('b0000000-0000-0000-0000-000000000002',current_date,999,999,999);
INSERT INTO public.ads_coupons VALUES('0:'||repeat('c',64),4,now()+interval '1 day'),('0:'||repeat('c',64),999,now()-interval '1 day'),('0:'||repeat('d',64),999,now()+interval '1 day');
DELETE FROM v4_ops_private.customer_mini_app_limits WHERE telegram_id IN ('444444','555555');
SET LOCAL ROLE service_role;
DO $test$
DECLARE a text:=repeat('a',64); b text:=repeat('b',64); p text:='mini-app-v1:'||repeat('e',64); w text:='0:'||repeat('c',64);
 ts bigint:=floor(extract(epoch from clock_timestamp())); r jsonb;
BEGIN
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'issue',p,NULL,NULL);
 IF r->>'payload'<>p OR r->>'verified'<>'false' THEN RAISE EXCEPTION 'challenge';END IF;
 IF public.v4_ops_customer_mini_app_wallet('555555','marketplace',a,ts+800,'preverify',p,NULL,NULL) <> '{"rejected":true}'::jsonb
 OR public.v4_ops_customer_mini_app_wallet('444444','marketplace',b,ts+800,'preverify',p,NULL,NULL) <> '{"rejected":true}'::jsonb
 THEN RAISE EXCEPTION 'challenge subject/session isolation';END IF;
 IF public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'preverify',p,NULL,NULL) <> '{"proofAllowed":true}'::jsonb THEN RAISE EXCEPTION 'proof gate';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'verify',p,w,ts);
 IF r->>'wallet'<>w OR r->>'verified'<>'true' OR r->>'adsAuthorized'<>'false' THEN RAISE EXCEPTION 'identity link';END IF;
 IF public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'verify',p,w,ts) <> '{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'proof replay';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'ads_read',NULL,NULL,NULL);
 IF r ? 'ads' OR r->>'adsAuthorized'<>'false' THEN RAISE EXCEPTION 'implicit ad grant';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'ads_grant',NULL,NULL,NULL);
 IF r->>'adsAuthorized'<>'true' OR r ? 'ads' THEN RAISE EXCEPTION 'separate consent';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'ads_read',NULL,NULL,NULL);
 IF r->'ads'<> '{"paidNano":"1000000001","giftNano":"2","couponNano":"4","impressions":"14","clicks":"3","spendNano":"8","campaigns":[{"title":"Own campaign","status":"approved"}],"more":false}'::jsonb THEN RAISE EXCEPTION 'ad projection: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_wallet('555555','marketplace',a,ts+800,'ads_read',NULL,NULL,NULL);
 IF r ? 'ads' OR r->>'verified'<>'false' THEN RAISE EXCEPTION 'foreign ad read';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',b,ts+800,'ads_read',NULL,NULL,NULL);
 IF r ? 'ads' OR r->>'verified'<>'false' THEN RAISE EXCEPTION 'foreign launch ad read';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'ads_revoke',NULL,NULL,NULL);
 IF r->>'adsAuthorized'<>'false' THEN RAISE EXCEPTION 'revoke';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'ads_read',NULL,NULL,NULL);
 IF r ? 'ads' THEN RAISE EXCEPTION 'revoked read';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',a,ts+800,'ads_grant',NULL,NULL,NULL);
 IF r->>'adsAuthorized'<>'true' THEN RAISE EXCEPTION 'grant';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_wallet SET proof_expires_at=clock_timestamp()-interval '1 second' WHERE telegram_id='444444';
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; ts bigint:=floor(extract(epoch from clock_timestamp())); BEGIN
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',repeat('a',64),ts+800,'ads_read',NULL,NULL,NULL);
 IF r ? 'ads' OR r->>'verified'<>'false' THEN RAISE EXCEPTION 'expiration';END IF;
 r:=public.v4_ops_customer_mini_app_wallet('444444','marketplace',repeat('a',64),ts+800,'unlink',NULL,NULL,NULL);
 IF r->>'verified'<>'false' THEN RAISE EXCEPTION 'unlink';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN IF EXISTS (SELECT 1 FROM v4_ops_private.customer_mini_app_wallet WHERE telegram_id='444444') THEN RAISE EXCEPTION 'unlink persisted';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_wallet('444444','marketplace',repeat('a',64),floor(extract(epoch from clock_timestamp()))::bigint+800,'status',NULL,NULL,NULL) <> '{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'public unexpectedly enabled';END IF;END $test$;
ROLLBACK;
