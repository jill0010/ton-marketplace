BEGIN;
-- Admit three real business sources to the existing review-only reward pipeline.
-- Existing policy switches, balances, notices and payout code are unchanged.
ALTER TABLE v4_ops_private.growth_reward_claims DROP CONSTRAINT growth_reward_claims_source_kind_check;
ALTER TABLE v4_ops_private.growth_reward_claims ADD CONSTRAINT growth_reward_claims_source_kind_check CHECK(source_kind IN ('premium_paid','ads_first_deposit','first_listing','first_settled_sale','ads_valid_spend'));
CREATE UNIQUE INDEX growth_business_source_once ON v4_ops_private.growth_reward_claims(source_kind,source_id) WHERE source_kind IN ('first_listing','first_settled_sale','ads_valid_spend') AND state<>'rejected';
CREATE UNIQUE INDEX growth_first_customer_once ON v4_ops_private.growth_reward_claims(source_kind,customer_wallet) WHERE source_kind IN ('first_listing','first_settled_sale') AND state<>'rejected';
CREATE OR REPLACE FUNCTION v4_ops_private.growth_source(p_kind text,p_id uuid)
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
 ELSIF p_kind='first_listing' THEN
  -- Only verified V3 mainnet escrow publication. Earlier catalog records are
  -- deliberately conservative blockers, including archived or unverified rows.
  RETURN QUERY
  SELECT p.seller_wallet_raw,p.created_at,p.created_at
  FROM public.products p
  WHERE p.id=p_id AND p.status='listed' AND p.chain_status='escrowed' AND p.delivery_mode='escrow'
    AND p.listing_kind='fixed_price' AND p.currency IN ('TON','GRAM') AND p.price>0
    AND p.price*1000000000=trunc(p.price*1000000000)
    AND p.marketplace_contract_address='0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5'
    AND p.product_metadata->>'v3_mainnet_marketplace_address'='EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg'
    AND p.marketplace_product_id>0 AND p.marketplace_product_id=trunc(p.marketplace_product_id)
    AND p.marketplace_query_id>0 AND p.marketplace_query_id=trunc(p.marketplace_query_id)
    AND p.escrow_id>0 AND p.escrow_id=trunc(p.escrow_id)
    AND p.product_metadata->>'v3_mainnet_product_id'=p.marketplace_product_id::text
    AND p.nft_item_address ~ '^0:[0-9a-f]{64}$' AND p.seller_wallet_raw ~ '^0:[0-9a-f]{64}$'
    AND p.created_at<=clock_timestamp() AND p.chain_verified_at BETWEEN p.created_at-interval '5 minutes' AND p.created_at+interval '5 minutes'
    AND NOT EXISTS(SELECT 1 FROM public.products x WHERE (x.seller_wallet_raw=p.seller_wallet_raw OR x.nft_item_address=p.nft_item_address) AND (x.created_at,x.id)<(p.created_at,p.id));
 ELSIF p_kind='first_settled_sale' THEN
  -- Seller is the referred customer. Anchor attribution to the listing,
  -- not a potentially late order-projection insertion.
  RETURN QUERY
  SELECT o.seller_wallet_raw,p.created_at,l.evidence_observed_at
  FROM public.marketplace_v3_mainnet_orders o JOIN public.v4_trade_order_ledger l
    ON l.source='fixed' AND l.source_order_id=o.id::text
  JOIN public.products p ON p.id::text=l.listing_ref
  WHERE o.id=p_id AND o.network_global_id=-239 AND l.network_global_id=-239
    AND l.accounting_state='verified_mainnet_sale' AND l.currency='GRAM'
    AND l.verified_sale_nano=o.price_nano AND o.price_nano>0
    AND o.buyer_wallet_raw ~ '^0:[0-9a-f]{64}$' AND o.seller_wallet_raw ~ '^0:[0-9a-f]{64}$'
    AND o.buyer_wallet_raw<>o.seller_wallet_raw
    AND p.seller_wallet_raw=o.seller_wallet_raw AND p.nft_item_address=o.nft_item_raw
    AND l.evidence_observed_at>=p.created_at AND l.evidence_observed_at<=clock_timestamp()
    AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_attributions a WHERE a.invitee_wallet=o.seller_wallet_raw AND a.inviter_wallet=o.buyer_wallet_raw)
    AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_attributions a JOIN v4_ops_private.growth_attributions b ON b.inviter_wallet=a.inviter_wallet WHERE a.invitee_wallet=o.seller_wallet_raw AND b.invitee_wallet=o.buyer_wallet_raw)
    AND NOT EXISTS(SELECT 1 FROM public.marketplace_v3_mainnet_orders x JOIN public.v4_trade_order_ledger y ON y.source='fixed' AND y.source_order_id=x.id::text
      WHERE x.seller_wallet_raw=o.seller_wallet_raw AND y.network_global_id=-239 AND y.accounting_state='verified_mainnet_sale' AND y.verified_sale_nano>0
        AND (y.evidence_observed_at,x.id)<(l.evidence_observed_at,o.id));
 ELSIF p_kind='ads_valid_spend' THEN
  -- CPC only, with exact click receipt and charge/ledger agreement.
  -- Exclude gift/coupon-only consumption and known self/referrer clicks.
  RETURN QUERY
  SELECT h.wallet_raw,r.issued_at,h.created_at
  FROM public.ads_charges h JOIN public.ads_ledger l ON l.request_id=h.id
  JOIN public.ads_view_receipts r ON r.id=h.id AND r.campaign_id=h.campaign_id
  JOIN public.ads_campaigns c ON c.id=h.campaign_id AND c.wallet_raw=h.wallet_raw
  WHERE h.id=p_id AND h.kind='cpc' AND h.paid_nano>0 AND h.amount_nano=h.paid_nano+h.gift_nano+h.coupon_nano
    AND l.kind='cpc' AND l.wallet_raw=h.wallet_raw AND l.amount_nano=h.amount_nano
    AND r.visible_at IS NOT NULL AND r.clicked_at IS NOT NULL AND r.rejected_at IS NULL
    AND r.issued_at<=r.visible_at AND r.visible_at<=r.clicked_at AND r.clicked_at<=clock_timestamp()
    AND h.created_at>=r.issued_at AND h.created_at<=clock_timestamp()
    AND h.wallet_raw ~ '^0:[0-9a-f]{64}$' AND r.viewer_wallet IS DISTINCT FROM h.wallet_raw
    AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_attributions a WHERE a.invitee_wallet=h.wallet_raw AND a.inviter_wallet=r.viewer_wallet);
 END IF;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_growth_campaign_state(p_id uuid,p_revision bigint,p_state text,p_reason text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c v4_ops_private.growth_campaigns;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_id FOR UPDATE;
 IF c.revision<>p_revision OR c.state='ended' OR p_state IS NULL OR NOT ((p_state='active' AND c.state IN ('draft','paused')) OR (p_state='paused' AND c.state='active') OR p_state='ended') THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_CHANGED';END IF;
 IF p_state='active' AND (c.event_kind NOT IN ('premium_paid','ads_first_deposit','first_listing','first_settled_sale','ads_valid_spend') OR c.beneficiary NOT IN ('inviter','invitee') OR c.ends_at<=clock_timestamp()) THEN RAISE EXCEPTION 'GROWTH_EVENT_NOT_READY';END IF;
 UPDATE v4_ops_private.growth_campaigns SET state=p_state,revision=revision+1,activated_at=CASE WHEN p_state='active' THEN clock_timestamp() ELSE activated_at END WHERE id=p_id;
 PERFORM v4_ops_private.log(m.wallet,'growth_campaign_state',p_id::text,jsonb_build_object('state',p_state,'reason',btrim(p_reason),'review_only',true));
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION v4_ops_private.growth_reserve_internal(p_campaign uuid,p_source uuid,p_reason text,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE c v4_ops_private.growth_campaigns;s record;a v4_ops_private.growth_attributions;beneficiary text;claim uuid;
BEGIN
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
 IF c.event_kind IN ('first_listing','first_settled_sale','ads_valid_spend') THEN
  -- Serialize eligibility across different campaigns for the same referred wallet.
  PERFORM pg_advisory_xact_lock(hashtextextended('growth-business:'||c.event_kind||':'||s.customer_wallet,0));
  IF EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims r
   WHERE r.source_kind=c.event_kind AND r.state<>'rejected'
   AND (r.source_id=p_source OR (c.event_kind IN ('first_listing','first_settled_sale') AND r.customer_wallet=s.customer_wallet))) THEN
   RAISE EXCEPTION 'GROWTH_CUSTOMER_LIMIT';
  END IF;
  IF c.event_kind='ads_valid_spend' AND c.reward_nano>(SELECT h.paid_nano FROM public.ads_charges h WHERE h.id=p_source) THEN
   RAISE EXCEPTION 'GROWTH_SOURCE_NOT_ELIGIBLE';
  END IF;
 END IF;
 IF (SELECT coalesce(sum(amount_nano),0) FROM v4_ops_private.growth_reward_claims WHERE campaign_id=c.id AND state<>'rejected')+c.reward_nano>c.budget_nano THEN RAISE EXCEPTION 'GROWTH_BUDGET_EXHAUSTED';END IF;
 IF (SELECT count(*) FROM v4_ops_private.growth_reward_claims WHERE campaign_id=c.id AND state<>'rejected' AND beneficiary_wallet=beneficiary)>=c.per_customer_limit THEN RAISE EXCEPTION 'GROWTH_CUSTOMER_LIMIT';END IF;
 INSERT INTO v4_ops_private.growth_reward_claims(campaign_id,campaign_revision,source_kind,source_id,customer_wallet,beneficiary_wallet,reward_kind,amount_nano,event_at,review_after)
 VALUES(c.id,c.revision,c.event_kind,p_source,s.customer_wallet,beneficiary,c.reward_kind,c.reward_nano,s.event_at,s.event_at+make_interval(days=>c.review_days)) RETURNING id INTO claim;
 INSERT INTO v4_ops_private.growth_reward_audit(claim_id,action,actor,reason,origin) VALUES(claim,'reserved',p_actor,btrim(p_reason),CASE WHEN p_actor IS NULL THEN 'automatic' ELSE 'administrator' END);
 RETURN claim;
END $fn$;
CREATE FUNCTION v4_ops_private.growth_discover_legacy(p_campaign uuid,p_revision bigint,p_limit integer,p_reason text,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE c v4_ops_private.growth_campaigns;candidate record;reserved integer:=0;skipped integer:=0;v_id uuid;
BEGIN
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
   v_id:=v4_ops_private.growth_reserve_internal(c.id,candidate.id,p_reason,p_actor);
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
REVOKE ALL ON FUNCTION v4_ops_private.growth_discover_legacy(uuid,bigint,integer,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION v4_ops_private.growth_discover_internal(p_campaign uuid,p_revision bigint,p_limit integer,p_reason text,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE c v4_ops_private.growth_campaigns;candidate record;reserved integer:=0;skipped integer:=0;v_id uuid;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'GROWTH_INVALID_DISCOVERY';END IF;
 SELECT * INTO STRICT c FROM v4_ops_private.growth_campaigns WHERE id=p_campaign FOR UPDATE;
 IF c.revision<>p_revision OR c.state<>'active' OR c.activated_at IS NULL OR c.event_kind NOT IN ('premium_paid','ads_first_deposit','first_listing','first_settled_sale','ads_valid_spend') THEN RAISE EXCEPTION 'GROWTH_CAMPAIGN_CHANGED';END IF;
 IF c.event_kind IN ('premium_paid','ads_first_deposit') THEN RETURN v4_ops_private.growth_discover_legacy(p_campaign,p_revision,p_limit,p_reason,p_actor);END IF;
 FOR candidate IN
  SELECT q.id FROM (
   SELECT p.id FROM public.products p WHERE c.event_kind='first_listing' AND p.created_at>=greatest(c.starts_at,c.activated_at) AND p.created_at<c.ends_at AND p.status='listed'
   UNION ALL
   SELECT o.id FROM public.marketplace_v3_mainnet_orders o JOIN public.v4_trade_order_ledger l ON l.source='fixed' AND l.source_order_id=o.id::text
    WHERE c.event_kind='first_settled_sale' AND l.accounting_state='verified_mainnet_sale' AND l.evidence_observed_at>=greatest(c.starts_at,c.activated_at) AND l.evidence_observed_at<c.ends_at
   UNION ALL
   SELECT h.id FROM public.ads_charges h WHERE c.event_kind='ads_valid_spend' AND h.created_at>=greatest(c.starts_at,c.activated_at) AND h.created_at<c.ends_at AND h.kind='cpc' AND h.paid_nano>=c.reward_nano
  ) q
  CROSS JOIN LATERAL v4_ops_private.growth_source(c.event_kind,q.id) v
  JOIN v4_ops_private.growth_attributions a ON a.invitee_wallet=v.customer_wallet
  WHERE v.event_at>=v.initiated_at AND v.event_at<c.ends_at
    AND a.recorded_at<=v.initiated_at AND a.recorded_at+make_interval(days=>c.attribution_days)>=v.initiated_at
    AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.source_kind=c.event_kind AND r.source_id=q.id)
    AND NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_reward_claims r WHERE c.event_kind IN ('first_listing','first_settled_sale','ads_valid_spend') AND r.source_kind=c.event_kind AND r.state<>'rejected'
      AND (r.source_id=q.id OR (c.event_kind IN ('first_listing','first_settled_sale') AND r.customer_wallet=v.customer_wallet)))
    AND (SELECT count(*) FROM v4_ops_private.growth_reward_claims r WHERE r.campaign_id=c.id AND r.state<>'rejected' AND r.beneficiary_wallet=CASE WHEN c.beneficiary='inviter' THEN a.inviter_wallet ELSE a.invitee_wallet END)<c.per_customer_limit
  ORDER BY v.event_at,q.id LIMIT p_limit
 LOOP
  BEGIN
   v_id:=v4_ops_private.growth_reserve_internal(c.id,candidate.id,p_reason,p_actor);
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
CREATE OR REPLACE FUNCTION public.v4_growth_discovery_tick() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.growth_credit_policy;c v4_ops_private.growth_campaigns;r jsonb;n integer:=0;total integer:=0;skipped integer:=0;exhausted integer:=0;auto_posted integer:=0;auto_blocked integer:=0;a jsonb;
BEGIN
 SELECT * INTO STRICT p FROM v4_ops_private.growth_credit_policy WHERE singleton FOR SHARE;
 IF NOT p.discovery_enabled THEN RETURN jsonb_build_object('enabled',false,'campaigns',0,'reserved',0,'skipped',0,'budget_exhausted',0);END IF;
 IF NOT pg_try_advisory_xact_lock(481030) THEN RETURN jsonb_build_object('enabled',true,'busy',true,'campaigns',0,'reserved',0,'skipped',0,'budget_exhausted',0);END IF;
 FOR c IN SELECT * FROM v4_ops_private.growth_campaigns
  WHERE state='active' AND activated_at IS NOT NULL AND starts_at<=clock_timestamp() AND event_kind IN ('premium_paid','ads_first_deposit','first_listing','first_settled_sale','ads_valid_spend')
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
COMMIT;
