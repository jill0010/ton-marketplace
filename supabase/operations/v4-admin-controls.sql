-- Stage only; install transactionally before enabling unified V4 application routes.
BEGIN;
CREATE TABLE IF NOT EXISTS public.v4_admin_controls (
 id integer PRIMARY KEY CHECK(id=1),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 paused text[] NOT NULL DEFAULT '{}',
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.v4_admin_controls(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS public.v4_admin_control_audit (
 request_id uuid PRIMARY KEY,
 actor uuid NOT NULL,
 scope text NOT NULL,
 paused boolean NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 revision integer NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.v4_admin_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.v4_admin_control_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_admin_controls,public.v4_admin_control_audit FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,UPDATE ON public.v4_admin_controls TO service_role;
GRANT SELECT,INSERT ON public.v4_admin_control_audit TO service_role;
CREATE OR REPLACE FUNCTION public.v4_set_admin_control(p_actor uuid,p_scope text,p_paused boolean,p_reason text,p_revision integer,p_request uuid)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE current_state public.v4_admin_controls%ROWTYPE;
BEGIN
 IF p_actor IS NULL OR p_request IS NULL OR p_paused IS NULL OR p_revision IS NULL OR p_reason IS NULL
 OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 OR p_scope IS NULL OR
 NOT (p_scope IN ('all','checkout','listing','username','phone_number','gift','rate','negotiation') OR p_scope ~ '^item:0:[0-9a-f]{64}$')
 THEN RAISE EXCEPTION 'Invalid control change'; END IF;
 SELECT * INTO STRICT current_state FROM public.v4_admin_controls WHERE id=1 FOR UPDATE;
 IF current_state.revision<>p_revision THEN RAISE EXCEPTION 'Control state changed'; END IF;
 IF p_paused = (p_scope=ANY(current_state.paused)) THEN RAISE EXCEPTION 'No change'; END IF;
 IF p_paused AND cardinality(current_state.paused)>=1000 THEN RAISE EXCEPTION 'Control limit'; END IF;
 UPDATE public.v4_admin_controls SET paused=CASE WHEN p_paused THEN array_append(paused,p_scope) ELSE array_remove(paused,p_scope) END,
 revision=revision+1,updated_at=now() WHERE id=1;
 INSERT INTO public.v4_admin_control_audit(request_id,actor,scope,paused,reason,revision)
 VALUES(p_request,p_actor,p_scope,p_paused,btrim(p_reason),p_revision+1);
 RETURN p_revision+1;
END; $$;
REVOKE ALL ON FUNCTION public.v4_set_admin_control(uuid,text,boolean,text,integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v4_set_admin_control(uuid,text,boolean,text,integer,uuid) TO service_role;
-- Records preparation only, never claims a transaction was signed or finalized.
CREATE TABLE IF NOT EXISTS public.v4_admin_chain_preparations (
 request_id uuid PRIMARY KEY,
 actor uuid NOT NULL,
 operation text NOT NULL CHECK(operation IN ('purchase','intake','fee')),
 expected_value integer NOT NULL,
 new_value integer NOT NULL,
 contract_address text NOT NULL CHECK(contract_address ~ '^0:[0-9a-f]{64}$'),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(expected_value<>new_value AND ((operation='fee' AND expected_value BETWEEN 0 AND 500 AND new_value BETWEEN 0 AND 500) OR (operation IN ('purchase','intake') AND expected_value BETWEEN 0 AND 1 AND new_value BETWEEN 0 AND 1)))
);
ALTER TABLE public.v4_admin_chain_preparations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_admin_chain_preparations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.v4_admin_chain_preparations TO service_role;
-- Public visibility is a projection only. Do not change custody/order status.
-- A restrictive policy also applies to direct REST queries; service-role
-- reconciliation and administration retain full historical access.
CREATE OR REPLACE FUNCTION public.v4_catalog_item_visible(p_item text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT COALESCE((SELECT NOT ('item:'||lower(p_item)=ANY(c.paused))
 FROM public.v4_admin_controls c WHERE c.id=1),false)
 AND COALESCE(p_item ~ '^0:[0-9a-fA-F]{64}$',false)
$$;
REVOKE ALL ON FUNCTION public.v4_catalog_item_visible(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.v4_catalog_item_visible(text) TO anon,authenticated;
DROP POLICY IF EXISTS v4_catalog_item_isolation ON public.products;
CREATE POLICY v4_catalog_item_isolation ON public.products AS RESTRICTIVE
 FOR SELECT TO anon,authenticated USING (
  CASE WHEN status='listed' AND product_metadata->>'chain_version'='v4-mainnet'
  THEN public.v4_catalog_item_visible(nft_item_address)
  ELSE true END
 );
-- A preparation record is not a submission or a finality receipt.
CREATE TABLE IF NOT EXISTS public.v4_admin_custody_preparations (
 request_id uuid PRIMARY KEY,
 actor uuid NOT NULL,
 escrow_address text NOT NULL CHECK(escrow_address ~ '^0:[0-9a-f]{64}$'),
 escrow_id text NOT NULL CHECK(escrow_id ~ '^[1-9][0-9]{0,19}$'),
 nft_address text NOT NULL CHECK(nft_address ~ '^0:[0-9a-f]{64}$'),
 seller_address text NOT NULL CHECK(seller_address ~ '^0:[0-9a-f]{64}$'),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.v4_admin_custody_preparations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_admin_custody_preparations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.v4_admin_custody_preparations TO service_role;
-- Only authenticated administrator re-observation requests, never payment retries.
CREATE TABLE IF NOT EXISTS public.v4_admin_order_reviews (
 request_id uuid PRIMARY KEY,
 actor uuid NOT NULL,
 order_id uuid NOT NULL REFERENCES public.marketplace_v3_mainnet_orders(id) ON DELETE RESTRICT,
 marketplace_raw text NOT NULL CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$'),
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v4_admin_order_reviews_order_idx ON public.v4_admin_order_reviews(order_id,created_at DESC);
ALTER TABLE public.v4_admin_order_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_admin_order_reviews FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.v4_admin_order_reviews TO service_role;
-- This is a successful scoped observation API scan, not a systemd heartbeat.
CREATE TABLE IF NOT EXISTS public.v4_observer_scan_status (
 marketplace_raw text PRIMARY KEY CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$'),
 last_success_at timestamptz NOT NULL DEFAULT now(),
 scanned integer NOT NULL CHECK(scanned BETWEEN 0 AND 5),
 found integer NOT NULL CHECK(found BETWEEN 0 AND scanned),
 persisted integer NOT NULL CHECK(persisted BETWEEN 0 AND found)
);
ALTER TABLE public.v4_observer_scan_status ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_observer_scan_status FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.v4_observer_scan_status TO service_role;
-- Manual oracle quote preparation, not a rate feed or finality receipt.
CREATE TABLE IF NOT EXISTS public.v4_admin_rate_preparations (
 request_id uuid PRIMARY KEY,
 actor uuid NOT NULL,
 marketplace_raw text NOT NULL CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$'),
 oracle_raw text NOT NULL CHECK(oracle_raw ~ '^0:[0-9a-f]{64}$'),
 rate_micros bigint NOT NULL CHECK(rate_micros BETWEEN 1 AND 1000000000),
 observed_at_epoch bigint NOT NULL CHECK(observed_at_epoch BETWEEN 1 AND 4294966995),
 expires_at_epoch bigint NOT NULL CHECK(expires_at_epoch=observed_at_epoch+300),
 source_note text NOT NULL CHECK(length(source_note) BETWEEN 5 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(marketplace_raw,observed_at_epoch)
);
ALTER TABLE public.v4_admin_rate_preparations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_admin_rate_preparations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.v4_admin_rate_preparations TO service_role;
COMMIT;
