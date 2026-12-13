BEGIN;
-- Install after v4-data-foundation.sql and the existing auction schema.
-- Identity normalization is for matching catalog records, NOT custody proof.
CREATE OR REPLACE FUNCTION v4_data_internal.nft_raw(p_address text)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $fn$
DECLARE b bytea; crc integer:=0; i integer; j integer;
BEGIN
 IF p_address ~ '^0:[0-9a-fA-F]{64}$' THEN RETURN lower(p_address); END IF;
 IF p_address !~ '^[A-Za-z0-9_+/-]{48}$' THEN RETURN NULL; END IF;
 b:=decode(translate(p_address,'-_','+/'),'base64');
 IF length(b)<>36 OR get_byte(b,0) NOT IN (17,81) OR get_byte(b,1)<>0 THEN RETURN NULL; END IF;
 FOR i IN 0..33 LOOP
  crc:=crc # (get_byte(b,i)<<8);
  FOR j IN 1..8 LOOP
   crc:=CASE WHEN (crc & 32768)<>0 THEN ((crc<<1) # 4129) & 65535 ELSE (crc<<1) & 65535 END;
  END LOOP;
 END LOOP;
 IF crc<>(get_byte(b,34)*256+get_byte(b,35)) THEN RETURN NULL; END IF;
 RETURN '0:'||encode(substring(b from 3 for 32),'hex');
END
$fn$;
REVOKE ALL ON FUNCTION v4_data_internal.nft_raw(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA v4_data_internal TO service_role;
GRANT EXECUTE ON FUNCTION v4_data_internal.nft_raw(text) TO service_role;

-- Each source retains its own listing ID, state and evidence. A raw account
-- address groups versions across friendly-address formats, never by title.
CREATE OR REPLACE VIEW public.v4_nft_listing_identity WITH (security_invoker=true) AS
SELECT v4_data_internal.nft_raw(p.nft_item_address) AS asset_raw,
 'fixed_product'::text AS source,p.id AS source_id,p.status::text AS state,
 (p.status NOT IN ('sold','delisted')) AS occupies_listing,
 v4_data_internal.nft_raw(p.marketplace_contract_address) AS contract_raw,
 p.marketplace_product_id::text AS chain_listing_id
FROM public.products p
WHERE v4_data_internal.nft_raw(p.nft_item_address) IS NOT NULL
UNION ALL
SELECT a.nft_address,'auction',a.id,a.state,a.state NOT IN ('settled','cancelled'),a.auction_address,a.auction_id
FROM public.v4_nft_auctions a WHERE a.network_global_id=-239
UNION ALL
SELECT q.nft_address,'auction_request',q.id,q.state,q.state='awaiting_deployment',NULL::text,NULL::text
FROM public.v4_auction_listing_requests q;
REVOKE ALL ON public.v4_nft_listing_identity FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_nft_listing_identity TO service_role;

-- Existing inconsistencies are reported, never silently repaired by deleting
-- history, cancelling requests or interfering with actual escrow.
CREATE OR REPLACE VIEW public.v4_nft_listing_conflicts WITH (security_invoker=true) AS
SELECT asset_raw,count(*) FILTER(WHERE source='fixed_product') AS fixed_count,
 count(*) FILTER(WHERE source='auction') AS auction_count,
 count(*) FILTER(WHERE source='auction_request') AS pending_request_count
FROM public.v4_nft_listing_identity WHERE occupies_listing GROUP BY asset_raw
HAVING count(*) FILTER(WHERE source='fixed_product')>0
 AND count(*) FILTER(WHERE source IN ('auction','auction_request'))>0;
REVOKE ALL ON public.v4_nft_listing_conflicts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_nft_listing_conflicts TO service_role;

-- Server-only read preflight. Not an ownership check and not a durable
-- reservation: the external wallet transaction may happen later.
CREATE OR REPLACE FUNCTION public.v4_fixed_listing_available(p_nft text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT coalesce(p_nft ~ '^0:[0-9a-f]{64}$',false) AND NOT EXISTS(
 SELECT 1 FROM public.v4_nft_listing_identity WHERE asset_raw=p_nft AND occupies_listing)
$fn$;
REVOKE ALL ON FUNCTION public.v4_fixed_listing_available(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_fixed_listing_available(text) TO service_role;

-- Serialize new manual listing and auction request admissions across tables.
-- Verified chain receipt recovery remains writable even if a stale request
-- exists. Such conflicts surface in the view above and block new admission.
CREATE OR REPLACE FUNCTION v4_data_internal.guard_nft_listing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE nft text;
BEGIN
 IF TG_TABLE_NAME='products' THEN
  IF NEW.delivery_mode IS DISTINCT FROM 'manual' OR NEW.listing_kind IS DISTINCT FROM 'fixed_price'
   OR NEW.status IS DISTINCT FROM 'listed' OR NEW.nft_item_address IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
   IF OLD.delivery_mode='manual' AND OLD.listing_kind='fixed_price' AND OLD.status='listed'
    AND NEW.nft_item_address IS NOT DISTINCT FROM OLD.nft_item_address THEN RETURN NEW; END IF;
  END IF;
  nft:=v4_data_internal.nft_raw(NEW.nft_item_address);
  IF nft IS NULL THEN RAISE EXCEPTION 'NFT_ADDRESS_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('v4-nft-admission:'||nft,0));
  IF EXISTS(SELECT 1 FROM public.v4_nft_listing_identity x
      WHERE x.asset_raw=nft AND x.occupies_listing AND (x.source<>'fixed_product' OR x.source_id<>NEW.id))
  THEN RAISE EXCEPTION 'NFT_LISTING_CONFLICT' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='v4_auction_listing_requests' THEN
  IF NEW.state IS DISTINCT FROM 'awaiting_deployment' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
   IF OLD.state='awaiting_deployment' AND NEW.nft_address IS NOT DISTINCT FROM OLD.nft_address THEN RETURN NEW; END IF;
  END IF;
  nft:=NEW.nft_address;
  PERFORM pg_advisory_xact_lock(hashtextextended('v4-nft-admission:'||nft,0));
  IF EXISTS(SELECT 1 FROM public.v4_nft_listing_identity x
      WHERE x.asset_raw=nft AND x.occupies_listing AND (x.source<>'auction_request' OR x.source_id<>NEW.id))
  THEN RAISE EXCEPTION 'NFT_LISTING_CONFLICT' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION v4_data_internal.guard_nft_listing() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS v4_guard_nft_listing ON public.products;
CREATE TRIGGER v4_guard_nft_listing BEFORE INSERT OR UPDATE ON public.products
 FOR EACH ROW EXECUTE FUNCTION v4_data_internal.guard_nft_listing();
DROP TRIGGER IF EXISTS v4_guard_auction_request ON public.v4_auction_listing_requests;
CREATE TRIGGER v4_guard_auction_request BEFORE INSERT OR UPDATE ON public.v4_auction_listing_requests
 FOR EACH ROW EXECUTE FUNCTION v4_data_internal.guard_nft_listing();

-- Link fixed orders to the exact contract + chain listing ID + asset.
-- Never attach by NFT alone (it can be sold many times). Preserve unmatched
-- orders. Ambiguous catalog matches are not picked arbitrarily.
CREATE OR REPLACE VIEW public.v4_fixed_order_listing_links WITH (security_invoker=true) AS
SELECT o.id AS order_id,o.nft_item_raw AS asset_raw,o.marketplace_raw,
 o.chain_product_id,o.chain_order_id,
 CASE WHEN p.match_count=1 THEN p.product_id ELSE NULL END AS catalog_product_id,
 p.match_count,
 EXISTS(SELECT 1 FROM public.v4_verified_fixed_sales s WHERE s.order_id=o.id) AS verified_sale
FROM public.marketplace_v3_mainnet_orders o
CROSS JOIN LATERAL (
 SELECT count(*) AS match_count,(array_agg(x.source_id ORDER BY x.source_id))[1] AS product_id
 FROM public.v4_nft_listing_identity x
 WHERE x.source='fixed_product' AND x.asset_raw=o.nft_item_raw
 AND x.contract_raw=o.marketplace_raw AND x.chain_listing_id=o.chain_product_id::text
) p
WHERE o.network_global_id=-239;
REVOKE ALL ON public.v4_fixed_order_listing_links FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_fixed_order_listing_links TO service_role;
COMMIT;
