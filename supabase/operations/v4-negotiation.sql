BEGIN;
-- Private versioned consent; never expose contacts through products, metadata,
-- public read models or a public database grant.
CREATE TABLE IF NOT EXISTS public.v4_negotiation_contacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
 seller_raw text NOT NULL CHECK(seller_raw ~ '^0:[0-9a-f]{64}$'),
 telegram_handle text NOT NULL CHECK(telegram_handle ~ '^[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz,
 UNIQUE(id,product_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS v4_negotiation_one_active_contact
 ON public.v4_negotiation_contacts(product_id) WHERE revoked_at IS NULL;
CREATE TABLE IF NOT EXISTS public.v4_negotiation_unlocks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id uuid NOT NULL,
 contact_id uuid NOT NULL,
 buyer_raw text NOT NULL CHECK(buyer_raw ~ '^0:[0-9a-f]{64}$'),
 network_global_id integer NOT NULL CHECK(network_global_id=-239),
 treasury_raw text NOT NULL CHECK(treasury_raw ~ '^0:[0-9a-f]{64}$'),
 amount_nano bigint NOT NULL DEFAULT 1000000000 CHECK(amount_nano=1000000000),
 payment_ref uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid','review')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 tx_hash text UNIQUE CHECK(tx_hash ~ '^[0-9a-f]{64}$'),
 message_hash text UNIQUE CHECK(message_hash ~ '^[0-9a-f]{64}$'),
 paid_at timestamptz,
 FOREIGN KEY(contact_id,product_id) REFERENCES public.v4_negotiation_contacts(id,product_id) ON DELETE RESTRICT,
 UNIQUE(contact_id,buyer_raw),
 CHECK(expires_at>created_at),
 CHECK(state<>'paid' OR (tx_hash IS NOT NULL AND message_hash IS NOT NULL AND paid_at IS NOT NULL))
);
ALTER TABLE public.v4_negotiation_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.v4_negotiation_unlocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_negotiation_contacts,public.v4_negotiation_unlocks FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.v4_negotiation_contacts TO service_role;
-- No payment state writes granted by this preparatory migration.
GRANT SELECT ON public.v4_negotiation_unlocks TO service_role;
CREATE OR REPLACE FUNCTION public.v4_set_negotiation_contact(p_product_id uuid,p_seller_raw text,p_marketplace_raw text,p_handle text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE existing public.v4_negotiation_contacts%ROWTYPE;
BEGIN
 IF p_seller_raw !~ '^0:[0-9a-f]{64}$' OR p_marketplace_raw !~ '^0:[0-9a-f]{64}$' OR
   (p_handle IS NOT NULL AND p_handle !~ '^[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$') THEN RAISE EXCEPTION 'invalid consent'; END IF;
 PERFORM 1 FROM public.products WHERE id=p_product_id AND seller_wallet_raw=p_seller_raw
  AND marketplace_contract_address=p_marketplace_raw AND status='listed' AND delivery_mode='escrow'
  AND listing_kind IS DISTINCT FROM 'auction' AND product_metadata->>'chain_version'='v4-mainnet'
  FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'listing ownership or state mismatch'; END IF;
 SELECT * INTO existing FROM public.v4_negotiation_contacts WHERE product_id=p_product_id AND revoked_at IS NULL;
 IF existing.id IS NOT NULL AND existing.seller_raw<>p_seller_raw THEN RAISE EXCEPTION 'seller identity mismatch'; END IF;
 IF existing.id IS NOT NULL AND existing.telegram_handle=p_handle THEN RETURN true; END IF;
 UPDATE public.v4_negotiation_contacts SET revoked_at=now() WHERE product_id=p_product_id AND revoked_at IS NULL;
 IF p_handle IS NOT NULL THEN
  INSERT INTO public.v4_negotiation_contacts(product_id,seller_raw,telegram_handle) VALUES(p_product_id,p_seller_raw,p_handle);
 END IF;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.v4_set_negotiation_contact(uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_set_negotiation_contact(uuid,text,text,text) TO service_role;
COMMIT;
