BEGIN;
-- Mini App account data is scoped to the signed Telegram sender. A wallet
-- connection is a client transport only; this RPC never creates wallet authority.
CREATE FUNCTION public.v4_ops_customer_mini_app_account(p_id text,p_page text,p_view text,p_item text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; allowed text[]; bucket timestamptz:=date_trunc('minute',clock_timestamp());
 lang text; row_data jsonb; account_data jsonb; rewards jsonb; registered bigint; priced bigint;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','assets','orders','auctions','store')
 OR p_view IS NULL OR p_view NOT IN ('summary','earnings','asset')
 OR (p_view='asset' AND (p_page NOT IN ('assets','store') OR p_item IS NULL OR p_item !~ '^-[1-9][0-9]{0,19}$'))
 OR (p_view<>'asset' AND p_item IS NOT NULL) THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton;
 IF NOT FOUND OR policy.mode='disabled' THEN RETURN '{"disabled":true}'::jsonb;END IF;
 SELECT ARRAY(SELECT p FROM unnest(ARRAY['marketplace','assets','orders','auctions','store']::text[]) WITH ORDINALITY AS a(p,ord) WHERE p=ANY(policy.pages) ORDER BY ord) INTO allowed;
 IF NOT (p_page=ANY(allowed)) THEN RETURN '{"denied":true}'::jsonb;END IF;
 IF policy.mode<>'public' AND (CASE WHEN policy.mode='verified' THEN public.v4_ops_customer_lookup_context(p_id) ELSE public.v4_ops_customer_poll_context(p_id) END) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 SELECT public.v4_ops_customer_bot_language(p_id) INTO lang;
 IF p_view='summary' THEN
  IF ('assets'=ANY(allowed) OR 'store'=ANY(allowed)) AND to_regclass('public.v4_offchain_channels') IS NOT NULL THEN
   SELECT count(*),count(*) FILTER(WHERE c.price_nano IS NOT NULL) INTO registered,priced FROM public.v4_offchain_channels c WHERE c.seller_telegram_id=p_id;
  END IF;
  account_data:=jsonb_build_object('registered',CASE WHEN 'assets'=ANY(allowed) THEN registered END,'priced',CASE WHEN 'store'=ANY(allowed) THEN priced END);
 ELSIF p_view='earnings' THEN
  -- Existing explicit, short-lived Bot read consent rechecks the website session,
  -- TON proof and exact Telegram/wallet pair. Do not turn initData into consent.
  IF to_regprocedure('public.v4_growth_bot_my_rewards(text)') IS NOT NULL THEN
   rewards:=public.v4_growth_bot_my_rewards(p_id);
  END IF;
  IF rewards IS NOT NULL AND rewards->>'available_nano' ~ '^[0-9]{1,40}$'
   AND rewards->>'locked_nano' ~ '^[0-9]{1,40}$' AND rewards->>'ads_credited_nano' ~ '^[0-9]{1,40}$' THEN
   account_data:=jsonb_build_object('authorized',true,'availableNano',rewards->>'available_nano','lockedNano',rewards->>'locked_nano','adsCreditedNano',rewards->>'ads_credited_nano');
  ELSE account_data:='{"authorized":false}'::jsonb;END IF;
 ELSE
  IF to_regclass('public.v4_offchain_channels') IS NULL THEN RETURN '{"ready":false}'::jsonb;END IF;
  SELECT jsonb_build_object('id',c.chat_id,'name','@'||c.username,'category',coalesce(to_jsonb(c)->>'chat_type','channel'),
    'status',c.state,'amount',CASE WHEN c.price_nano IS NOT NULL THEN trim_scale(c.price_nano::numeric/1000000000)::text END,'updated',c.checked_at::text)
   INTO row_data FROM public.v4_offchain_channels c WHERE c.chat_id=p_item AND c.seller_telegram_id=p_id
    AND (p_page='assets' OR c.price_nano IS NOT NULL);
 END IF;
 RETURN jsonb_build_object('ready',true,'pages',allowed,'language',coalesce(lang,'en'),'rows',CASE WHEN row_data IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(row_data) END,
 'more',false,'accountActions',true,'account',account_data);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_account(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_account(text,text,text,text) TO service_role;
-- Keep both old detail and four-category feature advertisements.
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
  RETURN r||jsonb_build_object('detailActions',true,'accountActions',true);
 END IF;
 RETURN r;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) TO service_role;
COMMIT;
