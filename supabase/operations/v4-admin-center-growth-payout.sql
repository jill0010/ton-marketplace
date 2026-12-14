BEGIN;
-- Manual signing only; the independent verifier never signs or broadcasts.
-- One immutable payment intent per approved withdrawal. Ambiguous/missing chain
-- evidence leaves the withdrawal locked. No cancellation or replacement after issue.
CREATE TABLE v4_ops_private.growth_payout_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 source_wallet text CHECK(source_wallet ~ '^0:[0-9a-f]{64}$'),
 verifier_hash text CHECK(verifier_hash ~ '^[0-9a-f]{64}$'),
 revision bigint NOT NULL DEFAULT 0,
 CHECK(NOT enabled OR (source_wallet IS NOT NULL AND verifier_hash IS NOT NULL))
);
INSERT INTO v4_ops_private.growth_payout_policy DEFAULT VALUES;
ALTER TABLE v4_ops_private.growth_withdrawals DROP CONSTRAINT growth_withdrawals_state_check;
ALTER TABLE v4_ops_private.growth_withdrawals ADD CONSTRAINT growth_withdrawals_state_check CHECK(state IN ('requested','approved','rejected','paid')),
 ADD COLUMN paid_at timestamptz,
 ADD CONSTRAINT growth_withdrawal_paid_time CHECK((state='paid')=(paid_at IS NOT NULL));
ALTER TABLE v4_ops_private.growth_withdrawal_audit DROP CONSTRAINT growth_withdrawal_audit_action_check;
ALTER TABLE v4_ops_private.growth_withdrawal_audit ADD CONSTRAINT growth_withdrawal_audit_action_check CHECK(action IN ('requested','approved','rejected','payout_prepared'));
CREATE TABLE v4_ops_private.growth_payouts(
 withdrawal_id uuid PRIMARY KEY REFERENCES v4_ops_private.growth_withdrawals(id),
 source_wallet text NOT NULL CHECK(source_wallet ~ '^0:[0-9a-f]{64}$'),
 recipient_wallet text NOT NULL CHECK(recipient_wallet ~ '^0:[0-9a-f]{64}$' AND recipient_wallet<>source_wallet),
 amount_nano bigint NOT NULL CHECK(amount_nano>0),
 prepared_by uuid NOT NULL,
 prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 source_tx_hash text UNIQUE CHECK(source_tx_hash ~ '^[0-9a-f]{64}$'),
 recipient_tx_hash text UNIQUE CHECK(recipient_tx_hash ~ '^[0-9a-f]{64}$'),
 message_hash text UNIQUE CHECK(message_hash ~ '^[0-9a-f]{64}$'),
 source_mc bigint CHECK(source_mc>0),
 recipient_mc bigint CHECK(recipient_mc>0),
 received_at timestamptz,
 verified_at timestamptz,
 CHECK((verified_at IS NULL AND source_tx_hash IS NULL AND recipient_tx_hash IS NULL AND message_hash IS NULL AND source_mc IS NULL AND recipient_mc IS NULL AND received_at IS NULL)
 OR (verified_at IS NOT NULL AND source_tx_hash IS NOT NULL AND recipient_tx_hash IS NOT NULL AND source_tx_hash<>recipient_tx_hash AND message_hash IS NOT NULL AND source_mc IS NOT NULL AND recipient_mc IS NOT NULL AND received_at IS NOT NULL))
);
ALTER TABLE v4_ops_private.growth_payout_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.growth_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_payout_policy,v4_ops_private.growth_payouts FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION v4_ops_private.growth_ton_available(p_wallet text,p_tg text) RETURNS numeric
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT coalesce((SELECT sum(c.amount_nano) FROM v4_ops_private.growth_credits c WHERE c.wallet=p_wallet AND c.telegram_id=p_tg AND c.kind='ton'),0)
 -coalesce((SELECT sum(r.amount_nano) FROM v4_ops_private.growth_reversals r JOIN v4_ops_private.growth_credits c ON c.claim_id=r.claim_id WHERE c.wallet=p_wallet AND c.telegram_id=p_tg AND c.kind='ton'),0)
 -coalesce((SELECT sum(w.amount_nano) FROM v4_ops_private.growth_withdrawals w WHERE w.wallet=p_wallet AND w.telegram_id=p_tg AND w.state IN ('requested','approved','paid')),0)
$fn$;

CREATE FUNCTION public.v4_ops_growth_payout_config(p_revision bigint,p_source text,p_verifier_hash text,p_enabled boolean,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;p v4_ops_private.growth_payout_policy;v_wallet text;v_hash text;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR auth.uid() IS NULL THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_enabled IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.growth_payout_policy WHERE singleton FOR UPDATE;
 IF p.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'GROWTH_POLICY_CHANGED';END IF;
 v_wallet:=coalesce(p_source,p.source_wallet);v_hash:=coalesce(p_verifier_hash,p.verifier_hash);
 IF (v_wallet IS NOT NULL AND (v_wallet !~ '^0:[0-9a-f]{64}$' OR EXISTS(SELECT 1 FROM v4_ops_private.members WHERE wallet=v_wallet)))
 OR (v_hash IS NOT NULL AND v_hash !~ '^[0-9a-f]{64}$') OR (p_enabled AND (v_wallet IS NULL OR v_hash IS NULL)) THEN RAISE EXCEPTION 'GROWTH_PAYOUT_CONFIG_INVALID';END IF;
 IF v_wallet IS DISTINCT FROM p.source_wallet AND EXISTS(SELECT 1 FROM v4_ops_private.growth_payouts) THEN RAISE EXCEPTION 'GROWTH_PAYOUT_SOURCE_PINNED';END IF;
 -- Operator must independently confirm this address is a dedicated campaign
 -- treasury. Do not select a source from deposits or marketplace contracts.
 UPDATE v4_ops_private.growth_payout_policy SET source_wallet=v_wallet,verifier_hash=v_hash,enabled=p_enabled,revision=revision+1 WHERE singleton;
 PERFORM v4_ops_private.log(m.wallet,'growth_payout_policy','growth',jsonb_build_object('source_wallet',v_wallet,'enabled',p_enabled,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_payout_prepare(p_id uuid,p_revision bigint,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;p v4_ops_private.growth_payout_policy;c v4_ops_private.growth_credit_policy;w v4_ops_private.growth_withdrawals;owner_wallet text;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root OR auth.uid() IS NULL THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
 SELECT * INTO STRICT p FROM v4_ops_private.growth_payout_policy WHERE singleton FOR SHARE;
 SELECT wallet INTO STRICT owner_wallet FROM v4_ops_private.growth_withdrawals WHERE id=p_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-withdraw:'||owner_wallet,0));
 SELECT * INTO STRICT w FROM v4_ops_private.growth_withdrawals WHERE id=p_id FOR UPDATE;
 IF NOT p.enabled OR NOT c.withdrawal_enabled OR w.state<>'approved' OR w.revision IS DISTINCT FROM p_revision OR p.source_wallet=w.wallet
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_ton_freezes WHERE wallet=w.wallet AND frozen)
 OR v4_ops_private.growth_ton_available(w.wallet,w.telegram_id)<0 THEN RAISE EXCEPTION 'GROWTH_PAYOUT_NOT_READY';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_payouts WHERE withdrawal_id=w.id) THEN RAISE EXCEPTION 'GROWTH_PAYOUT_ALREADY_PREPARED';END IF;
 INSERT INTO v4_ops_private.growth_payouts(withdrawal_id,source_wallet,recipient_wallet,amount_nano,prepared_by)
 VALUES(w.id,p.source_wallet,w.wallet,w.amount_nano,auth.uid());
 UPDATE v4_ops_private.growth_withdrawals SET revision=revision+1 WHERE id=w.id;
 INSERT INTO v4_ops_private.growth_withdrawal_audit(withdrawal_id,action,actor,reason) VALUES(w.id,'payout_prepared',auth.uid(),btrim(p_reason));
 RETURN true;
END $fn$;

CREATE FUNCTION v4_ops_private.growth_payout_verifier(p_token text) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT coalesce(length(p_token) BETWEEN 48 AND 256 AND encode(sha256(convert_to(p_token,'UTF8')),'hex')=verifier_hash,false)
 FROM v4_ops_private.growth_payout_policy WHERE singleton
$fn$;

CREATE FUNCTION public.v4_growth_payout_intent(p_id uuid,p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE g v4_ops_private.growth_payouts;
BEGIN
 IF v4_ops_private.growth_payout_verifier(p_token) IS DISTINCT FROM true THEN RAISE EXCEPTION 'GROWTH_VERIFIER_DENIED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT g FROM v4_ops_private.growth_payouts WHERE withdrawal_id=p_id;
 RETURN jsonb_build_object('id',g.withdrawal_id,'source_wallet',g.source_wallet,'recipient_wallet',g.recipient_wallet,'amount_nano',g.amount_nano::text,
 'prepared_at',g.prepared_at,'verified',g.verified_at IS NOT NULL,'recipient_tx_hash',g.recipient_tx_hash,'network_global_id',-239,'memo','v4-growth-payout:'||g.withdrawal_id::text);
END $fn$;

-- The credential belongs solely to the independent proof worker. Browser
-- clients and root operators have no grant to finalize. Hashes are not proofs
-- by themselves: the worker must authenticate both original transaction cells.
CREATE FUNCTION public.v4_growth_payout_finalize(p_id uuid,p_token text,p_source text,p_recipient text,p_amount bigint,p_source_tx text,p_recipient_tx text,p_message text,p_source_mc bigint,p_recipient_mc bigint,p_received_at bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE g v4_ops_private.growth_payouts;w v4_ops_private.growth_withdrawals;
BEGIN
 PERFORM 1 FROM v4_ops_private.growth_payout_policy WHERE singleton FOR SHARE;
 IF v4_ops_private.growth_payout_verifier(p_token) IS DISTINCT FROM true THEN RAISE EXCEPTION 'GROWTH_VERIFIER_DENIED' USING ERRCODE='42501';END IF;
 SELECT * INTO STRICT g FROM v4_ops_private.growth_payouts WHERE withdrawal_id=p_id;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-withdraw:'||g.recipient_wallet,0));
 SELECT * INTO STRICT w FROM v4_ops_private.growth_withdrawals WHERE id=p_id FOR UPDATE;
 SELECT * INTO STRICT g FROM v4_ops_private.growth_payouts WHERE withdrawal_id=p_id FOR UPDATE;
 IF g.source_wallet IS DISTINCT FROM p_source OR g.recipient_wallet IS DISTINCT FROM p_recipient OR g.amount_nano IS DISTINCT FROM p_amount
 OR p_source_tx IS NULL OR p_source_tx !~ '^[0-9a-f]{64}$' OR p_recipient_tx IS NULL OR p_recipient_tx !~ '^[0-9a-f]{64}$' OR p_source_tx=p_recipient_tx
 OR p_message IS NULL OR p_message !~ '^[0-9a-f]{64}$' OR p_source_mc IS NULL OR p_recipient_mc IS NULL OR p_source_mc<=0 OR p_recipient_mc<p_source_mc
 OR p_received_at IS NULL OR p_received_at<floor(extract(epoch FROM g.prepared_at)) OR p_received_at>extract(epoch FROM clock_timestamp())
 THEN RAISE EXCEPTION 'GROWTH_PAYOUT_PROOF_MISMATCH';END IF;
 IF g.verified_at IS NOT NULL THEN
  IF g.source_tx_hash IS DISTINCT FROM p_source_tx OR g.recipient_tx_hash IS DISTINCT FROM p_recipient_tx OR g.message_hash IS DISTINCT FROM p_message
  OR g.source_mc IS DISTINCT FROM p_source_mc OR g.recipient_mc IS DISTINCT FROM p_recipient_mc OR g.received_at IS DISTINCT FROM to_timestamp(p_received_at) OR w.state<>'paid'
  THEN RAISE EXCEPTION 'GROWTH_PAYOUT_PROOF_CONFLICT';END IF;
  RETURN true;
 END IF;
 IF w.state<>'approved' OR w.wallet<>g.recipient_wallet OR w.amount_nano<>g.amount_nano THEN RAISE EXCEPTION 'GROWTH_PAYOUT_STATE_CHANGED';END IF;
 -- Finalize a proved transfer even if new payment issuance has been paused.
 UPDATE v4_ops_private.growth_payouts SET source_tx_hash=p_source_tx,recipient_tx_hash=p_recipient_tx,message_hash=p_message,source_mc=p_source_mc,recipient_mc=p_recipient_mc,received_at=to_timestamp(p_received_at),verified_at=clock_timestamp() WHERE withdrawal_id=p_id;
 UPDATE v4_ops_private.growth_withdrawals SET state='paid',paid_at=clock_timestamp(),revision=revision+1 WHERE id=p_id;
 RETURN true;
END $fn$;

CREATE FUNCTION public.v4_ops_growth_payout_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('policy',(SELECT jsonb_build_object('enabled',enabled,'source_wallet',source_wallet,'verifier_configured',verifier_hash IS NOT NULL,'revision',revision) FROM v4_ops_private.growth_payout_policy WHERE singleton),
 'payouts',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY prepared_at DESC),'[]'::jsonb) FROM (SELECT withdrawal_id,source_wallet,recipient_wallet,amount_nano::text,prepared_at,verified_at,recipient_tx_hash FROM v4_ops_private.growth_payouts ORDER BY prepared_at DESC LIMIT 200)x));
END $fn$;

CREATE OR REPLACE FUNCTION public.v4_ops_growth_credit_controls(p_revision bigint,p_min bigint,p_max bigint,p_daily integer,p_pause boolean,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_min IS NULL OR p_max IS NULL OR p_min<=0 OR p_max<p_min OR p_daily IS NULL OR p_daily NOT BETWEEN 1 AND 20 OR p_pause IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'GROWTH_INVALID_CONTROLS';END IF;
 UPDATE v4_ops_private.growth_credit_policy SET min_nano=p_min,max_nano=p_max,daily_limit=p_daily,
 discovery_enabled=discovery_enabled AND NOT p_pause,ads_enabled=ads_enabled AND NOT p_pause,ton_enabled=ton_enabled AND NOT p_pause,withdrawal_enabled=withdrawal_enabled AND NOT p_pause,revision=revision+1
 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'GROWTH_POLICY_CHANGED';END IF;
 IF p_pause THEN UPDATE v4_ops_private.growth_payout_policy SET enabled=false,revision=revision+1 WHERE singleton AND enabled;END IF;
 PERFORM v4_ops_private.log(m.wallet,'growth_credit_controls','growth',jsonb_build_object('min_nano',p_min::text,'max_nano',p_max::text,'daily_limit',p_daily,'pause',p_pause,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;

CREATE OR REPLACE VIEW v4_ops_private.growth_notice_events AS
 SELECT 'credit:'||claim_id::text AS event_key,wallet,telegram_id,credited_at AS event_at,
 'Reward credited. Open My Rewards to review.'::text AS body_en,'奖励已入账，请打开我的奖励查看。'::text AS body_zh
 FROM v4_ops_private.growth_credits c WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reversals r WHERE r.claim_id=c.claim_id)
 UNION ALL
 SELECT 'reversal:'||c.claim_id::text,c.wallet,c.telegram_id,r.created_at,'A reward adjustment was recorded. Open My Rewards to review.','奖励调整已记录，请打开我的奖励查看。'
 FROM v4_ops_private.growth_credits c JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id
 UNION ALL
 SELECT 'withdrawal:'||id::text||':'||revision::text,wallet,telegram_id,coalesce(paid_at,reviewed_at,created_at),
 CASE state WHEN 'requested' THEN 'Withdrawal request recorded; awaiting review.' WHEN 'approved' THEN 'Withdrawal approved for review; not paid.' WHEN 'paid' THEN 'Withdrawal payment verified on TON. Open My Rewards.' ELSE 'Withdrawal rejected; locked reward released.' END,
 CASE state WHEN 'requested' THEN '提现申请已记录，等待审核。' WHEN 'approved' THEN '提现审核已通过，尚未付款。' WHEN 'paid' THEN 'TON 提现到账已核验，请查看我的奖励。' ELSE '提现已拒绝，锁定奖励已释放。' END
 FROM v4_ops_private.growth_withdrawals;
REVOKE ALL ON FUNCTION v4_ops_private.growth_payout_verifier(text),public.v4_ops_growth_payout_config(bigint,text,text,boolean,text),public.v4_ops_growth_payout_prepare(uuid,bigint,text),public.v4_growth_payout_intent(uuid,text),public.v4_growth_payout_finalize(uuid,text,text,text,bigint,text,text,text,bigint,bigint,bigint),public.v4_ops_growth_payout_snapshot() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_payout_config(bigint,text,text,boolean,text),public.v4_ops_growth_payout_prepare(uuid,bigint,text),public.v4_ops_growth_payout_snapshot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_growth_payout_intent(uuid,text),public.v4_growth_payout_finalize(uuid,text,text,text,bigint,text,text,text,bigint,bigint,bigint) TO service_role;
COMMIT;
