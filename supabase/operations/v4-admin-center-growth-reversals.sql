BEGIN;
-- Append-only accounting. Growth grants are spent first within the existing gift
-- balance, oldest grant first; coupons/paid credit priority is unchanged.
-- Fixed-slot compensation is restored as ordinary gift credit, not a reopened
-- growth grant. Previously consumed rewards cannot be clawed back.
-- Keep promotional debit distinct from positive fixed-slot compensation.
ALTER TABLE public.ads_ledger DROP CONSTRAINT ads_ledger_kind_check;
ALTER TABLE public.ads_ledger ADD CONSTRAINT ads_ledger_kind_check CHECK(kind IN ('gift','coupon','verified_deposit','transfer_in','transfer_out','cpc','fixed','reversal','growth_debit'));
CREATE TABLE v4_ops_private.growth_ads_spends(
 claim_id uuid NOT NULL REFERENCES v4_ops_private.growth_credits(claim_id),
 charge_id uuid NOT NULL REFERENCES public.ads_charges(id),
 amount_nano bigint NOT NULL CHECK(amount_nano>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(claim_id,charge_id)
);
CREATE INDEX growth_ads_spends_charge ON v4_ops_private.growth_ads_spends(charge_id);
CREATE TABLE v4_ops_private.growth_reversals(
 claim_id uuid PRIMARY KEY REFERENCES v4_ops_private.growth_credits(claim_id),
 amount_nano bigint NOT NULL CHECK(amount_nano>0),
 ads_entry uuid UNIQUE,
 actor uuid NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.growth_ads_spends ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_ads_spends,v4_ops_private.growth_reversals FROM PUBLIC,anon,authenticated,service_role;

CREATE VIEW v4_ops_private.growth_credit_detail AS
SELECT c.claim_id,c.wallet,c.telegram_id,c.kind,c.amount_nano,c.credited_at,c.ads_entry,
 coalesce(s.spent,0)::bigint AS spent_nano,coalesce(r.amount_nano,0)::bigint AS reversed_nano,
 (c.amount_nano-coalesce(s.spent,0)-coalesce(r.amount_nano,0))::bigint AS remaining_nano
FROM v4_ops_private.growth_credits c
LEFT JOIN LATERAL (SELECT sum(amount_nano) AS spent FROM v4_ops_private.growth_ads_spends WHERE claim_id=c.claim_id)s ON true
LEFT JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id;
REVOKE ALL ON v4_ops_private.growth_credit_detail FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION v4_ops_private.growth_allocate_ads_charge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v record;left_nano bigint;take_nano bigint;balance bigint;tracked numeric;
BEGIN
 IF NEW.gift_nano<=0 THEN RETURN NEW;END IF;
 -- Original ads_charge holds this row lock; serializes allocation against grants
 -- and reversals, without altering its paid/coupon consumption.
 SELECT gift_nano INTO STRICT balance FROM public.ads_accounts WHERE wallet_raw=NEW.wallet_raw FOR UPDATE;
 SELECT coalesce(sum(remaining_nano),0) INTO tracked FROM v4_ops_private.growth_credit_detail WHERE wallet=NEW.wallet_raw AND kind='ads_credit';
 IF tracked=0 THEN RETURN NEW;END IF;
 IF tracked>balance::numeric+NEW.gift_nano THEN RAISE EXCEPTION 'GROWTH_ADS_RECONCILIATION_REQUIRED';END IF;
 left_nano:=NEW.gift_nano;
 FOR v IN SELECT claim_id,remaining_nano FROM v4_ops_private.growth_credit_detail
 WHERE wallet=NEW.wallet_raw AND kind='ads_credit' AND remaining_nano>0 ORDER BY credited_at,claim_id
 LOOP
  EXIT WHEN left_nano=0;
  take_nano:=least(left_nano,v.remaining_nano);
  INSERT INTO v4_ops_private.growth_ads_spends(claim_id,charge_id,amount_nano) VALUES(v.claim_id,NEW.id,take_nano);
  left_nano:=left_nano-take_nano;
 END LOOP;
 RETURN NEW;
END $fn$;
CREATE TRIGGER growth_allocate_ads_charge AFTER INSERT ON public.ads_charges
FOR EACH ROW EXECUTE FUNCTION v4_ops_private.growth_allocate_ads_charge();

CREATE OR REPLACE FUNCTION v4_ops_private.growth_ton_available(p_wallet text,p_tg text) RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT coalesce((SELECT sum(c.amount_nano) FROM v4_ops_private.growth_credits c WHERE c.wallet=p_wallet AND c.telegram_id=p_tg AND c.kind='ton'),0)
 -coalesce((SELECT sum(r.amount_nano) FROM v4_ops_private.growth_reversals r JOIN v4_ops_private.growth_credits c ON c.claim_id=r.claim_id WHERE c.wallet=p_wallet AND c.telegram_id=p_tg AND c.kind='ton'),0)
 -coalesce((SELECT sum(w.amount_nano) FROM v4_ops_private.growth_withdrawals w WHERE w.wallet=p_wallet AND w.telegram_id=p_tg AND w.state IN ('requested','approved')),0)
$fn$;

CREATE OR REPLACE FUNCTION public.v4_growth_my_rewards() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record;p v4_ops_private.growth_credit_policy;
BEGIN
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton;
 -- Only a recorded, matching wallet/TG pair may see the corresponding history.
 RETURN jsonb_build_object('available_nano',v4_ops_private.growth_ton_available(i.wallet,i.telegram_id)::text,
 'locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND telegram_id=i.telegram_id AND state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE wallet=i.wallet AND telegram_id=i.telegram_id AND kind='ads_credit'),
 'withdrawal_enabled',p.withdrawal_enabled,'ton_frozen',coalesce((SELECT frozen FROM v4_ops_private.growth_ton_freezes WHERE wallet=i.wallet),false),'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
 'credits',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.credited_at DESC),'[]'::jsonb) FROM (SELECT c.claim_id,c.kind,c.amount_nano::text,c.credited_at,coalesce(r.amount_nano,0)::text AS reversed_nano FROM v4_ops_private.growth_credits c LEFT JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id WHERE c.wallet=i.wallet AND c.telegram_id=i.telegram_id ORDER BY c.credited_at DESC LIMIT 100)x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,amount_nano::text,state,created_at FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND telegram_id=i.telegram_id ORDER BY created_at DESC LIMIT 100)x));
END $fn$;

CREATE FUNCTION public.v4_ops_growth_reverse(p_claim uuid,p_revision bigint,p_expect_posted boolean,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_reward_claims;g v4_ops_private.growth_credit_detail;r v4_ops_private.growth_reversals;balance bigint;tracked numeric;entry uuid;amount bigint;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR auth.uid() IS NULL THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_expect_posted IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_reward_claims WHERE id=p_claim FOR UPDATE;
 SELECT * INTO r FROM v4_ops_private.growth_reversals WHERE claim_id=c.id;
 IF FOUND THEN
  IF NOT p_expect_posted THEN RAISE EXCEPTION 'GROWTH_CREDIT_STATE_CHANGED';END IF;
  RETURN jsonb_build_object('reversed_nano',r.amount_nano::text,'already_reversed',true);
 END IF;
 IF c.revision IS DISTINCT FROM p_revision OR c.state<>'reviewed' THEN RAISE EXCEPTION 'GROWTH_CLAIM_CHANGED';END IF;
 SELECT * INTO g FROM v4_ops_private.growth_credit_detail WHERE claim_id=c.id;
 IF FOUND IS DISTINCT FROM p_expect_posted THEN RAISE EXCEPTION 'GROWTH_CREDIT_STATE_CHANGED';END IF;
 IF NOT FOUND THEN
  UPDATE v4_ops_private.growth_reward_claims SET state='rejected',revision=revision+1 WHERE id=c.id;
  INSERT INTO v4_ops_private.growth_reward_audit(claim_id,action,actor,reason) VALUES(c.id,'rejected',auth.uid(),btrim(p_reason));
  RETURN jsonb_build_object('reversed_nano','0','cancelled_unposted',true);
 END IF;
 IF g.kind='ton' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('growth-withdraw:'||g.wallet,0));
  IF EXISTS(SELECT 1 FROM v4_ops_private.growth_withdrawals WHERE wallet=g.wallet AND state IN ('requested','approved'))
   OR v4_ops_private.growth_ton_available(g.wallet,g.telegram_id)<g.amount_nano THEN RAISE EXCEPTION 'GROWTH_TON_REWARD_LOCKED';END IF;
  amount:=g.amount_nano;
 ELSE
  SELECT gift_nano INTO STRICT balance FROM public.ads_accounts WHERE wallet_raw=g.wallet FOR UPDATE;
  SELECT * INTO STRICT g FROM v4_ops_private.growth_credit_detail WHERE claim_id=c.id;
  SELECT coalesce(sum(remaining_nano),0) INTO tracked FROM v4_ops_private.growth_credit_detail WHERE wallet=g.wallet AND kind='ads_credit';
  IF tracked>balance OR g.remaining_nano<0 THEN RAISE EXCEPTION 'GROWTH_ADS_RECONCILIATION_REQUIRED';END IF;
  IF g.remaining_nano=0 THEN RAISE EXCEPTION 'GROWTH_ADS_ALREADY_CONSUMED';END IF;
  IF NOT EXISTS(SELECT 1 FROM public.ads_ledger l WHERE l.id=g.ads_entry AND l.request_id=g.claim_id AND l.wallet_raw=g.wallet AND l.kind='gift' AND l.amount_nano=g.amount_nano) THEN RAISE EXCEPTION 'GROWTH_ADS_GRANT_MISMATCH';END IF;
  amount:=g.remaining_nano;
  -- Separate debit kind; positive compensation remains reversal.
  UPDATE public.ads_accounts SET gift_nano=gift_nano-amount WHERE wallet_raw=g.wallet;
  INSERT INTO public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason)
  VALUES(gen_random_uuid(),g.wallet,'growth_debit',amount,auth.uid(),'Growth reward debit '||g.claim_id::text) RETURNING id INTO entry;
 END IF;
 INSERT INTO v4_ops_private.growth_reversals(claim_id,amount_nano,ads_entry,actor,reason) VALUES(c.id,amount,entry,auth.uid(),btrim(p_reason));
 UPDATE v4_ops_private.growth_reward_claims SET revision=revision+1 WHERE id=c.id;
 PERFORM v4_ops_private.log(m.wallet,'growth_reward_reversal',c.id::text,jsonb_build_object('amount_nano',amount::text,'reason',btrim(p_reason),'spent_nano',g.spent_nano::text));
 -- Already credited amounts stay counted against the original campaign budget.
 RETURN jsonb_build_object('reversed_nano',amount::text,'spent_nano',g.spent_nano::text);
END $fn$;

CREATE FUNCTION public.v4_ops_growth_credit_detail() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY credited_at DESC),'[]'::jsonb) FROM
 (SELECT d.claim_id,d.kind,d.amount_nano::text,d.spent_nano::text,d.reversed_nano::text,d.remaining_nano::text,d.credited_at,c.revision
 FROM v4_ops_private.growth_credit_detail d JOIN v4_ops_private.growth_reward_claims c ON c.id=d.claim_id ORDER BY d.credited_at DESC LIMIT 200)x);
END $fn$;

CREATE OR REPLACE VIEW v4_ops_private.growth_notice_events AS
 SELECT 'credit:'||claim_id::text AS event_key,wallet,telegram_id,credited_at AS event_at,
 'Reward credited. Open My Rewards to review.'::text AS body_en,'奖励已入账，请打开我的奖励查看。'::text AS body_zh
 FROM v4_ops_private.growth_credits c WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reversals r WHERE r.claim_id=c.claim_id)
 UNION ALL
 SELECT 'reversal:'||c.claim_id::text,c.wallet,c.telegram_id,r.created_at,'A reward adjustment was recorded. Open My Rewards to review.','奖励调整已记录，请打开我的奖励查看。'
 FROM v4_ops_private.growth_credits c JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id
 UNION ALL
 SELECT 'withdrawal:'||id::text||':'||revision::text,wallet,telegram_id,coalesce(reviewed_at,created_at),
 CASE state WHEN 'requested' THEN 'Withdrawal request recorded; awaiting review.' WHEN 'approved' THEN 'Withdrawal approved for review; not paid.' ELSE 'Withdrawal rejected; locked reward released.' END,
 CASE state WHEN 'requested' THEN '提现申请已记录，等待审核。' WHEN 'approved' THEN '提现审核已通过，尚未付款。' ELSE '提现已拒绝，锁定奖励已释放。' END
 FROM v4_ops_private.growth_withdrawals;
REVOKE ALL ON FUNCTION v4_ops_private.growth_allocate_ads_charge(),public.v4_ops_growth_reverse(uuid,bigint,boolean,text),public.v4_ops_growth_credit_detail() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_reverse(uuid,bigint,boolean,text),public.v4_ops_growth_credit_detail() TO authenticated;
COMMIT;
