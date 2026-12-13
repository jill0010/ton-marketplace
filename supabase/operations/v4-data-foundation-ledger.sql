BEGIN;
-- Requires both existing source schemas and the first two data-foundation
-- installations. This is a server-only read model, not a settlement writer.
-- Asset identity is namespaced: Telegram chat IDs are not NFT accounts.
-- The current channel row is NOT the historical username or seller.
CREATE OR REPLACE VIEW public.v4_channel_order_links
WITH (security_invoker=true) AS
SELECT o.id AS order_id,'telegram:chat:'||o.chat_id AS asset_key,
 o.chat_id,o.username AS username_at_order,
 o.state AS order_state,d.state AS delivery_state,d.network_global_id,
 o.price_nano::numeric AS principal_nano,o.reserve_nano::numeric AS reserve_nano,
 o.fee_bps,d.vault,d.payment_tx_hash,d.payment_evidence_hash,
 o.created_at,d.funded_at,d.observed_at,o.ended_at
FROM public.v4_offchain_orders o
LEFT JOIN public.v4_offchain_delivery d ON d.order_id=o.id AND d.chat_id=o.chat_id;
REVOKE ALL ON public.v4_channel_order_links FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_channel_order_links TO service_role;

-- Auction bid IDs are local to the auction. Include refunds and incomplete
-- bids in order history, but never infer actual payout amounts from fee_bps.
CREATE OR REPLACE VIEW public.v4_auction_order_links
WITH (security_invoker=true) AS
SELECT a.id AS auction_ref,b.bid_id,a.network_global_id,
 'ton:'||a.network_global_id::text||':'||a.nft_address AS asset_key,
 a.auction_address,a.auction_id,a.state AS auction_state,b.state AS bid_state,
 b.principal_nano::numeric AS principal_nano,b.reserve_nano::numeric AS reserve_nano,
 a.fee_bps,b.evidence_hash,b.receipt_hash,
 to_timestamp(b.accepted_at) AS accepted_at,to_timestamp(a.observed_at) AS observed_at,
 CASE WHEN a.state='settled' AND b.state='settled'
   AND b.receipt_hash IS NOT NULL AND b.payer_wallet<>a.seller_wallet
   AND b.principal_nano=a.highest_nano
   AND (SELECT count(*) FROM public.v4_nft_auction_bids x WHERE x.auction_ref=a.id AND x.state='settled')=1
   AND (SELECT count(*) FROM public.v4_auction_ownership_history x WHERE x.auction_ref=a.id AND x.kind='delivery')=1
   AND NOT EXISTS(SELECT 1 FROM public.v4_auction_ownership_history x WHERE x.auction_ref=a.id AND x.kind='return')
 THEN true ELSE false END AS settled_candidate
FROM public.v4_nft_auctions a
JOIN public.v4_nft_auction_bids b ON b.auction_ref=a.id;
REVOKE ALL ON public.v4_auction_order_links FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_auction_order_links TO service_role;

-- Stable, source-scoped order keys and a consistent monetary schema.
-- All amounts are exact numeric in SQL. Expose decimal TEXT at the API
-- boundary below to avoid JS integer rounding. NULL = unknown, never zero.
-- No historical USD valuation is inferred from today's quote or admission rate.
CREATE OR REPLACE VIEW public.v4_trade_order_ledger
WITH (security_invoker=true) AS
SELECT 'fixed:'||o.id::text AS order_key,'fixed'::text AS source,
 o.id::text AS source_order_id,'ton:-239:'||o.nft_item_raw AS asset_key,
 o.network_global_id,o.marketplace_raw AS contract_raw,l.catalog_product_id::text AS listing_ref,
 'GRAM'::text AS currency,o.price_nano AS principal_nano,o.reserve_nano,
 CASE WHEN s.order_id IS NOT NULL THEN o.price_nano END AS verified_sale_nano,
 s.seller_nano AS seller_paid_nano,s.fee_nano AS fee_paid_nano,
 CASE WHEN s.order_id IS NOT NULL THEN o.reserve_nano END AS reserve_refunded_nano,
 NULL::numeric AS principal_refunded_nano,NULL::numeric AS sale_rate_micros,
 o.payment_state AS payment_state,o.nft_delivery_state AS delivery_state,o.settlement_state AS settlement_state,
 CASE WHEN s.order_id IS NOT NULL THEN 'verified_mainnet_sale' ELSE 'unverified_or_incomplete' END AS accounting_state,
 o.payment_tx_hash AS payment_reference,o.nft_delivery_tx_hash AS delivery_reference,
 NULL::text AS settlement_reference,o.created_at AS recorded_at,s.evidence_observed_at AS evidence_observed_at
FROM public.marketplace_v3_mainnet_orders o
JOIN public.v4_fixed_order_listing_links l ON l.order_id=o.id
LEFT JOIN public.v4_verified_fixed_sales s ON s.order_id=o.id
UNION ALL
SELECT 'auction:'||a.auction_ref::text||':'||a.bid_id,'auction',a.auction_ref::text||':'||a.bid_id,
 a.asset_key,a.network_global_id,a.auction_address,a.auction_ref::text,'GRAM',a.principal_nano,a.reserve_nano,
 NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,
 'bid_'||a.bid_state,a.auction_state,a.bid_state,
 CASE WHEN a.network_global_id=-3 THEN 'testnet'
 WHEN a.bid_state IN ('refunded','refund_pending','refund_dispatched') THEN 'refund_or_refund_pending'
 WHEN a.settled_candidate THEN 'awaiting_mainnet_receipt_integration'
 ELSE 'unverified_or_incomplete' END,
 a.evidence_hash,NULL::text,a.receipt_hash,a.accepted_at,a.observed_at
FROM public.v4_auction_order_links a
UNION ALL
SELECT 'channel:'||c.order_id::text,'channel',c.order_id::text,c.asset_key,
 c.network_global_id,c.vault,c.chat_id,'GRAM',c.principal_nano,c.reserve_nano,
 NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,NULL::numeric,
 CASE WHEN c.payment_tx_hash IS NOT NULL THEN 'funded_record' ELSE 'not_confirmed' END,
 coalesce(c.delivery_state,'not_started'),c.order_state,
 CASE WHEN c.network_global_id=-3 THEN 'testnet'
 WHEN c.order_state IN ('cancelled','expired','invalidated','refunded','split_settled') THEN 'cancelled_or_non_sale'
 ELSE 'unverified_or_incomplete' END,
 c.payment_tx_hash,NULL::text,c.payment_evidence_hash,c.created_at,c.observed_at
FROM public.v4_channel_order_links c;
REVOKE ALL ON public.v4_trade_order_ledger FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_trade_order_ledger TO service_role;

-- Stable aggregate: auction bids, testnet, reservations, partial settlement,
-- external-market listings and refunds never count as real sales.
CREATE OR REPLACE VIEW public.v4_mainnet_sales_totals
WITH (security_invoker=true) AS
SELECT count(*)::text AS sale_count,
 coalesce(sum(verified_sale_nano),0)::text AS sale_nano,
 coalesce(sum(seller_paid_nano),0)::text AS seller_paid_nano,
 coalesce(sum(fee_paid_nano),0)::text AS fee_paid_nano,
 coalesce(sum(reserve_refunded_nano),0)::text AS reserve_refunded_nano
FROM public.v4_trade_order_ledger
WHERE network_global_id=-239 AND accounting_state='verified_mainnet_sale';
REVOKE ALL ON public.v4_mainnet_sales_totals FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_mainnet_sales_totals TO service_role;

-- Explicit text amount projection for future admin and marketplace readers.
CREATE OR REPLACE VIEW public.v4_trade_order_amounts
WITH (security_invoker=true) AS
SELECT order_key,source,source_order_id,asset_key,network_global_id,contract_raw,listing_ref,currency,
 principal_nano::text AS principal_nano,reserve_nano::text AS reserve_nano,
 verified_sale_nano::text AS verified_sale_nano,seller_paid_nano::text AS seller_paid_nano,
 fee_paid_nano::text AS fee_paid_nano,reserve_refunded_nano::text AS reserve_refunded_nano,
 principal_refunded_nano::text AS principal_refunded_nano,sale_rate_micros::text AS sale_rate_micros,
 payment_state,delivery_state,settlement_state,accounting_state,payment_reference,delivery_reference,
 settlement_reference,recorded_at,evidence_observed_at
FROM public.v4_trade_order_ledger;
REVOKE ALL ON public.v4_trade_order_amounts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_trade_order_amounts TO service_role;
COMMIT;
