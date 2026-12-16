BEGIN;
-- Existing ops CI installs minimal independent stubs; all fixture data rolls back.
CREATE TABLE public.v4_offchain_channels(chat_id text PRIMARY KEY,seller_telegram_id text,username text,title text,chat_type text,state text,price_nano bigint,payout_wallet text,checked_at timestamptz,updated_at timestamptz);
CREATE TABLE public.v4_offchain_orders(id uuid PRIMARY KEY,username text,buyer_telegram_id text,seller_telegram_id text,state text,price_nano bigint,expires_at timestamptz,created_at timestamptz,recipient_username text,buyer_wallet text);
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0),marketplace_query_id numeric(20,0),escrow_id numeric(20,0),created_at timestamptz,chain_verified_at timestamptz,name text,type text);
CREATE TABLE public.v4_manual_listing_versions(product_id uuid,version integer,currency text,price_nano numeric,nft_address text,admitted_at timestamptz,duration_seconds integer);
ALTER TABLE public.v4_nft_auctions ADD COLUMN nft_address text, ADD COLUMN asset_type text, ADD COLUMN title text, ADD COLUMN opening_nano text, ADD COLUMN highest_nano text, ADD COLUMN ends_at bigint, ADD COLUMN observed_at bigint, ADD COLUMN public_visible boolean;
CREATE TABLE public.v4_nft_auction_bids(auction_ref uuid,bid_id text,state text,principal_nano text,accepted_at bigint);
INSERT INTO public.v4_offchain_channels VALUES
 ('-1001','444444','mine','Private name','channel','listed',2000000000,'SECRET',now(),now()),
 ('-1002','444444','draft','Draft','supergroup','draft',NULL,NULL,now(),now()),
 ('-1003','555555','other','Other','channel','listed',3000000000,'OTHER_SECRET',now(),now());
INSERT INTO public.v4_offchain_orders VALUES
 ('10000000-0000-0000-0000-000000000001','mine','555555','444444','reserved',2000000000,now()-interval '1 minute',now(),'PRIVATE_RECIPIENT','PRIVATE_WALLET'),
 ('10000000-0000-0000-0000-000000000002','other','555555','666666','reserved',1000000000,now()+interval '1 minute',now(),'OTHER_RECIPIENT','OTHER_WALLET');
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,created_at,name,type) VALUES
 ('20000000-0000-0000-0000-000000000001',2,'listed','manual','fixed_price','GRAM','0:'||repeat('a',64),now(),'@Verified','username'),
 ('20000000-0000-0000-0000-000000000002',3,'listed','manual','fixed_price','GRAM','0:'||repeat('b',64),now(),'@Changed','username');
INSERT INTO public.v4_manual_listing_versions VALUES
 ('20000000-0000-0000-0000-000000000001',1,'GRAM',2000000000,'0:'||repeat('a',64),now(),600),
 ('20000000-0000-0000-0000-000000000002',1,'GRAM',1000000000,'0:'||repeat('b',64),now(),600);
-- Epoch seconds must be floored, not rounded into the future by bigint casts.
INSERT INTO public.v4_nft_auctions(id,network_global_id,state,operations_hold,nft_address,asset_type,title,opening_nano,ends_at,observed_at,public_visible) VALUES
 ('30000000-0000-0000-0000-000000000001',-239,'waiting_bid',false,'0:'||repeat('c',64),'gift','Gift','4000000000',NULL,floor(extract(epoch from now()))::bigint,true),
 ('30000000-0000-0000-0000-000000000002',-3,'waiting_bid',false,'0:'||repeat('d',64),'gift','Testnet','5000000000',NULL,floor(extract(epoch from now()))::bigint,true),
 ('30000000-0000-0000-0000-000000000003',-239,'waiting_bid',true,'0:'||repeat('e',64),'gift','Held','5000000000',NULL,floor(extract(epoch from now()))::bigint,true);
SELECT public.v4_ops_customer_bot_language_set('444444','zh-TW');
DO $test$
DECLARE r jsonb;
BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean)','EXECUTE') OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean)','EXECUTE') THEN RAISE EXCEPTION 'mini-app role isolation';END IF;
 IF public.v4_ops_customer_mini_app('777777','assets',0,false,false)->>'denied' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'pilot bypass';END IF;
 r:=public.v4_ops_customer_mini_app('444444','assets',0,true,false);
 IF r->>'language'<>'zh-TW' OR jsonb_array_length(r->'rows')<>2 OR r::text LIKE '%SECRET%' OR r::text LIKE '%other%' THEN RAISE EXCEPTION 'asset isolation: %',r;END IF;
 r:=public.v4_ops_customer_mini_app('444444','store',0,true,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'@mine' THEN RAISE EXCEPTION 'store projection';END IF;
 r:=public.v4_ops_customer_mini_app('444444','orders',0,true,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'status'<>'expired' OR r->'rows'->0->>'side'<>'seller' OR r::text LIKE '%PRIVATE%' THEN RAISE EXCEPTION 'order isolation';END IF;
 r:=public.v4_ops_customer_mini_app('444444','marketplace',0,true,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'@Verified' THEN RAISE EXCEPTION 'verified market';END IF;
 r:=public.v4_ops_customer_mini_app('444444','auctions',0,true,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'Gift' THEN RAISE EXCEPTION 'verified auction';END IF;
 r:=public.v4_ops_customer_mini_app('777777','assets',0,true,false);
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'unrelated account';END IF;
 -- Current minute quota is independent of another account.
 UPDATE v4_ops_private.customer_mini_app_limits SET requests=30,window_at=date_trunc('minute',clock_timestamp()) WHERE telegram_id='444444';
 IF public.v4_ops_customer_mini_app('444444','assets',0,true,false)->>'limited' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'rate gate';END IF;
 IF public.v4_ops_customer_mini_app('777777','assets',20,true,false)->>'ready' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'independent rate gate';END IF;
END $test$;
ROLLBACK;
