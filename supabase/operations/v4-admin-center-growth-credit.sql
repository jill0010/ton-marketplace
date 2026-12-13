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
CREATE TABLE v4_ops_private.growth_ton_freezes(
 wallet text PRIMARY KEY CHECK(wallet ~ '^0:[0-9a-f]{64}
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
 'withdrawal_enabled',p.withdrawal_enabled,'ton_frozen',coalesce((SELECT frozen FROM v4_ops_private.growth_ton_freezes WHERE wallet=i.wallet),false),'min_nano',p.min_nano::text,'max_nano',p.max_nano::text,'daily_limit',p.daily_limit,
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
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_ton_freezes WHERE wallet=i.wallet AND frozen) THEN RAISE EXCEPTION 'GROWTH_TON_FROZEN';END IF;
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
DECLARE m v4_ops_private.members;w v4_ops_private.growth_withdrawals;n text;owner_wallet text;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_accept IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT wallet INTO STRICT owner_wallet FROM v4_ops_private.growth_withdrawals WHERE id=p_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-withdraw:'||owner_wallet,0));
 SELECT * INTO STRICT w FROM v4_ops_private.growth_withdrawals WHERE id=p_id FOR UPDATE;
 IF p_accept AND EXISTS(SELECT 1 FROM v4_ops_private.growth_ton_freezes WHERE wallet=w.wallet AND frozen) THEN RAISE EXCEPTION 'GROWTH_TON_FROZEN';END IF;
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
 'withdrawals',(SELECT coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('amount_nano',x.amount_nano::text) ORDER BY x.created_at DESC),'[]'::jsonb) FROM (SELECT id,wallet,amount_nano,state,revision,created_at FROM v4_ops_private.growth_withdrawals ORDER BY created_at DESC LIMIT 200)x),
 'ton_frozen_wallets',(SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (SELECT wallet,frozen,revision,updated_at FROM v4_ops_private.growth_ton_freezes ORDER BY updated_at DESC LIMIT 200)x),
 'reconciliation',jsonb_build_object(
 'ton_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE kind='ton'),
 'ton_locked_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_withdrawals WHERE state IN ('requested','approved')),
 'ads_credited_nano',(SELECT coalesce(sum(amount_nano),0)::text FROM v4_ops_private.growth_credits WHERE kind='ads_credit'),
 'reviewed_unposted_nano',(SELECT coalesce(sum(r.amount_nano),0)::text FROM v4_ops_private.growth_reward_claims r WHERE r.state='reviewed' AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits c WHERE c.claim_id=r.id))));
END $fn$;

-- Bounded root-operated discovery: derive candidate identifiers from existing business records,
-- never accept a browser-supplied amount or owner. Reuse the original locked reservation RPC.
CREATE FUNCTION public.v4_ops_growth_discover(p_campaign uuid,p_revision bigint,p_limit integer,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_campaigns;candidate record;reserved integer:=0;skipped integer:=0;v_id uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'GROWTH_INVALID_DISCOVERY';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_campaign FOR UPDATE;
 IF c.revision<>p_revision OR c.state<>'active' OR c.activated_at IS NULL OR c.event_kind NOT IN ('premium_paid','ads_first_deposit') THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_CHANGED';END IF;
 FOR candidate IN
  SELECT q.id FROM (
   SELECT i.id FROM public.v4_premium_stablecoin_invoices i JOIN public.premium_orders o ON o.id=i.id
    WHERE c.event_kind='premium_paid' AND i.created_at>=greatest(c.starts_at,c.activated_at) AND i.created_at<c.ends_at AND o.status='completed'
   UNION ALL
   SELECT d.id FROM public.ads_deposits d
    WHERE c.event_kind='ads_first_deposit' AND d.created_at>=greatest(c.starts_at,c.activated_at) AND d.created_at<c.ends_at AND d.paid_at IS NOT NULL
  ) q
  CROSS JOIN LATERAL v4_ops_private.growth_source(c.event_kind,q.id) v
  JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=v.customer_wallet
  WHERE v.event_at>=v.initiated_at AND v.event_at<c.ends_at
    AND a.recorded_at<=v.initiated_at AND a.recorded_at+make_interval(days=>c.attribution_days)>=v.initiated_at
    AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.source_kind=c.event_kind AND r.source_id=q.id)
    AND (SELECT count(*) FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.state<>'rejected' AND r.beneficiary_wallet=CASE WHEN c.beneficiary='inviter' THEN a.inviter_wallet ELSE a.invitee_wallet END)<c.per_customer_limit
  ORDER BY v.event_at,q.id LIMIT p_limit
 LOOP
  BEGIN
   v_id:=public.v4_ops_growth_reserve(c.id,candidate.id,p_reason);
   IF v_id IS NOT NULL THEN reserved:=reserved+1;END IF;
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM IN ('GROWTH_CUSTOMER_LIMIT','GROWTH_SOURCE_NOT_ELIGIBLE','GROWTH_ATTRIBUTION_REQUIRED') THEN skipped:=skipped+1;
   ELSIF SQLERRM='GROWTH_BUDGET_EXHAUSTED' THEN
    RETURN jsonb_build_object('reserved',reserved,'skipped',skipped,'budget_exhausted',true);
   ELSE RAISE;END IF;
  END;
 END LOOP;
 RETURN jsonb_build_object('reserved',reserved,'skipped',skipped,'budget_exhausted',false);
END $fn$;

-- Can change request limits or stop new reward posting/request intake, never turn
-- a disabled financial gate on. Existing liabilities and locks remain untouched.
CREATE FUNCTION public.v4_ops_growth_credit_controls(p_revision bigint,p_min bigint,p_max bigint,p_daily integer,p_pause boolean,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_min IS NULL OR p_max IS NULL OR p_min<=0 OR p_max<p_min OR p_daily IS NULL OR p_daily NOT BETWEEN 1 AND 20 OR p_pause IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'GROWTH_INVALID_CONTROLS';END IF;
 UPDATE v4_ops_private.growth_credit_policy SET min_nano=p_min,max_nano=p_max,daily_limit=p_daily,
 ads_enabled=ads_enabled AND NOT p_pause,ton_enabled=ton_enabled AND NOT p_pause,withdrawal_enabled=withdrawal_enabled AND NOT p_pause,revision=revision+1
 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'GROWTH_POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'growth_credit_controls','growth',jsonb_build_object('min_nano',p_min::text,'max_nano',p_max::text,'daily_limit',p_daily,'pause',p_pause,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_ton_freeze(p_wallet text,p_revision bigint,p_frozen boolean,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;f v4_ops_private.growth_ton_freezes;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_wallet IS NULL OR p_wallet !~ '^0:[0-9a-f]{64}(text,text),public.v4_growth_post_reviewed_credit(uuid),public.v4_growth_my_rewards(),public.v4_growth_request_withdrawal(uuid,bigint),public.v4_ops_growth_withdrawal_review(uuid,bigint,boolean,text),public.v4_ops_growth_credit_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_post_reviewed_credit(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_my_rewards(),public.v4_growth_request_withdrawal(uuid,bigint),public.v4_ops_growth_withdrawal_review(uuid,bigint,boolean,text),public.v4_ops_growth_credit_snapshot() TO authenticated;
COMMIT;
),
 frozen boolean NOT NULL,
 revision bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.growth_ton_freezes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_ton_freezes FROM PUBLIC,anon,authenticated,service_role;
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
 OR p_revision IS NULL OR p_frozen IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'GROWTH_INVALID_FREEZE';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-withdraw:'||p_wallet,0));
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits WHERE wallet=p_wallet AND kind='ton') THEN RAISE EXCEPTION 'GROWTH_NO_TON_CREDIT';END IF;
 SELECT * INTO f FROM v4_ops_private.growth_ton_freezes WHERE wallet=p_wallet FOR UPDATE;
 IF FOUND THEN
  IF f.revision<>p_revision THEN RAISE EXCEPTION 'GROWTH_FREEZE_CHANGED';END IF;
  UPDATE v4_ops_private.growth_ton_freezes SET frozen=p_frozen,revision=revision+1,updated_at=clock_timestamp() WHERE wallet=p_wallet;
 ELSE
  IF p_revision<>0 OR NOT p_frozen THEN RAISE EXCEPTION 'GROWTH_FREEZE_CHANGED';END IF;
  INSERT INTO v4_ops_private.growth_ton_freezes(wallet,frozen) VALUES(p_wallet,true);
 END IF;
 PERFORM v4_ops_private.log(m.wallet,'growth_ton_freeze',p_wallet,jsonb_build_object('frozen',p_frozen,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_growth_discover(uuid,bigint,integer,text),public.v4_ops_growth_credit_controls(bigint,bigint,bigint,integer,boolean,text),public.v4_ops_growth_ton_freeze(text,bigint,boolean,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_discover(uuid,bigint,integer,text),public.v4_ops_growth_credit_controls(bigint,bigint,bigint,integer,boolean,text),public.v4_ops_growth_ton_freeze(text,bigint,boolean,text) TO authenticated;

REVOKE ALL ON FUNCTION v4_ops_private.growth_ton_available(text,text),public.v4_growth_post_reviewed_credit(uuid),public.v4_growth_my_rewards(),public.v4_growth_request_withdrawal(uuid,bigint),public.v4_ops_growth_withdrawal_review(uuid,bigint,boolean,text),public.v4_ops_growth_credit_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_post_reviewed_credit(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_my_rewards(),public.v4_growth_request_withdrawal(uuid,bigint),public.v4_ops_growth_withdrawal_review(uuid,bigint,boolean,text),public.v4_ops_growth_credit_snapshot() TO authenticated;
COMMIT;
),
 frozen boolean NOT NULL,
 revision bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.growth_ton_freezes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_ton_freezes FROM PUBLIC,anon,authenticated,service_role;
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
-- Preserve existing source view and extend the shared finance work queue.
CREATE OR REPLACE VIEW v4_ops_private.attention_sources AS
SELECT 'premium'::text AS module,'auto:premium:'||id::text AS source_ref,
 CASE WHEN status IN ('paid','processing') THEN 'Premium delivery review'
 WHEN status='payment_detected' THEN 'Premium payment confirmation review'
 ELSE 'Premium exception or refund review' END AS title,
 CASE WHEN status='exception' THEN 0 ELSE 1 END AS priority,
 NULL::timestamptz AS due_at,status::text AS source_state
FROM public.premium_orders WHERE status IN ('paid','processing','payment_detected','exception','refund_requested','refund_processing','refund_approved')
UNION ALL
SELECT 'trades','auto:manual:'||id::text,'Manual product order review',
 CASE WHEN status='manual_review' THEN 0 ELSE 1 END,NULL::timestamptz,status
FROM public.manual_product_orders WHERE status IN ('payment_confirmed','delivery_pending','manual_review')
UNION ALL
SELECT 'trades','auto:fixed:'||id::text,'Mainnet custody or settlement exception',0,NULL::timestamptz,
 concat_ws('/',payment_state,nft_delivery_state,reserve_state,settlement_state)
FROM public.marketplace_v3_mainnet_orders WHERE network_global_id=-239
 AND ('manual_review' IN (payment_state,nft_delivery_state,reserve_state,settlement_state) OR nft_delivery_state='bounced')
UNION ALL
SELECT 'products','auto:nft-conflict:'||asset_raw,'NFT listing identity conflict',0,NULL::timestamptz,
 concat_ws('/',fixed_count,auction_count,pending_request_count)
FROM public.v4_nft_listing_conflicts
UNION ALL
SELECT 'channels','auto:channel:'||order_id::text,'Channel delivery or cancellation review',
 CASE WHEN state='disputed' THEN 0 ELSE 1 END,NULL::timestamptz,
 concat_ws('/',CASE WHEN network_global_id=-3 THEN 'testnet' ELSE 'mainnet' END,state,observation)
FROM public.v4_offchain_delivery
WHERE state IN ('disputed','delivery_review','refund_review','cancel_review')
 OR (state='awaiting_delivery' AND (observed_at IS NULL OR observed_at<now()-interval '5 minutes' OR observation IN ('unknown','other_owner')))
UNION ALL
SELECT 'auctions','auto:auction-request:'||id::text,'Auction listing deployment review',2,NULL::timestamptz,state
FROM public.v4_auction_listing_requests WHERE state='awaiting_deployment'
UNION ALL
SELECT 'auctions','auto:auction:'||id::text,'Mainnet auction exception',
 CASE WHEN state='quarantined' THEN 0 ELSE 1 END,NULL::timestamptz,concat_ws('/',state,operations_hold)
FROM public.v4_nft_auctions WHERE network_global_id=-239 AND (state='quarantined' OR operations_hold AND state NOT IN ('settled','cancelled'))
UNION ALL
SELECT 'ads','auto:campaign:'||id::text,'Campaign moderation review',2,moderation_due_at,
 concat_ws('/',status,moderation_version,moderation_local)
FROM public.ads_campaigns WHERE status='pending'
UNION ALL
SELECT 'ads','auto:appeal:'||id::text,'Campaign appeal review',2,NULL::timestamptz,state
FROM public.ads_appeals WHERE state='open'
UNION ALL
SELECT 'ads','auto:penalty-appeal:'||id::text,'Account penalty appeal review',2,NULL::timestamptz,state
FROM public.ads_account_penalty_appeals WHERE state='open'
UNION ALL
SELECT 'finance','auto:growth-withdrawal:'||id::text,
 CASE WHEN state='requested' THEN 'TON reward withdrawal review' ELSE 'TON reward withdrawal approved; payment not released' END,
 CASE WHEN state='requested' THEN 1 ELSE 0 END,NULL::timestamptz,concat_ws('/',state,revision)
FROM v4_ops_private.growth_withdrawals WHERE state IN ('requested','approved');
REVOKE ALL ON v4_ops_private.attention_sources FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
