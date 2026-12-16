BEGIN;
-- Category-first read-only catalog. Existing Bot page identifiers and release policy remain unchanged.
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app_browse(p_id text,p_category text,p_query text,p_listing text,p_sort text,p_offset integer,p_offchain_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; allowed text[]; items jsonb:='[]'::jsonb; rows jsonb; more boolean;
 lang text; bucket timestamptz:=date_trunc('minute',clock_timestamp()); fixed_ok boolean; auction_ok boolean;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_category IS NULL OR p_category NOT IN ('username','number','gift','offchain')
 OR p_query IS NULL OR char_length(p_query)>100 OR p_query<>btrim(p_query) OR p_query ~ '[[:cntrl:]]'
 OR p_listing IS NULL OR p_sort IS NULL OR p_sort NOT IN ('popular','price_asc','price_desc','newest','ending')
 OR p_offset IS NULL OR p_offset<0 OR p_offset>180 OR p_offset%20<>0 OR p_offchain_enabled IS NULL
 OR (p_category='offchain' AND (p_listing NOT IN ('all','channel','supergroup') OR p_sort='ending'))
 OR (p_category<>'offchain' AND p_listing NOT IN ('all','fixed','auction')) THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton;
 IF NOT FOUND OR policy.mode='disabled' THEN RETURN '{"disabled":true}'::jsonb;END IF;
 SELECT ARRAY(SELECT p FROM unnest(ARRAY['marketplace','assets','orders','auctions','store']::text[]) WITH ORDINALITY AS a(p,ord) WHERE p=ANY(policy.pages) ORDER BY ord) INTO allowed;
 IF NOT ('marketplace'=ANY(allowed)) OR (p_listing='auction' AND NOT ('auctions'=ANY(allowed))) THEN RETURN '{"denied":true}'::jsonb;END IF;
 IF policy.mode<>'public' AND (CASE WHEN policy.mode='verified' THEN public.v4_ops_customer_lookup_context(p_id) ELSE public.v4_ops_customer_poll_context(p_id) END) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 -- Same identity and quota as legacy discovery, not a separate allowance.
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 SELECT public.v4_ops_customer_bot_language(p_id) INTO lang;
 IF p_category='offchain' THEN
  -- Only the Edge can supply the conjunction of the two EXISTING public catalog gates.
  IF NOT p_offchain_enabled THEN RETURN jsonb_build_object('ready',true,'pages',allowed,'language',coalesce(lang,'en'),'rows','[]'::jsonb,'more',false,'catalogNavigation',true,'catalogClosed',true);END IF;
  IF to_regprocedure('public.v4_offchain_catalog(text,integer)') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  -- Reuse the actual public projection, including current ownership, minimum price, group gate and operational holds.
  -- Four bounded public pages of 50; never read personal registration tables for the public catalog.
  WITH visible AS MATERIALIZED (
   SELECT x FROM generate_series(0,150,50) AS offsets(off) CROSS JOIN LATERAL jsonb_array_elements(public.v4_offchain_catalog(NULL,offsets.off)) t(x)
  ), filtered AS (
   SELECT DISTINCT ON (x->>'chat_id') x FROM visible
   WHERE x->>'chat_id' ~ '^-[1-9][0-9]{0,19}$' AND x->>'username' ~ '^[A-Za-z0-9_]{1,64}$'
   AND x->>'price_nano' ~ '^[1-9][0-9]{0,18}$' AND jsonb_typeof(x->'reserved')='boolean'
   AND coalesce(x->>'chat_type','channel') IN ('channel','supergroup')
   AND (p_listing='all' OR coalesce(x->>'chat_type','channel')=p_listing)
   AND (p_query='' OR strpos(lower('@'||(x->>'username')),lower(p_query))>0 OR strpos(lower(coalesce(x->>'title','')),lower(p_query))>0)
   ORDER BY x->>'chat_id',x->>'checked_at' DESC
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('source','offchain','sortAt',extract(epoch FROM (x->>'checked_at')::timestamptz),
    'row',jsonb_build_object('id',x->>'chat_id','name','@'||(x->>'username'),'category',coalesce(x->>'chat_type','channel'),
    'status',CASE WHEN (x->>'reserved')::boolean THEN 'reserved' ELSE 'listed' END,'amount',trim_scale((x->>'price_nano')::numeric/1000000000)::text,'updated',x->>'checked_at'))),'[]'::jsonb) INTO items FROM filtered;
 ELSE
  fixed_ok:=p_listing IN ('all','fixed');auction_ok:=p_listing IN ('all','auction') AND 'auctions'=ANY(allowed);
  IF (fixed_ok AND (to_regclass('public.products') IS NULL OR to_regclass('public.v4_manual_listing_versions') IS NULL))
   OR (auction_ok AND (to_regclass('public.v4_nft_auctions') IS NULL OR to_regclass('public.v4_nft_auction_bids') IS NULL)) THEN RETURN '{"ready":false}'::jsonb;END IF;
  IF fixed_ok THEN
   WITH candidates AS MATERIALIZED (
    SELECT p.id,p.nft_item_address,p.type::text category,p.created_at FROM public.products p
    WHERE p.status='listed' AND p.listing_kind='fixed_price' AND p.nft_item_address ~ '^0:[0-9a-f]{64}$' AND p.created_at<=clock_timestamp()
    AND (CASE WHEN p.type::text='phone_number' THEN 'number' ELSE p.type::text END)=p_category
    AND (p_query='' OR strpos(lower(btrim(p.name::text)),lower(p_query))>0 OR (char_length(p_query)>1 AND left(p_query,1)='@' AND p_category='username' AND strpos(lower(ltrim(btrim(p.name::text),'@')),lower(substr(p_query,2)))=1))
    ORDER BY p.created_at DESC,p.id LIMIT 200
   ), verified AS MATERIALIZED (SELECT c.*,v4_ops_private.customer_watch_fixed(c.nft_item_address) item FROM candidates c)
   SELECT coalesce(jsonb_agg(jsonb_build_object('source','fixed','sortAt',extract(epoch FROM v.created_at),
    'row',jsonb_build_object('id',v.id,'name',v.item->>'name','category',v.category,'amount',v.item->>'amount','status','listed','updated',v.item->>'at'))),'[]'::jsonb) INTO items
   FROM verified v WHERE v.item->>'id'=v.id::text AND v4_ops_private.customer_watch_auction(v.nft_item_address) IS NULL;
  END IF;
  IF auction_ok THEN
   WITH candidates AS MATERIALIZED (
    SELECT a.id,a.nft_address,a.asset_type,a.ends_at,a.observed_at,a.started_at FROM public.v4_nft_auctions a
    WHERE a.network_global_id=-239 AND a.public_visible AND NOT a.operations_hold AND a.state IN ('active','waiting_bid')
    AND a.observed_at BETWEEN extract(epoch FROM clock_timestamp())-120 AND extract(epoch FROM clock_timestamp())
    AND (CASE WHEN a.asset_type::text='phone_number' THEN 'number' ELSE a.asset_type::text END)=p_category
    AND (p_query='' OR strpos(lower(btrim(a.title)),lower(p_query))>0 OR (char_length(p_query)>1 AND left(p_query,1)='@' AND p_category='username' AND strpos(lower(ltrim(btrim(a.title),'@')),lower(substr(p_query,2)))=1))
    ORDER BY a.ends_at ASC NULLS LAST,a.id LIMIT 200
   ), verified AS MATERIALIZED (SELECT c.*,v4_ops_private.customer_watch_auction(c.nft_address) item FROM candidates c)
   SELECT items||coalesce(jsonb_agg(jsonb_build_object('source','auction','sortAt',v.started_at,'endAt',v.ends_at,
    'row',jsonb_build_object('id',v.id,'name',v.item->>'name','category',v.asset_type,'amount',v.item->>'amount','status',v.item->>'state','updated',to_timestamp(v.observed_at)::text,'ends',CASE WHEN v.ends_at IS NOT NULL THEN to_timestamp(v.ends_at)::text END))),'[]'::jsonb) INTO items
   FROM verified v WHERE v.item->>'id'=v.id::text AND v4_ops_private.customer_watch_fixed(v.nft_address) IS NULL;
  END IF;
 END IF;
 -- Popular fallback uses real recency and auction deadlines, alternating sources when both have stock.
 -- No synthetic engagement score, view count, or claimed completed-sale history.
 WITH facts AS (
  SELECT x->'row' row_data,x->>'source' source,(x->>'sortAt')::numeric recent,(x->>'endAt')::numeric ending,
   (x->'row'->>'amount')::numeric amount FROM jsonb_array_elements(items) x
 ), ranked AS (
  SELECT *,row_number() OVER(PARTITION BY source ORDER BY CASE WHEN source='auction' THEN ending END ASC NULLS LAST,recent DESC NULLS LAST,row_data->>'id') source_rank FROM facts
 ), ordered AS (
  SELECT row_data,row_number() OVER(ORDER BY
   CASE WHEN p_sort='popular' THEN source_rank END,
   CASE WHEN p_sort='price_asc' THEN amount END ASC NULLS LAST,
   CASE WHEN p_sort='price_desc' THEN amount END DESC NULLS LAST,
   CASE WHEN p_sort='newest' THEN recent END DESC NULLS LAST,
   CASE WHEN p_sort='ending' THEN ending END ASC NULLS LAST,
   CASE source WHEN 'fixed' THEN 0 WHEN 'auction' THEN 1 ELSE 2 END,source_rank,row_data->>'id') ord FROM ranked
 ), page AS (SELECT row_data,ord FROM ordered ORDER BY ord LIMIT 21 OFFSET p_offset)
 SELECT coalesce(jsonb_agg(row_data ORDER BY ord),'[]'::jsonb) INTO rows FROM page;
 more:=jsonb_array_length(rows)>20;
 IF more THEN rows:=rows-20;END IF;
 RETURN jsonb_build_object('ready',true,'pages',allowed,'language',coalesce(lang,'en'),'rows',rows,'more',more AND p_offset<180,'catalogNavigation',true,'catalogClosed',false);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_browse(text,text,text,text,text,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_browse(text,text,text,text,text,integer,boolean) TO service_role;
-- Advertise capability on a successful old request only after this increment is installed.
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app_release(p_id text,p_page text,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE r jsonb;
BEGIN
 r:=v4_ops_private.customer_mini_app_release_view(p_id,p_page,p_offset,'','all');
 IF r->>'ready'='true' AND (r->'pages') ? 'marketplace' THEN RETURN r||jsonb_build_object('catalogNavigation',true);END IF;
 RETURN r;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) TO service_role;
COMMIT;
