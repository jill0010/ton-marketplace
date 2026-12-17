BEGIN;
-- Existing ops CI installs minimal independent stubs; all fixture data rolls back.
CREATE TABLE public.v4_offchain_channels(chat_id text PRIMARY KEY,seller_telegram_id text,username text,title text,chat_type text,state text,price_nano bigint,payout_wallet text,checked_at timestamptz,updated_at timestamptz);
CREATE TABLE public.v4_offchain_orders(id uuid PRIMARY KEY,username text,buyer_telegram_id text,seller_telegram_id text,state text,price_nano bigint,expires_at timestamptz,created_at timestamptz,recipient_username text,buyer_wallet text);
CREATE TABLE public.products(id uuid PRIMARY KEY,price numeric,status text,chain_status text,delivery_mode text,listing_kind text,currency text,nft_item_address text,seller_wallet_raw text,product_metadata jsonb,marketplace_contract_address text,marketplace_product_id numeric(20,0),marketplace_query_id numeric(20,0),escrow_id numeric(20,0),created_at timestamptz,chain_verified_at timestamptz,name text,type text);
CREATE TABLE public.v4_manual_listing_versions(product_id uuid,version integer,currency text,price_nano numeric,nft_address text,admitted_at timestamptz,duration_seconds integer);
ALTER TABLE public.v4_nft_auctions ADD COLUMN nft_address text, ADD COLUMN asset_type text, ADD COLUMN title text, ADD COLUMN opening_nano text, ADD COLUMN highest_nano text, ADD COLUMN ends_at bigint, ADD COLUMN observed_at bigint, ADD COLUMN public_visible boolean, ADD COLUMN started_at bigint;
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
-- Discovery regression uses the same rolled-back fixture and shared quota.
DO $test$
BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_discover(text,text,integer,text,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_discover(text,text,integer,text,text)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_discover(text,text,integer,text,text)','EXECUTE')
 OR has_function_privilege('service_role','v4_ops_private.customer_mini_app_projection(text,text,integer,boolean,boolean,text,text)','EXECUTE')
 OR has_function_privilege('service_role','v4_ops_private.customer_mini_app_release_view(text,text,integer,text,text)','EXECUTE') THEN RAISE EXCEPTION 'discovery permission boundary';END IF;
 IF public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'Verified','all')<>jsonb_build_object('disabled',true) THEN RAISE EXCEPTION 'discovery disabled gate';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'Verified','all')<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'discovery root gate';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public',pages=ARRAY['marketplace','auctions'];
-- Hundreds of newer unrelated candidates must not hide a matching older row.
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,created_at,name,type)
 SELECT md5('unrelated'||n)::uuid,1,'listed','manual','fixed_price','GRAM','0:'||lpad(to_hex(n),64,'0'),clock_timestamp(),'Unrelated','gift' FROM generate_series(1,205) n;
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,created_at,name,type)
 SELECT md5('match'||n)::uuid,1,'listed','manual','fixed_price','GRAM','0:'||lpad(to_hex(n+500),64,'0'),clock_timestamp(),'SearchPick'||n,'phone_number' FROM generate_series(1,23) n;
INSERT INTO public.v4_manual_listing_versions
 SELECT md5('match'||n)::uuid,1,'GRAM',1000000000,'0:'||lpad(to_hex(n+500),64,'0'),clock_timestamp(),600 FROM generate_series(1,23) n;
SET LOCAL ROLE service_role;
DO $test$
DECLARE r jsonb;
BEGIN
 r:=public.v4_ops_customer_mini_app_release('888888','marketplace',0);
 IF r->>'discovery' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'legacy capability';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'vErIfIeD','username');
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'@Verified' OR r->>'discovery'<>'true' THEN RAISE EXCEPTION 'search before pagination/verification: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'Changed','all');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'unverified price became searchable';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'Verified','gift');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'wrong category';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'SearchPick','number');
 IF jsonb_array_length(r->'rows')<>20 OR r->>'more'<>'true' THEN RAISE EXCEPTION 'search first page';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','marketplace',20,'SearchPick','number');
 IF jsonb_array_length(r->'rows')<>3 OR r->>'more'<>'false' THEN RAISE EXCEPTION 'search second page';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'%_','all');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'wildcards were not literal';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','auctions',0,'Gift','gift');
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'Gift' THEN RAISE EXCEPTION 'public auction discovery';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','auctions',0,'Held','all');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'held auction exposed';END IF;
 r:=public.v4_ops_customer_mini_app_discover('888888','auctions',0,'Testnet','all');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'testnet auction exposed';END IF;
 BEGIN
  PERFORM public.v4_ops_customer_mini_app_discover('888888','assets',0,'mine','all');
  RAISE EXCEPTION 'private filter accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'INVALID_MINI_APP_REQUEST' THEN RAISE;END IF;
 END;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_discover('888888','auctions',0,'Gift','all')<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'discovery page gate';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_limits SET requests=30,window_at=date_trunc('minute',clock_timestamp()) WHERE telegram_id='888888';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_discover('888888','marketplace',0,'Verified','all')<>jsonb_build_object('limited',true) THEN RAISE EXCEPTION 'discovery bypassed shared quota';END IF;
END $test$;
RESET ROLE;
-- New category-first catalog: test only against rollback-isolated public catalog fixtures.
CREATE OR REPLACE FUNCTION public.v4_offchain_catalog(p_chat text,p_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $fixture$
 SELECT coalesce(jsonb_agg(jsonb_build_object('chat_id',x.chat_id,'username',x.username,'title',x.title,'chat_type',x.chat_type,'price_nano',x.price_nano::text,'checked_at',x.checked_at,'reserved',false,'private_field',x.payout_wallet)),'[]'::jsonb)
 FROM (SELECT * FROM public.v4_offchain_channels c WHERE c.state='listed' AND (p_chat IS NULL OR c.chat_id=p_chat) ORDER BY c.chat_id LIMIT 50 OFFSET p_offset)x
$fixture$;
INSERT INTO public.v4_offchain_channels VALUES ('-1004','555555','GroupFixture','Group','supergroup','listed',1000000000,'GROUP_SECRET',now(),now());
INSERT INTO public.products(id,price,status,delivery_mode,listing_kind,currency,nft_item_address,created_at,name,type) VALUES
 ('20000000-0000-0000-0000-000000000004',2,'listed','manual','fixed_price','GRAM','0:'||repeat('f',64),now(),'GiftFixture','gift');
INSERT INTO public.v4_manual_listing_versions VALUES ('20000000-0000-0000-0000-000000000004',1,'GRAM',2000000000,'0:'||repeat('f',64),now(),600);
DO $test$ BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_browse(text,text,text,text,text,integer,boolean)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_browse(text,text,text,text,text,integer,boolean)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_browse(text,text,text,text,text,integer,boolean)','EXECUTE') THEN RAISE EXCEPTION 'catalog permissions';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_browse('999998','username','','all','popular',0,false)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'catalog root policy';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public',pages=ARRAY['marketplace','auctions','assets','orders','store'];
SET LOCAL ROLE service_role;
DO $test$
DECLARE r jsonb;
BEGIN
 r:=public.v4_ops_customer_mini_app_release('999998','assets',0);
 IF r->>'catalogNavigation' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'capability announcement';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','username','Verified','all','popular',0,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'@Verified' THEN RAISE EXCEPTION 'username catalog: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','number','SearchPick','all','popular',0,false);
 IF jsonb_array_length(r->'rows')<>20 OR r->>'more'<>'true' THEN RAISE EXCEPTION 'catalog first page';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','number','SearchPick','all','popular',20,false);
 IF jsonb_array_length(r->'rows')<>3 OR r->>'more'<>'false' THEN RAISE EXCEPTION 'catalog second page';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','gift','Gift','all','popular',0,false);
 IF jsonb_array_length(r->'rows')<>2 OR r->'rows'->0->>'name'<>'GiftFixture' OR r->'rows'->1->>'name'<>'Gift' THEN RAISE EXCEPTION 'mixed recommendations: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','gift','Gift','all','price_desc',0,false);
 IF jsonb_array_length(r->'rows')<>2 OR r->'rows'->0->>'name'<>'Gift' THEN RAISE EXCEPTION 'mixed numeric price sorting';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','gift','Gift','auction','popular',0,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'Gift' THEN RAISE EXCEPTION 'auction-only filter';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','gift','Testnet','all','popular',0,false);
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'testnet leak';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','offchain','','all','popular',0,false);
 IF r->>'catalogClosed' IS DISTINCT FROM 'true' OR jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'offchain closure';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','offchain','','all','price_asc',0,true);
 IF jsonb_array_length(r->'rows')<>3 OR r->'rows'->0->>'name'<>'@GroupFixture' OR r::text LIKE '%SECRET%' THEN RAISE EXCEPTION 'offchain projection and sorting: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','offchain','group','supergroup','newest',0,true);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'@GroupFixture' THEN RAISE EXCEPTION 'offchain filter';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 IF public.v4_ops_customer_mini_app_browse('999998','gift','','auction','popular',0,false)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'auction allowlist';END IF;
 r:=public.v4_ops_customer_mini_app_browse('999998','gift','Gift','all','popular',0,false);
 IF jsonb_array_length(r->'rows')<>1 OR r->'rows'->0->>'name'<>'GiftFixture' THEN RAISE EXCEPTION 'mixed allowlist';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_limits SET requests=30,window_at=date_trunc('minute',clock_timestamp()) WHERE telegram_id='999998';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_browse('999998','username','','all','popular',0,false)<>jsonb_build_object('limited',true) THEN RAISE EXCEPTION 'catalog shared quota';END IF;
END $test$;
RESET ROLE;
-- Detail and precise consent use real existing watch RPCs. The official order
-- snapshot test double includes private fields to prove that none leave the wrapper.
CREATE OR REPLACE FUNCTION public.v4_offchain_order_snapshot(p_id text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $fixture$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'username',o.username,'price_nano',o.price_nano::text,
 'state',CASE WHEN o.username='mine' THEN 'delivery_review' ELSE o.state END,'created_at',o.created_at,'expires_at',o.expires_at,
 'side',CASE WHEN o.buyer_telegram_id=p_id THEN 'buyer' ELSE 'seller' END,
 'recipient_username',o.recipient_username,'buyer_wallet',o.buyer_wallet)),'[]'::jsonb)
 FROM public.v4_offchain_orders o WHERE o.buyer_telegram_id=p_id OR o.seller_telegram_id=p_id
$fixture$;
DO $test$ BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_detail(text,text,text,text,text,boolean)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_detail(text,text,text,text,text,boolean)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_detail(text,text,text,text,text,boolean)','EXECUTE') THEN RAISE EXCEPTION 'detail permissions';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','auctions','assets','orders','store'];
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_detail('999997','marketplace','product','20000000-0000-0000-0000-000000000001','watch_on',false)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'detail root isolation';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DELETE FROM v4_ops_private.customer_mini_app_limits WHERE telegram_id='444444';
SET LOCAL ROLE service_role;
DO $test$
DECLARE r jsonb; product constant text:='20000000-0000-0000-0000-000000000001';
BEGIN
 r:=public.v4_ops_customer_mini_app_release('999997','marketplace',0);
 IF r->>'detailActions' IS DISTINCT FROM 'true' OR r->>'catalogNavigation' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'detail capability';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','product',product,'precheck',false);
 IF r->>'detailState' IS DISTINCT FROM 'available' OR r->'rows'->0->>'amount' IS DISTINCT FROM '2' OR r->>'watchEnabled' IS DISTINCT FROM 'false' OR r->>'watchResult' IS NOT NULL THEN RAISE EXCEPTION 'fresh fixed detail: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','product','20000000-0000-0000-0000-000000000002','watch_on',false);
 IF r->>'detailState' IS DISTINCT FROM 'missing' OR r->>'watchEnabled' IS NOT NULL THEN RAISE EXCEPTION 'unverified price enabled watch';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','product',product,'watch_on',false);
 IF r->>'watchResult' IS DISTINCT FROM 'true' OR r->>'watchEnabled' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'explicit watch consent: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','product',product,'watch_on',false);
 IF r->>'watchEnabled' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'watch idempotency';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999996','marketplace','product',product,'watch_off',false);
 IF r->>'watchEnabled' IS DISTINCT FROM 'false' OR r->>'watchResult' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'watch isolation';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','product',product,'read',false);
 IF r->>'watchEnabled' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'another user removed watch';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','auction','30000000-0000-0000-0000-000000000001','precheck',false);
 IF r->>'detailState' IS DISTINCT FROM 'available' OR r->'rows'->0->>'status' IS DISTINCT FROM 'waiting_bid' THEN RAISE EXCEPTION 'auction detail';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','auction','30000000-0000-0000-0000-000000000002','read',false);
 IF r->>'detailState' IS DISTINCT FROM 'missing' THEN RAISE EXCEPTION 'testnet detail exposed';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','auction','30000000-0000-0000-0000-000000000003','read',false);
 IF r->>'detailState' IS DISTINCT FROM 'missing' THEN RAISE EXCEPTION 'held detail exposed';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','offchain','-1003','precheck',false);
 IF r->>'detailState' IS DISTINCT FROM 'closed' THEN RAISE EXCEPTION 'offchain gate';END IF;
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','offchain','-1003','precheck',true);
 IF r->>'detailState' IS DISTINCT FROM 'available' OR r::text LIKE '%SECRET%' OR r->'rows'->0->>'amount' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'offchain projection';END IF;
 r:=public.v4_ops_customer_mini_app_detail('555555','marketplace','offchain','-1003','precheck',true);
 IF r->>'detailState' IS DISTINCT FROM 'self' THEN RAISE EXCEPTION 'own listing precheck';END IF;
 r:=public.v4_ops_customer_mini_app_detail('444444','orders','order','10000000-0000-0000-0000-000000000001','read',false);
 IF r->>'detailState' IS DISTINCT FROM 'order' OR r->'rows'->0->>'status' IS DISTINCT FROM 'delivery_review' OR r::text LIKE '%PRIVATE%' THEN RAISE EXCEPTION 'owner order projection: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_release('444444','orders',0);
 IF r->'rows'->0->>'status' IS DISTINCT FROM 'delivery_review' OR r::text LIKE '%PRIVATE%' THEN RAISE EXCEPTION 'order list state synchronization';END IF;
 IF public.v4_ops_customer_mini_app_detail('999997','orders','order','10000000-0000-0000-0000-000000000001','read',false)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'private order detail bypass';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM v4_ops_private.customer_watches w JOIN v4_ops_private.customer_watch_alert_state s ON s.watch_id=w.id WHERE w.telegram_id='999997')<>1 THEN RAISE EXCEPTION 'duplicate consent';END IF;
END $test$;
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_detail('999997','marketplace','product','20000000-0000-0000-0000-000000000001','watch_off',false);
 IF r->>'watchResult' IS DISTINCT FROM 'true' OR r->>'watchEnabled' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'watch revoke';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_detail('999997','marketplace','auction','30000000-0000-0000-0000-000000000001','read',false)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'detail auction allowlist';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_limits SET requests=30,window_at=date_trunc('minute',clock_timestamp()) WHERE telegram_id='999997';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_detail('999997','marketplace','product','20000000-0000-0000-0000-000000000001','watch_on',false)<>jsonb_build_object('limited',true) THEN RAISE EXCEPTION 'detail quota bypass';END IF;
END $test$;
RESET ROLE;
-- Account overview and owned detail reuse the same release/identity/quota gate.
DO $test$ BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_account(text,text,text,text)','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_account(text,text,text,text)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_account(text,text,text,text)','EXECUTE') THEN RAISE EXCEPTION 'account permissions';END IF;
END $test$;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','store','auctions'];
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_account('444444','assets','summary',NULL)<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'account pilot gate';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET mode='public';
DELETE FROM v4_ops_private.customer_mini_app_limits WHERE telegram_id IN ('444444','555555');
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_account('444444','assets','summary',NULL);
 IF r->'account'<>jsonb_build_object('registered',2,'priced',1) THEN RAISE EXCEPTION 'own account counts: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_account('444444','assets','asset','-1001');
 IF r->'rows'->0->>'name'<>'@mine' OR r::text LIKE '%SECRET%' THEN RAISE EXCEPTION 'own asset detail: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_account('555555','assets','asset','-1001');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'foreign asset detail';END IF;
 r:=public.v4_ops_customer_mini_app_account('444444','store','asset','-1002');
 IF jsonb_array_length(r->'rows')<>0 THEN RAISE EXCEPTION 'unpriced store detail';END IF;
 r:=public.v4_ops_customer_mini_app_account('444444','assets','earnings',NULL);
 IF r->'account'<>'{"authorized":false}'::jsonb THEN RAISE EXCEPTION 'earnings without grant';END IF;
 r:=public.v4_ops_customer_mini_app_release('444444','assets',0);
 IF r->>'accountActions' IS DISTINCT FROM 'true' OR r->>'detailActions' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'account capability';END IF;
END $test$;
RESET ROLE;
-- The actual grant RPC is tested by the existing Growth suite. A transaction-
-- local double tests that this wrapper never leaks its private fields or history.
CREATE OR REPLACE FUNCTION public.v4_growth_bot_my_rewards(p_id text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fixture$
 SELECT CASE WHEN p_id='444444' THEN '{"available_nano":"1000000001","locked_nano":"0","ads_credited_nano":"5","wallet":"SECRET","credits":[{"claim_id":"SECRET"}]}'::jsonb END
$fixture$;
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_account('444444','assets','earnings',NULL);
 IF r->'account'<>jsonb_build_object('authorized',true,'availableNano','1000000001','lockedNano','0','adsCreditedNano','5') OR r::text LIKE '%SECRET%' THEN RAISE EXCEPTION 'reward aggregate projection: %',r;END IF;
 r:=public.v4_ops_customer_mini_app_account('555555','assets','earnings',NULL);
 IF r->'account'<>'{"authorized":false}'::jsonb THEN RAISE EXCEPTION 'reward identity isolation';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET pages=ARRAY['marketplace'];
SET LOCAL ROLE service_role;
DO $test$ DECLARE r jsonb; BEGIN
 r:=public.v4_ops_customer_mini_app_account('444444','marketplace','summary',NULL);
 IF r->'account'<>jsonb_build_object('registered',NULL,'priced',NULL) THEN RAISE EXCEPTION 'disabled page counts';END IF;
 IF public.v4_ops_customer_mini_app_account('444444','assets','asset','-1001')<>jsonb_build_object('denied',true) THEN RAISE EXCEPTION 'asset page denied';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_limits SET requests=30,window_at=date_trunc('minute',clock_timestamp()) WHERE telegram_id='444444';
SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.v4_ops_customer_mini_app_account('444444','marketplace','summary',NULL)<>jsonb_build_object('limited',true) THEN RAISE EXCEPTION 'account quota bypass';END IF;
END $test$;
RESET ROLE;
ROLLBACK;
