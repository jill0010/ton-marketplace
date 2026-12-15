import { supabase } from "../lib/supabase"
import { loadPublicCatalog } from "../lib/public-catalog-transport"
import { usernameNamePatterns, uniqueUsernameListing } from "../lib/username-listing-link"
import type { DeliveryMode, Product, ProductCurrency, ProductType } from "../types/product"

type DatabaseProduct = {
  id: string
  name: string
  type: string
  description: string | null
  price: number | string
  currency: string
  image_url: string | null
  product_metadata?: Record<string, unknown> | null
  marketplace_contract_address?: string | null
  marketplace_product_id?: string | number | null
  nft_item_address?: string | null
  seller_wallet_raw?: string | null
  status: string
  delivery_mode: string
  listing_kind?: string | null
  auction_ends_at?: string | null
  created_at: string
}

function toProductType(type: string): ProductType | null {
  if (type === "phone_number") return "number"
  if (type === "username" || type === "number" || type === "gift") return type
  return null
}

function toProduct(item: DatabaseProduct): Product | null {
  const productType = toProductType(item.type)
  if (!productType || (item.currency !== "GRAM" && item.currency !== "TON") ||
      !["listed", "sold"].includes(item.status)) return null
  if (item.delivery_mode !== "manual" && item.delivery_mode !== "escrow") return null

  const priceTonExact = String(item.price)
  if (!/^(0|[1-9][0-9]*)(\.[0-9]{1,9})?$/.test(priceTonExact)) return null
  const priceTon = Number(priceTonExact)
  if (!Number.isFinite(priceTon) || priceTon < 0) return null

  return {
    id: item.id,
    type: productType,
    title: item.name,
    subtitle: item.description ?? "",
    priceTon,
    priceTonExact,
    currency: item.currency as ProductCurrency,
    deliveryMode: item.delivery_mode as DeliveryMode,
    imageUrl: item.image_url,
    productMetadata: item.product_metadata ?? undefined,
    marketplaceContractAddress: item.marketplace_contract_address,
    marketplaceProductId: item.marketplace_product_id == null ? null : String(item.marketplace_product_id),
    nftItemAddress: item.nft_item_address,
    sellerWalletRaw: item.seller_wallet_raw,
    status: item.status as "listed" | "sold",
    listingMode: item.listing_kind === "auction" ? "auction" : "sale",
    auctionEndsAt: item.auction_ends_at ?? null,
    createdAt: item.created_at,
  }
}

const PRODUCT_SELECT = "id, name, type, description, price, currency, image_url, product_metadata, marketplace_contract_address, marketplace_product_id, nft_item_address, seller_wallet_raw, status, delivery_mode, listing_kind, auction_ends_at, created_at"

// The public catalog does not depend on a wallet, an administrator session,
// or the GoTrue auth lock. RLS still limits the request to public listed rows.
// Detail/checkout queries keep the existing client and full product fields.
const CATALOG_CACHE_KEY = "ton-marketplace:public-catalog:v1"
const CATALOG_CACHE_TTL = 60_000
type CatalogSnapshot = { savedAt: number; items: Product[] }
let catalogSnapshot: CatalogSnapshot | null = null
let catalogRequest: Promise<Product[]> | null = null
let catalogEpoch = 0

export function invalidateListedProductsCache() {
  catalogEpoch++
  catalogSnapshot = null
  catalogRequest = null
  try { sessionStorage.removeItem(CATALOG_CACHE_KEY) } catch { /* optional */ }
}

export function getCachedListedProducts(): Product[] | null {
  try {
    if (!catalogSnapshot) {
      const saved = sessionStorage.getItem(CATALOG_CACHE_KEY)
      if (saved) catalogSnapshot = JSON.parse(saved) as CatalogSnapshot
    }
    if (catalogSnapshot && Array.isArray(catalogSnapshot.items) &&
        Number.isFinite(catalogSnapshot.savedAt) &&
        Date.now() >= catalogSnapshot.savedAt &&
        Date.now() - catalogSnapshot.savedAt <= CATALOG_CACHE_TTL) return catalogSnapshot.items
  } catch { /* Storage is optional; the live query remains available. */ }
  catalogSnapshot = null
  return null
}

async function fetchPublicCatalog(epoch: number): Promise<Product[]> {
  const edge = typeof window !== "undefined" && ["https://freegment.com","https://ton-marketplace-cvj.pages.dev"].includes(window.location.origin)
  const data = await loadPublicCatalog(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, edge)
  const items = (data as DatabaseProduct[]).flatMap((item) => {
    const product = toProduct(item)
    return product && product.status === "listed" && product.listingMode !== "auction" ? [product] : []
  })
  if(epoch === catalogEpoch) {
    catalogSnapshot = { savedAt: Date.now(), items }
    try { sessionStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalogSnapshot)) } catch { /* optional */ }
  }
  return epoch === catalogEpoch ? items : getListedProducts()
}

export function getListedProducts(): Promise<Product[]> {
  if (catalogRequest) return catalogRequest
  const epoch = catalogEpoch
  const request = fetchPublicCatalog(epoch).finally(() => { if(catalogRequest === request) catalogRequest = null })
  catalogRequest = request
  return request
}

export async function getListedProductById(id: string): Promise<Product | null> {
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("id", id)
    .in("status", ["listed", "sold"])
    .maybeSingle()

  if (error) throw new Error(`读取商品详情失败：${error.message}`)
  return data ? toProduct(data as DatabaseProduct) : null
}

// Resolve against live public rows, never the cached catalog. Underscores in
// Telegram usernames are escaped as literal characters in the ILIKE pattern.
export async function getCurrentUsernameListingId(slug:string):Promise<string|null>{
 const patterns=usernameNamePatterns(slug);
 if(patterns.length!==2)return null;
 const results=await Promise.all(patterns.map(pattern=>supabase.from("products").select("id,name").eq("type","username").eq("status","listed").eq("listing_kind","fixed_price").ilike("name",pattern).limit(2)));
 if(results.some(result=>result.error))throw Error("Unable to resolve username listing.");
 // A truncated response could hide a conflicting listing. Fail closed.
 if(results.some(result=>(result.data?.length??0)>=2))return null;
 return uniqueUsernameListing(results.flatMap(result=>result.data??[]),slug);
}
