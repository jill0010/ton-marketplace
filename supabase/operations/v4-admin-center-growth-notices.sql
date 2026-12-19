BEGIN;
-- Root-only customer pilot. Committed ledger events are observed by a separate
-- worker; no delivery failure can roll back a reward or withdrawal.
CREATE TABLE v4_ops_private.growth_notice_policy(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 revision bigint NOT NULL DEFAULT 0,
 enabled_at timestamptz,
 CHECK(NOT enabled OR enabled_at IS NOT NULL)
);
INSERT INTO v4_ops_private.growth_notice_policy DEFAULT VALUES;
ALTER TABLE v4_ops_private.growth_notice_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.growth_notice_policy FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE v4_ops_private.customer_bot_outbox DROP CONSTRAINT customer_bot_outbox_kind_check;
ALTER TABLE v4_ops_private.customer_bot_outbox ADD CONSTRAINT customer_bot_outbox_kind_check CHECK(kind IN ('menu_preview','official_announcement','growth_status')),
 ADD COLUMN growth_event_key text UNIQUE,
 ADD COLUMN growth_notice_revision bigint,
 ADD CONSTRAINT growth_notice_binding CHECK((kind='growth_status')=(growth_event_key IS NOT NULL AND growth_notice_revision IS NOT NULL));
CREATE VIEW v4_ops_private.growth_notice_events AS
 SELECT 'credit:'||claim_id::text AS event_key,wallet,telegram_id,credited_at AS event_at,
 'Reward credited. Open My Rewards to review.'::text AS body_en,'奖励已入账，请打开我的奖励查看。'::text AS body_zh
 FROM v4_ops_private.growth_credits
 UNION ALL
 SELECT 'withdrawal:'||id::text||':'||revision::text,wallet,telegram_id,coalesce(reviewed_at,created_at),
 CASE state WHEN 'requested' THEN 'Withdrawal request recorded; awaiting review.' WHEN 'approved' THEN 'Withdrawal approved for review; not paid.' ELSE 'Withdrawal rejected; locked reward released.' END,
 CASE state WHEN 'requested' THEN '提现申请已记录，等待审核。' WHEN 'approved' THEN '提现审核已通过，尚未付款。' ELSE '提现已拒绝，锁定奖励已释放。' END
 FROM v4_ops_private.growth_withdrawals;
REVOKE ALL ON v4_ops_private.growth_notice_events FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION v4_ops_private.growth_notice_current(q v4_ops_private.customer_bot_outbox) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM v4_ops_private.growth_notice_policy p JOIN v4_ops_private.growth_notice_events e ON e.event_key=q.growth_event_key
 WHERE p.singleton AND p.enabled AND p.revision=q.growth_notice_revision AND e.wallet=q.wallet AND e.telegram_id=q.chat_id
 AND e.event_at>=p.enabled_at AND e.event_at>clock_timestamp()-interval '24 hours' AND e.body_en=q.body_en AND e.body_zh=q.body_zh)
$fn$;
CREATE OR REPLACE FUNCTION v4_ops_private.customer_bot_eligible(q v4_ops_private.customer_bot_outbox) RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM v4_ops_private.members m JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision JOIN v4_ops_private.bot_expected_ids e ON e.wallet=m.wallet AND e.telegram_id=b.telegram_id AND e.member_revision=m.revision CROSS JOIN v4_ops_private.customer_bot_policy p
 WHERE EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=e.wallet AND pin.telegram_id=e.telegram_id AND pin.member_revision=e.member_revision) AND m.wallet=q.wallet AND m.actor=q.actor AND m.is_root AND m.active AND m.revision=q.member_revision AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND b.binding_id=q.binding_id AND p.singleton AND p.revision=q.policy_revision AND ((q.kind='menu_preview' AND q.chat_id=b.telegram_id) OR (q.kind='official_announcement' AND p.official_enabled AND q.chat_id=p.channel_id) OR (q.kind='growth_status' AND q.chat_id=b.telegram_id AND v4_ops_private.growth_notice_current(q))))
$fn$;

CREATE FUNCTION public.v4_ops_growth_notice_status() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN (SELECT to_jsonb(p)-'singleton' FROM v4_ops_private.growth_notice_policy p WHERE singleton);
END $fn$;
CREATE FUNCTION public.v4_ops_growth_notice_config(p_revision bigint,p_enabled boolean,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_enabled IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_NOTICE_POLICY';END IF;
 UPDATE v4_ops_private.growth_notice_policy SET enabled=p_enabled,enabled_at=CASE WHEN p_enabled THEN clock_timestamp() END,revision=revision+1 WHERE singleton AND revision=p_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'POLICY_CHANGED';END IF;
 PERFORM v4_ops_private.log(m.wallet,'growth_notice_policy','growth',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));
 RETURN true;
END $fn$;
CREATE FUNCTION public.v4_growth_notice_tick() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_notice_policy;n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT p FROM v4_ops_private.growth_notice_policy WHERE singleton FOR SHARE;
 IF NOT p.enabled THEN RETURN jsonb_build_object('enabled',false,'queued',0);END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox q WHERE q.state='pending' AND q.created_at>clock_timestamp()-interval '10 minutes') THEN RETURN jsonb_build_object('enabled',true,'queued',0);END IF;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh,growth_event_key,growth_notice_revision)
 SELECT gen_random_uuid(),'growth_status',m.actor,m.wallet,m.revision,b.binding_id,c.revision,b.telegram_id,e.body_en,e.body_zh,e.event_key,p.revision
 FROM v4_ops_private.growth_notice_events e
 JOIN v4_ops_private.members m ON m.wallet=e.wallet AND m.is_root AND m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
 JOIN v4_ops_private.bot_bindings b ON b.wallet=m.wallet AND b.actor=m.actor AND b.member_revision=m.revision AND b.telegram_id=e.telegram_id
 JOIN v4_ops_private.bot_expected_ids x ON x.wallet=m.wallet AND x.member_revision=m.revision AND x.telegram_id=b.telegram_id AND EXISTS(SELECT 1 FROM v4_ops_private.bot_root_identity_pin pin WHERE pin.wallet=x.wallet AND pin.telegram_id=x.telegram_id AND pin.member_revision=x.member_revision)
 CROSS JOIN v4_ops_private.customer_bot_policy c
 WHERE c.singleton AND e.event_at>=p.enabled_at AND e.event_at>clock_timestamp()-interval '24 hours'
 AND NOT EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox q WHERE q.growth_event_key=e.event_key)
 ORDER BY e.event_at,e.event_key LIMIT 1
 ON CONFLICT(growth_event_key) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('enabled',true,'queued',n);
END $fn$;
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
FROM v4_ops_private.growth_withdrawals WHERE state IN ('requested','approved')
UNION ALL
SELECT 'finance','auto:growth-reward:'||id::text,'Growth reward qualification review',
 CASE WHEN review_after<=clock_timestamp() THEN 0 ELSE 1 END,review_after,concat_ws('/',state,revision)
FROM v4_ops_private.growth_reward_claims WHERE state='pending';
REVOKE ALL ON v4_ops_private.attention_sources FROM PUBLIC,anon,authenticated,service_role;

REVOKE ALL ON FUNCTION v4_ops_private.growth_notice_current(v4_ops_private.customer_bot_outbox),public.v4_ops_growth_notice_status(),public.v4_ops_growth_notice_config(bigint,boolean,text),public.v4_growth_notice_tick() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_growth_notice_status(),public.v4_ops_growth_notice_config(bigint,boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_growth_notice_tick() TO service_role;
COMMIT;
