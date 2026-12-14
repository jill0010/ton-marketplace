BEGIN;
-- One read-only, time-limited grant per verified Telegram identity. No credentials in Telegram.
CREATE TABLE v4_ops_private.growth_bot_read_grants(
 telegram_id text PRIMARY KEY CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 wallet text NOT NULL CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 actor uuid NOT NULL,session_id uuid NOT NULL,expires_at timestamptz NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.growth_bot_read_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_bot_read_grants FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION v4_ops_private.growth_rewards_for(p_wallet text,p_telegram text) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_credit_policy;progress jsonb;
BEGIN
 IF p_wallet IS NULL OR p_wallet !~ '^0:[0-9a-f]{64}
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton;
 -- Match the recorded beneficiary pair, never expose the source customer's identity or order.
 WITH own AS MATERIALIZED (
  SELECT c.id,c.reward_kind,c.amount_nano,c.state,c.review_after,c.event_at,c.created_at,k.title AS campaign_title
  FROM v4_ops_private.growth_reward_claims c
  JOIN v4_ops_private.growth_campaigns k ON k.id=c.campaign_id
  JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=c.customer_wallet
  WHERE c.beneficiary_wallet=p_wallet AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits g WHERE g.claim_id=c.id)
   AND ((k.beneficiary='inviter' AND a.inviter_wallet=p_wallet AND EXISTS(SELECT 1 FROM v4_ops_private.growth_referrers r WHERE r.wallet=p_wallet AND r.telegram_id=p_telegram))
      OR (k.beneficiary='invitee' AND a.invitee_wallet=p_wallet AND a.invitee_telegram_id=p_telegram))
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
 RETURN jsonb_build_object('progress',progress,'available_nano',v4_ops_private.growth_ton_available(p_wallet,p_telegram)::text,
 'locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE wallet=p_wallet AND telegram_id=p_telegram AND state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE wallet=p_wallet AND telegram_id=p_telegram AND kind='ads_credit'),
 'withdrawal_enabled',p.withdrawal_enabled,'ton_frozen',coalesce((SELECT frozen FROM v4_ops_private.growth_ton_freezes WHERE wallet=p_wallet),false),'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
 'credits',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.credited_at DESC),'[]'::jsonb) FROM (SELECT c.claim_id,c.kind,c.amount_nano::text,c.credited_at,coalesce(r.amount_nano,0)::text AS reversed_nano FROM v4_ops_private.growth_credits c LEFT JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id WHERE c.wallet=p_wallet AND c.telegram_id=p_telegram ORDER BY c.credited_at DESC LIMIT 100)x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,amount_nano::text,state,created_at FROM v4_ops_private.growth_withdrawals WHERE wallet=p_wallet AND telegram_id=p_telegram ORDER BY created_at DESC LIMIT 100)x));
END $fn$; OR p_telegram IS NULL OR p_telegram !~ '^[1-9][0-9]{0,19}
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton;
 -- Match the recorded beneficiary pair, never expose the source customer's identity or order.
 WITH own AS MATERIALIZED (
  SELECT c.id,c.reward_kind,c.amount_nano,c.state,c.review_after,c.event_at,c.created_at,k.title AS campaign_title
  FROM v4_ops_private.growth_reward_claims c
  JOIN v4_ops_private.growth_campaigns k ON k.id=c.campaign_id
  JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=c.customer_wallet
  WHERE c.beneficiary_wallet=p_wallet AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits g WHERE g.claim_id=c.id)
   AND ((k.beneficiary='inviter' AND a.inviter_wallet=p_wallet AND EXISTS(SELECT 1 FROM v4_ops_private.growth_referrers r WHERE r.wallet=p_wallet AND r.telegram_id=p_telegram))
      OR (k.beneficiary='invitee' AND a.invitee_wallet=p_wallet AND a.invitee_telegram_id=p_telegram))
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
 RETURN jsonb_build_object('progress',progress,'available_nano',v4_ops_private.growth_ton_available(p_wallet,p_telegram)::text,
 'locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE wallet=p_wallet AND telegram_id=p_telegram AND state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE wallet=p_wallet AND telegram_id=p_telegram AND kind='ads_credit'),
 'withdrawal_enabled',p.withdrawal_enabled,'ton_frozen',coalesce((SELECT frozen FROM v4_ops_private.growth_ton_freezes WHERE wallet=p_wallet),false),'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
 'credits',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.credited_at DESC),'[]'::jsonb) FROM (SELECT c.claim_id,c.kind,c.amount_nano::text,c.credited_at,coalesce(r.amount_nano,0)::text AS reversed_nano FROM v4_ops_private.growth_credits c LEFT JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id WHERE c.wallet=p_wallet AND c.telegram_id=p_telegram ORDER BY c.credited_at DESC LIMIT 100)x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,amount_nano::text,state,created_at FROM v4_ops_private.growth_withdrawals WHERE wallet=p_wallet AND telegram_id=p_telegram ORDER BY created_at DESC LIMIT 100)x));
END $fn$; THEN RAISE EXCEPTION 'GROWTH_IDENTITY_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton;
 -- Match the recorded beneficiary pair, never expose the source customer's identity or order.
 WITH own AS MATERIALIZED (
  SELECT c.id,c.reward_kind,c.amount_nano,c.state,c.review_after,c.event_at,c.created_at,k.title AS campaign_title
  FROM v4_ops_private.growth_reward_claims c
  JOIN v4_ops_private.growth_campaigns k ON k.id=c.campaign_id
  JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=c.customer_wallet
  WHERE c.beneficiary_wallet=p_wallet AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits g WHERE g.claim_id=c.id)
   AND ((k.beneficiary='inviter' AND a.inviter_wallet=p_wallet AND EXISTS(SELECT 1 FROM v4_ops_private.growth_referrers r WHERE r.wallet=p_wallet AND r.telegram_id=p_telegram))
      OR (k.beneficiary='invitee' AND a.invitee_wallet=p_wallet AND a.invitee_telegram_id=p_telegram))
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
 RETURN jsonb_build_object('progress',progress,'available_nano',v4_ops_private.growth_ton_available(p_wallet,p_telegram)::text,
 'locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE wallet=p_wallet AND telegram_id=p_telegram AND state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE wallet=p_wallet AND telegram_id=p_telegram AND kind='ads_credit'),
 'withdrawal_enabled',p.withdrawal_enabled,'ton_frozen',coalesce((SELECT frozen FROM v4_ops_private.growth_ton_freezes WHERE wallet=p_wallet),false),'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
 'credits',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.credited_at DESC),'[]'::jsonb) FROM (SELECT c.claim_id,c.kind,c.amount_nano::text,c.credited_at,coalesce(r.amount_nano,0)::text AS reversed_nano FROM v4_ops_private.growth_credits c LEFT JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id WHERE c.wallet=p_wallet AND c.telegram_id=p_telegram ORDER BY c.credited_at DESC LIMIT 100)x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,amount_nano::text,state,created_at FROM v4_ops_private.growth_withdrawals WHERE wallet=p_wallet AND telegram_id=p_telegram ORDER BY created_at DESC LIMIT 100)x));
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_growth_my_rewards() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record;
BEGIN
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 RETURN v4_ops_private.growth_rewards_for(i.wallet,i.telegram_id);
END $fn$;
CREATE FUNCTION public.v4_growth_bot_read_access(p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record;sid uuid;a uuid:=auth.uid();until_at timestamptz;
BEGIN
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 IF p_enabled IS NULL THEN RAISE EXCEPTION 'INVALID_READ_ACCESS';END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-bot-read:'||i.telegram_id,0));
 IF NOT p_enabled THEN
  DELETE FROM v4_ops_private.growth_bot_read_grants WHERE telegram_id=i.telegram_id;
  RETURN jsonb_build_object('enabled',false);
 END IF;
 SELECT least(clock_timestamp()+interval '15 minutes',t.expires_at,p.proof_expires_at) INTO STRICT until_at
 FROM public.v4_telegram_identities t CROSS JOIN public.get_current_ton_wallet_identity(a) p
 WHERE t.actor=a AND t.session_id=sid AND t.telegram_id=i.telegram_id AND t.expires_at>clock_timestamp()
 AND p.wallet_address=i.wallet AND p.network='-239' AND p.proof_expires_at>clock_timestamp();
 IF until_at<=clock_timestamp() THEN RAISE EXCEPTION 'GROWTH_IDENTITY_REQUIRED' USING ERRCODE='42501';END IF;
 INSERT INTO v4_ops_private.growth_bot_read_grants(telegram_id,wallet,actor,session_id,expires_at)
 VALUES(i.telegram_id,i.wallet,a,sid,until_at)
 ON CONFLICT(telegram_id) DO UPDATE SET wallet=excluded.wallet,actor=excluded.actor,session_id=excluded.session_id,expires_at=excluded.expires_at,granted_at=clock_timestamp();
 RETURN jsonb_build_object('enabled',true,'expires_at',until_at);
END $fn$;
-- The only caller is the trusted Bot poller after private sender validation.
-- Recheck the exact session, current wallet proof and Telegram identity on every read.
CREATE FUNCTION public.v4_growth_bot_my_rewards(p_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE g v4_ops_private.growth_bot_read_grants;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' THEN RETURN NULL;END IF;
 SELECT * INTO g FROM v4_ops_private.growth_bot_read_grants WHERE telegram_id=p_id AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RETURN NULL;END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s JOIN public.v4_telegram_identities t ON t.session_id=s.id AND t.actor=s.user_id
 WHERE s.id=g.session_id AND s.user_id=g.actor AND t.telegram_id=g.telegram_id AND t.verified_at<=clock_timestamp() AND t.expires_at>clock_timestamp())
 OR NOT EXISTS(SELECT 1 FROM public.get_current_ton_wallet_identity(g.actor) p WHERE p.wallet_address=g.wallet AND p.network='-239' AND p.verified_at<=clock_timestamp() AND p.proof_expires_at>clock_timestamp()) THEN RETURN NULL;END IF;
 RETURN v4_ops_private.growth_rewards_for(g.wallet,g.telegram_id);
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.growth_rewards_for(text,text),public.v4_growth_my_rewards(),public.v4_growth_bot_read_access(boolean),public.v4_growth_bot_my_rewards(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_my_rewards(),public.v4_growth_bot_read_access(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_growth_bot_my_rewards(text) TO service_role;
COMMIT;
