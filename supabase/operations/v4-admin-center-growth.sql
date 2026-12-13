BEGIN;
-- Phase 2: identity-bound referral capture and immutable fixed-amount campaign rules.
-- No balance writes, qualification events or payout execution. Capture defaults disabled.
CREATE TABLE v4_ops_private.growth_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 capture_enabled boolean NOT NULL DEFAULT false,
 revision bigint NOT NULL DEFAULT 0
);
INSERT INTO v4_ops_private.growth_policy DEFAULT VALUES;
CREATE TABLE v4_ops_private.growth_campaigns(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 100),
 event_kind text NOT NULL CHECK(event_kind IN ('verified_new_customer','first_listing','first_settled_sale','product_promotion','premium_paid','ads_valid_spend','ads_first_deposit')),
 reward_kind text NOT NULL CHECK(reward_kind IN ('ton','ads_credit')),
 beneficiary text NOT NULL CHECK(beneficiary IN ('inviter','invitee','promoter')),
 reward_nano bigint NOT NULL CHECK(reward_nano>0),
 budget_nano bigint NOT NULL CHECK(budget_nano>=reward_nano),
 per_customer_limit integer NOT NULL CHECK(per_customer_limit BETWEEN 1 AND 10000),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 review_days integer NOT NULL CHECK(review_days BETWEEN 0 AND 365),
 attribution_days integer NOT NULL CHECK(attribution_days BETWEEN 1 AND 365),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','paused','ended')),
 revision bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- A stable code identifies a verified wallet. Additional Telegram accounts do not
-- create another code for that wallet; an existing TG ID cannot mint for another wallet.
CREATE TABLE v4_ops_private.growth_referrers(
 wallet text PRIMARY KEY CHECK(wallet ~ '^0:[0-9a-f]{64}$'),
 telegram_id text NOT NULL UNIQUE CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 code text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text,'-','') CHECK(code ~ '^[a-f0-9]{32}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE v4_ops_private.growth_attributions(
 invitee_wallet text PRIMARY KEY CHECK(invitee_wallet ~ '^0:[0-9a-f]{64}$'),
 invitee_telegram_id text NOT NULL UNIQUE CHECK(invitee_telegram_id ~ '^[1-9][0-9]{0,19}$'),
 inviter_wallet text NOT NULL REFERENCES v4_ops_private.growth_referrers(wallet),
 source text NOT NULL CHECK(source IN ('website','bot')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(invitee_wallet<>inviter_wallet)
);
ALTER TABLE v4_ops_private.growth_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_referrers ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_policy,v4_ops_private.growth_campaigns,v4_ops_private.growth_referrers,v4_ops_private.growth_attributions FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION v4_ops_private.growth_identity() RETURNS TABLE(wallet text,telegram_id text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE sid uuid; a uuid:=auth.uid(); w text; t text;
BEGIN
 IF a IS NULL OR coalesce(auth.jwt()->>'session_id','') !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION 'GROWTH_IDENTITY_REQUIRED' USING ERRCODE='42501';END IF;
 sid:=(auth.jwt()->>'session_id')::uuid;
 IF NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=sid AND s.user_id=a) THEN RAISE EXCEPTION 'GROWTH_IDENTITY_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT i.telegram_id INTO t FROM public.v4_telegram_identities i WHERE i.actor=a AND i.session_id=sid AND i.expires_at>clock_timestamp() AND i.verified_at<=clock_timestamp();
 SELECT p.wallet_address INTO w FROM public.get_current_ton_wallet_identity(a) p WHERE p.network='-239' AND p.verified_at<=clock_timestamp() AND p.proof_expires_at>clock_timestamp();
 IF w IS NULL OR w !~ '^0:[0-9a-f]{64}$' OR t IS NULL OR t !~ '^[1-9][0-9]{0,19}$' THEN RAISE EXCEPTION 'GROWTH_IDENTITY_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN QUERY SELECT w,t;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_create_campaign(p_title text,p_event text,p_reward text,p_beneficiary text,p_reward_nano bigint,p_budget_nano bigint,p_limit integer,p_start timestamptz,p_end timestamptz,p_review_days integer,p_attribution_days integer,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members; c uuid;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('bots:read'=ANY(m.scopes) AND 'bots:review'=ANY(m.scopes)) THEN RAISE EXCEPTION 'GROWTH_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days)
 VALUES(btrim(p_title),p_event,p_reward,p_beneficiary,p_reward_nano,p_budget_nano,p_limit,p_start,p_end,p_review_days,p_attribution_days) RETURNING id INTO c;
 PERFORM v4_ops_private.log(m.wallet,'growth_campaign_draft',c::text,jsonb_build_object('reason',btrim(p_reason)));
 RETURN c;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_capture_policy(p_revision bigint,p_enabled boolean,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 OR p_enabled IS NULL THEN RAISE EXCEPTION 'INVALID_POLICY';END IF;
 UPDATE v4_ops_private.growth_policy SET capture_enabled=p_enabled,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'GROWTH_POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'growth_capture_policy','growth',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_snapshot() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('bots:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'GROWTH_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('policy',(SELECT to_jsonb(p) FROM v4_ops_private.growth_policy p),'campaigns',(SELECT coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('reward_nano',c.reward_nano::text,'budget_nano',c.budget_nano::text) ORDER BY c.created_at DESC),'[]'::jsonb) FROM (SELECT * FROM v4_ops_private.growth_campaigns ORDER BY created_at DESC LIMIT 200)c),'referral_codes',(SELECT count(*) FROM v4_ops_private.growth_referrers),'attributions',(SELECT count(*) FROM v4_ops_private.growth_attributions),'reward_execution_enabled',false);
END $fn$;

CREATE FUNCTION public.v4_growth_my_referral() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record; r v4_ops_private.growth_referrers;
BEGIN
 IF NOT (SELECT capture_enabled FROM v4_ops_private.growth_policy WHERE singleton FOR SHARE) THEN RAISE EXCEPTION 'GROWTH_CAPTURE_DISABLED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 PERFORM pg_advisory_xact_lock(481029);
 -- Do not mint a second identity when the same Telegram ID or wallet was captured before.
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_attributions a WHERE (a.invitee_telegram_id=i.telegram_id AND a.invitee_wallet<>i.wallet) OR (a.invitee_wallet=i.wallet AND a.invitee_telegram_id<>i.telegram_id)) THEN RAISE EXCEPTION 'GROWTH_IDENTITY_CONFLICT' USING ERRCODE='42501';END IF;
 INSERT INTO v4_ops_private.growth_referrers(wallet,telegram_id) VALUES(i.wallet,i.telegram_id) ON CONFLICT DO NOTHING;
 SELECT * INTO r FROM v4_ops_private.growth_referrers WHERE wallet=i.wallet AND telegram_id=i.telegram_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'GROWTH_IDENTITY_CONFLICT' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('code',r.code,'website','https://freegment.com/?ref='||r.code,'bot','https://t.me/FgmtBot?start=ref_'||r.code,'captured_invites',(SELECT count(*) FROM v4_ops_private.growth_attributions a WHERE a.inviter_wallet=i.wallet),'reward_execution_enabled',false);
END $fn$;

CREATE FUNCTION public.v4_growth_capture_referral(p_code text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE i record; r v4_ops_private.growth_referrers;
BEGIN
 IF NOT (SELECT capture_enabled FROM v4_ops_private.growth_policy WHERE singleton FOR SHARE) THEN RAISE EXCEPTION 'GROWTH_CAPTURE_DISABLED' USING ERRCODE='42501';END IF;
 IF p_code IS NULL OR p_code !~ '^[a-f0-9]{32}$' THEN RETURN false;END IF;
 SELECT * INTO STRICT i FROM v4_ops_private.growth_identity();
 PERFORM pg_advisory_xact_lock(481029);
 SELECT * INTO r FROM v4_ops_private.growth_referrers WHERE code=p_code;
 IF NOT FOUND OR r.wallet=i.wallet OR r.telegram_id=i.telegram_id THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_referrers x WHERE (x.telegram_id=i.telegram_id AND x.wallet<>i.wallet) OR (x.wallet=i.wallet AND x.telegram_id<>i.telegram_id)) THEN RETURN false;END IF;
 -- Capture is evidence of an attributed verified identity, NOT new-customer eligibility.
 INSERT INTO v4_ops_private.growth_attributions(invitee_wallet,invitee_telegram_id,inviter_wallet,source) VALUES(i.wallet,i.telegram_id,r.wallet,'website') ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.growth_identity() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v4_ops_growth_create_campaign(text,text,text,text,bigint,bigint,integer,timestamptz,timestamptz,integer,integer,text),public.v4_ops_growth_capture_policy(bigint,boolean,text),public.v4_ops_growth_snapshot(),public.v4_growth_my_referral(),public.v4_growth_capture_referral(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_create_campaign(text,text,text,text,bigint,bigint,integer,timestamptz,timestamptz,integer,integer,text),public.v4_ops_growth_capture_policy(bigint,boolean,text),public.v4_ops_growth_snapshot(),public.v4_growth_my_referral(),public.v4_growth_capture_referral(text) TO authenticated;
COMMIT;
