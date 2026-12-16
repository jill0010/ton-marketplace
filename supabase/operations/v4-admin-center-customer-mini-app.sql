BEGIN;
-- Dedicated read projection; identity is asserted ONLY by the signature-verifying Edge handler.
-- No wallet linkage, order/payment mutation, or direct browser access.
CREATE TABLE v4_ops_private.customer_mini_app_limits(
 telegram_id text PRIMARY KEY CHECK(telegram_id ~ '^[1-9][0-9]{0,15}$'),
 window_at timestamptz NOT NULL,requests integer NOT NULL CHECK(requests BETWEEN 1 AND 30)
);
ALTER TABLE v4_ops_private.customer_mini_app_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_mini_app_limits FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_customer_mini_app(p_id text,p_page text,p_offset integer,p_public boolean,p_lookup boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rows jsonb;lang text;bucket timestamptz:=date_trunc('minute',clock_timestamp());more boolean;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','assets','orders','auctions','store')
 OR p_public IS NULL OR p_lookup IS NULL OR p_offset IS NULL OR p_offset<0 OR p_offset>180 OR p_offset%20<>0 THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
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
   AND p.created_at<=clock_timestamp() ORDER BY p.created_at DESC,p.id LIMIT 200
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
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app(text,text,integer,boolean,boolean) TO service_role;
COMMIT;
