BEGIN;
-- Fresh single-item projection and explicit NFT watch consent; no transaction or wallet authority.
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app_detail(p_id text,p_page text,p_source text,p_item text,p_action text,p_offchain_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; allowed text[]; bucket timestamptz:=date_trunc('minute',clock_timestamp());
 lang text; item jsonb; row_data jsonb; v_nft_address text; category text; observed bigint; target uuid;
 state text:='missing'; watch_id uuid; watch_enabled boolean; watch_result boolean; status text;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','auctions','orders')
 OR p_source IS NULL OR p_source NOT IN ('product','auction','offchain','order')
 OR p_action IS NULL OR p_action NOT IN ('read','precheck','watch_on','watch_off') OR p_item IS NULL OR p_offchain_enabled IS NULL
 OR (p_source='offchain' AND p_item !~ '^-[1-9][0-9]{0,19}$')
 OR (p_source<>'offchain' AND p_item !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 OR (p_page='orders')<>(p_source='order') OR (p_page='auctions' AND p_source<>'auction')
 OR (p_source='order' AND p_action<>'read') OR (p_action IN ('watch_on','watch_off') AND p_source NOT IN ('product','auction'))
 THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton;
 IF NOT FOUND OR policy.mode='disabled' THEN RETURN '{"disabled":true}'::jsonb;END IF;
 SELECT ARRAY(SELECT p FROM unnest(ARRAY['marketplace','assets','orders','auctions','store']::text[]) WITH ORDINALITY AS a(p,ord) WHERE p=ANY(policy.pages) ORDER BY ord) INTO allowed;
 IF NOT (p_page=ANY(allowed)) OR (p_source='auction' AND NOT ('auctions'=ANY(allowed))) THEN RETURN '{"denied":true}'::jsonb;END IF;
 IF policy.mode<>'public' AND (CASE WHEN policy.mode='verified' THEN public.v4_ops_customer_lookup_context(p_id) ELSE public.v4_ops_customer_poll_context(p_id) END) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 -- Share existing identity-bound rate limit, including explicit watch mutations.
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 SELECT public.v4_ops_customer_bot_language(p_id) INTO lang;
 IF p_source='product' THEN
  IF to_regclass('public.products') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  target:=p_item::uuid;
  SELECT p.nft_item_address,p.type::text INTO v_nft_address,category FROM public.products p WHERE p.id=target;
  item:=v4_ops_private.customer_watch_fixed(v_nft_address);
  IF v_nft_address ~ '^0:[0-9a-f]{64}$' AND item->>'id'=p_item AND v4_ops_private.customer_watch_auction(v_nft_address) IS NULL THEN
   row_data:=jsonb_build_object('id',p_item,'name',item->>'name','status','listed','category',category,'amount',item->>'amount','updated',item->>'at');
   state:='available';
  END IF;
 ELSIF p_source='auction' THEN
  IF to_regclass('public.v4_nft_auctions') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  target:=p_item::uuid;
  SELECT a.nft_address,a.asset_type,a.observed_at INTO v_nft_address,category,observed FROM public.v4_nft_auctions a WHERE a.id=target AND a.network_global_id=-239;
  item:=v4_ops_private.customer_watch_auction(v_nft_address);
  IF v_nft_address ~ '^0:[0-9a-f]{64}$' AND item->>'id'=p_item AND v4_ops_private.customer_watch_fixed(v_nft_address) IS NULL THEN
   row_data:=jsonb_build_object('id',p_item,'name',item->>'name','status',item->>'state','category',category,'amount',item->>'amount',
    'updated',to_timestamp(observed)::text,'ends',CASE WHEN item->>'ends' IS NOT NULL THEN to_timestamp((item->>'ends')::bigint)::text END);
   state:='available';
  END IF;
 ELSIF p_source='offchain' THEN
  IF NOT p_offchain_enabled THEN state:='closed';
  ELSIF to_regprocedure('public.v4_offchain_catalog(text,integer)') IS NULL THEN RETURN '{"ready":false}'::jsonb;
  ELSE
   SELECT x INTO item FROM jsonb_array_elements(public.v4_offchain_catalog(p_item,0)) t(x)
    WHERE x->>'chat_id'=p_item AND x->>'username' ~ '^[A-Za-z0-9_]{1,64}$' AND x->>'price_nano' ~ '^[1-9][0-9]{0,18}$'
     AND jsonb_typeof(x->'reserved')='boolean' AND coalesce(x->>'chat_type','channel') IN ('channel','supergroup') LIMIT 1;
   IF item IS NOT NULL THEN
    state:=CASE WHEN (item->>'reserved')::boolean THEN 'reserved' WHEN EXISTS(SELECT 1 FROM public.v4_offchain_channels c WHERE c.chat_id=p_item AND c.seller_telegram_id=p_id) THEN 'self' ELSE 'available' END;
    row_data:=jsonb_build_object('id',p_item,'name','@'||(item->>'username'),'status',CASE WHEN (item->>'reserved')::boolean THEN 'reserved' ELSE 'listed' END,
     'category',coalesce(item->>'chat_type','channel'),'amount',trim_scale((item->>'price_nano')::numeric/1000000000)::text,'updated',item->>'checked_at');
   END IF;
  END IF;
 ELSE
  -- Reuse the existing authoritative customer order snapshot (including delivery
  -- state), restrict to exact owned ID again, and never return counterparty data,
  -- recipient identifiers, payment references, or testnet evidence blobs.
  IF to_regprocedure('public.v4_offchain_order_snapshot(text)') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  IF NOT EXISTS(SELECT 1 FROM public.v4_offchain_orders o WHERE o.id=p_item::uuid AND (o.buyer_telegram_id=p_id OR o.seller_telegram_id=p_id)) THEN RETURN '{"denied":true}'::jsonb;END IF;
  SELECT x INTO item FROM jsonb_array_elements(public.v4_offchain_order_snapshot(p_id)) t(x) WHERE x->>'id'=p_item LIMIT 1;
  IF item IS NOT NULL AND item->>'username' ~ '^[A-Za-z0-9_]{1,64}$' AND item->>'price_nano' ~ '^[1-9][0-9]{0,18}$' AND item->>'side' IN ('buyer','seller') THEN
   status:=CASE WHEN item->>'state' IN ('reserved','cancelled','expired','invalidated','pilot_locked','awaiting_delivery','cancel_review','delivery_review','refund_review','disputed','settled','refunded','split_settled') THEN item->>'state' ELSE 'unknown' END;
   row_data:=jsonb_build_object('id',p_item,'name','@'||(item->>'username'),'category','offchain_order','status',status,'side',item->>'side',
    'amount',trim_scale((item->>'price_nano')::numeric/1000000000)::text,'updated',coalesce(item->>'observed_at',item->>'created_at'),
    'ends',CASE WHEN status='reserved' THEN item->>'expires_at' END);
   state:='order';
  END IF;
 END IF;
 -- Exact NFT identity is resolved on the server, never accepted as a client hash.
 -- Reuse the existing consent function so the Bot shares its quota/dedup/outbox.
 IF p_source IN ('product','auction') AND row_data IS NOT NULL AND v_nft_address ~ '^0:[0-9a-f]{64}$' THEN
  IF to_regprocedure('public.v4_ops_customer_watch_alert_set(text,boolean,text,uuid,text)') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  -- Serialize consent and readback with the same lock used by the Bot RPC.
  PERFORM pg_advisory_xact_lock(hashtextextended('customer-watch:'||p_id,0));
  SELECT w.id INTO watch_id FROM v4_ops_private.customer_watches w WHERE w.telegram_id=p_id AND w.nft=v_nft_address;
  IF p_action='watch_on' THEN
   watch_result:=public.v4_ops_customer_watch_alert_set(p_id,true,p_source,target,encode(sha256(convert_to(v_nft_address,'UTF8')),'hex'));
  ELSIF p_action='watch_off' THEN
   watch_result:=watch_id IS NULL OR public.v4_ops_customer_watch_alert_set(p_id,false,'watch',watch_id,NULL);
  END IF;
  SELECT EXISTS(SELECT 1 FROM v4_ops_private.customer_watches w JOIN v4_ops_private.customer_watch_alert_state s ON s.watch_id=w.id WHERE w.telegram_id=p_id AND w.nft=v_nft_address) INTO watch_enabled;
 END IF;
 RETURN jsonb_build_object('ready',true,'pages',allowed,'language',coalesce(lang,'en'),'rows',CASE WHEN row_data IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(row_data) END,'more',false,
  'detailActions',true,'detailState',state,'watchEnabled',watch_enabled,'watchResult',watch_result);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_detail(text,text,text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_detail(text,text,text,text,text,boolean) TO service_role;
-- A new frontend keeps its previous read-only detail until its initial successful
-- request explicitly advertises the installed SQL + Edge capability.
CREATE OR REPLACE FUNCTION public.v4_ops_customer_mini_app_release(p_id text,p_page text,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE r jsonb; snap jsonb; projected jsonb;
BEGIN
 r:=v4_ops_private.customer_mini_app_release_view(p_id,p_page,p_offset,'','all');
 IF r->>'ready'='true' THEN
  -- Enrich only already-authorized order rows with the existing official snapshot.
  IF p_page='orders' AND to_regprocedure('public.v4_offchain_order_snapshot(text)') IS NOT NULL THEN
   snap:=public.v4_offchain_order_snapshot(p_id);
   SELECT coalesce(jsonb_agg(CASE WHEN o.x IS NULL THEN q.x ELSE q.x||jsonb_build_object(
    'status',CASE WHEN o.x->>'state' IN ('reserved','cancelled','expired','invalidated','pilot_locked','awaiting_delivery','cancel_review','delivery_review','refund_review','disputed','settled','refunded','split_settled') THEN o.x->>'state' ELSE 'unknown' END,
    'updated',coalesce(o.x->>'observed_at',o.x->>'created_at',q.x->>'updated')) END ORDER BY q.ord),'[]'::jsonb)
    INTO projected FROM jsonb_array_elements(r->'rows') WITH ORDINALITY q(x,ord)
    LEFT JOIN LATERAL (SELECT x FROM jsonb_array_elements(snap) t(x) WHERE x->>'id'=q.x->>'id' LIMIT 1) o ON true;
   r:=r||jsonb_build_object('rows',projected);
  END IF;
  IF (r->'pages') ? 'marketplace' THEN r:=r||jsonb_build_object('catalogNavigation',true);END IF;
  RETURN r||jsonb_build_object('detailActions',true);
 END IF;
 RETURN r;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) TO service_role;
COMMIT;
