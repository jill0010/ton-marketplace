BEGIN;
-- Optional, future-only automatic Ads first-deposit qualification. Existing global
-- discovery and Ads credit gates remain independent and unchanged. No TON payout.
CREATE TABLE v4_ops_private.growth_auto_ads_policy(
 campaign_id uuid PRIMARY KEY REFERENCES v4_ops_private.growth_campaigns(id),
 enabled boolean NOT NULL,revision bigint NOT NULL CHECK(revision>0),campaign_revision bigint NOT NULL,
 approved_wallet text NOT NULL,approved_actor uuid NOT NULL,member_revision bigint NOT NULL,
 enabled_at timestamptz NOT NULL
);
ALTER TABLE v4_ops_private.growth_auto_ads_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_auto_ads_policy FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE v4_ops_private.growth_reward_claims ADD COLUMN auto_review_checked_at timestamptz, ADD COLUMN auto_review_blocker text;
ALTER TABLE v4_ops_private.growth_reward_audit ADD COLUMN auto_policy_revision bigint;
ALTER TABLE v4_ops_private.growth_reward_audit DROP CONSTRAINT growth_audit_origin_actor;
ALTER TABLE v4_ops_private.growth_reward_audit ADD CONSTRAINT growth_audit_origin_actor CHECK(
 (origin='administrator' AND actor IS NOT NULL AND auto_policy_revision IS NULL)
 OR (origin='automatic' AND action='reserved' AND actor IS NULL AND auto_policy_revision IS NULL)
 OR (origin='automatic' AND action='reviewed' AND actor IS NOT NULL AND auto_policy_revision IS NOT NULL)
);
CREATE FUNCTION public.v4_ops_growth_auto_ads_config(p_campaign uuid,p_revision bigint,p_policy_revision bigint,p_enabled boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_campaigns;a v4_ops_private.growth_auto_ads_policy;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR auth.uid() IS NULL THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_enabled IS NULL OR p_policy_revision IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'GROWTH_INVALID_AUTO_ADS';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_campaign FOR UPDATE;
 IF c.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_CHANGED';END IF;
 IF p_enabled AND (c.state<>'active' OR c.activated_at IS NULL OR c.ends_at<=clock_timestamp() OR c.event_kind<>'ads_first_deposit' OR c.reward_kind<>'ads_credit' OR c.beneficiary NOT IN ('inviter','invitee') OR c.per_customer_limit<>1 OR c.reward_nano>1000000000000000) THEN RAISE EXCEPTION 'GROWTH_AUTO_ADS_SCOPE';END IF;
 SELECT * INTO a FROM v4_ops_private.growth_auto_ads_policy WHERE campaign_id=c.id FOR UPDATE;
 IF coalesce(a.revision,0)<>p_policy_revision THEN RAISE EXCEPTION 'GROWTH_AUTO_ADS_POLICY_CHANGED';END IF;
 INSERT INTO v4_ops_private.growth_auto_ads_policy(campaign_id,enabled,revision,campaign_revision,approved_wallet,approved_actor,member_revision,enabled_at)
 VALUES(c.id,p_enabled,p_policy_revision+1,c.revision,m.wallet,auth.uid(),m.revision,clock_timestamp())
 ON CONFLICT(campaign_id) DO UPDATE SET enabled=excluded.enabled,revision=excluded.revision,campaign_revision=excluded.campaign_revision,approved_wallet=excluded.approved_wallet,approved_actor=excluded.approved_actor,member_revision=excluded.member_revision,enabled_at=excluded.enabled_at;
 PERFORM v4_ops_private.log(m.wallet,'growth_auto_ads_policy',c.id::text,jsonb_build_object('enabled',p_enabled,'policy_revision',p_policy_revision+1,'campaign_revision',c.revision,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
-- Called inside the existing bounded discovery tick. The authorizing root actor
-- is recorded as policy author, not as a human reviewer of the individual event.
CREATE FUNCTION v4_ops_private.growth_auto_ads_review(p_campaign uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_credit_policy;c v4_ops_private.growth_campaigns;a v4_ops_private.growth_auto_ads_policy;r v4_ops_private.growth_reward_claims;why text;posted integer:=0;blocked integer:=0;
BEGIN
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
 IF NOT p.discovery_enabled OR NOT p.ads_enabled THEN RETURN jsonb_build_object('posted',0,'blocked',0);END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_campaign FOR UPDATE;
 SELECT * INTO a FROM v4_ops_private.growth_auto_ads_policy WHERE campaign_id=c.id FOR SHARE;
 IF NOT FOUND OR NOT a.enabled OR a.campaign_revision<>c.revision OR c.state<>'active' OR c.event_kind<>'ads_first_deposit' OR c.reward_kind<>'ads_credit' OR c.per_customer_limit<>1
 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.members m WHERE m.wallet=a.approved_wallet AND m.actor=a.approved_actor AND m.revision=a.member_revision AND m.is_root AND m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())) THEN RETURN jsonb_build_object('posted',0,'blocked',0);END IF;
 FOR r IN SELECT q.* FROM v4_ops_private.growth_reward_claims q
 WHERE q.campaign_id=c.id AND q.campaign_revision=c.revision AND q.state='pending' AND q.reward_kind='ads_credit' AND q.source_kind='ads_first_deposit'
 AND q.review_after<=clock_timestamp() AND q.event_at>=a.enabled_at AND q.created_at>=a.enabled_at
 AND EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_audit au WHERE au.claim_id=q.id AND au.action='reserved' AND au.origin='automatic')
 ORDER BY q.auto_review_checked_at NULLS FIRST,q.event_at,q.id LIMIT 20 FOR UPDATE SKIP LOCKED
 LOOP
  why:=NULL;
  -- Require exactly one verified source/ledger match and no pre-authorization initiation.
  IF (SELECT count(*) FROM v4_ops_private.growth_source(r.source_kind,r.source_id) s WHERE s.customer_wallet=r.customer_wallet AND s.event_at=r.event_at AND s.initiated_at>=greatest(a.enabled_at,c.starts_at,c.activated_at) AND s.event_at<c.ends_at)<>1 THEN why:='SOURCE_REVIEW_REQUIRED';
  ELSIF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_attributions t JOIN v4_ops_private.growth_referrers f ON f.wallet=t.inviter_wallet JOIN public.ads_deposits d ON d.id=r.source_id
   WHERE t.invitee_wallet=r.customer_wallet AND t.invitee_wallet<>t.inviter_wallet AND t.invitee_telegram_id<>f.telegram_id AND t.recorded_at<=d.created_at AND t.recorded_at+make_interval(days=>c.attribution_days)>=d.created_at
   AND r.beneficiary_wallet=CASE WHEN c.beneficiary='inviter' THEN t.inviter_wallet ELSE t.invitee_wallet END
   AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_referrers x WHERE (x.wallet=t.invitee_wallet AND x.telegram_id<>t.invitee_telegram_id) OR (x.telegram_id=t.invitee_telegram_id AND x.wallet<>t.invitee_wallet))
   AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_attributions x WHERE (x.invitee_wallet=t.inviter_wallet AND x.invitee_telegram_id<>f.telegram_id) OR (x.invitee_telegram_id=f.telegram_id AND x.invitee_wallet<>t.inviter_wallet))) THEN why:='ATTRIBUTION_REVIEW_REQUIRED';
  -- A bounded walk rejects cycles or an unusually deep referral graph; never pays a chain of referrers.
  ELSIF EXISTS(WITH RECURSIVE walk(wallet,path,cycle,depth) AS (
   SELECT r.customer_wallet,ARRAY[r.customer_wallet],false,0
   UNION ALL SELECT t.inviter_wallet,w.path||t.inviter_wallet,t.inviter_wallet=ANY(w.path),w.depth+1 FROM walk w JOIN v4_ops_private.growth_attributions t ON t.invitee_wallet=w.wallet WHERE NOT w.cycle AND w.depth<32
  ) SELECT 1 FROM walk WHERE cycle OR depth=32) THEN why:='REFERRAL_GRAPH_REVIEW_REQUIRED';
  ELSIF EXISTS(SELECT 1 FROM public.ads_accounts x WHERE x.wallet_raw IN (r.customer_wallet,r.beneficiary_wallet) AND x.frozen) THEN why:='ADS_ACCOUNT_FROZEN';
  ELSIF EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims x WHERE x.id<>r.id AND x.source_kind=r.source_kind AND x.source_id=r.source_id AND x.state<>'rejected') THEN why:='STACKING_REVIEW_REQUIRED';
  ELSIF r.amount_nano<>c.reward_nano OR r.review_after<>r.event_at+make_interval(days=>c.review_days) OR (SELECT coalesce(sum(x.amount_nano),0) FROM v4_ops_private.growth_reward_claims x WHERE x.campaign_id=c.id AND x.state<>'rejected')>c.budget_nano OR (SELECT count(*) FROM v4_ops_private.growth_reward_claims x WHERE x.campaign_id=c.id AND x.beneficiary_wallet=r.beneficiary_wallet AND x.state<>'rejected')>c.per_customer_limit THEN why:='BUDGET_REVIEW_REQUIRED';
  END IF;
  IF why IS NULL THEN
   BEGIN
    INSERT INTO v4_ops_private.growth_reward_audit(claim_id,action,actor,reason,origin,auto_policy_revision)
    VALUES(r.id,'reviewed',a.approved_actor,'Automatic verified first-deposit qualification under approved campaign policy','automatic',a.revision);
    UPDATE v4_ops_private.growth_reward_claims SET state='reviewed',revision=revision+1,auto_review_checked_at=clock_timestamp(),auto_review_blocker=NULL WHERE id=r.id;
    PERFORM public.v4_growth_post_reviewed_credit(r.id);
    posted:=posted+1;
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM IN ('Account frozen','GROWTH_SOURCE_REVIEW_REQUIRED','GROWTH_BENEFICIARY_MISMATCH','GROWTH_ADS_POST_FAILED','GROWTH_CAMPAIGN_PAUSED') THEN why:='POST_REVIEW_REQUIRED'; ELSE RAISE;END IF;
   END;
  END IF;
  IF why IS NOT NULL THEN
   UPDATE v4_ops_private.growth_reward_claims SET auto_review_checked_at=clock_timestamp(),auto_review_blocker=why WHERE id=r.id;
   blocked:=blocked+1;
  END IF;
 END LOOP;
 RETURN jsonb_build_object('posted',posted,'blocked',blocked);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_growth_discovery_tick() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_credit_policy;c v4_ops_private.growth_campaigns;r jsonb;n integer:=0;total integer:=0;skipped integer:=0;exhausted integer:=0;auto_posted integer:=0;auto_blocked integer:=0;a jsonb;
BEGIN
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
 IF NOT p.discovery_enabled THEN RETURN jsonb_build_object('enabled',false,'campaigns',0,'reserved',0,'skipped',0,'budget_exhausted',0);END IF;
 IF NOT pg_try_advisory_xact_lock(481030) THEN RETURN jsonb_build_object('enabled',true,'busy',true,'campaigns',0,'reserved',0,'skipped',0,'budget_exhausted',0);END IF;
 FOR c IN SELECT * FROM v4_ops_private.growth_campaigns
  WHERE state='active' AND activated_at IS NOT NULL AND starts_at<=clock_timestamp() AND event_kind IN ('premium_paid','ads_first_deposit')
  AND beneficiary IN ('inviter','invitee')
  ORDER BY discovery_checked_at NULLS FIRST,id LIMIT 5 FOR UPDATE SKIP LOCKED
 LOOP
  r:=v4_ops_private.growth_discover_internal(c.id,c.revision,20,'Automatic verified business discovery',NULL);
  a:=v4_ops_private.growth_auto_ads_review(c.id);
  auto_posted:=auto_posted+(a->>'posted')::integer;auto_blocked:=auto_blocked+(a->>'blocked')::integer;
  UPDATE v4_ops_private.growth_campaigns SET discovery_checked_at=clock_timestamp() WHERE id=c.id;
  n:=n+1;total:=total+(r->>'reserved')::integer;skipped:=skipped+(r->>'skipped')::integer;
  IF (r->>'budget_exhausted')::boolean THEN exhausted:=exhausted+1;END IF;
 END LOOP;
 RETURN jsonb_build_object('enabled',true,'campaigns',n,'reserved',total,'skipped',skipped,'budget_exhausted',exhausted,'auto_ads_posted',auto_posted,'auto_ads_blocked',auto_blocked);
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_growth_rewards_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('finance:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'GROWTH_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('execution_enabled',false,'claims',(SELECT coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('amount_nano',c.amount_nano::text) ORDER BY c.created_at DESC),'[]'::jsonb) FROM (SELECT * FROM v4_ops_private.growth_reward_claims ORDER BY created_at DESC LIMIT 200)c),'budgets',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'budget_nano',c.budget_nano::text,'reserved_nano',(SELECT coalesce(sum(r.amount_nano),0)::text FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.state<>'rejected'), 'available_budget_nano',(c.budget_nano-(SELECT coalesce(sum(r.amount_nano),0) FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.state<>'rejected'))::text,'pending_nano',(SELECT coalesce(sum(r.amount_nano),0)::text FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.state='pending'),'credited_nano',(SELECT coalesce(sum(g.amount_nano),0)::text FROM v4_ops_private.growth_credits g JOIN v4_ops_private.growth_reward_claims r ON r.id=g.claim_id WHERE r.campaign_id=c.id),'auto_ads_enabled',coalesce((SELECT a.enabled AND a.campaign_revision=c.revision FROM v4_ops_private.growth_auto_ads_policy a WHERE a.campaign_id=c.id),false),'auto_ads_revision',coalesce((SELECT a.revision FROM v4_ops_private.growth_auto_ads_policy a WHERE a.campaign_id=c.id),0))),'[]'::jsonb) FROM v4_ops_private.growth_campaigns c));
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.growth_auto_ads_review(uuid),public.v4_ops_growth_auto_ads_config(uuid,bigint,bigint,boolean,text),public.v4_growth_discovery_tick(),public.v4_ops_growth_rewards_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_auto_ads_config(uuid,bigint,bigint,boolean,text),public.v4_ops_growth_rewards_snapshot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_growth_discovery_tick() TO service_role;
COMMIT;
