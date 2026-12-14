BEGIN;
-- Explicit, expiring one-wallet pilot. Empty on install; no public gate change.
CREATE TABLE v4_ops_private.growth_ads_deposit_pilot(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 campaign_id uuid NOT NULL REFERENCES v4_ops_private.growth_campaigns(id),
 wallet text NOT NULL REFERENCES v4_ops_private.growth_attributions(invitee_wallet),
 enabled boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL
);
ALTER TABLE v4_ops_private.growth_ads_deposit_pilot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_ads_deposit_pilot FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_growth_ads_pilot_status(p_wallet text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_ads_deposit_pilot; ready boolean;
BEGIN
 SELECT * INTO p FROM v4_ops_private.growth_ads_deposit_pilot WHERE singleton AND wallet=p_wallet;
 IF NOT FOUND THEN RETURN jsonb_build_object('scoped',false,'ready',false);END IF;
 ready:=p.enabled AND p.expires_at>clock_timestamp() AND public.ads_deposit_ready()
 AND EXISTS(SELECT 1 FROM v4_ops_private.growth_campaigns c JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=p.wallet
 WHERE c.id=p.campaign_id AND c.state='active' AND c.event_kind='ads_first_deposit' AND c.reward_kind='ads_credit' AND c.beneficiary='inviter'
 AND c.reward_nano=10000000 AND c.budget_nano=10000000 AND c.per_customer_limit=1
 AND c.activated_at IS NOT NULL AND clock_timestamp()>=greatest(c.starts_at,c.activated_at) AND clock_timestamp()<c.ends_at
 AND a.recorded_at<=clock_timestamp() AND a.recorded_at+make_interval(days=>c.attribution_days)>=clock_timestamp()
 AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id))
 AND NOT EXISTS(SELECT 1 FROM public.ads_deposits d WHERE d.wallet_raw=p.wallet)
 AND NOT EXISTS(SELECT 1 FROM public.ads_accounts a WHERE a.wallet_raw=p.wallet AND a.frozen);
 RETURN jsonb_build_object('scoped',true,'ready',coalesce(ready,false));
END $fn$;
CREATE FUNCTION public.v4_growth_ads_pilot_prepare(p_wallet text,p_treasury text,p_amount bigint,p_actor uuid,p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_amount IS DISTINCT FROM 100000000::bigint OR p_actor IS NULL OR p_request IS NULL OR p_treasury IS NULL OR p_treasury !~ '^0:[a-f0-9]{64}$' OR p_wallet=p_treasury THEN RAISE EXCEPTION 'GROWTH_ADS_PILOT_SCOPE';END IF;
 -- Serialize against every deposit INSERT; old single-use acceptance remains unchanged.
 LOCK TABLE public.ads_deposits IN SHARE ROW EXCLUSIVE MODE;
 PERFORM 1 FROM v4_ops_private.growth_ads_deposit_pilot WHERE singleton AND wallet=p_wallet FOR UPDATE;
 IF NOT FOUND OR (public.v4_growth_ads_pilot_status(p_wallet)->>'ready') IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'GROWTH_ADS_PILOT_CLOSED';END IF;
 RETURN public.ads_prepare_deposit(p_wallet,p_treasury,p_amount,p_actor,p_request);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_growth_ads_pilot_status(text),public.v4_growth_ads_pilot_prepare(text,text,bigint,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_ads_pilot_status(text),public.v4_growth_ads_pilot_prepare(text,text,bigint,uuid,uuid) TO service_role;
COMMIT;
