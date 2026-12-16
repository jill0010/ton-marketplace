BEGIN;
-- Disposable fixtures in v4_ops_ci, not production records.
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0),marketplace_query_id numeric(20,0),escrow_id numeric(20,0),created_at timestamptz,chain_verified_at timestamptz,name text,type text);
CREATE TABLE public.v4_manual_listing_versions(product_id uuid,version integer,currency text,price_nano numeric,nft_address text,admitted_at timestamptz);
CREATE TABLE public.v4_trade_order_ledger(source_order_id text,listing_ref text,source text,network_global_id integer,accounting_state text,currency text,verified_sale_nano numeric,evidence_observed_at timestamptz);
ALTER TABLE public.v4_manual_listing_versions ADD COLUMN duration_seconds integer;
UPDATE v4_ops_private.customer_bot_policy SET official_enabled=true,channel_id='-100000001',revision=6;
UPDATE v4_ops_private.trade_broadcast_policy SET enabled=true,enabled_at=now()-interval '2 hours',revision=9;
DO $test$
DECLARE
 product_id constant uuid:='90000000-0000-0000-0000-000000000003';
 address constant text:='0:'||repeat('c',64);
 notice uuid;
 data jsonb;
 fp text;
 watch_id uuid;
BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_market(text,uuid,text)','execute')
 OR has_function_privilege('authenticated','public.v4_ops_customer_watch(text,boolean,uuid,text)','execute')
 OR has_function_privilege('authenticated','public.v4_ops_customer_invite(text)','execute')
 OR has_table_privilege('service_role','v4_ops_private.customer_watches','select')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_market(text,uuid,text)','execute')
 THEN RAISE EXCEPTION 'customer market permissions';END IF;
 UPDATE v4_ops_private.growth_policy SET capture_enabled=false;
 IF public.v4_ops_customer_invite('10001') IS NOT NULL THEN RAISE EXCEPTION 'disabled invitation';END IF;
 INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,name,type)
 VALUES(product_id,1.25,'listed','manual','fixed_price','GRAM',address,'@Sample','username');
 INSERT INTO public.v4_manual_listing_versions VALUES(product_id,1,'GRAM',1250000000,address,now()-interval '30 minutes',3600);
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh)
 VALUES(gen_random_uuid(),'official_announcement',gen_random_uuid(),address,1,gen_random_uuid(),6,'-100000001','private','private') RETURNING id INTO notice;
 INSERT INTO v4_ops_private.trade_broadcast_events VALUES('manual-listing:'||product_id::text,notice,9);
 IF public.v4_ops_customer_market('',NULL,NULL)<>'[]'::jsonb THEN RAISE EXCEPTION 'pending data';END IF;
 UPDATE v4_ops_private.customer_bot_outbox SET state='sent',finished_at=now(),message_id='112' WHERE id=notice;
 data:=public.v4_ops_customer_market('@sample',NULL,NULL);
 fp:=data->0->>'fingerprint';
 IF jsonb_array_length(data)<>1 OR fp IS NULL OR data->0->>'amount' IS DISTINCT FROM '1.25'
 OR data::text LIKE '%private%' OR position(address IN data::text)>0 THEN RAISE EXCEPTION 'bad public projection';END IF;
 IF public.v4_ops_customer_watch('10001',true,product_id,repeat('f',64)) THEN RAISE EXCEPTION 'wrong asset';END IF;
 IF NOT public.v4_ops_customer_watch('10001',true,product_id,fp) OR NOT public.v4_ops_customer_watch('10001',true,product_id,fp) THEN RAISE EXCEPTION 'watch failed';END IF;
 data:=public.v4_ops_customer_market('',NULL,'10001');
 watch_id:=(data->0->>'watch')::uuid;
 IF jsonb_array_length(data)<>1 OR watch_id IS NULL OR public.v4_ops_customer_market('',NULL,'10002')<>'[]'::jsonb
 OR public.v4_ops_customer_watch('10002',false,watch_id,NULL) THEN RAISE EXCEPTION 'watch isolation';END IF;
 UPDATE public.v4_manual_listing_versions SET duration_seconds=1;
 IF public.v4_ops_customer_market('',NULL,NULL)<>'[]'::jsonb OR public.v4_ops_customer_watch('10002',true,product_id,fp) THEN RAISE EXCEPTION 'expired listing';END IF;
 INSERT INTO public.v4_trade_order_ledger VALUES('123',product_id::text,'fixed',-239,'verified_mainnet_sale','GRAM',1500000000,now());
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh,state,message_id,finished_at)
 VALUES(gen_random_uuid(),'official_announcement',gen_random_uuid(),address,1,gen_random_uuid(),6,'-100000001','private','private','sent','113',now()) RETURNING id INTO notice;
 INSERT INTO v4_ops_private.trade_broadcast_events VALUES('fixed-sale:123',notice,9);
 IF public.v4_ops_customer_market('',NULL,'10001')->0->>'amount' IS DISTINCT FROM '1.5' THEN RAISE EXCEPTION 'missing sale';END IF;
 UPDATE v4_ops_private.customer_bot_policy SET revision=7;
 IF public.v4_ops_customer_market('sale',NULL,NULL)<>'[]'::jsonb OR public.v4_ops_customer_market('',NULL,'10001')->0->>'amount' IS NOT NULL THEN RAISE EXCEPTION 'stale notice';END IF;
 IF NOT public.v4_ops_customer_watch('10001',false,watch_id,NULL) OR public.v4_ops_customer_market('',NULL,'10001')<>'[]'::jsonb THEN RAISE EXCEPTION 'stale watch not removable';END IF;
END $test$;
ROLLBACK;
