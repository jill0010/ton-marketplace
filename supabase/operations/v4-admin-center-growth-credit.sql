BEGIN;
-- Independent reward liability and withdrawal-request ledger. No wallet key or payment execution.
CREATE TABLE v4_ops_private.growth_credit_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 ads_enabled boolean NOT NULL DEFAULT false,
 ton_enabled boolean NOT NULL DEFAULT false,
 withdrawal_enabled boolean NOT NULL DEFAULT false,
 min_nano bigint NOT NULL DEFAULT 10000000000 CHECK(min_nano>0),
 max_nano bigint NOT NULL DEFAULT 100000000000 CHECK(max_nano>=min_nano),
 daily_limit integer NOT NULL DEFAULT 1 CHECK(daily_limit BETWEEN 1 AND 20),
 revision bigint NOT NULL DEFAULT 0
);
INSERT INTO v4_ops_private.growth_credit_policy DEFAULT VALUES;
CREATE TABLE v4_ops_private.growth_credits(
 claim_id uuid PRIMARY KEY REFERENCES v4_ops_private.growth_reward_claims(id),
 wallet text NOT NULL CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 telegram_id text NOT NULL CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 kind text NOT NULL CHECK(kind IN ('ton','ads_credit')),
 amount_nano bigint NOT NULL CHECK(amount_nano>0),
 ads_entry uuid UNIQUE,
 credited_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='ads_credit')=(ads_entry IS NOT NULL))
);
CREATE INDEX growth_credits_owner ON v4_ops_private.growth_credits(wallet,telegram_id);
CREATE TABLE v4_ops_private.growth_withdrawals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 wallet text NOT NULL CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 telegram_id text NOT NULL CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 actor uuid NOT NULL,
 amount_nano bigint NOT NULL CHECK(amount_nano>0),
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','approved','rejected')),
 revision bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reviewed_at timestamptz,
 reviewed_by uuid,
 review_reason text
);
CREATE UNIQUE INDEX growth_one_locked_withdrawal ON v4_ops_private.growth_withdrawals(wallet) WHERE state IN ('requested','approved');
CREATE TABLE v4_ops_private.growth_withdrawal_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 withdrawal_id uuid NOT NULL REFERENCES v4_ops_private.growth_withdrawals(id),
 action text NOT NULL CHECK(action IN ('requested','approved','rejected')),
 actor uuid NOT NULL,
 reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.growth_credit_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_withdrawal_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_credit_policy,v4_ops_private.growth_credits,v4_ops_private.growth_withdrawals,v4_ops_private.growth_withdrawal_audit FROM PUBLIC,anon,authenticated,service_role;

-- Atomic idempotent posting. Caller provides only a claim ID, never amount or destination.
-- Service execution stays disabled until a separate production readiness decision.
CREATE FUNCTION public.v4_growth_post_reviewed_credit(p_claim uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_credit_policy;c v4_ops_private.growth_reward_claims;k v4_ops_private.growth_campaigns;a v4_ops_private.growth_attributions;t text;reviewer uuid;entry uuid;
BEGIN
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_reward_claims WHERE id=p_claim FOR UPDATE;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_credits WHERE claim_id=c.id) THEN RETURN c.id;END IF;
 IF c.state<>'reviewed' OR c.review_after>clock_timestamp() OR (c.reward_kind='ton' AND NOT p.ton_enabled) OR (c.reward_kind='ads_credit' AND NOT p.ads_enabled) THEN RAISE EXCEPTION 'GROWTH_CREDIT_DISABLED_OR_UNREVIEWED';END IF;
 SELECT * INTO STRICT k FROM v4_ops_private.growth_campaigns WHERE id=c.campaign_id FOR SHARE;
 IF k.state='paused' THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_PAUSED';END IF;
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source(c.source_kind,c.source_id) s WHERE s.customer_wallet=c.customer_wallet AND s.event_at=c.event_at) THEN RAISE EXCEPTION 'GROWTH_SOURCE_REVIEW_REQUIRED';END IF;
 SELECT * INTO STRICT a FROM v4_ops_private.growth_attributions WHERE invitee_wallet=c.customer_wallet;
 IF k.beneficiary='inviter' AND a.inviter_wallet=c.beneficiary_wallet THEN
  SELECT telegram_id INTO STRICT t FROM v4_ops_private.growth_referrers WHERE wallet=c.beneficiary_wallet;
 ELSIF k.beneficiary='invitee' AND a.invitee_wallet=c.beneficiary_wallet THEN t:=a.invitee_telegram_id;
 ELSE RAISE EXCEPTION 'GROWTH_BENEFICIARY_MISMATCH';END IF;
 SELECT actor INTO STRICT reviewer FROM v4_ops_private.growth_reward_audit WHERE claim_id=c.id AND action='reviewed';
 IF c.reward_kind='ads_credit' THEN
  -- Existing non-transferable gift balance; no writes to paid/lifetime-paid amounts.
  entry:=public.ads_grant_credit(c.id,c.beneficiary_wallet,'gift',c.amount_nano,NULL,reviewer,'Growth reward '||c.id::text);
  IF entry IS NULL THEN RAISE EXCEPTION 'GROWTH_ADS_POST_FAILED';END IF;
 END IF;
 INSERT INTO v4_ops_private.growth_credits(claim_id,wallet,telegram_id,kind,amount_nano,ads_entry) VALUES(c.id,c.beneficiary_wallet,t,c.reward_kind,c.amount_nano,entry);
 RETURN c.id;
END $fn$;

-- A reviewed claim posts automatically when its independent credit gate is enabled.
-- This runs only in the reward review transaction, never the original payment transaction.
CREATE FUNCTION v4_ops_private.growth_post_on_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_credit_policy;
BEGIN
 IF OLD.state='pending' AND NEW.state='reviewed' THEN
  SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
  IF (NEW.reward_kind='ads_credit' AND p.ads_enabled) OR (NEW.reward_kind='ton' AND p.ton_enabled) THEN
   PERFORM public.v4_growth_post_reviewed_credit(NEW.id);
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.growth_post_on_review() FROM PUBLIC,anon,authenticated,service_role;
-- Deferred trigger: the review audit row must exist before posting, and all
-- credit, audit and claim changes must commit or roll back together.
CREATE CONSTRAINT TRIGGER growth_post_reviewed_credit
AFTER UPDATE ON v4_ops_private.growth_reward_claims
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (OLD.state='pending' AND NEW.state='reviewed')
EXECUTE FUNCTION v4_ops_private.growth_post_on_review();

CREATE FUNCTION v4_ops_private.growth_ton_available(p_wallet text,p_tg text) RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT coalesce((SELECT sum(c.amount_nano) FROM v4_ops_private.growth_credits c WHERE c.wallet=p_wallet AND c.telegram_id=p_tg AND c.kind='ton'),0)
 -coalesce((SELECT sum(w.amount_nano) FROM v4_ops_private.growth_withdrawals w WHERE w.wallet=p_wallet AND w.telegram_id=p_tg AND w.state IN ('requested','approved')),0)
$fn$;

CREATE FUNCTION public.v4_growth_my_rewards() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record;p v4_ops_private.growth_credit_policy;
BEGIN
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton;
 -- Only a recorded, matching wallet/TG pair may see the corresponding history.
 RETURN jsonb_build_object('available_nano',v4_ops_private.growth_ton_available(i.wallet,i.telegram_id)::text,
 'locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND telegram_id=i.telegram_id AND state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE wallet=i.wallet AND telegram_id=i.telegram_id AND kind='ads_credit'),
 'withdrawal_enabled',p.withdrawal_enabled,'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
 'credits',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.credited_at DESC),'[]'::jsonb) FROM (SELECT claim_id,kind,amount_nano::text,credited_at FROM v4_ops_private.growth_credits WHERE wallet=i.wallet AND telegram_id=i.telegram_id ORDER BY credited_at DESC LIMIT 100)x),
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,amount_nano::text,state,created_at FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND telegram_id=i.telegram_id ORDER BY created_at DESC LIMIT 100)x));
END $fn$;

CREATE FUNCTION public.v4_growth_request_withdrawal(p_request uuid,p_amount bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record;p v4_ops_private.growth_credit_policy;w v4_ops_private.growth_withdrawals;wid uuid;
BEGIN
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
 IF p_request IS NULL OR p_amount IS NULL THEN RAISE EXCEPTION 'GROWTH_INVALID_REQUEST';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-withdraw:'||i.wallet,0));
 SELECT * INTO w FROM v4_ops_private.growth_withdrawals WHERE request_id=p_request;
 IF FOUND THEN
  IF w.wallet<>i.wallet OR w.telegram_id<>i.telegram_id OR w.amount_nano<>p_amount THEN RAISE EXCEPTION 'GROWTH_REQUEST_CONFLICT';END IF;
  RETURN w.id;
 END IF;
 IF NOT p.withdrawal_enabled OR p_amount<p.min_nano OR p_amount>p.max_nano THEN RAISE EXCEPTION 'GROWTH_WITHDRAWAL_DISABLED_OR_LIMIT';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND state IN ('requested','approved')) THEN RAISE EXCEPTION 'GROWTH_WITHDRAWAL_ALREADY_LOCKED';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_withdrawals WHERE wallet=i.wallet AND created_at>=date_trunc('day',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')>=p.daily_limit THEN RAISE EXCEPTION 'GROWTH_DAILY_LIMIT';END IF;
 IF v4_ops_private.growth_ton_available(i.wallet,i.telegram_id)<p_amount THEN RAISE EXCEPTION 'GROWTH_INSUFFICIENT_REWARD';END IF;
 INSERT INTO v4_ops_private.growth_withdrawals(request_id,wallet,telegram_id,actor,amount_nano) VALUES(p_request,i.wallet,i.telegram_id,auth.uid(),p_amount) RETURNING id INTO wid;
 INSERT INTO v4_ops_private.growth_withdrawal_audit(withdrawal_id,action,actor,reason) VALUES(wid,'requested',auth.uid(),'Verified wallet withdrawal request');
 RETURN wid;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_withdrawal_review(p_id uuid,p_revision bigint,p_accept boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;w v4_ops_private.growth_withdrawals;n text;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_accept IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT w FROM v4_ops_private.growth_withdrawals WHERE id=p_id FOR UPDATE;
 IF w.revision<>p_revision OR w.state<>'requested' THEN RAISE EXCEPTION 'GROWTH_WITHDRAWAL_CHANGED';END IF;
 n:=CASE WHEN p_accept THEN 'approved' ELSE 'rejected' END;
 UPDATE v4_ops_private.growth_withdrawals SET state=n,revision=revision+1,reviewed_at=clock_timestamp(),reviewed_by=auth.uid(),review_reason=btrim(p_reason) WHERE id=w.id;
 INSERT INTO v4_ops_private.growth_withdrawal_audit(withdrawal_id,action,actor,reason) VALUES(w.id,n,auth.uid(),btrim(p_reason));
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_credit_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('finance:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'GROWTH_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('policy',(SELECT to_jsonb(p)||jsonb_build_object('min_nano',p.min_nano::text,'max_nano',p.max_nano::text) FROM v4_ops_private.growth_credit_policy p),'payment_execution_enabled',false,
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('amount_nano',x.amount_nano::text) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,wallet,amount_nano,state,revision,created_at FROM v4_ops_private.growth_withdrawals ORDER BY created_at DESC LIMIT 200)x));
END $fn$;

REVOKE ALL ON FUNCTION v4_ops_private.growth_ton_available(text,text),public.v4_growth_post_reviewed_credit(uuid),public.v4_growth_my_rewards(),public.v4_growth_request_withdrawal(uuid,bigint),public.v4_ops_growth_withdrawal_review(uuid,bigint,boolean,text),public.v4_ops_growth_credit_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_post_reviewed_credit(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_my_rewards(),public.v4_growth_request_withdrawal(uuid,bigint),public.v4_ops_growth_withdrawal_review(uuid,bigint,boolean,text),public.v4_ops_growth_credit_snapshot() TO authenticated;
COMMIT;
