-- Run only after generated dormant database bundle is applied in CI.
DO $test$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.products WHERE id='20000000-0000-0000-0000-000000000001' AND status='listed' AND price=1) THEN RAISE EXCEPTION 'existing listing changed';END IF;
 IF EXISTS(SELECT 1 FROM public.v4_manual_listing_versions) OR EXISTS(SELECT 1 FROM public.v4_listing_rate_snapshots) THEN RAISE EXCEPTION 'retroactive admission';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.members) OR EXISTS(SELECT 1 FROM v4_ops_private.root_config WHERE activated) THEN RAISE EXCEPTION 'root silently activated';END IF;
 IF (SELECT paused FROM public.v4_admin_controls WHERE id=1) IS DISTINCT FROM ARRAY['checkout','listing','negotiation']::text[] OR (SELECT drafts_enabled FROM public.v4_auction_business_settings WHERE id=1) IS DISTINCT FROM false THEN RAISE EXCEPTION 'release gates open';END IF;
 IF has_table_privilege('anon','public.v4_trade_order_ledger','SELECT') OR has_schema_privilege('authenticated','v4_ops_private','USAGE') THEN RAISE EXCEPTION 'private data exposed';END IF;
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname IN ('v4_admit_manual_listing','v4_guard_nft_listing','v4_capture_channel_rate')) THEN RAISE EXCEPTION 'existing-table guards prematurely enabled';END IF;
END $test$;
BEGIN;
UPDATE public.products SET price=2 WHERE id='20000000-0000-0000-0000-000000000001';
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM public.v4_manual_listing_versions) THEN RAISE EXCEPTION 'legacy operation changed';END IF;END $test$;
ROLLBACK;
