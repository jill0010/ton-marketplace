BEGIN;
-- Staged admission history, independent of order settlement and custody.
-- No retroactive admission/rate backfill. An observed quote is not a sale rate.
CREATE TABLE IF NOT EXISTS public.v4_listing_rate_snapshots(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source text NOT NULL CHECK(source IN ('fixed_preflight','auction_request','channel')),
 source_ref text NOT NULL,
 asset_key text NOT NULL,
 principal_nano numeric(36,0) NOT NULL CHECK(principal_nano BETWEEN 1 AND 1000000000000000000),
 anchor_micros bigint NOT NULL DEFAULT 0 CHECK(anchor_micros BETWEEN 0 AND 1000000000000000),
 duration_seconds integer NOT NULL CHECK(duration_seconds BETWEEN 0 AND 31536000),
 rate_micros bigint NOT NULL CHECK(rate_micros BETWEEN 1 AND 1000000000),
 rate_observed_at_epoch bigint NOT NULL,
 seller_ref text NOT NULL,
 admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(source,source_ref)
);
ALTER TABLE public.v4_listing_rate_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_listing_rate_snapshots FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.v4_listing_rate_snapshots TO service_role;

CREATE OR REPLACE FUNCTION v4_data_internal.write_listing_snapshot(
 p_source text,p_ref text,p_asset text,p_seller text,p_price numeric,p_anchor bigint,p_duration integer,
 p_rate bigint DEFAULT NULL,p_observed bigint DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE q public.v4_spot_rate_cache%ROWTYPE; n bigint; val numeric; result uuid;
BEGIN
 n:=floor(extract(epoch FROM clock_timestamp()))::bigint;
 SELECT * INTO q FROM public.v4_spot_rate_cache WHERE id=1;
 IF NOT FOUND OR q.observed_at_epoch NOT BETWEEN n-55 AND n
 OR (p_rate IS NOT NULL AND q.rate_micros IS DISTINCT FROM p_rate)
 OR (p_observed IS NOT NULL AND q.observed_at_epoch IS DISTINCT FROM p_observed)
 THEN RAISE EXCEPTION 'LISTING_RATE_UNAVAILABLE' USING ERRCODE='23514'; END IF;
 IF p_price IS NULL OR p_price NOT BETWEEN 1 AND 1000000000000000000 OR p_price<>trunc(p_price)
 OR p_anchor IS NULL OR p_anchor NOT BETWEEN 0 AND 1000000000000000
 OR p_duration IS NULL OR p_duration NOT BETWEEN 0 AND 31536000
 THEN RAISE EXCEPTION 'LISTING_INVALID_PRICE' USING ERRCODE='23514'; END IF;
 IF p_anchor>0 AND p_price<>ceil(p_anchor::numeric*1000000000/q.rate_micros)
 THEN RAISE EXCEPTION 'LISTING_RATE_CHANGED' USING ERRCODE='23514'; END IF;
 val:=CASE WHEN p_anchor>0 THEN p_anchor::numeric*1000000000 ELSE p_price*q.rate_micros END;
 IF val<6150000::numeric*1000000000 THEN RAISE EXCEPTION 'LISTING_BELOW_MINIMUM' USING ERRCODE='23514'; END IF;
 IF p_source<>'auction_request' AND val>8001000000::numeric*1000000000 AND (p_duration=0 OR p_duration>2592000)
 THEN RAISE EXCEPTION 'LISTING_DURATION_TOO_LONG' USING ERRCODE='23514'; END IF;
 INSERT INTO public.v4_listing_rate_snapshots(source,source_ref,asset_key,seller_ref,principal_nano,anchor_micros,duration_seconds,rate_micros,rate_observed_at_epoch)
 VALUES(p_source,p_ref,p_asset,p_seller,p_price,p_anchor,p_duration,q.rate_micros,q.observed_at_epoch)
 RETURNING id INTO result;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION v4_data_internal.write_listing_snapshot(text,text,text,text,numeric,bigint,integer,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;

-- Record only a server-verified prepare event. It is not a verified listing,
-- reservation, transaction or proof of NFT custody.
CREATE OR REPLACE FUNCTION public.v4_record_fixed_preflight(
 p_nft text,p_seller text,p_price text,p_anchor text,p_duration integer,p_rate bigint,p_observed bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_nft IS NULL OR p_nft !~ '^0:[0-9a-f]{64}$' OR p_seller IS NULL OR p_seller !~ '^0:[0-9a-f]{64}$'
 OR p_price IS NULL OR p_price !~ '^[1-9][0-9]{0,18}$' OR p_anchor IS NULL OR p_anchor !~ '^(0|[1-9][0-9]{0,15})$'
 OR p_rate IS NULL OR p_observed IS NULL THEN RAISE EXCEPTION 'Invalid fixed preflight'; END IF;
 RETURN v4_data_internal.write_listing_snapshot('fixed_preflight',gen_random_uuid()::text,'ton:-239:'||p_nft,p_seller,p_price::numeric,p_anchor::bigint,p_duration,p_rate,p_observed);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_record_fixed_preflight(text,text,text,text,integer,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_record_fixed_preflight(text,text,text,text,integer,bigint,bigint) TO service_role;

CREATE OR REPLACE FUNCTION v4_data_internal.capture_listing_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF TG_TABLE_NAME='v4_auction_listing_requests' THEN
  IF NEW.state='awaiting_deployment' THEN
   PERFORM v4_data_internal.write_listing_snapshot('auction_request',NEW.id::text,'ton:-239:'||NEW.nft_address,NEW.seller_wallet,NEW.opening_nano::numeric,0,NEW.duration_seconds);
  END IF;
 ELSIF TG_TABLE_NAME='v4_offchain_channels' THEN
  IF NEW.state<>'listed' THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
   IF OLD.state='listed' AND ROW(OLD.seller_telegram_id,OLD.username,OLD.price_nano,OLD.payout_wallet)
    IS NOT DISTINCT FROM ROW(NEW.seller_telegram_id,NEW.username,NEW.price_nano,NEW.payout_wallet)
   THEN RETURN NEW; END IF;
  END IF;
  -- Current channel model has no finite sale term. Reject new high-price
  -- indefinite terms; phase 3 adds finite term support, not guessed expiry.
  PERFORM v4_data_internal.write_listing_snapshot('channel',NEW.revision::text,'telegram:chat:'||NEW.chat_id,NEW.payout_wallet,NEW.price_nano::numeric,0,0);
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION v4_data_internal.capture_listing_rate() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS v4_capture_auction_rate ON public.v4_auction_listing_requests;
CREATE TRIGGER v4_capture_auction_rate AFTER INSERT ON public.v4_auction_listing_requests
 FOR EACH ROW EXECUTE FUNCTION v4_data_internal.capture_listing_rate();
DROP TRIGGER IF EXISTS v4_capture_channel_rate ON public.v4_offchain_channels;
CREATE TRIGGER v4_capture_channel_rate AFTER INSERT OR UPDATE ON public.v4_offchain_channels
 FOR EACH ROW EXECUTE FUNCTION v4_data_internal.capture_listing_rate();
COMMIT;
