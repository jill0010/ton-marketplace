BEGIN;
-- Existing official-channel policy and send-time authorization remain in force.
-- Two-hour bounded recovery, never earlier than the latest explicit enablement.
CREATE OR REPLACE FUNCTION v4_ops_private.trade_broadcast_candidates(p_since timestamptz) RETURNS TABLE(event_key text,product_id uuid,amount_nano numeric,event_at timestamptz,kind text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF to_regclass('public.v4_trade_order_ledger') IS NULL OR to_regclass('public.v4_manual_listing_versions') IS NULL OR to_regclass('public.products') IS NULL THEN RETURN;END IF;
 RETURN QUERY EXECUTE $q$
 SELECT 'fixed-sale:'||l.source_order_id,p.id,l.verified_sale_nano,l.evidence_observed_at,'sale'::text
 FROM public.v4_trade_order_ledger l JOIN public.products p ON p.id::text=l.listing_ref
 WHERE l.source='fixed' AND l.network_global_id=-239 AND l.accounting_state='verified_mainnet_sale' AND l.currency='GRAM' AND l.verified_sale_nano>0 AND l.evidence_observed_at>=$1
 UNION ALL
 SELECT 'manual-listing:'||v.product_id::text,p.id,v.price_nano,v.admitted_at,'listing'::text
 FROM public.v4_manual_listing_versions v JOIN public.products p ON p.id=v.product_id
 WHERE v.version=1 AND v.currency='GRAM' AND p.status='listed' AND p.delivery_mode='manual' AND p.listing_kind='fixed_price' AND p.currency IN ('TON','GRAM') AND p.price*1000000000=v.price_nano AND p.nft_item_address IS NOT DISTINCT FROM v.nft_address AND v.admitted_at>=$1
 AND NOT EXISTS(SELECT 1 FROM public.v4_manual_listing_versions later WHERE later.product_id=v.product_id AND later.version>v.version)
 UNION ALL
 -- V3 mainnet escrow publication has already checked the exact product, NFT,
 -- seller, escrow and mainnet ownership before inserting this catalog row.
 -- This is a publication event, not a sale or a new on-chain verification.
 SELECT 'escrow-listing:'||p.id::text,p.id,p.price*1000000000,p.created_at,'listing'::text
 FROM public.products p
 WHERE p.status='listed' AND p.chain_status='escrowed' AND p.delivery_mode='escrow'
 AND p.listing_kind='fixed_price' AND p.currency IN ('TON','GRAM')
 AND p.price>0 AND p.price*1000000000=trunc(p.price*1000000000)
 AND p.marketplace_contract_address='0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5'
 AND p.product_metadata->>'v3_mainnet_marketplace_address'='EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg'
 AND p.marketplace_product_id>0 AND p.marketplace_product_id=trunc(p.marketplace_product_id)
 AND p.marketplace_query_id>0 AND p.marketplace_query_id=trunc(p.marketplace_query_id)
 AND p.escrow_id>0 AND p.escrow_id=trunc(p.escrow_id)
 AND p.product_metadata->>'v3_mainnet_product_id'=p.marketplace_product_id::text
 AND p.nft_item_address ~ '^0:[0-9a-f]{64}
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_tick() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.trade_broadcast_policy;c v4_ops_private.customer_bot_policy;m v4_ops_private.members;b v4_ops_private.bot_bindings;e record;q uuid;amount text;en text;zh text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 SELECT * INTO STRICT c FROM v4_ops_private.customer_bot_policy WHERE singleton;
 IF NOT p.enabled OR NOT c.official_enabled OR c.channel_id IS NULL THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE state='pending' AND created_at>clock_timestamp()-interval '10 minutes') THEN RETURN false;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE is_root AND active AND (expires_at IS NULL OR expires_at>clock_timestamp()) LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO b FROM v4_ops_private.bot_bindings x JOIN v4_ops_private.bot_expected_ids z ON z.wallet=x.wallet AND z.telegram_id=x.telegram_id AND z.member_revision=x.member_revision WHERE x.wallet=m.wallet AND x.actor=m.actor AND x.member_revision=m.revision;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO e FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_events y WHERE y.event_key=x.event_key) ORDER BY x.event_at,x.event_key LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 amount:=trim_scale(e.amount_nano/1000000000)::text;
 en:=CASE e.kind WHEN 'sale' THEN 'Verified mainnet sale: ' ELSE 'New marketplace listing: ' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 zh:=CASE e.kind WHEN 'sale' THEN '主网真实成交已核验：' ELSE '商城新商品上架：' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh)
 VALUES(gen_random_uuid(),'official_announcement',m.actor,m.wallet,m.revision,b.binding_id,c.revision,c.channel_id,en,zh) RETURNING id INTO q;
 INSERT INTO v4_ops_private.trade_broadcast_events VALUES(e.event_key,q,p.revision);
 RETURN true;
END $fn$;
-- Additional send-time check; regular manual announcements are unaffected.
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_authorize(p_id uuid,p_runtime boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE e v4_ops_private.trade_broadcast_events;p v4_ops_private.trade_broadcast_policy;
BEGIN
 SELECT * INTO e FROM v4_ops_private.trade_broadcast_events WHERE outbox_id=p_id;
 IF NOT FOUND THEN RETURN true;END IF;
 IF p_runtime IS DISTINCT FROM true THEN RETURN false;END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 RETURN p.enabled AND p.revision=e.policy_revision AND EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE x.event_key=e.event_key);
END $fn$;

 AND p.seller_wallet_raw ~ '^0:[0-9a-f]{64}
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_tick() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.trade_broadcast_policy;c v4_ops_private.customer_bot_policy;m v4_ops_private.members;b v4_ops_private.bot_bindings;e record;q uuid;amount text;en text;zh text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 SELECT * INTO STRICT c FROM v4_ops_private.customer_bot_policy WHERE singleton;
 IF NOT p.enabled OR NOT c.official_enabled OR c.channel_id IS NULL THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE state='pending' AND created_at>clock_timestamp()-interval '10 minutes') THEN RETURN false;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE is_root AND active AND (expires_at IS NULL OR expires_at>clock_timestamp()) LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO b FROM v4_ops_private.bot_bindings x JOIN v4_ops_private.bot_expected_ids z ON z.wallet=x.wallet AND z.telegram_id=x.telegram_id AND z.member_revision=x.member_revision WHERE x.wallet=m.wallet AND x.actor=m.actor AND x.member_revision=m.revision;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO e FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_events y WHERE y.event_key=x.event_key) ORDER BY x.event_at,x.event_key LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 amount:=trim_scale(e.amount_nano/1000000000)::text;
 en:=CASE e.kind WHEN 'sale' THEN 'Verified mainnet sale: ' ELSE 'New marketplace listing: ' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 zh:=CASE e.kind WHEN 'sale' THEN '主网真实成交已核验：' ELSE '商城新商品上架：' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh)
 VALUES(gen_random_uuid(),'official_announcement',m.actor,m.wallet,m.revision,b.binding_id,c.revision,c.channel_id,en,zh) RETURNING id INTO q;
 INSERT INTO v4_ops_private.trade_broadcast_events VALUES(e.event_key,q,p.revision);
 RETURN true;
END $fn$;
-- Additional send-time check; regular manual announcements are unaffected.
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_authorize(p_id uuid,p_runtime boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE e v4_ops_private.trade_broadcast_events;p v4_ops_private.trade_broadcast_policy;
BEGIN
 SELECT * INTO e FROM v4_ops_private.trade_broadcast_events WHERE outbox_id=p_id;
 IF NOT FOUND THEN RETURN true;END IF;
 IF p_runtime IS DISTINCT FROM true THEN RETURN false;END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 RETURN p.enabled AND p.revision=e.policy_revision AND EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE x.event_key=e.event_key);
END $fn$;

 AND p.created_at BETWEEN $1 AND clock_timestamp()
 AND p.chain_verified_at BETWEEN p.created_at-interval '5 minutes' AND p.created_at+interval '5 minutes'
 $q$ USING p_since;
END $fn$;
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_tick() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE p v4_ops_private.trade_broadcast_policy;c v4_ops_private.customer_bot_policy;m v4_ops_private.members;b v4_ops_private.bot_bindings;e record;q uuid;amount text;en text;zh text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 SELECT * INTO STRICT c FROM v4_ops_private.customer_bot_policy WHERE singleton;
 IF NOT p.enabled OR NOT c.official_enabled OR c.channel_id IS NULL THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_bot_outbox WHERE state='pending' AND created_at>clock_timestamp()-interval '10 minutes') THEN RETURN false;END IF;
 SELECT * INTO m FROM v4_ops_private.members WHERE is_root AND active AND (expires_at IS NULL OR expires_at>clock_timestamp()) LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO b FROM v4_ops_private.bot_bindings x JOIN v4_ops_private.bot_expected_ids z ON z.wallet=x.wallet AND z.telegram_id=x.telegram_id AND z.member_revision=x.member_revision WHERE x.wallet=m.wallet AND x.actor=m.actor AND x.member_revision=m.revision;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT x.* INTO e FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE NOT EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_events y WHERE y.event_key=x.event_key) ORDER BY x.event_at,x.event_key LIMIT 1;
 IF NOT FOUND THEN RETURN false;END IF;
 amount:=trim_scale(e.amount_nano/1000000000)::text;
 en:=CASE e.kind WHEN 'sale' THEN 'Verified mainnet sale: ' ELSE 'New marketplace listing: ' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 zh:=CASE e.kind WHEN 'sale' THEN '主网真实成交已核验：' ELSE '商城新商品上架：' END||amount||' GRAM · https://freegment.com/product/'||e.product_id::text;
 INSERT INTO v4_ops_private.customer_bot_outbox(request_id,kind,actor,wallet,member_revision,binding_id,policy_revision,chat_id,body_en,body_zh)
 VALUES(gen_random_uuid(),'official_announcement',m.actor,m.wallet,m.revision,b.binding_id,c.revision,c.channel_id,en,zh) RETURNING id INTO q;
 INSERT INTO v4_ops_private.trade_broadcast_events VALUES(e.event_key,q,p.revision);
 RETURN true;
END $fn$;
-- Additional send-time check; regular manual announcements are unaffected.
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_authorize(p_id uuid,p_runtime boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE e v4_ops_private.trade_broadcast_events;p v4_ops_private.trade_broadcast_policy;
BEGIN
 SELECT * INTO e FROM v4_ops_private.trade_broadcast_events WHERE outbox_id=p_id;
 IF NOT FOUND THEN RETURN true;END IF;
 IF p_runtime IS DISTINCT FROM true THEN RETURN false;END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 RETURN p.enabled AND p.revision=e.policy_revision AND EXISTS(SELECT 1 FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE x.event_key=e.event_key);
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.trade_broadcast_candidates(timestamptz),public.v4_ops_trade_broadcast_tick(),public.v4_ops_trade_broadcast_authorize(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_trade_broadcast_tick(),public.v4_ops_trade_broadcast_authorize(uuid,boolean) TO service_role;
COMMIT;
