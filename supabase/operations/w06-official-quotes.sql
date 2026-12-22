-- W06 private offline candidate after W04 and W05. No role, source, TTL or live seed.
BEGIN;
CREATE SCHEMA w06_private;
REVOKE ALL ON SCHEMA w06_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE w06_private.order_quote (
  order_id uuid PRIMARY KEY REFERENCES w05_private.receipt_snapshot(order_id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES w04_official_private.official_catalog(product_id) ON DELETE RESTRICT,
  listing_version bigint NOT NULL CHECK (listing_version>0),
  price_mode text NOT NULL, price_units bigint NOT NULL CHECK (price_units>0),
  quoted_at bigint NOT NULL CHECK (quoted_at>0), expires_at bigint NOT NULL CHECK (expires_at>quoted_at),
  rate_source text, rate_micros bigint, observed_at bigint, valid_until bigint,
  CHECK ((price_mode='fixed_gram' AND num_nonnulls(rate_source,rate_micros,observed_at,valid_until)=0)
    OR (price_mode='anchored_usdt' AND num_nonnulls(rate_source,rate_micros,observed_at,valid_until)=4
      AND rate_source ~ '^[a-zA-Z0-9._-]{1,64}$' AND rate_micros BETWEEN 1 AND 1000000000
      AND observed_at>0 AND observed_at<=quoted_at AND expires_at<=valid_until))
);
ALTER TABLE w06_private.order_quote ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w06_private.order_quote FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_quote BEFORE UPDATE OR DELETE OR TRUNCATE ON w06_private.order_quote
FOR EACH STATEMENT EXECUTE FUNCTION w05_private.immutable_record();

-- Private trusted order transaction only. W07 must verify source policy, customer,
-- inventory and single-order authorization. Never bind public request fields directly.
-- One quote and one new W05 receipt per order. Retries read history, never reprice.
CREATE FUNCTION w06_private.freeze_quote(
  oid uuid, pid uuid, revision bigint, config bigint, mode text, units bigint,
  gross bigint, issued bigint, deadline bigint, source_id text, rate bigint,
  observed bigint, valid_to bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE product w04_official_private.official_catalog; current_row record; calculated numeric;
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'W06_ISOLATION'; END IF;
  SELECT * INTO product FROM w04_official_private.official_catalog WHERE product_id=pid FOR SHARE;
  IF NOT FOUND OR product.kind='bot' THEN RAISE EXCEPTION 'W06_PRODUCT_HOLD'; END IF;
  SELECT * INTO STRICT current_row FROM w04_official_private.current_listing_revision(product.asset_key);
  IF current_row.version IS DISTINCT FROM revision OR current_row.sale_state IS DISTINCT FROM 'listed'
     OR current_row.price_mode IS DISTINCT FROM mode OR current_row.price_units IS DISTINCT FROM units
     OR w04_official_private.publication_ready(product.asset_key) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'W06_LISTING_CHANGED';
  END IF;
  IF mode='anchored_usdt' THEN
    IF rate IS NULL OR rate NOT BETWEEN 1 AND 1000000000 THEN RAISE EXCEPTION 'W06_RATE'; END IF;
    calculated:=div(units::numeric*1000000000+rate-1,rate);
  ELSIF mode='fixed_gram' THEN calculated:=units;
  ELSE RAISE EXCEPTION 'W06_MODE'; END IF;
  IF gross IS DISTINCT FROM calculated OR gross NOT BETWEEN 1 AND 1000000000000000000 THEN
    RAISE EXCEPTION 'W06_AMOUNT';
  END IF;
  IF EXISTS(SELECT 1 FROM w05_private.receipt_snapshot WHERE order_id=oid) THEN
    RAISE EXCEPTION 'W06_ORDER_USED';
  END IF;
  PERFORM w05_private.freeze_receipt(oid,config,gross::text);
  IF issued IS NULL OR deadline IS NULL OR issued>extract(epoch FROM clock_timestamp())
     OR deadline<=extract(epoch FROM clock_timestamp()) THEN RAISE EXCEPTION 'W06_EXPIRED'; END IF;
  INSERT INTO w06_private.order_quote VALUES
    (oid,pid,revision,mode,units,issued,deadline,source_id,rate,observed,valid_to);
  RETURN oid;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA w06_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
