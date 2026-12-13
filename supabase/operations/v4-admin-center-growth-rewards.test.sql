BEGIN;
-- Disposable CI fixtures for the source adapter, not production data.
ALTER TABLE public.premium_orders ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE public.v4_premium_stablecoin_invoices ADD COLUMN buyer_wallet text, ADD COLUMN created_at timestamptz;
CREATE TABLE public.v4_premium_stablecoin_receipts(invoice_id uuid PRIMARY KEY,verified_at timestamptz);
CREATE TABLE public.v4_premium_fast_receipts(invoice_id uuid PRIMARY KEY,state text);
-- Refund fixture already exists in the shared Admin Center CI database.
CREATE TABLE public.ads_deposits(id uuid PRIMARY KEY,wallet_raw text,created_at timestamptz,paid_at timestamptz,tx_hash text,message_hash text,buyer_tx_hash text,masterchain_seqno bigint,amount_nano bigint,actor uuid);
CREATE TABLE public.ads_ledger(request_id uuid PRIMARY KEY,wallet_raw text,kind text,amount_nano bigint,actor uuid);
CREATE OR REPLACE FUNCTION public.v4_premium_has_verified_receipt(uuid) RETURNS boolean LANGUAGE sql AS $fixture$ SELECT EXISTS(SELECT 1 FROM public.v4_premium_stablecoin_receipts WHERE invoice_id=$1) $fixture$;
INSERT INTO public.premium_orders(id,status,completed_at) VALUES('d0000000-0000-0000-0000-000000000001','completed',now()-interval '1 minute');
INSERT INTO public.v4_premium_stablecoin_invoices VALUES('d0000000-0000-0000-0000-000000000001','0:'||repeat('1',64),now()-interval '1 hour');
INSERT INTO public.v4_premium_stablecoin_receipts VALUES('d0000000-0000-0000-0000-000000000001',now()-interval '2 minutes');
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('premium_paid','d0000000-0000-0000-0000-000000000001')) THEN RAISE EXCEPTION 'verified premium rejected';END IF;
 IF has_function_privilege('anon','public.v4_ops_growth_reserve(uuid,uuid,text)','EXECUTE') OR has_function_privilege('service_role','public.v4_ops_growth_review(uuid,bigint,boolean,text)','EXECUTE') OR has_table_privilege('authenticated','v4_ops_private.growth_reward_claims','INSERT') THEN RAISE EXCEPTION 'unsafe growth grants';END IF;
END $test$;
INSERT INTO public.v4_premium_fast_receipts VALUES('d0000000-0000-0000-0000-000000000001','pending');
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('premium_paid','d0000000-0000-0000-0000-000000000001')) THEN RAISE EXCEPTION 'pending fast receipt accepted';END IF;END $test$;
UPDATE public.v4_premium_fast_receipts SET state='finalized';
INSERT INTO public.v4_premium_refunds VALUES('d0000000-0000-0000-0000-000000000001','requested');
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('premium_paid','d0000000-0000-0000-0000-000000000001')) THEN RAISE EXCEPTION 'refund accepted';END IF;END $test$;
INSERT INTO public.ads_deposits VALUES
 ('d0000000-0000-0000-0000-000000000002','0:'||repeat('1',64),now()-interval '2 hours',now()-interval '90 minutes','a','b','c',1,100000000,'b0000000-0000-0000-0000-000000000001'),
 ('d0000000-0000-0000-0000-000000000003','0:'||repeat('1',64),now()-interval '1 hour',now()-interval '30 minutes','d','e','f',2,100000000,'b0000000-0000-0000-0000-000000000001');
DO $test$ BEGIN IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_first_deposit','d0000000-0000-0000-0000-000000000002')) THEN RAISE EXCEPTION 'unledgered deposit accepted';END IF;END $test$;
INSERT INTO public.ads_ledger SELECT id,wallet_raw,'verified_deposit',amount_nano,actor FROM public.ads_deposits;
DO $test$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_first_deposit','d0000000-0000-0000-0000-000000000002')) THEN RAISE EXCEPTION 'first deposit rejected';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.growth_source('ads_first_deposit','d0000000-0000-0000-0000-000000000003')) THEN RAISE EXCEPTION 'second deposit accepted';END IF;
END $test$;
ROLLBACK;
