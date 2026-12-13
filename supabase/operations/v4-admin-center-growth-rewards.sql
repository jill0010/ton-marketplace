BEGIN;
-- Review-only production candidate. No balance credit, transfer, withdrawal or signing.
-- Existing campaigns remain drafts; activation explicitly admits only implemented sources.
ALTER TABLE v4_ops_private.growth_campaigns DROP CONSTRAINT growth_campaigns_state_check;
ALTER TABLE v4_ops_private.growth_campaigns ADD CONSTRAINT growth_campaigns_state_check CHECK(state IN ('draft','active','paused','ended'));
ALTER TABLE v4_ops_private.growth_campaigns ADD COLUMN activated_at timestamptz;
CREATE TABLE v4_ops_private.growth_reward_claims(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 campaign_id uuid NOT NULL REFERENCES v4_ops_private.growth_campaigns(id),
 campaign_revision bigint NOT NULL,
 source_kind text NOT NULL CHECK(source_kind IN ('premium_paid','ads_first_deposit')),
 source_id uuid NOT NULL,
 customer_wallet text NOT NULL CHECK(customer_wallet ~ '^0:[0-9a-f]{64}$'),
 beneficiary_wallet text NOT NULL CHECK(beneficiary_wallet ~ '^0:[0-9a-f]{64}$'),
 reward_kind text NOT NULL CHECK(reward_kind IN ('ton','ads_credit')),
 amount_nano bigint NOT NULL CHECK(amount_nano>0),
 event_at timestamptz NOT NULL,
 review_after timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','reviewed','rejected')),
 revision bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(campaign_id,source_kind,source_id)
);
CREATE INDEX growth_reward_claims_budget ON v4_ops_private.growth_reward_claims(campaign_id,state,beneficiary_wallet);
CREATE TABLE v4_ops_private.growth_reward_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 claim_id uuid NOT NULL REFERENCES v4_ops_private.growth_reward_claims(id),
 action text NOT NULL CHECK(action IN ('reserved','reviewed','rejected')),
 actor uuid NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE v4_ops_private.growth_reward_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_reward_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_reward_claims,v4_ops_private.growth_reward_audit FROM PUBLIC,anon,authenticated,service_role;

-- Read original immutable business identifiers and confirmed receipt binding.
-- Deliberately excludes legacy TON Premium, fast payments awaiting finality,
-- refunds, and any first-deposit claim when an earlier verified deposit exists.
CREATE FUNCTION v4_ops_private.growth_source(p_kind text,p_id uuid)
RETURNS TABLE(customer_wallet text,initiated_at timestamptz,event_at timestamptz)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF p_kind='premium_paid' THEN
  RETURN QUERY
  SELECT i.buyer_wallet,i.created_at,o.completed_at
  FROM public.v4_premium_stablecoin_invoices i
  JOIN public.premium_orders o ON o.id=i.id
  JOIN public.v4_premium_stablecoin_receipts r ON r.invoice_id=i.id
  WHERE i.id=p_id AND o.status='completed' AND o.completed_at IS NOT NULL
    AND o.completed_at>=r.verified_at AND o.completed_at<=clock_timestamp()
    AND public.v4_premium_has_verified_receipt(i.id)
    AND NOT EXISTS(SELECT 1 FROM public.v4_premium_fast_receipts f WHERE f.invoice_id=i.id AND f.state IS DISTINCT FROM 'finalized')
    AND NOT EXISTS(SELECT 1 FROM public.v4_premium_refunds f WHERE f.order_id=i.id AND f.state IS DISTINCT FROM 'rejected');
 ELSIF p_kind='ads_first_deposit' THEN
  RETURN QUERY
  SELECT d.wallet_raw,d.created_at,d.paid_at
  FROM public.ads_deposits d JOIN public.ads_ledger l ON l.request_id=d.id
  WHERE d.id=p_id AND d.paid_at IS NOT NULL AND d.paid_at<=clock_timestamp()
    AND d.tx_hash IS NOT NULL AND d.message_hash IS NOT NULL AND d.buyer_tx_hash IS NOT NULL AND d.masterchain_seqno>0
    AND l.kind='verified_deposit' AND l.wallet_raw=d.wallet_raw AND l.amount_nano=d.amount_nano AND l.actor=d.actor
    AND NOT EXISTS(SELECT 1 FROM public.ads_deposits e JOIN public.ads_ledger el ON el.request_id=e.id
      WHERE e.wallet_raw=d.wallet_raw AND e.paid_at IS NOT NULL AND e.tx_hash IS NOT NULL AND el.kind='verified_deposit'
       AND (e.paid_at,e.id)<(d.paid_at,d.id));
 END IF;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_campaign_state(p_id uuid,p_revision bigint,p_state text,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_campaigns;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_id FOR UPDATE;
 IF c.revision<>p_revision OR c.state='ended' OR p_state IS NULL OR NOT ((p_state='active' AND c.state IN ('draft','paused')) OR (p_state='paused' AND c.state='active') OR p_state='ended') THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_CHANGED';END IF;
 IF p_state='active' AND (c.event_kind NOT IN ('premium_paid','ads_first_deposit') OR c.beneficiary NOT IN ('inviter','invitee') OR c.ends_at<=clock_timestamp()) THEN RAISE EXCEPTION 'GROWTH_EVENT_NOT_READY';END IF;
 UPDATE v4_ops_private.growth_campaigns SET state=p_state,revision=revision+1,activated_at=CASE WHEN p_state='active' THEN clock_timestamp() ELSE activated_at END WHERE id=p_id;
 PERFORM v4_ops_private.log(m.wallet,'growth_campaign_state',p_id::text,jsonb_build_object('state',p_state,'reason',btrim(p_reason),'review_only',true));
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_reserve(p_campaign uuid,p_source uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_campaigns;s record;a v4_ops_private.growth_attributions;beneficiary text;claim uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_campaign FOR UPDATE;
 SELECT id INTO claim FROM v4_ops_private.growth_reward_claims WHERE campaign_id=c.id AND source_kind=c.event_kind AND source_id=p_source;
 IF FOUND THEN RETURN claim;END IF;
 IF c.state<>'active' OR c.activated_at IS NULL OR c.beneficiary NOT IN ('inviter','invitee') THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_NOT_ACTIVE';END IF;
 SELECT * INTO s FROM v4_ops_private.growth_source(c.event_kind,p_source);
 IF NOT FOUND OR s.initiated_at<greatest(c.starts_at,c.activated_at) OR s.event_at<s.initiated_at OR s.event_at>=c.ends_at THEN RAISE EXCEPTION 'GROWTH_SOURCE_NOT_ELIGIBLE';END IF;
 SELECT * INTO a FROM v4_ops_private.growth_attributions WHERE invitee_wallet=s.customer_wallet;
 IF NOT FOUND OR a.recorded_at>s.initiated_at OR a.recorded_at+make_interval(days=>c.attribution_days)<s.initiated_at THEN RAISE EXCEPTION 'GROWTH_ATTRIBUTION_REQUIRED';END IF;
 beneficiary:=CASE WHEN c.beneficiary='inviter' THEN a.inviter_wallet ELSE a.invitee_wallet END;
 IF (SELECT coalesce(sum(amount_nano),0) FROM v4_ops_private.growth_reward_claims WHERE campaign_id=c.id AND state<>'rejected')+c.reward_nano>c.budget_nano THEN RAISE EXCEPTION 'GROWTH_BUDGET_EXHAUSTED';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_reward_claims WHERE campaign_id=c.id AND state<>'rejected' AND beneficiary_wallet=beneficiary)>=c.per_customer_limit THEN RAISE EXCEPTION 'GROWTH_CUSTOMER_LIMIT';END IF;
 INSERT INTO v4_ops_private.growth_reward_claims(campaign_id,campaign_revision,source_kind,source_id,customer_wallet,beneficiary_wallet,reward_kind,amount_nano,event_at,review_after)
 VALUES(c.id,c.revision,c.event_kind,p_source,s.customer_wallet,beneficiary,c.reward_kind,c.reward_nano,s.event_at,s.event_at+make_interval(days=>c.review_days)) RETURNING id INTO claim;
 INSERT INTO v4_ops_private.growth_reward_audit(claim_id,action,actor,reason) VALUES(claim,'reserved',auth.uid(),btrim(p_reason));
 RETURN claim;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_review(p_id uuid,p_revision bigint,p_accept boolean,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_reward_claims;next_state text;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_accept IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_reward_claims WHERE id=p_id FOR UPDATE;
 IF c.revision<>p_revision OR c.state<>'pending' THEN RAISE EXCEPTION 'GROWTH_CLAIM_CHANGED';END IF;
 IF p_accept AND (c.review_after>clock_timestamp() OR NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source(c.source_kind,c.source_id) s WHERE s.customer_wallet=c.customer_wallet AND s.event_at=c.event_at)) THEN RAISE EXCEPTION 'GROWTH_SOURCE_REVIEW_REQUIRED';END IF;
 next_state:=CASE WHEN p_accept THEN 'reviewed' ELSE 'rejected' END;
 UPDATE v4_ops_private.growth_reward_claims SET state=next_state,revision=revision+1 WHERE id=c.id;
 INSERT INTO v4_ops_private.growth_reward_audit(claim_id,action,actor,reason) VALUES(c.id,next_state,auth.uid(),btrim(p_reason));
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_rewards_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('finance:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'GROWTH_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('execution_enabled',false,'claims',(SELECT coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('amount_nano',c.amount_nano::text) ORDER BY c.created_at DESC),'[]'::jsonb) FROM (SELECT * FROM v4_ops_private.growth_reward_claims ORDER BY created_at DESC LIMIT 200)c),'budgets',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'budget_nano',c.budget_nano::text,'reserved_nano',(SELECT coalesce(sum(r.amount_nano),0)::text FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.state<>'rejected'))),'[]'::jsonb) FROM v4_ops_private.growth_campaigns c));
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.growth_source(text,uuid),public.v4_ops_growth_campaign_state(uuid,bigint,text,text),public.v4_ops_growth_reserve(uuid,uuid,text),public.v4_ops_growth_review(uuid,bigint,boolean,text),public.v4_ops_growth_rewards_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_campaign_state(uuid,bigint,text,text),public.v4_ops_growth_reserve(uuid,uuid,text),public.v4_ops_growth_review(uuid,bigint,boolean,text),public.v4_ops_growth_rewards_snapshot() TO authenticated;
COMMIT;
