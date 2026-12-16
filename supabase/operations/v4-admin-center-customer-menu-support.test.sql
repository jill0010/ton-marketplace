BEGIN;
DO $test$
DECLARE baseline jsonb:='{"welcome_en":"Welcome to Freegment","welcome_zh":"欢迎使用 Freegment"}'; valid jsonb; old jsonb;
BEGIN
 valid:=baseline||'{"menu_order":"support,lookup,market,subscriptions,invite,language","menu_support_en":"Help desk","menu_market_zh":"行情"}';
 IF NOT v4_ops_private.valid_bot_template('customer',valid) OR NOT v4_ops_private.valid_bot_template('customer',baseline) THEN RAISE EXCEPTION 'valid template rejected';END IF;
 IF v4_ops_private.valid_bot_template('customer',baseline||'{"menu_order":"lookup,lookup,subscriptions,invite,support,language"}')
 OR v4_ops_private.valid_bot_template('customer',baseline||'{"menu_support_en":"NFT Lookup"}')
 OR v4_ops_private.valid_bot_template('customer',baseline||'{"menu_support_en":"Help","menu_market_en":"help"}')
 OR v4_ops_private.valid_bot_template('customer',baseline||'{"menu_support_en":"/start"}')
 OR v4_ops_private.valid_bot_template('customer',baseline||'{"menu_support_en":"https://evil.example"}')
 OR v4_ops_private.valid_bot_template('customer',baseline||'{"menu_support_url":"https://evil.example"}')
 OR v4_ops_private.valid_bot_template('customer',baseline||'{"menu_support_ar":123}')
 THEN RAISE EXCEPTION 'unsafe menu accepted';END IF;
 old:=public.v4_ops_customer_bot_slogans();
 UPDATE v4_ops_private.bot_template_state SET draft=valid WHERE kind='customer';
 IF public.v4_ops_customer_bot_slogans() IS DISTINCT FROM old THEN RAISE EXCEPTION 'unpublished draft leakage';END IF;
 IF has_function_privilege('anon','public.v4_ops_support_bot_v2(text,text,text)','execute')
 OR has_function_privilege('authenticated','public.v4_ops_customer_nft_shortcuts(text)','execute')
 OR NOT has_function_privilege('service_role','public.v4_ops_support_bot_v2(text,text,text)','execute')
 OR has_table_privilege('service_role','v4_ops_private.support_tickets','UPDATE') THEN RAISE EXCEPTION 'customer grants';END IF;
END $test$;
SET LOCAL ROLE service_role;
DO $test$
DECLARE r jsonb;s jsonb;
BEGIN
 IF public.v4_ops_support_bot_v2('99999101',NULL,NULL) IS NOT NULL THEN RAISE EXCEPTION 'unexpected ticket';END IF;
 IF public.v4_ops_support_bot_v2('99999101','trade','login') IS NOT NULL OR public.v4_ops_support_bot_v2('99999101','trade',NULL) IS NOT NULL THEN RAISE EXCEPTION 'invalid issue';END IF;
 r:=public.v4_ops_support_bot_v2('99999101','trade','delivery');
 IF r->>'id' IS NULL OR r->>'issue' IS DISTINCT FROM 'delivery' OR r->>'state' IS DISTINCT FROM 'open' THEN RAISE EXCEPTION 'support create';END IF;
 s:=public.v4_ops_support_bot_v2('99999101','account','login');
 IF s->>'id' IS DISTINCT FROM r->>'id' OR s->>'category' IS DISTINCT FROM 'trade' OR s->>'issue' IS DISTINCT FROM 'delivery' THEN RAISE EXCEPTION 'active ticket changed';END IF;
 IF public.v4_ops_support_bot_v2('99999102',NULL,NULL) IS NOT NULL THEN RAISE EXCEPTION 'ticket leaked';END IF;
 IF public.v4_ops_support_bot_v2('99999101',NULL,NULL)->>'id' IS DISTINCT FROM r->>'id' THEN RAISE EXCEPTION 'latest ticket missing';END IF;
 IF public.v4_ops_customer_nft_shortcuts('invalid') IS NOT NULL THEN RAISE EXCEPTION 'invalid NFT mapping';END IF;
END $test$;
RESET ROLE;
-- Minimal trusted listing projection. No official-channel or customer wallet data involved.
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0),marketplace_query_id numeric(20,0),escrow_id numeric(20,0),created_at timestamptz,chain_verified_at timestamptz,name text,type text);
CREATE TABLE public.v4_manual_listing_versions(product_id uuid,version integer,currency text,price_nano numeric,nft_address text,admitted_at timestamptz,duration_seconds integer);
DO $test$
DECLARE product_id uuid:='99999000-0000-0000-0000-000000000001';nft text:='0:'||repeat('a',64);result jsonb;
BEGIN
 INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,name,type)
 VALUES(product_id,2,'listed','manual','fixed_price','GRAM',nft,'@Test','username');
 INSERT INTO public.v4_manual_listing_versions VALUES(product_id,1,'GRAM',2000000000,nft,clock_timestamp(),600);
 result:=public.v4_ops_customer_nft_shortcuts(nft);
 IF result IS DISTINCT FROM jsonb_build_object('source','product','id',product_id::text) THEN RAISE EXCEPTION 'exact shortcut';END IF;
 UPDATE public.products SET price=3;
 IF public.v4_ops_customer_nft_shortcuts(nft) IS NOT NULL THEN RAISE EXCEPTION 'unadmitted change';END IF;
 UPDATE public.products SET price=2,status='sold';
 IF public.v4_ops_customer_nft_shortcuts(nft) IS NOT NULL THEN RAISE EXCEPTION 'inactive shortcut';END IF;
END $test$;
ROLLBACK;
