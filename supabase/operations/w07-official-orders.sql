-- W07 disposable-only, no role, grants, live funds, checkout endpoint or release job.
BEGIN;
CREATE SCHEMA w07_private;
REVOKE ALL ON SCHEMA w07_private FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE w07_private.orders(
 order_id uuid PRIMARY KEY REFERENCES w06_private.order_quote(order_id),
 product_id uuid NOT NULL UNIQUE REFERENCES w04_official_private.official_catalog(product_id),
 buyer_id uuid NOT NULL, buyer_wallet text NOT NULL CHECK(buyer_wallet ~ '^0:[0-9a-f]{64}$' AND buyer_wallet<>'0:'||repeat('0',64)),
 started bigint NOT NULL, state text NOT NULL DEFAULT 'awaiting' CHECK(state IN ('awaiting','paid')),
 paid_tx text UNIQUE, CHECK ((state='paid')=(paid_tx IS NOT NULL))
);
CREATE TABLE w07_private.transfers(
 tx_hash text PRIMARY KEY CHECK(tx_hash ~ '^[0-9a-f]{64}$' AND tx_hash<>repeat('0',64)),
 order_id uuid NOT NULL REFERENCES w07_private.orders(order_id),
 block_hash text NOT NULL CHECK(block_hash ~ '^[0-9a-f]{64}$' AND block_hash<>repeat('0',64)),
 mc_seq bigint NOT NULL CHECK(mc_seq>0), chain_time bigint NOT NULL CHECK(chain_time>0),
 sender text NOT NULL CHECK(sender ~ '^0:[0-9a-f]{64}$'), recipient text NOT NULL CHECK(recipient ~ '^0:[0-9a-f]{64}$'),
 amount numeric NOT NULL CHECK(amount>0 AND amount<1e78 AND amount=trunc(amount)), succeeded boolean NOT NULL,
 result text NOT NULL CHECK(result IN ('paid','failed','late','early','duplicate','wrong_amount','wrong_sender','wrong_receiver','listing_review')),
 UNIQUE(order_id,tx_hash)
);
CREATE UNIQUE INDEX w07_paid_once ON w07_private.transfers(order_id) WHERE result='paid';
ALTER TABLE w07_private.orders ADD FOREIGN KEY(order_id,paid_tx) REFERENCES w07_private.transfers(order_id,tx_hash);
ALTER TABLE w07_private.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE w07_private.transfers ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER keep_evidence BEFORE UPDATE OR DELETE OR TRUNCATE ON w07_private.transfers
FOR EACH STATEMENT EXECUTE FUNCTION w05_private.immutable_record();

-- Unknown references and contradictory claims do not consume a legitimate tx.
CREATE TABLE w07_private.exceptions(
 tx_hash text NOT NULL CHECK(tx_hash ~ '^[0-9a-f]{64}$'), claimed_order uuid NOT NULL,
 reason text NOT NULL CHECK(reason IN ('conflict_review','unmatched_review')),
 first_seen timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(tx_hash,claimed_order,reason)
);
ALTER TABLE w07_private.exceptions ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER keep_exceptions BEFORE UPDATE OR DELETE OR TRUNCATE ON w07_private.exceptions
FOR EACH STATEMENT EXECUTE FUNCTION w05_private.immutable_record();
CREATE VIEW w07_private.review_queue WITH (security_invoker=true) AS
 SELECT order_id,tx_hash,result AS reason FROM w07_private.transfers WHERE result<>'paid'
 UNION ALL SELECT claimed_order,tx_hash,reason FROM w07_private.exceptions
 UNION ALL SELECT o.order_id,NULL::text,'expired_review' FROM w07_private.orders o
 JOIN w06_private.order_quote q USING(order_id) WHERE o.state='awaiting' AND q.expires_at<=extract(epoch FROM now());

-- Ordinary listings keep their existing checkout. No client-supplied route or fallback.
CREATE FUNCTION w07_private.route(pid uuid) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 WITH sources AS (SELECT EXISTS(SELECT 1 FROM w04_official_private.official_catalog WHERE product_id=pid) AS official,
 EXISTS(SELECT 1 FROM public.products WHERE id::text=pid::text) AS customer)
 SELECT CASE WHEN official AND NOT customer THEN 'official'
 WHEN customer AND NOT official THEN 'existing' ELSE 'hold' END FROM sources
$$;

-- Called only with a verified buyer and server-derived W06 quote, never request JSON.
CREATE FUNCTION w07_private.create_order(
 oid uuid,pid uuid,revision bigint,config bigint,mode text,units bigint,gross bigint,
 issued bigint,deadline bigint,source_id text,rate bigint,observed bigint,valid_to bigint,
 buyer uuid,wallet text
) RETURNS TABLE(payment_ref text,receiver text,gross_nano numeric,expires_at bigint)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE k text; stock w04_official_private.evidence; grant_ref uuid; started_at bigint;
BEGIN
 IF w07_private.route(pid)<>'official' THEN RAISE EXCEPTION 'W07_ROUTE_HOLD'; END IF;
 SELECT asset_key INTO STRICT k FROM w04_official_private.official_catalog WHERE product_id=pid;
 PERFORM w04_official_private.lock_admission(ARRAY[k]);
 PERFORM 1 FROM w04_official_private.official_catalog WHERE product_id=pid FOR UPDATE;
 IF EXISTS(SELECT 1 FROM w07_private.orders WHERE product_id=pid) THEN RAISE EXCEPTION 'W07_RESERVED'; END IF;
 SELECT * INTO STRICT stock FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
 IF stock.inventory_state<>'reserved' THEN RAISE EXCEPTION 'W07_STOCK'; END IF;
 grant_ref:=w04_official_private.active_published_grant(k);
 IF grant_ref IS NOT NULL THEN
   SELECT n.expires_at,least(n.expires_at,o.observed_at+interval '5 minutes')
     INTO STRICT stock.sale_right_until,stock.verified_until FROM w04_official_private.published_sale_grant n
     JOIN w04_official_private.published_grant_observation o USING(grant_id) WHERE n.grant_id=grant_ref;
 END IF;
 stock.inventory_state:='available';
 PERFORM w04_official_private.check_inventory(stock);
 PERFORM w06_private.freeze_quote(oid,pid,revision,config,mode,units,gross,issued,deadline,source_id,rate,observed,valid_to);
 started_at:=floor(extract(epoch FROM clock_timestamp()));
 IF started_at>=deadline OR EXISTS(SELECT 1 FROM w05_private.receipt_snapshot r WHERE r.order_id=oid AND r.wallet_raw=wallet)
 THEN RAISE EXCEPTION 'W07_PAYMENT_HOLD'; END IF;
 INSERT INTO w07_private.orders(order_id,product_id,buyer_id,buyer_wallet,started) VALUES(oid,pid,buyer,wallet,started_at);
 RETURN QUERY SELECT 'W07:'||oid::text,r.wallet_raw,r.gross_nano,deadline FROM w05_private.receipt_snapshot r WHERE r.order_id=oid;
END $$;

-- Only the trusted two-reader verifier supplies normalized finalized native transfers.
-- Expired/unmatched payments never release inventory or start automatic refunds.
CREATE FUNCTION w07_private.record_transfer(
 oid uuid,tx text,block_id text,seq bigint,ts bigint,payer text,dest text,amount_nano numeric,ok boolean
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o w07_private.orders; r w05_private.receipt_snapshot; q w06_private.order_quote;
 prev w07_private.transfers; verdict text; k text;
BEGIN
 IF ts>extract(epoch FROM clock_timestamp()) THEN RAISE EXCEPTION 'W07_FUTURE'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(tx,707));
 SELECT * INTO prev FROM w07_private.transfers WHERE tx_hash=tx;
 IF FOUND THEN
   IF ROW(prev.order_id,prev.block_hash,prev.mc_seq,prev.chain_time,prev.sender,prev.recipient,prev.amount,prev.succeeded)
     IS DISTINCT FROM ROW(oid,block_id,seq,ts,payer,dest,amount_nano,ok) THEN
     INSERT INTO w07_private.exceptions(tx_hash,claimed_order,reason) VALUES(tx,oid,'conflict_review') ON CONFLICT DO NOTHING;
     RETURN 'conflict_review';
   END IF;
   RETURN 'replay_'||prev.result;
 END IF;
 SELECT * INTO o FROM w07_private.orders WHERE order_id=oid FOR UPDATE;
 IF NOT FOUND THEN
   INSERT INTO w07_private.exceptions(tx_hash,claimed_order,reason) VALUES(tx,oid,'unmatched_review') ON CONFLICT DO NOTHING;
   RETURN 'unmatched_review';
 END IF;
 SELECT * INTO STRICT r FROM w05_private.receipt_snapshot WHERE order_id=oid;
 SELECT * INTO STRICT q FROM w06_private.order_quote WHERE order_id=oid;
 verdict:=CASE WHEN ok IS DISTINCT FROM true THEN 'failed'
   WHEN payer<>o.buyer_wallet THEN 'wrong_sender' WHEN dest<>r.wallet_raw THEN 'wrong_receiver'
   WHEN amount_nano<>r.gross_nano THEN 'wrong_amount' WHEN ts<o.started THEN 'early'
   WHEN ts>=q.expires_at THEN 'late' WHEN o.state='paid' THEN 'duplicate' ELSE 'paid' END;
 IF verdict='paid' THEN
   SELECT asset_key INTO STRICT k FROM w04_official_private.official_catalog WHERE product_id=o.product_id FOR UPDATE;
   PERFORM 1 FROM w04_official_private.evidence WHERE asset_key=k FOR UPDATE;
   IF NOT EXISTS(SELECT 1 FROM w04_official_private.current_listing_revision(k) c
       WHERE c.sale_state='listed' AND c.version=q.listing_version)
      OR w04_official_private.publication_ready(k) IS DISTINCT FROM true THEN verdict:='listing_review';
   ELSE
     UPDATE w04_official_private.evidence SET inventory_state='sold' WHERE asset_key=k AND inventory_state='reserved';
     IF NOT FOUND THEN verdict:='listing_review'; END IF;
   END IF;
 END IF;
 INSERT INTO w07_private.transfers VALUES(tx,oid,block_id,seq,ts,payer,dest,amount_nano,ok,verdict);
 IF verdict='paid' THEN UPDATE w07_private.orders SET state='paid',paid_tx=tx WHERE order_id=oid; END IF;
 RETURN verdict;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA w07_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA w07_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
