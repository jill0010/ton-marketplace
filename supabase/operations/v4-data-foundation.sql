BEGIN;
-- Staged database foundation. Requires existing products and signed-rate cache.
-- Keep historical listing decisions independent of subsequent rate changes.
CREATE SCHEMA IF NOT EXISTS v4_data_internal;
REVOKE ALL ON SCHEMA v4_data_internal FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE IF NOT EXISTS public.v4_manual_listing_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0),
 nft_address text,
 price_nano numeric(36,0) NOT NULL CHECK(price_nano BETWEEN 1 AND 1000000000000000000),
 currency text NOT NULL CHECK(currency='GRAM'),
 duration_seconds integer NOT NULL CHECK(duration_seconds IN (0,15552000,2592000,604800,86400,600)),
 rate_micros bigint NOT NULL CHECK(rate_micros BETWEEN 1 AND 1000000000),
 rate_observed_at_epoch bigint NOT NULL,
 usd_equivalent_micros numeric GENERATED ALWAYS AS (price_nano*rate_micros/1000000000) STORED,
 admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(product_id,version)
);
-- Deliberately no cascading FK: preserve historic version even if an
-- administrator later deletes an unused catalog row. No browser writes.
ALTER TABLE public.v4_manual_listing_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_manual_listing_versions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_manual_listing_versions TO service_role;

-- A non-callable trigger in a private schema is necessary because the
-- existing authenticated admin writes products directly, but may not
-- read or modify the trusted server-only rate cache or version history.
CREATE OR REPLACE FUNCTION v4_data_internal.admit_manual_listing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
 q public.v4_spot_rate_cache%ROWTYPE;
 n numeric;
 d text;
 secs integer;
 epoch_now bigint;
 version_no integer;
BEGIN
 IF NEW.status IS DISTINCT FROM 'listed' OR NEW.delivery_mode IS DISTINCT FROM 'manual'
    OR NEW.listing_kind IS DISTINCT FROM 'fixed_price' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status='listed' AND OLD.delivery_mode='manual' AND OLD.listing_kind='fixed_price'
    AND OLD.price IS NOT DISTINCT FROM NEW.price
    AND OLD.currency IS NOT DISTINCT FROM NEW.currency
    AND OLD.nft_item_address IS NOT DISTINCT FROM NEW.nft_item_address
    AND (OLD.product_metadata->'admin_sale_cycle_seconds') IS NOT DISTINCT FROM (NEW.product_metadata->'admin_sale_cycle_seconds')
  THEN RETURN NEW; END IF;
 END IF;
 -- This protects new manual admission, not reconciliation of escrowed NFTs.
 IF NEW.currency IS NULL OR NEW.currency NOT IN ('TON','GRAM') OR NEW.price IS NULL
    OR NEW.price::text IN ('NaN','Infinity','-Infinity')
    OR NEW.price<=0 OR NEW.price>1000000000
    OR NEW.price*1000000000<>trunc(NEW.price*1000000000)
 THEN RAISE EXCEPTION 'LISTING_INVALID_PRICE' USING ERRCODE='23514'; END IF;
 n:=NEW.price*1000000000;
 d:=coalesce(NEW.product_metadata->>'admin_sale_cycle_seconds','0');
 IF d NOT IN ('0','15552000','2592000','604800','86400','600')
 THEN RAISE EXCEPTION 'LISTING_INVALID_DURATION' USING ERRCODE='23514'; END IF;
 secs:=d::integer;
 epoch_now:=floor(extract(epoch from clock_timestamp()))::bigint;
 SELECT * INTO q FROM public.v4_spot_rate_cache WHERE id=1;
 IF NOT FOUND OR q.rate_micros NOT BETWEEN 1 AND 1000000000
    OR q.observed_at_epoch<epoch_now-55 OR q.observed_at_epoch>epoch_now
 THEN RAISE EXCEPTION 'LISTING_RATE_UNAVAILABLE' USING ERRCODE='23514'; END IF;
 IF n*q.rate_micros<6150000::numeric*1000000000
 THEN RAISE EXCEPTION 'LISTING_BELOW_MINIMUM' USING ERRCODE='23514'; END IF;
 IF n*q.rate_micros>8001000000::numeric*1000000000 AND (secs=0 OR secs>2592000)
 THEN RAISE EXCEPTION 'LISTING_DURATION_TOO_LONG' USING ERRCODE='23514'; END IF;
 -- Row UPDATE locks serialize same-product updates; the unique version key
 -- is a second defense against duplicated admission records.
 SELECT coalesce(max(version),0)+1 INTO version_no FROM public.v4_manual_listing_versions WHERE product_id=NEW.id;
 INSERT INTO public.v4_manual_listing_versions(product_id,version,nft_address,price_nano,currency,duration_seconds,rate_micros,rate_observed_at_epoch)
 VALUES(NEW.id,version_no,NEW.nft_item_address,n,'GRAM',secs,q.rate_micros,q.observed_at_epoch);
 RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION v4_data_internal.admit_manual_listing() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS v4_admit_manual_listing ON public.products;
CREATE TRIGGER v4_admit_manual_listing AFTER INSERT OR UPDATE ON public.products
 FOR EACH ROW EXECUTE FUNCTION v4_data_internal.admit_manual_listing();

-- Conservative source-specific read model. One order = one sale.
-- Count ONLY finalized mainnet fixed-price orders with exactly matching
-- independently verified receipts. Do not infer sale from a product status.
-- Receipt observation time is explicitly not the on-chain transaction time.
CREATE OR REPLACE VIEW public.v4_verified_fixed_sales
WITH (security_invoker=true) AS
SELECT o.id AS order_id,o.network_global_id,o.marketplace_raw,o.chain_order_id,o.chain_product_id,
 o.nft_item_raw,o.buyer_wallet_raw,o.seller_wallet_raw,'GRAM'::text AS currency,
 o.price_nano,o.reserve_nano,p.seller_nano,p.fee_nano,
 o.payment_tx_hash,o.nft_delivery_tx_hash,p.evidence_observed_at
FROM public.marketplace_v3_mainnet_orders o
CROSS JOIN LATERAL (
 SELECT count(*) FILTER(WHERE z.evidence_kind='payment_inbound' AND z.account_raw=o.marketplace_raw AND z.tx_hash=o.payment_tx_hash AND z.query_id=o.payment_query_id AND z.amount_nano=o.price_nano+o.reserve_nano) AS payment_count,
 count(*) FILTER(WHERE z.evidence_kind='nft_delivery' AND z.account_raw=o.nft_item_raw AND z.tx_hash=o.nft_delivery_tx_hash) AS delivery_count,
 count(*) FILTER(WHERE z.evidence_kind='seller_payout' AND z.account_raw=o.seller_wallet_raw AND z.amount_nano>0) AS seller_count,
 sum(z.amount_nano) FILTER(WHERE z.evidence_kind='seller_payout' AND z.account_raw=o.seller_wallet_raw AND z.amount_nano>0) AS seller_nano,
 count(*) FILTER(WHERE z.evidence_kind='platform_payout' AND z.amount_nano>=0) AS fee_count,
 sum(z.amount_nano) FILTER(WHERE z.evidence_kind='platform_payout' AND z.amount_nano>=0) AS fee_nano,
 count(*) FILTER(WHERE z.evidence_kind='reserve_refund_receipt' AND z.account_raw=o.buyer_wallet_raw AND z.amount_nano=o.reserve_nano) AS refund_count,
 count(*) FILTER(WHERE z.evidence_kind IN ('payment_inbound','nft_delivery','seller_payout','platform_payout','reserve_refund_receipt')) AS relevant_count,
 max(z.observed_at) FILTER(WHERE z.evidence_kind IN ('payment_inbound','nft_delivery','seller_payout','platform_payout','reserve_refund_receipt')) AS evidence_observed_at
 FROM public.marketplace_v3_mainnet_receipts z
 WHERE z.order_id=o.id AND z.tx_success AND z.recipient_finalized AND z.block_seqno>0
) p
WHERE o.network_global_id=-239 AND o.payment_state='finalized' AND o.nft_delivery_state='finalized'
 AND o.settlement_state='finalized' AND o.reserve_state='refunded'
 AND p.payment_count=1 AND p.delivery_count=1 AND p.seller_count=1 AND p.fee_count=1 AND p.refund_count=1
 AND p.relevant_count=5 AND p.seller_nano+p.fee_nano=o.price_nano;
REVOKE ALL ON public.v4_verified_fixed_sales FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_verified_fixed_sales TO service_role;
COMMIT;
