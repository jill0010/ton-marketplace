-- Preserve historical listing rows while permitting verified new custody listings.
-- The exact Marketplace + product ID unique index remains unchanged.
BEGIN;
CREATE UNIQUE INDEX products_nft_item_active_unique ON public.products (nft_item_address)
  WHERE nft_item_address IS NOT NULL AND status NOT IN ('sold','delisted');
DROP INDEX public.products_nft_item_address_unique;
COMMIT;
