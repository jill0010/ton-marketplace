BEGIN;
-- Additive read model, no reward posting, policy or balance mutations.
CREATE OR REPLACE FUNCTION public.v4_growth_my_rewards() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record;p v4_ops_private.growth_credit_policy;progress jsonb;
BEGIN
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton;
 -- Match the recorded beneficiary pair, never expose the source customer's identity or order.
 WITH own AS MATERIALIZED (
  SELECT c.id,c.reward_kind,c.amount_nano,c.state,c.review_after,c.event_at,c.created_at,k.title AS campaign_title
  FROM v4_ops_private.growth_reward_claims c
  JOIN v4_ops_private.growth_campaigns k ON k.id=c.campaign_id
  JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=c.customer_wallet
  WHERE c.beneficiary_wallet=i.wallet AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits g WHERE g.claim_id=c.id)
   AND ((k.beneficiary='inviter' AND a.inviter_wallet=i.wallet AND EXISTS(SELECT 1 FROM v4_ops_private.growth_referrers r WHERE r.wallet=i.wallet AND r.telegram_id=i.telegram_id))
      OR (k.beneficiary='invitee' AND a.invitee_wallet=i.wallet AND a.invitee_telegram_id=i.telegram_id))
 )
 SELECT jsonb_build_object(
 'pending_ads_nano',coalesce(sum(amount_nano) FILTER(WHERE reward_kind='ads_credit' AND state='pending'),0)::text,
 'pending_ton_nano',coalesce(sum(amount_nano) FILTER(WHERE reward_kind='ton' AND state='pending'),0)::text,
 'unposted_ads_nano',coalesce(sum(amount_nano) FILTER(WHERE reward_kind='ads_credit' AND state='reviewed'),0)::text,
 'unposted_ton_nano',coalesce(sum(amount_nano) FILTER(WHERE reward_kind='ton' AND state='reviewed'),0)::text,
 'items',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]'::jsonb) FROM
  (SELECT id,reward_kind,amount_nano::text,state,review_after,event_at,created_at,campaign_title FROM own ORDER BY created_at DESC,id LIMIT 100)x))
 INTO progress FROM own;
 -- Only a recorded, matching wallet/TG pair may see the corresponding history.
 RETURN jsonb_build_object('progress',progress,'available_nano',v4_ops_private.growth_ton_available(i.wallet,i.telegram_id)::text,
 'locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND telegram_id=i.telegram_id AND state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE wallet=i.wallet AND telegram_id=i.telegram_id AND kind='ads_credit'),
 'withdrawal_enabled',p.withdrawal_enabled,'ton_frozen',coalesce((SELECT frozen FROM v4_ops_private.growth_ton_freezes WHERE wallet=i.wallet),false),'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
 'credits',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.credited_at DESC),'[]'::jsonb) FROM (SELECT c.claim_id,c.kind,c.amount_nano::text,c.credited_at,coalesce(r.amount_nano,0)::text AS reversed_nano FROM v4_ops_private.growth_credits c LEFT JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id WHERE c.wallet=i.wallet AND c.telegram_id=i.telegram_id ORDER BY c.credited_at DESC LIMIT 100)x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,amount_nano::text,state,created_at FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND telegram_id=i.telegram_id ORDER BY created_at DESC LIMIT 100)x));
END $fn$;
REVOKE ALL ON FUNCTION public.v4_growth_my_rewards() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_my_rewards() TO authenticated;
COMMIT;
