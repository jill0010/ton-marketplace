BEGIN;
-- Incremental discovery; keep the installed RPC signatures and one quota/policy.
-- Private invoker helper cannot be called by untrusted or service_role clients.
CREATE FUNCTION v4_ops_private.customer_mini_app_projection(p_id text,p_page text,p_offset integer,p_public boolean,p_lookup boolean,p_query text,p_category text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE rows jsonb;lang text;bucket timestamptz:=date_trunc('minute',clock_timestamp());more boolean;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','assets','orders','auctions','store')
 OR p_public IS NULL OR p_lookup IS NULL OR p_offset IS NULL OR p_offset<0 OR p_offset>180 OR p_offset%20<>0
 OR p_query IS NULL OR char_length(p_query)>100 OR p_query<>btrim(p_query) OR p_query ~ '[[:cntrl:]]'
 OR p_category IS NULL OR p_category NOT IN ('all','username','number','gift')
 OR (p_page NOT IN ('marketplace','auctions') AND (p_query<>'' OR p_category<>'all')) THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 -- Preserve the same public / verified lookup / root pilot boundary as the Bot.
 IF NOT p_public AND (CASE WHEN p_lookup THEN public.v4_ops_customer_lookup_context(p_id) ELSE public.v4_ops_customer_poll_context(p_id) END) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 SELECT public.v4_ops_customer_bot_language(p_id) INTO lang;
 IF p_page='marketplace' THEN
  IF to_regclass('public.products') IS NULL OR to_regclass('public.v4_manual_listing_versions') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  -- Bound the recent candidate scan. Recheck each price version and escrow proof, and suppress ambiguous cross-market assets.
  WITH candidates AS MATERIALIZED (
   SELECT p.id,p.nft_item_address,p.type::text AS category,p.created_at
   FROM public.products p WHERE p.status='listed' AND p.listing_kind='fixed_price' AND p.nft_item_address ~ '^0:[0-9a-f]{64}$'
   AND p.created_at<=clock_timestamp()
   AND (p_query='' OR strpos(lower(btrim(p.name::text)),lower(p_query))>0 OR
        (char_length(p_query)>1 AND left(p_query,1)='@' AND p.type::text='username' AND strpos(lower(ltrim(btrim(p.name::text),'@')),lower(substr(p_query,2)))=1))
   AND (p_category='all' OR (CASE WHEN p.type::text='phone_number' THEN 'number' ELSE p.type::text END)=p_category)
   ORDER BY p.created_at DESC,p.id LIMIT 200
  ), verified AS MATERIALIZED (
   SELECT c.*,v4_ops_private.customer_watch_fixed(c.nft_item_address) AS item FROM candidates c
  )
  SELECT coalesce(jsonb_agg(q.row_data ORDER BY q.created_at DESC,q.id),'[]'::jsonb) INTO rows FROM (
   SELECT v.id,v.created_at,jsonb_build_object('id',v.id,'name',v.item->>'name','category',v.category,'amount',v.item->>'amount','status','listed','updated',v.item->>'at') AS row_data
   FROM verified v WHERE v.item->>'id'=v.id::text AND v4_ops_private.customer_watch_auction(v.nft_item_address) IS NULL
   ORDER BY v.created_at DESC,v.id LIMIT 21 OFFSET p_offset
  ) q;
 ELSIF p_page='auctions' THEN
  IF to_regclass('public.v4_nft_auctions') IS NULL OR to_regclass('public.v4_nft_auction_bids') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  WITH candidates AS MATERIALIZED (
   SELECT a.id,a.nft_address,a.asset_type,a.ends_at,a.observed_at
   FROM public.v4_nft_auctions a WHERE a.network_global_id=-239 AND a.public_visible AND NOT a.operations_hold
   AND a.state IN ('active','waiting_bid') AND a.observed_at BETWEEN extract(epoch FROM clock_timestamp())-120 AND extract(epoch FROM clock_timestamp())
   AND (p_query='' OR strpos(lower(btrim(a.title)),lower(p_query))>0 OR
        (char_length(p_query)>1 AND left(p_query,1)='@' AND a.asset_type::text='username' AND strpos(lower(ltrim(btrim(a.title),'@')),lower(substr(p_query,2)))=1))
   AND (p_category='all' OR (CASE WHEN a.asset_type::text='phone_number' THEN 'number' ELSE a.asset_type::text END)=p_category)
   ORDER BY a.ends_at ASC NULLS LAST,a.id LIMIT 200
  ), verified AS MATERIALIZED (
   SELECT c.*,v4_ops_private.customer_watch_auction(c.nft_address) AS item FROM candidates c
  )
  SELECT coalesce(jsonb_agg(q.row_data ORDER BY q.ends_at ASC NULLS LAST,q.id),'[]'::jsonb) INTO rows FROM (
   SELECT v.id,v.ends_at,jsonb_build_object('id',v.id,'name',v.item->>'name','category',v.asset_type,'amount',v.item->>'amount','status',v.item->>'state',
      'updated',to_timestamp(v.observed_at)::text,'ends',CASE WHEN v.ends_at IS NOT NULL THEN to_timestamp(v.ends_at)::text END) AS row_data
   FROM verified v WHERE v.item->>'id'=v.id::text AND v4_ops_private.customer_watch_fixed(v.nft_address) IS NULL
   ORDER BY v.ends_at ASC NULLS LAST,v.id LIMIT 21 OFFSET p_offset
  ) q;
 ELSIF p_page IN ('assets','store') THEN
  IF to_regclass('public.v4_offchain_channels') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  -- Direct Telegram registration only, never expand to other accounts linked to a wallet.
  -- A historic saved record is not a current ownership proof.
  SELECT coalesce(jsonb_agg(q.row_data ORDER BY q.updated_at DESC,q.chat_id),'[]'::jsonb) INTO rows FROM (
   SELECT c.chat_id,c.updated_at,jsonb_build_object('id',c.chat_id,'name','@'||c.username,'category',coalesce(to_jsonb(c)->>'chat_type','channel'),
     'status',c.state,'amount',CASE WHEN c.price_nano IS NOT NULL THEN trim_scale(c.price_nano::numeric/1000000000)::text END,
     'updated',c.checked_at::text) AS row_data
   FROM public.v4_offchain_channels c WHERE c.seller_telegram_id=p_id AND (p_page='assets' OR c.price_nano IS NOT NULL)
   ORDER BY c.updated_at DESC,c.chat_id LIMIT 21 OFFSET p_offset
  ) q;
 ELSE
  IF to_regclass('public.v4_offchain_orders') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  -- No recipient, wallet, chain evidence, counterparty, payout or support identifiers leave the RPC.
  SELECT coalesce(jsonb_agg(q.row_data ORDER BY q.created_at DESC,q.id),'[]'::jsonb) INTO rows FROM (
   SELECT o.id,o.created_at,jsonb_build_object('id',o.id,'name','@'||o.username,'category','offchain_order',
     'status',CASE WHEN o.state='reserved' AND o.expires_at<=clock_timestamp() THEN 'expired' ELSE o.state END,
     'side',CASE WHEN o.buyer_telegram_id=p_id THEN 'buyer' ELSE 'seller' END,
     'amount',trim_scale(o.price_nano::numeric/1000000000)::text,'updated',o.created_at::text) AS row_data
   FROM public.v4_offchain_orders o WHERE o.buyer_telegram_id=p_id OR o.seller_telegram_id=p_id
   ORDER BY o.created_at DESC,o.id LIMIT 21 OFFSET p_offset
  ) q;
 END IF;
 more:=jsonb_array_length(rows)>20;
 IF more THEN rows:=rows-20;END IF;
 RETURN jsonb_build_object('ready',true,'language',coalesce(lang,'en'),'rows',rows,'more',more AND p_offset<180);
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.customer_mini_app_projection(text,text,integer,boolean,boolean,text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app(p_id text,p_page text,p_offset integer,p_public boolean,p_lookup boolean)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT v4_ops_private.customer_mini_app_projection(p_id,p_page,p_offset,p_public,p_lookup,'','all')
$fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean) TO service_role;

-- One authoritative policy evaluation for legacy and discovery calls.
CREATE FUNCTION v4_ops_private.customer_mini_app_release_view(p_id text,p_page text,p_offset integer,p_query text,p_category text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; allowed text[]; result jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL
 OR p_page NOT IN ('marketplace','assets','orders','auctions','store')
 OR p_offset IS NULL OR p_offset<0 OR p_offset>180 OR p_offset%20<>0
 OR p_query IS NULL OR char_length(p_query)>100 OR p_query<>btrim(p_query) OR p_query ~ '[[:cntrl:]]'
 OR p_category IS NULL OR p_category NOT IN ('all','username','number','gift')
 OR (p_page NOT IN ('marketplace','auctions') AND (p_query<>'' OR p_category<>'all')) THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton;
 IF NOT FOUND OR policy.mode='disabled' THEN RETURN '{"disabled":true}'::jsonb;END IF;
 SELECT ARRAY(SELECT p FROM unnest(ARRAY['marketplace','assets','orders','auctions','store']::text[]) WITH ORDINALITY AS a(p,ord) WHERE p=ANY(policy.pages) ORDER BY ord) INTO allowed;
 IF NOT p_page=ANY(allowed) THEN RETURN '{"denied":true}'::jsonb;END IF;
 IF p_query='' AND p_category='all' THEN
  result:=public.v4_ops_customer_mini_app(p_id,p_page,p_offset,policy.mode='public',policy.mode='verified');
 ELSE
  result:=v4_ops_private.customer_mini_app_projection(p_id,p_page,p_offset,policy.mode='public',policy.mode='verified',p_query,p_category);
 END IF;
 IF result->>'ready'='true' THEN RETURN result||jsonb_build_object('pages',allowed,'discovery',p_page IN ('marketplace','auctions'));END IF;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.customer_mini_app_release_view(text,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app_release(p_id text,p_page text,p_offset integer)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $fn$
 SELECT v4_ops_private.customer_mini_app_release_view(p_id,p_page,p_offset,'','all')
$fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) TO service_role;
CREATE FUNCTION public.v4_ops_customer_mini_app_discover(p_id text,p_page text,p_offset integer,p_query text,p_category text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_page IS NULL OR p_page NOT IN ('marketplace','auctions') THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 RETURN v4_ops_private.customer_mini_app_release_view(p_id,p_page,p_offset,p_query,p_category);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_discover(text,text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_discover(text,text,integer,text,text) TO service_role;
COMMIT;
