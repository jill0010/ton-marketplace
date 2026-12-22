-- Existing synthetic W04/W07 data only. No write to the customer order fixture.
DO $$
BEGIN
 IF current_database()<>'w04_draft_test' OR current_user<>'postgres' THEN RAISE EXCEPTION 'fixture only'; END IF;
END $$;
\ir ../../supabase/operations/w08-storefront-read.sql
BEGIN;
DO $$
<<fixture>>
DECLARE
 k text:='ton:nft:0:'||lpad(to_hex(1903),64,'0');
 pid uuid; allowed jsonb; entry jsonb; snapshot jsonb; who text; purchase w07_private.orders;
BEGIN
 SELECT p.product_id INTO STRICT pid FROM w04_official_private.official_catalog p WHERE p.asset_key=k;
 SELECT s.snapshot INTO STRICT snapshot FROM public.paid_order s WHERE id=1;
 FOREACH who IN ARRAY ARRAY['anon','authenticated','service_role','w04_official_draft_caller','w04_official_review_caller','w04_official_proof_caller'] LOOP
   IF has_schema_privilege(who,'w08_private','USAGE') OR EXISTS(
     SELECT 1 FROM pg_proc WHERE pronamespace='w08_private'::regnamespace AND has_function_privilege(who,oid,'EXECUTE'))
   THEN RAISE EXCEPTION 'read privilege'; END IF;
 END LOOP;
 SELECT jsonb_object_agg(p.product_id::text,r.version) INTO allowed
 FROM w04_official_private.official_catalog p
 CROSS JOIN LATERAL w04_official_private.current_listing_revision(p.asset_key) r;
 IF EXISTS(SELECT FROM w08_private.catalog('{}')) OR EXISTS(
    SELECT FROM w08_private.catalog(allowed) AS c(item)
    JOIN w07_private.orders o ON o.product_id::text=c.item->>'productId')
 THEN RAISE EXCEPTION 'unreleased or reserved'; END IF;
 SELECT item INTO STRICT entry FROM w08_private.catalog(allowed) AS c(item) WHERE item->>'productId'=pid::text;
 IF entry->>'priceUnits' IS DISTINCT FROM '12345678' OR entry->>'kind' IS DISTINCT FROM 'gift'
    OR (entry-ARRAY['productId','kind','title','description','version','priceMode','priceUnits','state','listedAt'])<>'{}'::jsonb
 THEN RAISE EXCEPTION 'public projection'; END IF;
 RAISE NOTICE 'PASS W08 release allowlist, ACL, narrow projection and reserved exclusions';

 -- W04 rejects the duplicate before it can enter either catalog.
 BEGIN
   INSERT INTO public.products(id,nft_item_address,status,type) VALUES(89003,substring(k FROM 9),'listed','gift');
   RAISE EXCEPTION 'duplicate legacy inventory accepted';
 EXCEPTION WHEN unique_violation THEN
   IF SQLERRM<>'W04_OFFICIAL_INVENTORY_OCCUPIED' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT FROM public.products WHERE id=89003) OR
   NOT EXISTS(SELECT FROM w08_private.catalog(jsonb_build_object(pid::text,3)) AS c(item) WHERE item=entry)
 THEN RAISE EXCEPTION 'duplicate attempt altered listing'; END IF;
 INSERT INTO w04_official_private.listing_revision(asset_key,version,operation,price_mode,price_units,changed_by)
 VALUES(k,4,'reprice','fixed_gram',1000000001,gen_random_uuid());
 IF EXISTS(SELECT FROM w08_private.catalog(jsonb_build_object(pid::text,3))) THEN RAISE EXCEPTION 'stale release'; END IF;
 SELECT item INTO STRICT entry FROM w08_private.catalog(jsonb_build_object(pid::text,4)) AS c(item);
 IF entry->>'priceUnits' IS DISTINCT FROM '1000000001' THEN RAISE EXCEPTION 'revision price'; END IF;
 -- A real W04 revision must invalidate the W08 view even with fresh proof.
 -- Undo the synthetic delist before testing proof expiry independently.
 BEGIN
   INSERT INTO w04_official_private.listing_revision(asset_key,version,operation,price_mode,price_units,changed_by)
   VALUES(k,5,'delist','fixed_gram',1000000001,gen_random_uuid());
   IF EXISTS(SELECT FROM w08_private.catalog(jsonb_build_object(pid::text,4))) OR
      EXISTS(SELECT FROM w08_private.catalog(jsonb_build_object(pid::text,5))) OR
      NOT EXISTS(SELECT FROM w04_official_private.evidence WHERE asset_key=k AND inventory_state='reserved') OR
      NOT EXISTS(SELECT FROM w04_official_private.listing_revision WHERE asset_key=k AND version=4 AND price_units=1000000001) OR
      NOT EXISTS(SELECT FROM public.paid_order AS old WHERE old.id=1 AND old.snapshot=fixture.snapshot)
   THEN RAISE EXCEPTION 'delist visibility or snapshot'; END IF;
   RAISE EXCEPTION USING ERRCODE='W0801', MESSAGE='rollback fixture delist';
 EXCEPTION WHEN SQLSTATE 'W0801' THEN
   IF SQLERRM<>'rollback fixture delist' THEN RAISE; END IF;
 END;
 IF NOT EXISTS(SELECT FROM w08_private.catalog(jsonb_build_object(pid::text,4)) AS c(item) WHERE item=entry)
 THEN RAISE EXCEPTION 'delist subtransaction rollback'; END IF;
 RAISE NOTICE 'PASS W08 W04 delist removes current and stale releases, retains inventory and history';
 UPDATE w04_official_private.ownership_observation SET observed_at=clock_timestamp()-interval '10 minutes' WHERE asset_key=k;
 IF EXISTS(SELECT FROM w08_private.catalog(jsonb_build_object(pid::text,4))) THEN RAISE EXCEPTION 'expired proof'; END IF;
 RAISE NOTICE 'PASS W08 stale revision, price update, proof expiry and legacy inventory conflict';

 SELECT * INTO STRICT purchase FROM w07_private.orders WHERE state='paid';
 IF EXISTS(SELECT FROM w08_private.history(gen_random_uuid(),purchase.buyer_wallet,NULL)) OR
    EXISTS(SELECT FROM w08_private.history(purchase.buyer_id,'0:'||repeat('f',64),NULL)) OR
    EXISTS(SELECT FROM w08_private.history(purchase.buyer_id,purchase.buyer_wallet,gen_random_uuid()))
 THEN RAISE EXCEPTION 'cross-buyer read'; END IF;
 SELECT item INTO STRICT entry FROM w08_private.history(purchase.buyer_id,purchase.buyer_wallet,purchase.order_id) AS h(item);
 IF entry->>'state' IS DISTINCT FROM 'paid' OR entry->>'grossNano' IS DISTINCT FROM '2000000001'
   OR entry->>'version' IS DISTINCT FROM '4' OR
   (entry-ARRAY['orderId','productId','version','createdAt','grossNano','currency','state'])<>'{}'::jsonb
 THEN RAISE EXCEPTION 'paid order history'; END IF;
 IF NOT EXISTS(SELECT FROM w08_private.history(purchase.buyer_id,purchase.buyer_wallet,NULL) AS h(item)
   WHERE item->>'state'='review' AND item->>'grossNano'='6172839000')
   OR (SELECT s.snapshot FROM public.paid_order s WHERE id=1) IS DISTINCT FROM snapshot
 THEN RAISE EXCEPTION 'review or customer snapshot'; END IF;
 RAISE NOTICE 'PASS W08 buyer and wallet binding, historical amount, review state and customer snapshot';
END $$;
ROLLBACK;
