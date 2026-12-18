BEGIN;
-- General customer reward notifications: explicit private-chat opt-in, no balance writes.
-- Preserve the existing root pilot and existing channel/menu queue semantics.
ALTER TABLE v4_ops_private.growth_notice_policy ADD COLUMN customer_enabled boolean NOT NULL DEFAULT false, ADD COLUMN customer_enabled_at timestamptz;
ALTER TABLE v4_ops_private.growth_notice_policy ADD CONSTRAINT growth_customer_enabled_time CHECK(NOT customer_enabled OR customer_enabled_at IS NOT NULL);
CREATE TABLE v4_ops_private.growth_bot_consent(
 telegram_id text PRIMARY KEY CHECK(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 enabled boolean NOT NULL,revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),enabled_at timestamptz,changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(enabled=(enabled_at IS NOT NULL))
);
ALTER TABLE v4_ops_private.growth_bot_consent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_bot_consent FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE v4_ops_private.customer_bot_outbox ALTER COLUMN actor DROP NOT NULL, ALTER COLUMN member_revision DROP NOT NULL, ALTER COLUMN binding_id DROP NOT NULL, ADD COLUMN growth_customer_revision bigint;
ALTER TABLE v4_ops_private.customer_bot_outbox ADD CONSTRAINT growth_customer_scope CHECK(
 (growth_customer_revision IS NULL AND actor IS NOT NULL AND member_revision IS NOT NULL AND binding_id IS NOT NULL)
 OR (growth_customer_revision IS NOT NULL AND growth_customer_revision>0 AND kind='growth_status' AND actor IS NULL AND member_revision IS NULL AND binding_id IS NULL AND chat_id ~ '^[1-9][0-9]{0,19}$')
);
-- Called solely by the existing trusted poller after a fresh private message
-- with matching chat and sender IDs. Login alone never records consent.
CREATE FUNCTION public.v4_growth_bot_consent(p_id text,p_enabled boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,19}$' OR p_enabled IS NULL THEN RAISE EXCEPTION 'INVALID_BOT_CONSENT';END IF;
 PERFORM pg_advisory_xact_lock(481027);
 INSERT INTO v4_ops_private.growth_bot_consent(telegram_id,enabled,enabled_at)
 VALUES(p_id,p_enabled,CASE WHEN p_enabled THEN clock_timestamp() END)
 ON CONFLICT(telegram_id) DO UPDATE SET enabled=excluded.enabled,enabled_at=excluded.enabled_at,revision=v4_ops_private.growth_bot_consent.revision+1,changed_at=clock_timestamp()
 WHERE v4_ops_private.growth_bot_consent.enabled IS DISTINCT FROM excluded.enabled;
 RETURN p_enabled;
END $fn$;
CREATE FUNCTION public.v4_ops_growth_customer_notice_config(p_revision bigint,p_enabled boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_enabled IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_NOTICE_POLICY';END IF;
 PERFORM pg_advisory_xact_lock(481027);
 UPDATE v4_ops_private.growth_notice_policy SET customer_enabled=p_enabled,customer_enabled_at=CASE WHEN p_enabled THEN clock_timestamp() END,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'growth_customer_notice_policy','growth',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
CREATE OR REPLACE VIEW v4_ops_private.growth_notice_events AS
 SELECT 'credit:'||claim_id::text AS event_key,wallet,telegram_id,credited_at AS event_at,
 CASE kind WHEN 'ads_credit' THEN 'Ads reward credited to your Ads account. Open My Rewards.' ELSE 'TON reward credited. Open My Rewards.' END::text AS body_en,CASE kind WHEN 'ads_credit' THEN '广告金已自动入账原广告账户，请查看我的奖励。' ELSE 'TON 奖励已入账，请查看我的奖励。' END::text AS body_zh
 FROM v4_ops_private.growth_credits c WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reversals r WHERE r.claim_id=c.claim_id)
 UNION ALL
 SELECT 'reversal:'||c.claim_id::text,c.wallet,c.telegram_id,r.created_at,'A reward adjustment was recorded. Open My Rewards to review.','奖励调整已记录，请打开我的奖励查看。'
 FROM v4_ops_private.growth_credits c JOIN v4_ops_private.growth_reversals r ON r.claim_id=c.claim_id
 UNION ALL
 SELECT 'withdrawal:'||id::text||':'||revision::text,wallet,telegram_id,coalesce(paid_at,reviewed_at,created_at),
 CASE state WHEN 'requested' THEN 'Withdrawal request recorded; awaiting review.' WHEN 'approved' THEN 'Withdrawal approved for review; not paid.' WHEN 'paid' THEN 'Withdrawal payment verified on TON. Open My Rewards.' ELSE 'Withdrawal rejected; locked reward released.' END,
 CASE state WHEN 'requested' THEN '提现申请已记录，等待审核。' WHEN 'approved' THEN '提现审核已通过，尚未付款。' WHEN 'paid' THEN 'TON 提现到账已核验，请查看我的奖励。' ELSE '提现已拒绝，锁定奖励已释放。' END
 FROM v4_ops_private.growth_withdrawals;
-- Generic state-only private notice. Exact stored beneficiary ID and wallet
-- come from the ledger event, never from arbitrary chat input or an administrator.
CREATE OR REPLACE FUNCTION v4_ops_private.customer_bot_eligible(q v4_ops_private.customer_bot_outbox) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT CASE WHEN q.growth_customer_revision IS NULL THEN
 EXISTS(SELECT 1 FROM v4_ops_private.members m JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision JOIN v4_ops_private.bot_expected_ids e ON e.wallet=m.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=m.revision CROSS JOIN v4_ops_private.customer_bot_policy p
 WHERE EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision) AND m.wallet=q.wallet AND m.actor=q.actor AND m.is_root AND m.active AND m.revision=q.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND b.binding_id=q.binding_id AND p.singleton AND p.revision=q.policy_revision AND ((q.kind='menu_preview' AND q.chat_id=b.telegram_id) OR (q.kind='official_announcement' AND p.official_enabled AND q.chat_id=p.channel_id) OR (q.kind='growth_status' AND q.chat_id=b.telegram_id AND v4_ops_private.growth_notice_current(q))))
 ELSE EXISTS(
  SELECT 1 FROM v4_ops_private.growth_notice_policy p JOIN v4_ops_private.growth_notice_events e ON e.event_key=q.growth_event_key
  JOIN v4_ops_private.growth_bot_consent b ON b.telegram_id=e.telegram_id CROSS JOIN v4_ops_private.customer_bot_policy c
  WHERE p.singleton AND p.customer_enabled AND p.revision=q.growth_notice_revision AND c.singleton AND c.revision=q.policy_revision
   AND q.kind='growth_status' AND b.enabled AND b.revision=q.growth_customer_revision
   AND e.wallet=q.wallet AND e.telegram_id=q.chat_id AND e.event_at>=greatest(p.customer_enabled_at,b.enabled_at)
   AND e.event_at>clock_timestamp()-interval '24 hours' AND e.body_en=q.body_en AND e.body_zh=q.body_zh
 ) END
$fn$;
CREATE OR REPLACE FUNCTION public.v4_growth_notice_tick() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_notice_policy;n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT p FROM v4_ops_private.growth_notice_policy WHERE singleton FOR SHARE;
 IF NOT (p.enabled OR p.customer_enabled) THEN RETURN jsonb_build_object('enabled',false,'queued',0);END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox q WHERE q.state='pending' AND q.created_at>clock_timestamp()-interval '10 minutes') THEN RETURN jsonb_build_object('enabled',true,'queued',0);END IF;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh,growth_event_key,growth_notice_revision,growth_customer_revision)
 SELECT gen_random_uuid(),'growth_status',x.actor,x.wallet,x.member_revision,x.binding_id,x.policy_revision,x.chat_id,x.body_en,x.body_zh,x.event_key,p.revision,x.customer_revision
 FROM (
 SELECT m.actor,m.wallet,m.revision AS member_revision,b.binding_id,c.revision AS policy_revision,b.telegram_id AS chat_id,e.body_en,e.body_zh,e.event_key,e.event_at,NULL::bigint AS customer_revision,0 AS priority
 FROM v4_ops_private.growth_notice_events e
 JOIN v4_ops_private.members m ON m.wallet=e.wallet AND m.is_root AND m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision AND b.telegram_id=e.telegram_id
 JOIN v4_ops_private.bot_expected_ids z ON z.wallet=m.wallet AND z.member_revision=m.revision AND z.telegram_id=b.telegram_id AND EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=z.wallet AND pin.telegram_id=z.telegram_id AND pin.member_revision=z.member_revision)
 CROSS JOIN v4_ops_private.customer_bot_policy c
 WHERE p.enabled AND c.singleton AND e.event_at>=p.enabled_at AND e.event_at>clock_timestamp()-interval '24 hours'
 UNION ALL
 SELECT NULL::uuid,e.wallet,NULL::bigint,NULL::uuid,c.revision,e.telegram_id,e.body_en,e.body_zh,e.event_key,e.event_at,b.revision,1
 FROM v4_ops_private.growth_notice_events e JOIN v4_ops_private.growth_bot_consent b ON b.telegram_id=e.telegram_id
 CROSS JOIN v4_ops_private.customer_bot_policy c
 WHERE p.customer_enabled AND c.singleton AND b.enabled AND e.event_at>=greatest(p.customer_enabled_at,b.enabled_at) AND e.event_at>clock_timestamp()-interval '24 hours'
 )x
 WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox q WHERE q.growth_event_key=x.event_key)
 ORDER BY x.event_at,x.priority,x.event_key LIMIT 1
 ON CONFLICT(growth_event_key) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('enabled',true,'queued',n);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_growth_bot_consent(text,boolean),public.v4_ops_growth_customer_notice_config(bigint,boolean,text),public.v4_growth_notice_tick(),v4_ops_private.customer_bot_eligible(v4_ops_private.customer_bot_outbox) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_growth_bot_consent(text,boolean),public.v4_growth_notice_tick() TO service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_customer_notice_config(bigint,boolean,text) TO authenticated;
COMMIT;
