BEGIN;
-- Explicit coordinated cutover only, NOT part of dormant installation.
-- Requires verified writer/Edge version, approved frontend and recovery plan.
SET LOCAL lock_timeout='5s';
DO $release$
DECLARE n bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(71200213);
 IF NOT EXISTS(SELECT 1 FROM public.v4_admin_controls WHERE id=1 AND paused @> ARRAY['checkout','listing','negotiation']::text[] AND NOT(paused && ARRAY['all','rate'])) THEN RAISE EXCEPTION 'V4 must remain staged with rate refresh permitted';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.v4_spot_rate_cache WHERE id=1 AND observed_at_epoch BETWEEN n-55 AND n AND rate_micros BETWEEN 1 AND 1000000000) THEN RAISE EXCEPTION 'Fresh verified rate unavailable';END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname IN ('v4_admit_manual_listing','v4_guard_nft_listing','v4_capture_channel_rate')) THEN RAISE EXCEPTION 'Listing guard already exists; do not overwrite';END IF;
END $release$;
CREATE TRIGGER v4_admit_manual_listing AFTER INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION v4_data_internal.admit_manual_listing();
CREATE TRIGGER v4_guard_nft_listing BEFORE INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION v4_data_internal.guard_nft_listing();
CREATE TRIGGER v4_capture_channel_rate AFTER INSERT OR UPDATE ON public.v4_offchain_channels FOR EACH ROW EXECUTE FUNCTION v4_data_internal.capture_listing_rate();
-- Does NOT unpause checkout, listing, negotiation or auction drafts.
COMMIT;
