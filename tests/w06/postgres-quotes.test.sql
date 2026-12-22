-- Run only after W04 management and W05 fixtures in the existing disposable job.
DO $$
BEGIN
 IF current_database()<>'w04_draft_test' OR current_user<>'postgres' THEN
   RAISE EXCEPTION 'Refusing non-fixture database';
 END IF;
END $$;
\ir ../../supabase/operations/w06-official-quotes.sql
BEGIN;
DO $$
DECLARE fixed uuid; anchored uuid; cfg bigint; t bigint:=floor(extract(epoch FROM clock_timestamp()));
  first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); failed_id uuid:=gen_random_uuid();
  prior_json jsonb; old_customer jsonb; expected bigint; who text;
BEGIN
 SELECT snapshot INTO STRICT old_customer FROM public.paid_order WHERE id=1;
 SELECT product_id INTO STRICT fixed FROM w04_official_private.official_catalog
   WHERE asset_key='ton:nft:0:'||lpad(to_hex(1901),64,'0');
 SELECT product_id INTO STRICT anchored FROM w04_official_private.official_catalog
   WHERE asset_key='ton:nft:0:'||lpad(to_hex(1902),64,'0');
 SELECT max(version) INTO cfg FROM w05_private.receipt_config;
 FOREACH who IN ARRAY ARRAY['anon','authenticated','service_role','w04_official_draft_caller','w04_official_review_caller','w04_official_proof_caller'] LOOP
   IF has_schema_privilege(who,'w06_private','USAGE') OR
      has_table_privilege(who,'w06_private.order_quote','SELECT,INSERT,UPDATE,DELETE') OR
      has_function_privilege(who,'w06_private.freeze_quote(uuid,uuid,bigint,bigint,text,bigint,bigint,bigint,bigint,text,bigint,bigint,bigint)','EXECUTE')
   THEN RAISE EXCEPTION 'Unexpected quote privilege'; END IF;
 END LOOP;
 PERFORM w06_private.freeze_quote(first_id,fixed,4,cfg,'fixed_gram',2000000001,2000000001,t,t+60,NULL,NULL,NULL,NULL);
 IF NOT EXISTS(SELECT 1 FROM w06_private.order_quote q JOIN w05_private.receipt_snapshot r USING(order_id)
     WHERE q.order_id=first_id AND q.rate_source IS NULL AND r.gross_nano=2000000001 AND r.config_version=cfg
       AND r.fee_nano+r.net_nano=r.gross_nano) THEN RAISE EXCEPTION 'fixed receipt mismatch'; END IF;
 RAISE NOTICE 'PASS W06 fixed GRAM and isolated ACL';
 expected:=ceil(12345678::numeric*1000000000/3000001);
 PERFORM w06_private.freeze_quote(second_id,anchored,3,cfg,'anchored_usdt',12345678,expected,t,t+30,'synthetic',3000001,t-1,t+40);
 SELECT to_jsonb(q)||to_jsonb(r) INTO STRICT prior_json FROM w06_private.order_quote q
   JOIN w05_private.receipt_snapshot r USING(order_id) WHERE order_id=second_id;
 IF (prior_json->>'gross_nano')::numeric<>expected OR (prior_json->>'price_units')::bigint<>12345678
   THEN RAISE EXCEPTION 'anchor receipt mismatch'; END IF;
 RAISE NOTICE 'PASS W06 anchored ceiling and paired order snapshot';
 BEGIN
   PERFORM w06_private.freeze_quote(failed_id,anchored,3,cfg,'anchored_usdt',12345678,expected-1,t,t+30,'synthetic',3000001,t-1,t+40);
   RAISE EXCEPTION 'accepted forged amount';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W06_AMOUNT' THEN RAISE; END IF; END;
 BEGIN
   PERFORM w06_private.freeze_quote(failed_id,anchored,2,cfg,'anchored_usdt',12345678,expected,t,t+30,'synthetic',3000001,t-1,t+40);
   RAISE EXCEPTION 'accepted stale revision';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W06_LISTING_CHANGED' THEN RAISE; END IF; END;
 BEGIN
   PERFORM w06_private.freeze_quote(failed_id,fixed,4,cfg-1,'fixed_gram',2000000001,2000000001,t,t+60,NULL,NULL,NULL,NULL);
   RAISE EXCEPTION 'accepted stale wallet';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W05_STALE_CONFIG' THEN RAISE; END IF; END;
 BEGIN
   PERFORM w06_private.freeze_quote(failed_id,anchored,3,cfg,'anchored_usdt',12345678,expected,t-10,t-1,'synthetic',3000001,t-11,t+40);
   RAISE EXCEPTION 'accepted expired quote';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W06_EXPIRED' THEN RAISE; END IF; END;
 BEGIN
   PERFORM w06_private.freeze_quote(failed_id,anchored,3,cfg,'anchored_usdt',12345678,expected,t,t+30,'synthetic',3000001,t-1,t+10);
   RAISE EXCEPTION 'accepted quote exceeding rate lifetime';
 EXCEPTION WHEN check_violation THEN NULL; END;
 IF EXISTS(SELECT 1 FROM w05_private.receipt_snapshot WHERE order_id=failed_id)
   OR EXISTS(SELECT 1 FROM w06_private.order_quote WHERE order_id=failed_id) THEN RAISE EXCEPTION 'partial order'; END IF;
 RAISE NOTICE 'PASS W06 amount, listing, configuration and time guards roll back both rows';
 BEGIN
   PERFORM w06_private.freeze_quote(second_id,anchored,3,cfg,'anchored_usdt',12345678,6172839000,t,t+30,'synthetic',2000000,t-1,t+40);
   RAISE EXCEPTION 'reused quote id';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W06_ORDER_USED' THEN RAISE; END IF; END;
 BEGIN
   UPDATE w06_private.order_quote SET price_units=1 WHERE order_id=second_id;
   RAISE EXCEPTION 'mutable quote';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W05_APPEND_ONLY' THEN RAISE; END IF; END;
 IF (SELECT to_jsonb(q)||to_jsonb(r) FROM w06_private.order_quote q JOIN w05_private.receipt_snapshot r USING(order_id)
     WHERE order_id=second_id) IS DISTINCT FROM prior_json OR
    (SELECT snapshot FROM public.paid_order WHERE id=1) IS DISTINCT FROM old_customer THEN RAISE EXCEPTION 'history changed'; END IF;
 RAISE NOTICE 'PASS W06 historical GRAM basis unchanged on new rate and customer order preserved';
END $$;
ROLLBACK;
