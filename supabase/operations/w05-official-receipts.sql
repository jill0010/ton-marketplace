-- W05 offline candidate only. No seed, role, network, payment endpoint or live grant.
BEGIN;
CREATE SCHEMA w05_private;
REVOKE ALL ON SCHEMA w05_private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE w05_private.receipt_config (
  version bigint PRIMARY KEY CHECK (version > 0),
  wallet_raw text NOT NULL CHECK (wallet_raw ~ '^0:[0-9a-f]{64}$' AND wallet_raw <> '0:'||repeat('0',64)),
  fee_bps integer NOT NULL DEFAULT 0 CHECK (fee_bps BETWEEN 0 AND 500),
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (version, wallet_raw, fee_bps)
);
-- W07 must create this record in its trusted order transaction. No client order inputs.
CREATE TABLE w05_private.receipt_snapshot (
  order_id uuid PRIMARY KEY,
  config_version bigint NOT NULL,
  wallet_raw text NOT NULL,
  fee_bps integer NOT NULL,
  gross_nano numeric NOT NULL CHECK (gross_nano > 0 AND gross_nano < 1e78 AND gross_nano = trunc(gross_nano)),
  fee_nano numeric GENERATED ALWAYS AS (div(gross_nano * fee_bps, 10000)) STORED,
  net_nano numeric GENERATED ALWAYS AS (gross_nano - div(gross_nano * fee_bps, 10000)) STORED,
  FOREIGN KEY (config_version, wallet_raw, fee_bps)
    REFERENCES w05_private.receipt_config(version, wallet_raw, fee_bps) ON UPDATE RESTRICT ON DELETE RESTRICT
);
ALTER TABLE w05_private.receipt_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE w05_private.receipt_snapshot ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA w05_private FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION w05_private.immutable_record() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  RAISE EXCEPTION 'W05_APPEND_ONLY';
END $$;
CREATE TRIGGER immutable_config BEFORE UPDATE OR DELETE OR TRUNCATE ON w05_private.receipt_config
FOR EACH STATEMENT EXECUTE FUNCTION w05_private.immutable_record();
CREATE TRIGGER immutable_snapshot BEFORE UPDATE OR DELETE OR TRUNCATE ON w05_private.receipt_snapshot
FOR EACH STATEMENT EXECUTE FUNCTION w05_private.immutable_record();

-- Canonical raw basechain only. Friendly address network/checksum validated by the adapter.
-- Omitted fee defaults to zero on initial setup and retains the existing rate on rotation.
CREATE FUNCTION w05_private.configure(expected bigint, wallet text, bps integer DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prior w05_private.receipt_config; rate integer;
BEGIN
  IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'W05_AAL2_REQUIRED'; END IF;
  IF w04_official_private.authorize() IS DISTINCT FROM true THEN RAISE EXCEPTION 'W05_FORBIDDEN'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'W05_ISOLATION'; END IF;
  LOCK TABLE w05_private.receipt_config IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO prior FROM w05_private.receipt_config ORDER BY version DESC LIMIT 1;
  IF expected IS DISTINCT FROM coalesce(prior.version,0) THEN RAISE EXCEPTION 'W05_STALE_CONFIG'; END IF;
  rate := coalesce(bps,prior.fee_bps,0);
  IF prior.wallet_raw = wallet AND prior.fee_bps = rate THEN RAISE EXCEPTION 'W05_NO_CHANGE'; END IF;
  INSERT INTO w05_private.receipt_config(version,wallet_raw,fee_bps,changed_by)
    VALUES (expected+1,wallet,rate,auth.uid());
  RETURN expected+1;
END $$;

-- Private owner-only primitive. No checkout authority, external service or transfer.
CREATE FUNCTION w05_private.freeze_receipt(oid uuid, expected bigint, amount text)
RETURNS w05_private.receipt_snapshot LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE cfg w05_private.receipt_config; saved w05_private.receipt_snapshot;
BEGIN
  IF amount IS NULL OR amount !~ '^[1-9][0-9]{0,77}$' THEN RAISE EXCEPTION 'W05_INVALID_NANO'; END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN RAISE EXCEPTION 'W05_ISOLATION'; END IF;
  LOCK TABLE w05_private.receipt_config IN SHARE MODE;
  SELECT * INTO saved FROM w05_private.receipt_snapshot WHERE order_id=oid;
  IF FOUND THEN
    IF saved.config_version IS DISTINCT FROM expected OR saved.gross_nano <> amount::numeric THEN
      RAISE EXCEPTION 'W05_ORDER_CONFLICT';
    END IF;
    RETURN saved;
  END IF;
  SELECT * INTO cfg FROM w05_private.receipt_config ORDER BY version DESC LIMIT 1;
  IF NOT FOUND OR cfg.version IS DISTINCT FROM expected THEN RAISE EXCEPTION 'W05_STALE_CONFIG'; END IF;
  INSERT INTO w05_private.receipt_snapshot(order_id,config_version,wallet_raw,fee_bps,gross_nano)
    VALUES (oid,cfg.version,cfg.wallet_raw,cfg.fee_bps,amount::numeric) RETURNING * INTO saved;
  RETURN saved;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA w05_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
