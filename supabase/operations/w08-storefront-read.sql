-- Disposable W08 candidate after W07. No API exposure, roles, grants or checkout.
BEGIN;
CREATE SCHEMA w08_private;
REVOKE ALL ON SCHEMA w08_private FROM PUBLIC, anon, authenticated, service_role;

-- Recheck the same legacy conflicts as W07, without locking or releasing stock.
-- Only the local composite changes. W04 evaluates the active grant and observation.
CREATE FUNCTION w08_private.eligible(k text) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE stock w04_official_private.evidence; active_id uuid;
BEGIN
 SELECT * INTO stock FROM w04_official_private.evidence WHERE asset_key=k;
 IF NOT FOUND OR stock.inventory_state IS DISTINCT FROM 'reserved'
    OR w04_official_private.publication_ready(k) IS DISTINCT FROM true THEN RETURN false; END IF;
 active_id:=w04_official_private.active_published_grant(k);
 IF active_id IS NOT NULL THEN
   SELECT n.expires_at,least(n.expires_at,o.observed_at+interval '5 minutes')
     INTO STRICT stock.sale_right_until,stock.verified_until
     FROM w04_official_private.published_sale_grant n
     JOIN w04_official_private.published_grant_observation o USING(grant_id)
     WHERE n.grant_id=active_id;
 END IF;
 stock.inventory_state:='available';
 PERFORM w04_official_private.check_inventory(stock);
 RETURN true;
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM IN ('W04_LEGACY_INVENTORY_CONFLICT','W04_EVIDENCE_OR_STOCK_CONFLICT') THEN RETURN false; END IF;
 RAISE;
END $$;

-- An explicit server release list (UUIDs + matching versions), never the public
-- request. No release list means no official products. No evidence or routing data.
CREATE FUNCTION w08_private.catalog(approved jsonb) RETURNS SETOF jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object(
   'productId',p.product_id,'kind',p.kind,'title',p.name,'description',p.description,
   'version',r.version,'priceMode',r.price_mode,'priceUnits',r.price_units::text,
   'state','listed','listedAt',floor(extract(epoch FROM coalesce((
     SELECT max(x.changed_at) FROM w04_official_private.listing_revision x
     WHERE x.asset_key=p.asset_key AND x.operation='relist'),p.published_at)))::bigint)
 FROM w04_official_private.official_catalog p
 CROSS JOIN LATERAL w04_official_private.current_listing_revision(p.asset_key) r
 WHERE approved->(p.product_id::text)=to_jsonb(r.version)
   AND p.kind IN ('username','phone_number','gift','channel','group')
   AND r.sale_state='listed' AND w07_private.route(p.product_id)='official'
   AND NOT EXISTS(SELECT 1 FROM w07_private.orders o WHERE o.product_id=p.product_id)
   AND w08_private.eligible(p.asset_key)
 ORDER BY p.product_id
$$;

-- The caller must bind BOTH verified identity fields. An order remains readable
-- after a delist, price change or sale. Never return payment instructions here.
CREATE FUNCTION w08_private.history(uid uuid,wallet text,requested uuid) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('orderId',o.order_id,'productId',o.product_id,
   'version',q.listing_version,'createdAt',o.started,'grossNano',r.gross_nano::text,
   'currency','GRAM','state',CASE
     WHEN o.state='paid' AND EXISTS(SELECT 1 FROM w07_private.transfers t
       WHERE t.order_id=o.order_id AND t.tx_hash=o.paid_tx AND t.result='paid') THEN 'paid'
     WHEN o.state='awaiting' AND q.expires_at>extract(epoch FROM statement_timestamp())
       AND NOT EXISTS(SELECT 1 FROM w07_private.review_queue v WHERE v.order_id=o.order_id)
       THEN 'awaiting' ELSE 'review' END)
 FROM w07_private.orders o
 JOIN w06_private.order_quote q ON q.order_id=o.order_id AND q.product_id=o.product_id
 JOIN w05_private.receipt_snapshot r ON r.order_id=o.order_id
 WHERE o.buyer_id=uid AND o.buyer_wallet=wallet AND (requested IS NULL OR o.order_id=requested)
 ORDER BY o.started DESC,o.order_id
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA w08_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
