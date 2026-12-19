BEGIN;
-- Disposable CI fixtures for the source adapter, not production data.
ALTER TABLE public.premium_orders ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.v4_premium_stablecoin_invoices ADD COLUMN buyer_wallet text, ADD COLUMN created_at timestamptz;
CREATE TABLE public.v4_premium_stablecoin_receipts(invoice_id uuid PRIMARY KEY,verified_at timestamptz);
CREATE TABLE public.v4_premium_fast_receipts(invoice_id uuid PRIMARY KEY,state text);
-- Refund fixture already exists in the shared Admin Center CI database.
CREATE TABLE public.ads_deposits(id uuid PRIMARY KEY,wallet_raw text,created_at timestamptz,paid_at timestamptz,tx_hash text,message_hash text,buyer_tx_hash text,masterchain_seqno bigint,amount_nano bigint,actor uuid);
CREATE OR REPLACE FUNCTION public.v4_premium_has_verified_receipt(uuid) RETURNS boolean LANGUAGE sql AS $fixture$ SELECT EXISTS(SELECT 1 FROM public.v4_premium_stablecoin_receipts WHERE invoice_id=$1) $fixture$;
INSERT INTO public.premium_orders(id,status,completed_at) VALUES('d0000000-0000-0000-0000-000000000001','completed',now()-interval '1 minute');
INSERT INTO public.v4_premium_stablecoin_invoices VALUES('d0000000-0000-0000-0000-000000000001','0:'||repeat('1',64),now()-interval '1 hour');
INSERT INTO public.v4_premium_stablecoin_receipts VALUES('d0000000-0000-0000-0000-000000000001',now()-interval '2 minutes');
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('premium_paid','d0000000-0000-0000-0000-000000000001')) THEN RAISE EXCEPTION 'verified premium rejected';END IF;
 IF has_function_privilege('anon','public.v4_ops_growth_reserve(uuid,uuid,text)','EXECUTE') OR has_function_privilege('service_role','public.v4_ops_growth_review(uuid,bigint,boolean,text)','EXECUTE') OR has_table_privilege('authenticated','v4_ops_private.growth_reward_claims','INSERT') THEN RAISE EXCEPTION 'unsafe growth grants';END IF;
END $test$;
INSERT INTO public.v4_premium_fast_receipts VALUES('d0000000-0000-0000-0000-000000000001','pending');
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('premium_paid','d0000000-0000-0000-0000-000000000001')) THEN RAISE EXCEPTION 'pending fast receipt accepted';END IF;END $test$;
UPDATE public.v4_premium_fast_receipts SET state='finalized';
INSERT INTO public.v4_premium_refunds VALUES('d0000000-0000-0000-0000-000000000001','requested');
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('premium_paid','d0000000-0000-0000-0000-000000000001')) THEN RAISE EXCEPTION 'refund accepted';END IF;END $test$;
INSERT INTO public.ads_deposits VALUES
 ('d0000000-0000-0000-0000-000000000002','0:'||repeat('1',64),now()-interval '2 hours',now()-interval '90 minutes','a','b','c',1,100000000,'b0000000-0000-0000-0000-000000000001'),
 ('d0000000-0000-0000-0000-000000000003','0:'||repeat('1',64),now()-interval '1 hour',now()-interval '30 minutes','d','e','f',2,100000000,'b0000000-0000-0000-0000-000000000001');
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_first_deposit','d0000000-0000-0000-0000-000000000002')) THEN RAISE EXCEPTION 'unledgered deposit accepted';END IF;END $test$;
INSERT INTO public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor) SELECT id,wallet_raw,'verified_deposit',amount_nano,actor FROM public.ads_deposits;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_first_deposit','d0000000-0000-0000-0000-000000000002')) THEN RAISE EXCEPTION 'first deposit rejected';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_first_deposit','d0000000-0000-0000-0000-000000000003')) THEN RAISE EXCEPTION 'second deposit accepted';END IF;
END $test$;

-- Root authorization uses the same existing formal account, MFA and proof fixture.
INSERT INTO auth.sessions(id,user_id) VALUES
 ('10000000-0000-0000-0000-000000000001','0744f173-3f36-438f-b265-9cb3be95ad78'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000004');
SELECT set_config('ci.root_wallet',(SELECT wallet FROM v4_ops_private.root_config),true);
SELECT set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"10000000-0000-0000-0000-000000000001","aal":"aal2","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.root_invite',public.v4_ops_root_invite()::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_challenge();RAISE EXCEPTION 'anonymous accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_challenge();RAISE EXCEPTION 'aal1 accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT set_config('ci.payload',public.v4_ops_wallet_challenge()->>'payload',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);RAISE EXCEPTION 'proof bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF has_function_privilege('authenticated','public.v4_ops_wallet_bind(uuid,uuid,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'browser can bind';END IF;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_context(current_setting('ci.payload'));RAISE EXCEPTION 'other session accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003',current_setting('ci.payload'),current_setting('ci.root_wallet'),'V4R2') THEN RAISE EXCEPTION 'cross-session bind';END IF;
 IF public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',current_setting('ci.payload'),'0:'||repeat('b',64),'V4R2') THEN RAISE EXCEPTION 'uninvited wallet';END IF;
 IF NOT public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',current_setting('ci.payload'),current_setting('ci.root_wallet'),'V4R2') THEN RAISE EXCEPTION 'proof binding failed';END IF;
 IF public.v4_ops_wallet_bind('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',current_setting('ci.payload'),current_setting('ci.root_wallet'),'V4R2') THEN RAISE EXCEPTION 'replay accepted';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":false}',true);
DO $test$ BEGIN
 IF public.v4_ops_wallet_status()->>'verified'<>'false' THEN RAISE EXCEPTION 'proof leaked';END IF;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);

RESET ROLE;
INSERT INTO v4_ops_private.growth_referrers(wallet,telegram_id) VALUES('0:'||repeat('2',64),'90102');
INSERT INTO v4_ops_private.growth_attributions(invitee_wallet,invitee_telegram_id,inviter_wallet,source,recorded_at) VALUES('0:'||repeat('1',64),'90101','0:'||repeat('2',64),'website',now()-interval '3 hours');
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at)
VALUES('CI deposit','ads_first_deposit','ads_credit','inviter',100,100,10,now()-interval '4 hours',now()+interval '1 hour',0,30,'active',now()-interval '4 hours');
SELECT set_config('ci.growth_campaign',(SELECT id::text FROM v4_ops_private.growth_campaigns WHERE title='CI deposit'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.growth_claim',public.v4_ops_growth_reserve(current_setting('ci.growth_campaign')::uuid,'d0000000-0000-0000-0000-000000000002','CI verified source')::text,true);
DO $test$ BEGIN
 IF public.v4_ops_growth_reserve(current_setting('ci.growth_campaign')::uuid,'d0000000-0000-0000-0000-000000000002','CI same source')::text IS DISTINCT FROM current_setting('ci.growth_claim') THEN RAISE EXCEPTION 'source replay not idempotent';END IF;
 IF NOT public.v4_ops_growth_review(current_setting('ci.growth_claim')::uuid,1,true,'CI source checked') THEN RAISE EXCEPTION 'review failed';END IF;
 IF public.v4_ops_growth_rewards_snapshot()->>'execution_enabled'<>'false' THEN RAISE EXCEPTION 'reward execution enabled';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM v4_ops_private.growth_reward_claims)<>1 OR (SELECT sum(amount_nano) FROM v4_ops_private.growth_reward_claims WHERE state='reviewed')<>100 THEN RAISE EXCEPTION 'wrong budget or claim';END IF;
 IF (SELECT count(*) FROM public.ads_ledger)<>2 THEN RAISE EXCEPTION 'reward unexpectedly credited';END IF;
END $test$;

-- Same Ads grant implementation as v4-ads.sql; disposable tables only.
CREATE TABLE public.ads_coupons(id uuid PRIMARY KEY,wallet_raw text,remaining_nano bigint,expires_at timestamptz);
create function public.ads_grant_credit(p_request uuid,p_wallet text,p_kind text,p_amount bigint,p_expiry timestamptz,p_actor uuid,p_reason text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare existing public.ads_ledger%rowtype; entry_id uuid;
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_kind not in ('gift','coupon')
 or p_amount is null or p_amount<1 or p_amount>1000000000000000
 or p_request is null or p_actor is null or p_reason is null or length(trim(p_reason)) not between 5 and 500
 or (p_kind='coupon' and (p_expiry is null or p_expiry<=now() or p_expiry>now()+interval '366 days'))
 or (p_kind='gift' and p_expiry is not null) then raise exception 'Invalid credit grant'; end if;
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Account frozen'; end if;
 select * into existing from public.ads_ledger where request_id=p_request;
 if found then
  if existing.wallet_raw<>p_wallet or existing.kind<>p_kind or existing.amount_nano<>p_amount or existing.actor<>p_actor or existing.reason<>trim(p_reason)
  or (p_kind='coupon' and not exists(select 1 from public.ads_coupons where id=existing.id and expires_at=p_expiry)) then
   raise exception 'Conflicting request';
  end if;
  return existing.id;
 end if;
 insert into public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason)
 values(p_request,p_wallet,p_kind,p_amount,p_actor,trim(p_reason)) returning id into entry_id;
 if p_kind='gift' then update public.ads_accounts set gift_nano=gift_nano+p_amount where wallet_raw=p_wallet;
 else insert into public.ads_coupons(id,wallet_raw,remaining_nano,expires_at) values(entry_id,p_wallet,p_amount,p_expiry); end if;
 return entry_id;
end $$;
REVOKE ALL ON FUNCTION public.ads_grant_credit(uuid,text,text,bigint,timestamptz,uuid,text) FROM PUBLIC,anon,authenticated;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_growth_post_reviewed_credit(uuid)','EXECUTE') OR has_table_privilege('authenticated','v4_ops_private.growth_credits','INSERT') THEN RAISE EXCEPTION 'unsafe credit grants';END IF;
 BEGIN PERFORM public.v4_growth_post_reviewed_credit(current_setting('ci.growth_claim')::uuid);RAISE EXCEPTION 'disabled credit accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_CREDIT_DISABLED_OR_UNREVIEWED' THEN RAISE;END IF;END;
END $test$;
INSERT INTO public.ads_accounts(wallet_raw,paid_nano,lifetime_paid_nano) VALUES('0:'||repeat('2',64),200,200);
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
UPDATE v4_ops_private.growth_credit_policy SET ads_enabled=true,ton_enabled=true,withdrawal_enabled=true WHERE singleton;
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at)
VALUES('CI TON','ads_first_deposit','ton','inviter',20000000000,20000000000,10,now()-interval '4 hours',now()+interval '1 hour',0,30,'active',now()-interval '4 hours');
SELECT set_config('ci.ton_campaign',(SELECT id::text FROM v4_ops_private.growth_campaigns WHERE title='CI TON'),true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 IF public.v4_ops_growth_discover(current_setting('ci.ton_campaign')::uuid,1,20,'CI discover TON source')->>'reserved'<>'1' THEN RAISE EXCEPTION 'source discovery did not reserve';END IF;
 IF public.v4_ops_growth_discover(current_setting('ci.ton_campaign')::uuid,1,20,'CI replay discovery')->>'reserved'<>'0' THEN RAISE EXCEPTION 'discovery duplicated source';END IF;
END $test$;
SELECT set_config('ci.ton_claim',public.v4_ops_growth_reserve(current_setting('ci.ton_campaign')::uuid,'d0000000-0000-0000-0000-000000000002','CI TON source')::text,true);
SELECT public.v4_ops_growth_review(current_setting('ci.ton_claim')::uuid,1,true,'CI TON review');
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
DO $test$ BEGIN IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_credits WHERE claim_id=current_setting('ci.ton_claim')::uuid AND kind='ton') THEN RAISE EXCEPTION 'review did not auto-post credit';END IF;END $test$;
SET LOCAL ROLE service_role;
SELECT public.v4_growth_post_reviewed_credit(current_setting('ci.growth_claim')::uuid);
SELECT public.v4_growth_post_reviewed_credit(current_setting('ci.growth_claim')::uuid);
SELECT public.v4_growth_post_reviewed_credit(current_setting('ci.ton_claim')::uuid);
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT gift_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>100 OR (SELECT paid_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>200 OR (SELECT lifetime_paid_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>200 OR (SELECT count(*) FROM public.ads_ledger)<>3 THEN RAISE EXCEPTION 'duplicate or mixed Ads credit';END IF;
END $test$;
INSERT INTO auth.sessions(id,user_id) VALUES('a0000000-0000-0000-0000-000000000022','b0000000-0000-0000-0000-000000000022');
INSERT INTO public.ci_ops_proofs VALUES('b0000000-0000-0000-0000-000000000022','0:'||repeat('2',64),'-239',now(),now()+interval '1 hour');
INSERT INTO public.v4_telegram_identities(session_id,actor,telegram_id,verified_at,expires_at) VALUES('a0000000-0000-0000-0000-000000000022','b0000000-0000-0000-0000-000000000022','90102',now(),now()+interval '1 hour');
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000022","session_id":"a0000000-0000-0000-0000-000000000022","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 IF public.v4_growth_my_rewards()->>'available_nano'<>'20000000000' THEN RAISE EXCEPTION 'wrong TON credit';END IF;
END $test$;
RESET ROLE;
-- Explicit Bot read grant: same website read model, separate from push consent.
SAVEPOINT ci_bot_read;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_growth_bot_my_rewards(text)','EXECUTE') OR has_function_privilege('anon','public.v4_growth_bot_read_access(boolean)','EXECUTE') OR has_function_privilege('service_role','v4_ops_private.growth_rewards_for(text,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe reward read grants';END IF;
END $test$;
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_growth_bot_my_rewards('90102') IS NOT NULL THEN RAISE EXCEPTION 'ungranted read';END IF;END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.bot_site_rewards',public.v4_growth_my_rewards()::text,true);
SELECT public.v4_growth_bot_read_access(true);
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_growth_bot_my_rewards('90102') IS DISTINCT FROM current_setting('ci.bot_site_rewards')::jsonb OR public.v4_growth_bot_my_rewards('90103') IS NOT NULL THEN RAISE EXCEPTION 'wrong read identity or data mismatch';END IF;
END $test$;
RESET ROLE;
UPDATE public.v4_telegram_identities SET telegram_id='90199' WHERE actor='b0000000-0000-0000-0000-000000000022';
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_growth_bot_my_rewards('90102') IS NOT NULL THEN RAISE EXCEPTION 'stale Telegram binding';END IF;END $test$;
RESET ROLE;
UPDATE public.v4_telegram_identities SET telegram_id='90102' WHERE actor='b0000000-0000-0000-0000-000000000022';
UPDATE v4_ops_private.growth_bot_read_grants SET expires_at=clock_timestamp()-interval '1 second' WHERE telegram_id='90102';
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_growth_bot_my_rewards('90102') IS NOT NULL THEN RAISE EXCEPTION 'expired read grant';END IF;END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT public.v4_growth_bot_read_access(true);
SELECT public.v4_growth_bot_read_access(false);
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_growth_bot_my_rewards('90102') IS NOT NULL THEN RAISE EXCEPTION 'revoked read grant';END IF;END $test$;
RESET ROLE;
ROLLBACK TO SAVEPOINT ci_bot_read;
RELEASE SAVEPOINT ci_bot_read;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.withdrawal',public.v4_growth_request_withdrawal('d0000000-0000-0000-0000-000000000022',10000000000)::text,true);
DO $test$ BEGIN
 IF public.v4_growth_request_withdrawal('d0000000-0000-0000-0000-000000000022',10000000000)::text<>current_setting('ci.withdrawal') THEN RAISE EXCEPTION 'withdraw replay';END IF;
 IF public.v4_growth_my_rewards()->>'available_nano'<>'10000000000' OR public.v4_growth_my_rewards()->>'locked_nano'<>'10000000000' THEN RAISE EXCEPTION 'withdraw lock mismatch';END IF;
 BEGIN PERFORM public.v4_growth_request_withdrawal(gen_random_uuid(),10000000000);RAISE EXCEPTION 'double withdrawal accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_WITHDRAWAL_ALREADY_LOCKED' THEN RAISE;END IF;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
RESET ROLE;
UPDATE v4_ops_private.source_sync SET last_success_at=NULL WHERE singleton;
SELECT v4_ops_private.sync_sources();
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.tasks WHERE module='finance' AND source_ref='auto:growth-withdrawal:'||current_setting('ci.withdrawal') AND source_active=true AND source_state='requested/1') THEN RAISE EXCEPTION 'withdrawal finance task missing';END IF;
END $test$;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_withdrawal_review(current_setting('ci.withdrawal')::uuid,1,false,'CI reject unlock');
RESET ROLE;
DO $test$ BEGIN
 IF v4_ops_private.growth_ton_available('0:'||repeat('2',64),'90102')<>20000000000 OR v4_ops_private.growth_ton_available('0:'||repeat('2',64),'99999')<>0 THEN RAISE EXCEPTION 'withdrawal unlock or identity isolation failed';END IF;
END $test$;

UPDATE v4_ops_private.source_sync SET last_success_at=NULL WHERE singleton;
SELECT v4_ops_private.sync_sources();
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM v4_ops_private.tasks WHERE module='finance' AND source_ref='auto:growth-withdrawal:'||current_setting('ci.withdrawal') AND source_active=true) THEN RAISE EXCEPTION 'rejected withdrawal still active';END IF;
END $test$;


-- Automatic discovery is disabled by default; only the service role can run it.
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_growth_discovery_tick()','EXECUTE') OR has_function_privilege('anon','public.v4_growth_discovery_tick()','EXECUTE') OR has_function_privilege('service_role','v4_ops_private.growth_reserve_internal(uuid,uuid,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'unsafe automatic discovery grant';END IF;
END $test$;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_growth_discovery_tick()->>'enabled'<>'false' THEN RAISE EXCEPTION 'automatic discovery enabled by default';END IF;
END $test$;
RESET ROLE;
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at)
VALUES('CI automatic','ads_first_deposit','ads_credit','inviter',50,50,10,now()-interval '4 hours',now()+interval '1 hour',0,30,'active',now()-interval '4 hours');
SELECT set_config('ci.auto_campaign',(SELECT id::text FROM v4_ops_private.growth_campaigns WHERE title='CI automatic'),true);
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_discovery_policy(0,true,'CI enable discovery only');
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_growth_discovery_tick()->>'reserved'<>'1' THEN RAISE EXCEPTION 'automatic discovery failed';END IF;
 IF public.v4_growth_discovery_tick()->>'reserved'<>'0' THEN RAISE EXCEPTION 'automatic discovery duplicated';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims c JOIN v4_ops_private.growth_reward_audit a ON a.claim_id=c.id WHERE c.campaign_id=current_setting('ci.auto_campaign')::uuid AND c.state='pending' AND a.origin='automatic' AND a.actor IS NULL AND a.action='reserved') THEN RAISE EXCEPTION 'automatic audit attribution missing';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_credits)<>2 OR (SELECT count(*) FROM public.ads_ledger)<>3 THEN RAISE EXCEPTION 'automatic discovery posted money';END IF;
END $test$;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_discovery_policy(1,false,'CI disable discovery');
RESET ROLE;

-- New automatic Ads rules must be authorized before the real source event;
-- isolate this test so it cannot change other reward/budget/payout fixtures.
SAVEPOINT ci_auto_ads;
UPDATE v4_ops_private.growth_campaigns SET state='paused' WHERE state='active';
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at)
 VALUES('CI auto ads approved','ads_first_deposit','ads_credit','inviter',70,70,1,now()-interval '1 hour',now()+interval '1 hour',0,30,'active',now()-interval '1 hour');
SELECT set_config('ci.auto_ads',(SELECT id::text FROM v4_ops_private.growth_campaigns WHERE title='CI auto ads approved'),true);
DO $test$ BEGIN
 IF has_function_privilege('service_role','v4_ops_private.growth_auto_ads_review(uuid)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_growth_auto_ads_config(uuid,bigint,bigint,boolean,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe auto ads grant';END IF;
END $test$;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_auto_ads_config(current_setting('ci.auto_ads')::uuid,1,0,true,'CI future first deposit auto authorization');
RESET ROLE;
INSERT INTO v4_ops_private.growth_attributions(invitee_wallet,invitee_telegram_id,inviter_wallet,source,recorded_at)
 VALUES('0:'||repeat('4',64),'90104','0:'||repeat('2',64),'website',now()-interval '30 minutes');
INSERT INTO public.ads_deposits VALUES('d0000000-0000-0000-0000-000000000004','0:'||repeat('4',64),clock_timestamp(),clock_timestamp(),'g','h','i',3,100000000,'b0000000-0000-0000-0000-000000000004');
INSERT INTO public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor) SELECT id,wallet_raw,'verified_deposit',amount_nano,actor FROM public.ads_deposits WHERE id='d0000000-0000-0000-0000-000000000004';
UPDATE v4_ops_private.growth_credit_policy SET discovery_enabled=true,ads_enabled=false WHERE singleton;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_growth_discovery_tick()->>'reserved'<>'1' THEN RAISE EXCEPTION 'future verified source not discovered';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_credits g JOIN v4_ops_private.growth_reward_claims c ON c.id=g.claim_id WHERE c.campaign_id=current_setting('ci.auto_ads')::uuid) THEN RAISE EXCEPTION 'closed credit gate bypassed';END IF;END $test$;
UPDATE v4_ops_private.growth_credit_policy SET ads_enabled=true WHERE singleton;
UPDATE public.ads_accounts SET frozen=true WHERE wallet_raw='0:'||repeat('2',64);
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_growth_discovery_tick()->>'auto_ads_blocked'<>'1' THEN RAISE EXCEPTION 'frozen account not deferred';END IF;END $test$;
RESET ROLE;
UPDATE public.ads_accounts SET frozen=false WHERE wallet_raw='0:'||repeat('2',64);
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_growth_discovery_tick()->>'auto_ads_posted'<>'1' THEN RAISE EXCEPTION 'eligible Ads reward not posted';END IF;
 IF public.v4_growth_discovery_tick()->>'auto_ads_posted'<>'0' THEN RAISE EXCEPTION 'duplicate auto posting';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT gift_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>170 OR (SELECT paid_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>200 OR (SELECT lifetime_paid_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>200 THEN RAISE EXCEPTION 'automatic Ads grant changed paid balance';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_reward_claims c JOIN v4_ops_private.growth_reward_audit a ON a.claim_id=c.id JOIN v4_ops_private.growth_credits g ON g.claim_id=c.id WHERE c.campaign_id=current_setting('ci.auto_ads')::uuid AND c.state='reviewed' AND a.action='reviewed' AND a.origin='automatic' AND a.actor IS NOT NULL AND a.auto_policy_revision=1 AND g.kind='ads_credit' AND g.amount_nano=70)<>1 THEN RAISE EXCEPTION 'automatic audit or unique credit missing';END IF;
END $test$;
ROLLBACK TO SAVEPOINT ci_auto_ads;
RELEASE SAVEPOINT ci_auto_ads;

-- Customer progress includes only the recorded beneficiary wallet/TG pair.
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000022","session_id":"a0000000-0000-0000-0000-000000000022","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
DO $test$ DECLARE p jsonb:=public.v4_growth_my_rewards()->'progress';BEGIN
 IF p->>'pending_ads_nano' IS DISTINCT FROM '50' OR p->>'pending_ton_nano' IS DISTINCT FROM '0' OR p->>'unposted_ads_nano' IS DISTINCT FROM '0' OR jsonb_array_length(p->'items')<>1 THEN RAISE EXCEPTION 'reward progress totals or posted exclusion failed';END IF;
 IF (p->'items'->0) ?| ARRAY['customer_wallet','source_id','telegram_id','beneficiary_wallet'] THEN RAISE EXCEPTION 'private source leaked';END IF;
END $test$;
RESET ROLE;
UPDATE public.v4_telegram_identities SET telegram_id='90199' WHERE actor='b0000000-0000-0000-0000-000000000022';
SET LOCAL ROLE authenticated;
DO $test$ DECLARE p jsonb:=public.v4_growth_my_rewards()->'progress';BEGIN
 IF p->>'pending_ads_nano' IS DISTINCT FROM '0' OR jsonb_array_length(p->'items')<>0 THEN RAISE EXCEPTION 'same wallet wrong Telegram ID leaked progress';END IF;
END $test$;
RESET ROLE;
UPDATE public.v4_telegram_identities SET telegram_id='90102' WHERE actor='b0000000-0000-0000-0000-000000000022';
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);

-- Freeze checks must precede daily limits, never consume or erase TON balance.
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_ton_freeze('0:'||repeat('2',64),0,true,'CI freeze rewards');
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000022","session_id":"a0000000-0000-0000-0000-000000000022","aal":"aal1","is_anonymous":true}',true);
DO $test$ BEGIN
 IF public.v4_growth_my_rewards()->>'ton_frozen'<>'true' OR public.v4_growth_my_rewards()->>'available_nano'<>'20000000000' THEN RAISE EXCEPTION 'freeze balance changed';END IF;
 BEGIN PERFORM public.v4_growth_request_withdrawal(gen_random_uuid(),10000000000);RAISE EXCEPTION 'frozen request accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_TON_FROZEN' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_growth_credit_controls(0,100,200,2,true,'customer policy change');RAISE EXCEPTION 'customer policy allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SELECT public.v4_ops_growth_ton_freeze('0:'||repeat('2',64),1,false,'CI thaw rewards');
SELECT public.v4_ops_growth_credit_controls(2,10000000000,50000000000,2,true,'CI pause reward intake');
SELECT public.v4_ops_growth_credit_controls(3,10000000000,100000000000,1,false,'CI edit limits only');
DO $test$ BEGIN
 IF public.v4_ops_growth_credit_snapshot()->'policy'->>'ton_enabled'<>'false' OR public.v4_ops_growth_credit_snapshot()->'policy'->>'ads_enabled'<>'false' OR public.v4_ops_growth_credit_snapshot()->'policy'->>'withdrawal_enabled'<>'false' THEN RAISE EXCEPTION 'policy accidentally enabled';END IF;
 IF public.v4_ops_growth_credit_snapshot()->'reconciliation'->>'ton_credited_nano'<>'20000000000' THEN RAISE EXCEPTION 'reconciliation changed';END IF;
END $test$;
RESET ROLE;
-- Notice policy and queue use the existing verified root binding, never an arbitrary recipient.
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_growth_notice_tick()','EXECUTE') THEN RAISE EXCEPTION 'notice tick exposed';END IF;
END $test$;
INSERT INTO v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision)
 SELECT wallet,'10001',revision FROM v4_ops_private.members WHERE is_root
 ON CONFLICT(wallet) DO UPDATE SET telegram_id=excluded.telegram_id,member_revision=excluded.member_revision;
-- Explicit synthetic owner-only pin; no production identity is provisioned.
INSERT INTO v4_ops_private.bot_root_identity_pin(wallet,telegram_id,member_revision)
 SELECT wallet,'10001',revision FROM v4_ops_private.members WHERE is_root;
INSERT INTO v4_ops_private.bot_bindings(wallet,actor,member_revision,telegram_id)
 SELECT wallet,actor,revision,'10001' FROM v4_ops_private.members WHERE is_root;
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_growth_notice_tick()->>'enabled'<>'false' THEN RAISE EXCEPTION 'notice default on';END IF;END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_notice_config(0,true,'CI root notice pilot');
RESET ROLE;
INSERT INTO v4_ops_private.growth_withdrawals(request_id,wallet,telegram_id,actor,amount_nano)
 SELECT gen_random_uuid(),wallet,'10001',actor,10000000000 FROM v4_ops_private.members WHERE is_root;
INSERT INTO v4_ops_private.bot_health(kind,healthy) VALUES('customer',true) ON CONFLICT(kind) DO UPDATE SET healthy=true,checked_at=clock_timestamp();
SET LOCAL ROLE service_role;
DO $test$ DECLARE q jsonb; BEGIN
 IF public.v4_growth_notice_tick()->>'queued'<>'1' OR public.v4_growth_notice_tick()->>'queued'<>'0' THEN RAISE EXCEPTION 'notice duplicate or missing';END IF;
 q:=public.v4_ops_customer_bot_claim();
 IF q IS NULL OR q->>'kind'<>'growth_status' OR q->>'chat_id'<>'10001' THEN RAISE EXCEPTION 'wrong notice recipient';END IF;
 IF NOT public.v4_ops_customer_bot_authorize((q->>'id')::uuid,(q->>'lease')::uuid) THEN RAISE EXCEPTION 'notice not authorized';END IF;
 PERFORM set_config('ci.notice',q::text,true);
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_notice_config(1,false,'CI revoke notice policy');
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ DECLARE q jsonb:=current_setting('ci.notice')::jsonb; BEGIN
 IF public.v4_ops_customer_bot_authorize((q->>'id')::uuid,(q->>'lease')::uuid) THEN RAISE EXCEPTION 'revoked notice authorized';END IF;
 IF NOT public.v4_ops_customer_bot_finish((q->>'id')::uuid,(q->>'lease')::uuid,'failed',NULL) THEN RAISE EXCEPTION 'notice finish failed';END IF;
END $test$;
RESET ROLE;
-- General notification consent and release are independent of reward funding.
-- Isolate all notification fixtures (including withdrawal count and queue state)
-- from later reversal/payout tests; preserve the real daily withdrawal limit.
SAVEPOINT ci_customer_notice_fixture;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_growth_bot_consent(text,boolean)','EXECUTE') OR has_function_privilege('anon','public.v4_growth_bot_consent(text,boolean)','EXECUTE') THEN RAISE EXCEPTION 'untrusted consent writer';END IF;
 IF (SELECT customer_enabled FROM v4_ops_private.growth_notice_policy WHERE singleton) THEN RAISE EXCEPTION 'customer notices default on';END IF;
END $test$;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_customer_notice_config(2,true,'CI customer notice enable');
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_growth_bot_consent('90102',true) IS DISTINCT FROM true THEN RAISE EXCEPTION 'consent failed';END IF;
 IF public.v4_growth_notice_tick()->>'queued'<>'0' THEN RAISE EXCEPTION 'historical credit replayed';END IF;
END $test$;
RESET ROLE;
-- New fixture status events after explicit opt-in; no live data or payment.
INSERT INTO v4_ops_private.growth_withdrawals(request_id,wallet,telegram_id,actor,amount_nano,state,created_at)
 VALUES(gen_random_uuid(),'0:'||repeat('2',64),'90102','b0000000-0000-0000-0000-000000000022',10000000000,'rejected',clock_timestamp());
UPDATE v4_ops_private.customer_bot_outbox SET attempted_at=clock_timestamp()-interval '61 seconds' WHERE attempted_at IS NOT NULL;
SET LOCAL ROLE service_role;
DO $test$ DECLARE q jsonb;BEGIN
 IF public.v4_growth_notice_tick()->>'queued'<>'1' THEN RAISE EXCEPTION 'opted in customer not queued';END IF;
 q:=public.v4_ops_customer_bot_claim();
 IF q IS NULL OR q->>'kind'<>'growth_status' OR q->>'chat_id'<>'90102' THEN RAISE EXCEPTION 'wrong customer recipient';END IF;
 IF NOT public.v4_ops_customer_bot_authorize((q->>'id')::uuid,(q->>'lease')::uuid) THEN RAISE EXCEPTION 'customer authorization failed';END IF;
 PERFORM public.v4_growth_bot_consent('90102',false);
 IF public.v4_ops_customer_bot_authorize((q->>'id')::uuid,(q->>'lease')::uuid) THEN RAISE EXCEPTION 'revoked consent still authorized';END IF;
 IF NOT public.v4_ops_customer_bot_finish((q->>'id')::uuid,(q->>'lease')::uuid,'failed',NULL) THEN RAISE EXCEPTION 'finish failed';END IF;
 IF public.v4_growth_notice_tick()->>'queued'<>'0' THEN RAISE EXCEPTION 'duplicate customer notice';END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_customer_notice_config(3,false,'CI pause customer notices');
RESET ROLE;
ROLLBACK TO SAVEPOINT ci_customer_notice_fixture;
RELEASE SAVEPOINT ci_customer_notice_fixture;
DO $test$ BEGIN
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_bot_consent WHERE telegram_id='90102') OR (SELECT customer_enabled FROM v4_ops_private.growth_notice_policy WHERE singleton) THEN RAISE EXCEPTION 'customer notification fixture leaked';END IF;
END $test$;
-- Existing 100 nano promotional gift plus 50 unrelated gift; spend 40 from the
-- promotional grant, then reverse only its remaining 60. Real paid stays 200.
UPDATE public.ads_accounts SET gift_nano=gift_nano+50 WHERE wallet_raw='0:'||repeat('2',64);
UPDATE public.ads_accounts SET gift_nano=gift_nano-40 WHERE wallet_raw='0:'||repeat('2',64);
INSERT INTO public.ads_charges(id,wallet_raw,gift_nano) VALUES(gen_random_uuid(),'0:'||repeat('2',64),40);
DO $test$ BEGIN
 IF (SELECT spent_nano FROM v4_ops_private.growth_credit_detail WHERE claim_id=current_setting('ci.growth_claim')::uuid)<>40 THEN RAISE EXCEPTION 'gift allocation missing';END IF;
 IF has_function_privilege('service_role','public.v4_ops_growth_reverse(uuid,bigint,boolean,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe reversal grant';END IF;
END $test$;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_growth_reverse(current_setting('ci.growth_claim')::uuid,2,false,'CI wrong credit state');RAISE EXCEPTION 'posted reversal accepted from cancel action';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_CREDIT_STATE_CHANGED' THEN RAISE;END IF;END;
 IF public.v4_ops_growth_reverse(current_setting('ci.growth_claim')::uuid,2,true,'CI revoke unused grant')->>'reversed_nano'<>'60' THEN RAISE EXCEPTION 'wrong gift reversal';END IF;
 IF public.v4_ops_growth_reverse(current_setting('ci.growth_claim')::uuid,2,true,'CI replay reversal')->>'already_reversed'<>'true' THEN RAISE EXCEPTION 'reversal replay failed';END IF;
 IF public.v4_ops_growth_reverse(current_setting('ci.ton_claim')::uuid,2,true,'CI reverse TON credit')->>'reversed_nano'<>'20000000000' THEN RAISE EXCEPTION 'TON reversal failed';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT gift_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>50 OR (SELECT paid_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>200 OR (SELECT lifetime_paid_nano FROM public.ads_accounts WHERE wallet_raw='0:'||repeat('2',64))<>200 THEN RAISE EXCEPTION 'reversal touched unrelated credit';END IF;
 IF v4_ops_private.growth_ton_available('0:'||repeat('2',64),'90102')<>0 THEN RAISE EXCEPTION 'TON reversal balance mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ads_ledger WHERE kind='growth_debit' AND amount_nano=60) THEN RAISE EXCEPTION 'distinct debit missing';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_reversals)<>2 THEN RAISE EXCEPTION 'duplicate reversal';END IF;
END $test$;
-- Test-only new earned credit; the chain proof worker itself is tested separately.
-- Neither fixture nor prepared payout is a real transfer.
INSERT INTO v4_ops_private.growth_campaigns(title,event_kind,reward_kind,beneficiary,reward_nano,budget_nano,per_customer_limit,starts_at,ends_at,review_days,attribution_days,state,activated_at)
VALUES('CI payout','ads_first_deposit','ton','inviter',20000000000,20000000000,10,now()-interval '4 hours',now()+interval '1 hour',0,30,'active',now()-interval '4 hours');
SELECT set_config('ci.payout_campaign',(SELECT id::text FROM v4_ops_private.growth_campaigns WHERE title='CI payout'),true);
UPDATE v4_ops_private.growth_credit_policy SET ton_enabled=true,withdrawal_enabled=true,daily_limit=2 WHERE singleton;
SET CONSTRAINTS ALL DEFERRED;
SET LOCAL ROLE authenticated;
SELECT set_config('ci.payout_claim',public.v4_ops_growth_reserve(current_setting('ci.payout_campaign')::uuid,'d0000000-0000-0000-0000-000000000002','CI payout eligible')::text,true);
SELECT public.v4_ops_growth_review(current_setting('ci.payout_claim')::uuid,1,true,'CI payout review');
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
SELECT set_config('request.jwt.claims','{"sub":"b0000000-0000-0000-0000-000000000022","session_id":"a0000000-0000-0000-0000-000000000022","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.payout_withdrawal',public.v4_growth_request_withdrawal(gen_random_uuid(),10000000000)::text,true);
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
SELECT public.v4_ops_growth_withdrawal_review(current_setting('ci.payout_withdrawal')::uuid,1,true,'CI approve payout');
DO $test$ BEGIN
 IF public.v4_ops_growth_payout_snapshot()->'policy'->>'enabled'<>'false' THEN RAISE EXCEPTION 'payout enabled by default';END IF;
 BEGIN PERFORM public.v4_ops_growth_payout_prepare(current_setting('ci.payout_withdrawal')::uuid,2,'CI disabled payout');RAISE EXCEPTION 'disabled payout allowed';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_PAYOUT_NOT_READY' THEN RAISE;END IF;END;
 IF has_function_privilege('authenticated','public.v4_growth_payout_finalize(uuid,text,text,text,bigint,text,text,text,bigint,bigint,bigint)','EXECUTE') THEN RAISE EXCEPTION 'browser finalization allowed';END IF;
END $test$;
SELECT public.v4_ops_growth_payout_config(0,'0:'||repeat('9',64),encode(sha256(convert_to(repeat('x',64),'UTF8')),'hex'),true,'CI dedicated treasury');
SELECT public.v4_ops_growth_payout_prepare(current_setting('ci.payout_withdrawal')::uuid,2,'CI prepare one payout');
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_growth_payout_prepare(current_setting('ci.payout_withdrawal')::uuid,3,'CI duplicate payout');RAISE EXCEPTION 'duplicate payout allowed';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_PAYOUT_ALREADY_PREPARED' THEN RAISE;END IF;END;
END $test$;
SELECT public.v4_ops_growth_payout_config(1,NULL,NULL,false,'CI pause issuance');
RESET ROLE;
SET LOCAL ROLE service_role;
DO $test$ DECLARE id uuid:=current_setting('ci.payout_withdrawal')::uuid; ts bigint:=floor(extract(epoch FROM clock_timestamp())); BEGIN
 BEGIN PERFORM public.v4_growth_payout_intent(id,repeat('z',64));RAISE EXCEPTION 'invalid verifier accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF public.v4_growth_payout_intent(id,repeat('x',64))->>'memo'<>'v4-growth-payout:'||id::text THEN RAISE EXCEPTION 'payout memo mismatch';END IF;
 BEGIN PERFORM public.v4_growth_payout_finalize(id,repeat('x',64),'0:'||repeat('9',64),'0:'||repeat('2',64),1,repeat('a',64),repeat('b',64),repeat('c',64),1,2,ts);RAISE EXCEPTION 'wrong amount accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'GROWTH_PAYOUT_PROOF_MISMATCH' THEN RAISE;END IF;END;
 IF NOT public.v4_growth_payout_finalize(id,repeat('x',64),'0:'||repeat('9',64),'0:'||repeat('2',64),10000000000,repeat('a',64),repeat('b',64),repeat('c',64),1,2,ts) THEN RAISE EXCEPTION 'finalization failed';END IF;
 IF NOT public.v4_growth_payout_finalize(id,repeat('x',64),'0:'||repeat('9',64),'0:'||repeat('2',64),10000000000,repeat('a',64),repeat('b',64),repeat('c',64),1,2,ts) THEN RAISE EXCEPTION 'finalization replay failed';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT state FROM v4_ops_private.growth_withdrawals WHERE id=current_setting('ci.payout_withdrawal')::uuid)<>'paid' OR v4_ops_private.growth_ton_available('0:'||repeat('2',64),'90102')<>10000000000 THEN RAISE EXCEPTION 'paid liability incorrectly unlocked';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_payouts)<>1 OR NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_notice_events WHERE event_key='withdrawal:'||current_setting('ci.payout_withdrawal')||':4' AND body_en LIKE 'Withdrawal payment verified%') THEN RAISE EXCEPTION 'payout receipt or notice missing';END IF;
END $test$;
-- Report uses full persisted ledger, not the review queue's newest 200.
DO $test$ DECLARE r jsonb; BEGIN
 r:=v4_ops_private.growth_report();
 IF (r->>'claim_count')::bigint<>(SELECT count(*) FROM v4_ops_private.growth_reward_claims)
 OR (r->>'credited_count')::bigint<>(SELECT count(*) FROM v4_ops_private.growth_credits)
 OR (r->>'verified_payouts')::bigint<>1
 OR (r->>'attributions')::bigint<>(SELECT count(*) FROM v4_ops_private.growth_attributions)
 THEN RAISE EXCEPTION 'report count mismatch';END IF;
 IF (SELECT (x->>'credited')::numeric FROM jsonb_array_elements(r->'credit')x WHERE x->>'kind'='ads_credit') IS DISTINCT FROM (SELECT coalesce(sum(amount_nano),0) FROM v4_ops_private.growth_credits WHERE kind='ads_credit') THEN RAISE EXCEPTION 'report credit mismatch';END IF;
 IF (SELECT (x->>'amount_nano')::numeric FROM jsonb_array_elements(r->'withdrawals')x WHERE x->>'state'='paid')<>10000000000 THEN RAISE EXCEPTION 'report paid mismatch';END IF;
 IF has_function_privilege('anon','public.v4_ops_growth_report()','EXECUTE') OR has_function_privilege('service_role','public.v4_ops_growth_report()','EXECUTE') OR has_function_privilege('authenticated','v4_ops_private.growth_report()','EXECUTE') THEN RAISE EXCEPTION 'unsafe report grants';END IF;
END $test$;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN IF (public.v4_ops_growth_report()->>'verified_payouts')::integer<>1 THEN RAISE EXCEPTION 'root report unavailable';END IF;END $test$;
RESET ROLE;
ROLLBACK;
