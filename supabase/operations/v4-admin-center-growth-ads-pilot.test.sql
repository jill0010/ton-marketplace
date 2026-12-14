BEGIN;
-- Isolated Admin Center CI fixtures; the real deposit creator remains unchanged.
CREATE TABLE public.ads_deposits(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),wallet_raw text);
CREATE FUNCTION public.ads_deposit_ready() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
CREATE FUNCTION public.ads_prepare_deposit(p_wallet text,p_treasury text,p_amount bigint,p_actor uuid,p_request uuid) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE d uuid;
BEGIN INSERT INTO public.ads_deposits(wallet_raw) VALUES(p_wallet) RETURNING id INTO d;RETURN jsonb_build_object('id',d,'created',true);END $f$;
INSERT INTO v4_ops_private.growth_referrers(wallet,telegram_id) VALUES('0:'||repeat('2',64),'99002');
INSERT INTO v4_ops_private.growth_attributions(invitee_wallet,invitee_telegram_id,inviter_wallet,source,recorded_at) VALUES('0:'||repeat('1',64),'99001','0:'||repeat('2',64),'website',now()-interval '1 hour');
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at) VALUES('CI scoped Ads deposit','ads_first_deposit','ads_credit','inviter',10000000,10000000,1,now()-interval '10 minutes',now()+interval '1 hour',0,30,'active',now()-interval '5 minutes');
DO $t$ BEGIN
 IF has_function_privilege('authenticated','public.v4_growth_ads_pilot_prepare(text,text,bigint,uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.v4_growth_ads_pilot_status(text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grants';END IF;
 IF public.v4_growth_ads_pilot_status('0:'||repeat('1',64))->>'ready'<>'false' THEN RAISE EXCEPTION 'enabled on install';END IF;
END $t$;
INSERT INTO v4_ops_private.growth_ads_deposit_pilot(campaign_id,wallet,enabled,expires_at) SELECT id,'0:'||repeat('1',64),true,now()+interval '30 minutes' FROM v4_ops_private.growth_campaigns WHERE title='CI scoped Ads deposit';
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF public.v4_growth_ads_pilot_status('0:'||repeat('2',64))->>'ready'<>'false' OR public.v4_growth_ads_pilot_status('0:'||repeat('1',64))->>'ready'<>'true' THEN RAISE EXCEPTION 'scope mismatch';END IF;
 BEGIN PERFORM public.v4_growth_ads_pilot_prepare('0:'||repeat('1',64),'0:'||repeat('3',64),200000000,gen_random_uuid(),gen_random_uuid());RAISE EXCEPTION 'wrong amount accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_ADS_PILOT_SCOPE' THEN RAISE;END IF;END;
 IF public.v4_growth_ads_pilot_prepare('0:'||repeat('1',64),'0:'||repeat('3',64),100000000,gen_random_uuid(),gen_random_uuid())->>'created'<>'true' THEN RAISE EXCEPTION 'valid pilot rejected';END IF;
 BEGIN PERFORM public.v4_growth_ads_pilot_prepare('0:'||repeat('1',64),'0:'||repeat('3',64),100000000,gen_random_uuid(),gen_random_uuid());RAISE EXCEPTION 'duplicate accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_ADS_PILOT_CLOSED' THEN RAISE;END IF;END;
 IF public.v4_growth_ads_pilot_status('0:'||repeat('1',64))->>'ready'<>'false' THEN RAISE EXCEPTION 'second intent still enabled';END IF;
END $t$;
RESET ROLE;
ROLLBACK;
