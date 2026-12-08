BEGIN;
-- Install after v4-negotiation.sql and the final reviewed V4 binding.
-- An approved incentive is an internal budget reservation, not a transfer,
-- and is never an entitlement automatically payable to the seller.
CREATE TABLE IF NOT EXISTS public.v4_negotiation_incentives (
 unlock_id uuid PRIMARY KEY REFERENCES public.v4_negotiation_unlocks(id) ON DELETE RESTRICT,
 id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 sale_order_id uuid UNIQUE REFERENCES public.marketplace_v3_mainnet_orders(id) ON DELETE RESTRICT,
 seller_raw text NOT NULL CHECK(seller_raw ~ '^0:[0-9a-f]{64}$'),
 treasury_raw text NOT NULL CHECK(treasury_raw ~ '^0:[0-9a-f]{64}$'),
 reward_nano bigint NOT NULL CHECK(reward_nano BETWEEN 0 AND 1000000000),
 decision text NOT NULL CHECK(decision IN ('approved','declined')),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 actor uuid NOT NULL,
 decided_at timestamptz NOT NULL DEFAULT now(),
 reported_tx_hash text UNIQUE CHECK(reported_tx_hash ~ '^[0-9a-f]{64}$'),
 reported_at timestamptz,
 report_actor uuid,
 CHECK((decision='approved' AND reward_nano>0 AND sale_order_id IS NOT NULL) OR (decision='declined' AND reward_nano=0)),
 CHECK((reported_tx_hash IS NULL AND reported_at IS NULL AND report_actor IS NULL) OR
       (decision='approved' AND reported_tx_hash IS NOT NULL AND reported_at IS NOT NULL AND report_actor IS NOT NULL))
);
ALTER TABLE public.v4_negotiation_incentives ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_negotiation_incentives FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.v4_negotiation_incentives TO service_role;
-- No Telegram contact returned. The bound purchase intent (rather than a
-- mutable product record) connects the buyer and immutable listing identity.
-- Requiring intent creation after the paid receipt is conservative: if the
-- buyer prepared checkout first, the record needs review rather than approval.
CREATE OR REPLACE VIEW public.v4_negotiation_incentive_candidates
 WITH (security_invoker=true) AS
 SELECT u.id AS unlock_id,u.product_id,p.name AS product_name,p.type::text AS category,
 u.buyer_raw,c.seller_raw,u.treasury_raw,u.marketplace_raw,u.chain_product_id::text AS chain_product_id,
 u.state AS service_state,u.paid_at,u.tx_hash AS service_tx_hash,u.amount_nano::text AS income_nano,
 o.id AS sale_order_id,o.price_nano::text AS sale_price_nano,o.payment_tx_hash AS sale_tx_hash,
 o.payment_state,o.nft_delivery_state,o.reserve_state,o.settlement_state,
 CASE WHEN u.state<>'paid' THEN 'payment_pending'
 WHEN u.marketplace_raw IS NULL OR u.chain_product_id IS NULL OR u.nft_item_raw IS NULL THEN 'missing_listing_snapshot'
 WHEN u.tx_hash IS NULL OR u.message_hash IS NULL OR u.buyer_tx_hash IS NULL OR u.masterchain_seqno IS NULL OR u.masterchain_seqno<=0 OR u.paid_at IS NULL THEN 'missing_receipt'
 WHEN u.buyer_raw=c.seller_raw OR c.seller_raw=u.treasury_raw THEN 'identity_conflict'
 WHEN o.id IS NULL THEN 'no_matching_sale'
 WHEN i.created_at<u.paid_at THEN 'purchase_prepared_before_consultation'
 WHEN o.payment_state<>'finalized' OR o.nft_delivery_state<>'finalized' OR o.reserve_state<>'refunded' OR o.settlement_state<>'finalized' THEN 'sale_pending'
 ELSE 'eligible' END AS eligibility,
 d.id AS reward_id,d.decision,d.reward_nano::text AS reward_nano,d.reason,d.decided_at,d.reported_tx_hash,d.reported_at
 FROM public.v4_negotiation_unlocks u
 JOIN public.v4_negotiation_contacts c ON c.id=u.contact_id AND c.product_id=u.product_id
 JOIN public.products p ON p.id=u.product_id
 LEFT JOIN public.marketplace_v3_mainnet_orders o ON o.network_global_id=-239 AND o.marketplace_raw=u.marketplace_raw
 AND o.chain_product_id=u.chain_product_id AND o.buyer_wallet_raw=u.buyer_raw AND o.seller_wallet_raw=c.seller_raw AND o.nft_item_raw=u.nft_item_raw
 LEFT JOIN public.marketplace_v3_mainnet_purchase_intents i ON i.bound_order_id=o.id AND i.catalog_product_id=u.product_id
 AND i.network_global_id=-239 AND i.marketplace_raw=u.marketplace_raw AND i.chain_product_id=u.chain_product_id
 AND i.buyer_wallet_raw=u.buyer_raw AND i.state='observed'
 LEFT JOIN public.v4_negotiation_incentives d ON d.unlock_id=u.id
 WHERE o.id IS NULL OR i.id IS NOT NULL;
REVOKE ALL ON public.v4_negotiation_incentive_candidates FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_negotiation_incentive_candidates TO service_role;
CREATE OR REPLACE FUNCTION public.v4_decide_negotiation_incentive(p_unlock uuid,p_marketplace text,p_treasury text,p_reward bigint,p_reason text,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE candidate public.v4_negotiation_incentive_candidates%ROWTYPE; result_id uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR p_actor IS NULL OR p_marketplace IS NULL OR p_treasury IS NULL
 OR p_reward IS NULL OR p_reward NOT BETWEEN 0 AND 1000000000 OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 5 AND 500
 THEN RAISE EXCEPTION 'invalid incentive decision'; END IF;
 PERFORM 1 FROM public.v4_negotiation_unlocks WHERE id=p_unlock FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unknown service order'; END IF;
 SELECT * INTO candidate FROM public.v4_negotiation_incentive_candidates WHERE unlock_id=p_unlock AND marketplace_raw=p_marketplace AND treasury_raw=p_treasury;
 IF NOT FOUND OR candidate.service_state<>'paid' OR candidate.decision IS NOT NULL OR (p_reward>0 AND candidate.eligibility<>'eligible')
 THEN RAISE EXCEPTION 'not eligible or already decided'; END IF;
 INSERT INTO public.v4_negotiation_incentives(unlock_id,sale_order_id,seller_raw,treasury_raw,reward_nano,decision,reason,actor)
 VALUES(p_unlock,CASE WHEN p_reward>0 THEN candidate.sale_order_id ELSE NULL END,candidate.seller_raw,p_treasury,p_reward,
 CASE WHEN p_reward>0 THEN 'approved' ELSE 'declined' END,trim(p_reason),p_actor) RETURNING id INTO result_id;
 RETURN result_id;
END; $$;
CREATE OR REPLACE FUNCTION public.v4_report_negotiation_incentive(p_id uuid,p_marketplace text,p_treasury text,p_tx text,p_actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR p_actor IS NULL OR p_tx IS NULL OR p_tx !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 UPDATE public.v4_negotiation_incentives d SET reported_tx_hash=p_tx,reported_at=now(),report_actor=p_actor
 FROM public.v4_negotiation_unlocks u
 WHERE d.id=p_id AND d.unlock_id=u.id AND d.decision='approved' AND d.reported_tx_hash IS NULL
 AND d.treasury_raw=p_treasury AND u.marketplace_raw=p_marketplace AND u.state='paid'
 AND NOT EXISTS(SELECT 1 FROM public.v4_negotiation_unlocks x WHERE x.tx_hash=p_tx OR x.buyer_tx_hash=p_tx)
 AND NOT EXISTS(SELECT 1 FROM public.marketplace_v3_mainnet_receipts r WHERE r.tx_hash=p_tx);
 RETURN FOUND;
END; $$;
REVOKE ALL ON FUNCTION public.v4_decide_negotiation_incentive(uuid,text,text,bigint,text,uuid),public.v4_report_negotiation_incentive(uuid,text,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_decide_negotiation_incentive(uuid,text,text,bigint,text,uuid),public.v4_report_negotiation_incentive(uuid,text,text,text,uuid) TO service_role;
COMMIT;
