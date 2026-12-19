-- Source-derived miniature only, not a hosted migration or private snapshot.
BEGIN;
SET LOCAL search_path = pg_catalog;
DO $$ BEGIN
 IF current_database() <> 'postgres' OR to_regnamespace('w03_forward_upgrade') IS NOT NULL
 OR inet_server_addr() IS NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper)
 THEN RAISE EXCEPTION 'W03_FORWARD_LAB_REQUIRED'; END IF;
END $$;
CREATE SCHEMA w03_forward_upgrade;
REVOKE ALL ON SCHEMA w03_forward_upgrade FROM PUBLIC, anon, authenticated, service_role;
SET LOCAL search_path=pg_catalog,w03_forward_upgrade;
CREATE TABLE w03_forward_upgrade.products(id uuid PRIMARY KEY);
CREATE TABLE w03_forward_upgrade.orders(id bigint PRIMARY KEY,product_id uuid NOT NULL,status text NOT NULL,original_note text);
CREATE TABLE w03_forward_upgrade.reference_orders(LIKE orders);
CREATE UNIQUE INDEX reference_active_idx ON reference_orders(product_id)
 WHERE status IN ('awaiting_payment','payment_confirmed','delivery_pending');
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE orders, products, reference_orders FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION w03_forward_upgrade.apply_forward() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,w03_forward_upgrade AS $$
DECLARE col text; coltype regtype; product_col smallint; product_pk smallint; i oid; k record;
BEGIN
 LOCK TABLE products, orders IN ACCESS EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='orders'::regclass AND relkind='r' AND relrowsecurity)
 OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r
  WHERE has_table_privilege(r,'orders','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  OR has_any_column_privilege(r,'orders','SELECT,INSERT,UPDATE,REFERENCES'))
 THEN RAISE EXCEPTION 'W03_FORWARD_SECURITY_DRIFT'; END IF;
 SELECT attnum INTO STRICT product_col FROM pg_attribute WHERE attrelid='orders'::regclass AND attname='product_id' AND atttypid='uuid'::regtype AND attnotnull AND NOT attisdropped;
 SELECT attnum INTO STRICT product_pk FROM pg_attribute WHERE attrelid='products'::regclass AND attname='id' AND atttypid='uuid'::regtype AND attnotnull AND NOT attisdropped;
 IF EXISTS(SELECT 1 FROM orders o LEFT JOIN products p ON p.id=o.product_id WHERE p.id IS NULL)
 THEN RAISE EXCEPTION 'W03_FORWARD_ORPHAN'; END IF;
 IF EXISTS(SELECT 1 FROM orders WHERE status IN ('awaiting_payment','payment_confirmed','delivery_pending')
 GROUP BY product_id HAVING count(*)>1)
 THEN RAISE EXCEPTION 'W03_FORWARD_DUPLICATE_ACTIVE'; END IF;
 FOR col,coltype IN SELECT * FROM (VALUES ('payment_address','text'::regtype),('expires_at','timestamptz'::regtype)) v LOOP
   IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='orders'::regclass AND attname=col AND NOT attisdropped) THEN
     IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='orders'::regclass AND attname=col AND NOT attisdropped
       AND atttypid=coltype AND atttypmod=-1 AND NOT attnotnull AND NOT atthasdef AND attidentity='' AND attgenerated='' AND attacl IS NULL)
     THEN RAISE EXCEPTION 'W03_FORWARD_COLUMN_DRIFT'; END IF;
   ELSE EXECUTE format('ALTER TABLE orders ADD COLUMN %I %s',col,coltype); END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='orders'::regclass AND conname='orders_product_fk') THEN
    ALTER TABLE orders ADD CONSTRAINT orders_product_fk FOREIGN KEY(product_id) REFERENCES products(id) NOT VALID;
 END IF;
 SELECT * INTO STRICT k FROM pg_constraint WHERE conrelid='orders'::regclass AND conname='orders_product_fk';
 IF k.contype<>'f' OR k.confrelid<>'products'::regclass OR k.conkey<>ARRAY[product_col] OR k.confkey<>ARRAY[product_pk]
 OR k.confupdtype<>'a' OR k.confdeltype<>'a' OR k.confmatchtype<>'s' OR k.condeferrable OR k.condeferred
 THEN RAISE EXCEPTION 'W03_FORWARD_FK_DRIFT'; END IF;
 IF NOT k.convalidated THEN ALTER TABLE orders VALIDATE CONSTRAINT orders_product_fk; END IF;
 i:=to_regclass('w03_forward_upgrade.orders_active_idx');
 IF i IS NULL THEN
    CREATE UNIQUE INDEX orders_active_idx ON orders(product_id)
      WHERE status IN ('awaiting_payment','payment_confirmed','delivery_pending');
    i:='orders_active_idx'::regclass;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_index ix JOIN pg_class c ON c.oid=ix.indexrelid
 JOIN pg_am am ON am.oid=c.relam WHERE ix.indexrelid=i AND ix.indrelid='orders'::regclass
 AND am.amname='btree' AND ix.indisunique AND ix.indisvalid AND ix.indisready
 AND ix.indnatts=1 AND ix.indnkeyatts=1 AND ix.indkey[0]=product_col AND ix.indexprs IS NULL
 AND ix.indclass=(SELECT indclass FROM pg_index WHERE indexrelid='reference_active_idx'::regclass)
 AND ix.indoption=(SELECT indoption FROM pg_index WHERE indexrelid='reference_active_idx'::regclass)
 AND pg_get_expr(ix.indpred,ix.indrelid)=(SELECT pg_get_expr(indpred,indrelid) FROM pg_index WHERE indexrelid='reference_active_idx'::regclass))
 THEN RAISE EXCEPTION 'W03_FORWARD_INDEX_DRIFT'; END IF;
END $$;
REVOKE ALL ON FUNCTION apply_forward() FROM PUBLIC,anon,authenticated,service_role;

INSERT INTO products VALUES ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
INSERT INTO orders VALUES
 (1,'10000000-0000-4000-8000-000000000001','cancelled','fixture history'),
 (2,'10000000-0000-4000-8000-000000000001','awaiting_payment','fixture active'),
 (3,'10000000-0000-4000-8000-000000000002','delivery_pending','fixture active');
DO $$
DECLARE before_rows jsonb; before_acl aclitem[]; before_rls boolean;
BEGIN
 SELECT jsonb_agg(jsonb_build_array(id,product_id,status,original_note) ORDER BY id) INTO before_rows FROM orders;
 SELECT relacl,relrowsecurity INTO before_acl,before_rls FROM pg_class WHERE oid='orders'::regclass;
 BEGIN
  INSERT INTO orders VALUES(4,'10000000-0000-4000-8000-000000000099','paid','fixture orphan');
  PERFORM apply_forward(); RAISE EXCEPTION 'orphan accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W03_FORWARD_ORPHAN' THEN RAISE; END IF; END;
 BEGIN
  INSERT INTO orders VALUES(4,'10000000-0000-4000-8000-000000000001','payment_confirmed','fixture duplicate');
  PERFORM apply_forward(); RAISE EXCEPTION 'duplicate accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W03_FORWARD_DUPLICATE_ACTIVE' THEN RAISE; END IF; END;
 BEGIN
  ALTER TABLE orders ADD COLUMN payment_address integer;
  PERFORM apply_forward(); RAISE EXCEPTION 'wrong column accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W03_FORWARD_COLUMN_DRIFT' THEN RAISE; END IF; END;
 BEGIN
  CREATE INDEX orders_active_idx ON orders(id);
  PERFORM apply_forward(); RAISE EXCEPTION 'wrong index accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'W03_FORWARD_INDEX_DRIFT' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='orders'::regclass AND attname IN ('payment_address','expires_at') AND NOT attisdropped)
 OR EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='orders'::regclass AND conname='orders_product_fk')
 OR to_regclass('orders_active_idx') IS NOT NULL THEN RAISE EXCEPTION 'negative probe left DDL'; END IF;
 -- Truly partial compatible state: reuse its existing nullable column and FK.
 ALTER TABLE orders ADD COLUMN payment_address text;
 ALTER TABLE orders ADD CONSTRAINT orders_product_fk FOREIGN KEY(product_id) REFERENCES products(id) NOT VALID;
 PERFORM apply_forward(); PERFORM apply_forward();
 IF before_rows IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_array(id,product_id,status,original_note) ORDER BY id) FROM orders)
 OR EXISTS(SELECT 1 FROM orders WHERE payment_address IS NOT NULL OR expires_at IS NOT NULL)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='orders'::regclass AND relacl IS NOT DISTINCT FROM before_acl AND relrowsecurity=before_rls)
 OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='orders'::regclass AND conname='orders_product_fk' AND convalidated)
 OR EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='orders'::regclass)
 THEN RAISE EXCEPTION 'rows, ACL, or constraint drift after replay'; END IF;
 BEGIN
  INSERT INTO orders(id,product_id,status) VALUES(4,'10000000-0000-4000-8000-000000000001','delivery_pending');
  RAISE EXCEPTION 'unique index not enforced';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO orders(id,product_id,status) VALUES(4,'10000000-0000-4000-8000-000000000099','paid');
  RAISE EXCEPTION 'foreign key not enforced';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
ROLLBACK;
