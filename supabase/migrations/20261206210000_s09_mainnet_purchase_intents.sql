-- S09 integrated Mainnet checkout: a browser quote is never a chain order.
-- A server-created, immutable intent is matched to an independently observed
-- successful Marketplace buy before existing proof, delivery and settlement flows.
CREATE TABLE IF NOT EXISTS public.marketplace_v3_mainnet_purchase_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  network_global_id integer NOT NULL DEFAULT -239 CHECK (network_global_id=-239),
  catalog_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  marketplace_raw text NOT NULL CHECK (marketplace_raw ~ '^0:[0-9a-f]{64}$'),
  chain_product_id numeric(20,0) NOT NULL CHECK (chain_product_id BETWEEN 1 AND 18446744073709551615),
  buyer_wallet_raw text NOT NULL CHECK (buyer_wallet_raw ~ '^0:[0-9a-f]{64}$'),
  price_nano numeric(36,0) NOT NULL CHECK (price_nano>0),
  reserve_nano numeric(36,0) NOT NULL DEFAULT 200000000 CHECK (reserve_nano=200000000),
  payment_query_id numeric(20,0) NOT NULL CHECK (payment_query_id BETWEEN 1 AND 18446744073709551615),
  deadline_seconds bigint NOT NULL CHECK (deadline_seconds BETWEEN 1 AND 4294967295),
  state text NOT NULL DEFAULT 'prepared' CHECK (state IN ('prepared','observed','manual_review')),
  bound_order_id uuid UNIQUE REFERENCES public.marketplace_v3_mainnet_orders(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  observed_at timestamptz,
  UNIQUE (network_global_id,marketplace_raw,payment_query_id)
);
CREATE INDEX IF NOT EXISTS marketplace_v3_mainnet_intents_product_idx
  ON public.marketplace_v3_mainnet_purchase_intents(catalog_product_id,created_at DESC);
CREATE INDEX IF NOT EXISTS marketplace_v3_mainnet_intents_requester_idx
  ON public.marketplace_v3_mainnet_purchase_intents(requester_id,created_at DESC);
ALTER TABLE public.marketplace_v3_mainnet_purchase_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.marketplace_v3_mainnet_purchase_intents FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.marketplace_v3_mainnet_purchase_intents TO service_role;

-- Indexed on-chain order identity is authoritative. This function only binds
-- the exact immutable intent and does NOT certify payment, NFT delivery or
-- release funds. An expired quote may still produce a real successful chain
-- transaction: compare the transaction's encoded deadline, not wall clock.
CREATE OR REPLACE FUNCTION public.mainnet_s09_bind_chain_order_intent(
  p_intent_id uuid,p_order_id uuid,p_deadline_seconds bigint
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE i public.marketplace_v3_mainnet_purchase_intents%ROWTYPE;
        o public.marketplace_v3_mainnet_orders%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Mainnet purchase intent binding requires service_role';
  END IF;
  SELECT * INTO i FROM public.marketplace_v3_mainnet_purchase_intents
    WHERE id=p_intent_id FOR UPDATE;
  SELECT * INTO o FROM public.marketplace_v3_mainnet_orders
    WHERE id=p_order_id FOR UPDATE;
  IF i.id IS NULL OR o.id IS NULL OR
     i.network_global_id<>-239 OR o.network_global_id<>-239 OR
     i.marketplace_raw<>o.marketplace_raw OR
     i.chain_product_id<>o.chain_product_id OR
     i.buyer_wallet_raw<>o.buyer_wallet_raw OR
     i.payment_query_id<>o.payment_query_id OR
     i.price_nano<>o.price_nano OR
     i.reserve_nano<>o.reserve_nano OR
     i.deadline_seconds<>p_deadline_seconds OR
     i.state NOT IN ('prepared','observed') OR
     (i.bound_order_id IS NOT NULL AND i.bound_order_id<>o.id) OR
     o.payment_state NOT IN ('unverified','observed','finalized')
  THEN RAISE EXCEPTION 'Mainnet indexed order does not match purchase intent'; END IF;
  IF EXISTS (SELECT 1 FROM public.marketplace_v3_mainnet_purchase_intents
    WHERE bound_order_id=o.id AND id<>i.id) THEN
    RAISE EXCEPTION 'Mainnet chain order already bound to another intent';
  END IF;
  UPDATE public.marketplace_v3_mainnet_purchase_intents
    SET state='observed',bound_order_id=o.id,observed_at=COALESCE(observed_at,now())
    WHERE id=i.id;
  RETURN TRUE;
END; $$;
REVOKE ALL ON FUNCTION public.mainnet_s09_bind_chain_order_intent(uuid,uuid,bigint)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mainnet_s09_bind_chain_order_intent(uuid,uuid,bigint)
  TO service_role;
