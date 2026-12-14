BEGIN;
-- New auction default policy only. Do not alter terms of existing auctions or listing requests.
ALTER TABLE public.v4_auction_business_settings ADD CONSTRAINT v4_auction_default_step_percent CHECK (step_bps BETWEEN 100 AND 500);
COMMIT;
