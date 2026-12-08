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
-- Initial read grant; the staged guarded RPCs below use service-role writes.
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
-- One unresolved or paid entitlement per listing and buyer, even after a
-- contact edit. Preserve the exact consented snapshot for an existing intent.
CREATE UNIQUE INDEX IF NOT EXISTS v4_negotiation_buyer_listing ON public.v4_negotiation_unlocks(product_id,buyer_raw);
GRANT INSERT,UPDATE ON public.v4_negotiation_unlocks TO service_role;
-- Bind the historical listing at the time the buyer prepares the service.
-- Older rows without this evidence remain ineligible for incentive approval.
ALTER TABLE public.v4_negotiation_unlocks ADD COLUMN IF NOT EXISTS marketplace_raw text CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$');
ALTER TABLE public.v4_negotiation_unlocks ADD COLUMN IF NOT EXISTS chain_product_id numeric(20,0) CHECK(chain_product_id BETWEEN 1 AND 18446744073709551615);
ALTER TABLE public.v4_negotiation_unlocks ADD COLUMN IF NOT EXISTS nft_item_raw text CHECK(nft_item_raw ~ '^0:[0-9a-f]{64}$');
ALTER TABLE public.v4_negotiation_unlocks ADD COLUMN IF NOT EXISTS buyer_tx_hash text;
ALTER TABLE public.v4_negotiation_unlocks ADD COLUMN IF NOT EXISTS masterchain_seqno bigint;
CREATE OR REPLACE FUNCTION public.v4_prepare_negotiation(p_product_id uuid,p_buyer text,p_marketplace text,p_treasury text,p_contact_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE c public.v4_negotiation_contacts%ROWTYPE; u public.v4_negotiation_unlocks%ROWTYPE; listing public.products%ROWTYPE; paused_scopes text[];
BEGIN
 IF p_buyer !~ '^0:[0-9a-f]{64}$' OR p_treasury !~ '^0:[0-9a-f]{64}$' OR p_buyer=p_treasury THEN RAISE EXCEPTION 'invalid buyer'; END IF;
 SELECT paused INTO paused_scopes FROM public.v4_admin_controls WHERE id=1 FOR SHARE;
 IF NOT FOUND OR paused_scopes && ARRAY['all','checkout','negotiation'] THEN RAISE EXCEPTION 'negotiation paused'; END IF;
 SELECT * INTO listing FROM public.products WHERE id=p_product_id AND NOT ('item:'||nft_item_address=ANY(paused_scopes)) AND NOT ((CASE WHEN type::text='number' THEN 'phone_number' ELSE type::text END)=ANY(paused_scopes)) AND status='listed' AND delivery_mode='escrow'
  AND listing_kind IS DISTINCT FROM 'auction' AND marketplace_contract_address=p_marketplace
  AND seller_wallet_raw<>p_buyer AND product_metadata->>'chain_version'='v4-mainnet'
  AND ((product_metadata->>'v4_sale_expires_at')::bigint=0 OR (product_metadata->>'v4_sale_expires_at')::bigint>extract(epoch FROM now()))
  FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'listing unavailable'; END IF;
 SELECT * INTO u FROM public.v4_negotiation_unlocks WHERE product_id=p_product_id AND buyer_raw=p_buyer;
 IF FOUND THEN RETURN jsonb_build_object('created',false,'id',u.id,'state',u.state); END IF;
 SELECT * INTO c FROM public.v4_negotiation_contacts WHERE product_id=p_product_id AND id=p_contact_id AND revoked_at IS NULL;
 IF NOT FOUND OR c.seller_raw=p_buyer OR c.seller_raw IS DISTINCT FROM listing.seller_wallet_raw OR listing.marketplace_product_id IS NULL OR listing.nft_item_address IS NULL THEN RAISE EXCEPTION 'consent unavailable'; END IF;
 INSERT INTO public.v4_negotiation_unlocks(product_id,contact_id,buyer_raw,network_global_id,treasury_raw,expires_at,marketplace_raw,chain_product_id,nft_item_raw)
 VALUES(p_product_id,c.id,p_buyer,-239,p_treasury,now()+interval '5 minutes',p_marketplace,listing.marketplace_product_id,listing.nft_item_address) RETURNING * INTO u;
 RETURN jsonb_build_object('created',true,'id',u.id,'state',u.state,'payment_ref',u.payment_ref,'expires_at',u.expires_at);
END;
$$;
CREATE OR REPLACE FUNCTION public.v4_finalize_negotiation(p_id uuid,p_buyer text,p_treasury text,p_ref uuid,p_tx text,p_msg text,p_buyer_tx text,p_mc bigint,p_paid_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE u public.v4_negotiation_unlocks%ROWTYPE;
BEGIN
 IF p_tx !~ '^[0-9a-f]{64}$' OR p_msg !~ '^[0-9a-f]{64}$' OR p_buyer_tx !~ '^[0-9a-f]{64}$' OR p_tx=p_buyer_tx OR p_mc<=0 OR p_paid_at IS NULL THEN RETURN false; END IF;
 SELECT * INTO u FROM public.v4_negotiation_unlocks WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR u.buyer_raw<>p_buyer OR u.treasury_raw<>p_treasury OR u.payment_ref<>p_ref OR u.amount_nano<>1000000000 OR u.network_global_id<>-239 THEN RETURN false; END IF;
 IF u.state='paid' THEN RETURN u.tx_hash=p_tx AND u.message_hash=p_msg AND u.buyer_tx_hash=p_buyer_tx; END IF;
 IF u.state<>'pending' OR p_paid_at<date_trunc('second',u.created_at) OR p_paid_at>u.expires_at THEN RETURN false; END IF;
 UPDATE public.v4_negotiation_unlocks SET state='paid',tx_hash=p_tx,message_hash=p_msg,buyer_tx_hash=p_buyer_tx,masterchain_seqno=p_mc,paid_at=p_paid_at WHERE id=u.id;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.v4_prepare_negotiation(uuid,text,text,text,uuid),public.v4_finalize_negotiation(uuid,text,text,uuid,text,text,text,bigint,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_prepare_negotiation(uuid,text,text,text,uuid),public.v4_finalize_negotiation(uuid,text,text,uuid,text,text,text,bigint,timestamptz) TO service_role;
COMMIT;
