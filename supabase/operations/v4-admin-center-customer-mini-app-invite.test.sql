BEGIN;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_poll_context(p_id text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444446' THEN '{}'::jsonb END
$fixture$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','auctions','store'];
DO $test$ DECLARE exp bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_invite(text,text,bigint)','execute')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_invite(text,text,bigint)','execute')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_invite(text,text,bigint)','execute') THEN RAISE EXCEPTION 'invite grants';END IF;
 IF public.v4_ops_customer_mini_app_invite('444446','assets',exp)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'default closed';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET invite_share_enabled=true;
INSERT INTO auth.sessions(id,user_id) VALUES ('a0000000-0000-0000-0000-000000000046','b0000000-0000-0000-0000-000000000046');
INSERT INTO public.ci_ops_proofs VALUES ('b0000000-0000-0000-0000-000000000046','0:'||repeat('a',64),'-239',now(),now()+interval '1 hour');
INSERT INTO public.v4_telegram_identities(session_id,actor,telegram_id,verified_at,expires_at) VALUES ('a0000000-0000-0000-0000-000000000046','b0000000-0000-0000-0000-000000000046','444446',now(),now()+interval '1 hour');
INSERT INTO v4_ops_private.growth_referrers(wallet,telegram_id,code) VALUES ('0:'||repeat('a',64),'444446',repeat('a',32)),('0:'||repeat('b',64),'555557',repeat('b',32));
INSERT INTO v4_ops_private.growth_attributions(invitee_wallet,invitee_telegram_id,inviter_wallet,source) VALUES ('0:'||repeat('c',64),'666668','0:'||repeat('a',64),'bot'),('0:'||repeat('d',64),'777779','0:'||repeat('b',64),'website');
UPDATE v4_ops_private.growth_policy SET capture_enabled=true;
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at)
 VALUES('CI invite','first_listing','ads_credit','inviter',100,1000,10,now()-interval '1 hour',now()+interval '1 hour',0,30,'active',now()-interval '1 hour');
SET LOCAL ROLE service_role;
DO $test$ DECLARE exp bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; BEGIN
 IF public.v4_ops_customer_mini_app_invite('444446','assets',exp)<>'{"ready":true,"invite":null}'::jsonb
 OR public.v4_ops_customer_mini_app_invite('555557','assets',exp)<>'{"denied":true}'::jsonb
 OR public.v4_ops_customer_mini_app_invite('444446','assets',1)<>'{"rejected":true}'::jsonb THEN RAISE EXCEPTION 'ungranted/foreign/expired invite';END IF;
END $test$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000046","session_id":"a0000000-0000-0000-0000-000000000046","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
SELECT public.v4_growth_bot_read_access(true);
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ DECLARE exp bigint:=floor(extract(epoch from clock_timestamp()))::bigint+800; j jsonb; BEGIN
 j:=public.v4_ops_customer_mini_app_invite('444446','assets',exp);
 IF j->'invite'->>'code' IS DISTINCT FROM public.v4_ops_customer_invite('444446')
 OR j->'invite'->>'code' IS DISTINCT FROM repeat('a',32) OR j->'invite'->>'captured' IS DISTINCT FROM '1'
 OR (j->'invite'->>'validUntil')::bigint<=extract(epoch from clock_timestamp())
 OR (j->'invite'->>'validUntil')::bigint>extract(epoch from clock_timestamp())+30
 OR j::text LIKE '%wallet%' OR j::text LIKE '%666668%' OR j::text LIKE '%555557%' THEN RAISE EXCEPTION 'shared invitation and private count';END IF;
 j:=public.v4_ops_customer_mini_app_invite('444446','assets',floor(extract(epoch from clock_timestamp()))::bigint+5);
 IF (j->'invite'->>'validUntil')::bigint>extract(epoch from clock_timestamp())+5 THEN RAISE EXCEPTION 'launch bound';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.growth_campaigns SET state='paused' WHERE title='CI invite';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_invite('444446','assets',floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"ready":true,"invite":null}'::jsonb THEN RAISE EXCEPTION 'paused campaign';END IF;END $test$;
UPDATE v4_ops_private.growth_campaigns SET state='active' WHERE title='CI invite';
UPDATE v4_ops_private.growth_policy SET capture_enabled=false;
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_invite('444446','assets',floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"ready":true,"invite":null}'::jsonb THEN RAISE EXCEPTION 'capture disabled';END IF;END $test$;
UPDATE v4_ops_private.growth_policy SET capture_enabled=true;
UPDATE v4_ops_private.growth_bot_read_grants SET expires_at=clock_timestamp()-interval '1 second' WHERE telegram_id='444446';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_invite('444446','assets',floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"ready":true,"invite":null}'::jsonb THEN RAISE EXCEPTION 'expired grant';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_invite('444446','assets',floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"denied":true}'::jsonb THEN RAISE EXCEPTION 'page gate';END IF;END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DO $test$ BEGIN IF public.v4_ops_customer_mini_app_invite('444446','marketplace',floor(extract(epoch from clock_timestamp()))::bigint+800)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'public gate';END IF;END $test$;
DO $test$ BEGIN IF (SELECT count(*) FROM v4_ops_private.growth_attributions WHERE inviter_wallet='0:'||repeat('a',64))<>1 OR (SELECT count(*) FROM v4_ops_private.growth_referrers WHERE telegram_id='444446')<>1 THEN RAISE EXCEPTION 'read side effect';END IF;END $test$;
ROLLBACK;
