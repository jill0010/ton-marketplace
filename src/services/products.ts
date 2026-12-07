import { supabase } from "../lib/supabase"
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
const PUBLIC_CATALOG_SELECT = "id,name,type,description,price,currency,image_url,status,delivery_mode,listing_kind,auction_ends_at,created_at"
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
  const url = new URL("/rest/v1/products", import.meta.env.VITE_SUPABASE_URL)
  url.searchParams.set("select", PUBLIC_CATALOG_SELECT)
  url.searchParams.set("status", "eq.listed")
  url.searchParams.set("order", "created_at.desc")
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string
  const headers: Record<string, string> = { apikey: key, Accept: "application/json" }
  // Legacy anon JWTs may be used as bearer tokens; newer publishable keys
  // are API keys only. Never use a logged-in user's token here.
  if (key.startsWith("eyJ") && key.split(".").length === 3) headers.Authorization = "Bearer " + key
  const response = await fetch(url, {
    headers,
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error("Catalog request failed (" + response.status + ")")
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw new Error("Invalid catalog response")
  const items = (data as DatabaseProduct[]).flatMap((item) => {
    const product = toProduct(item)
    return product && product.status === "listed" && product.listingMode !== "auction" ? [product] : []
  })
  if(epoch === catalogEpoch) {
    catalogSnapshot = { savedAt: Date.now(), items }
    try { sessionStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalogSnapshot)) } catch { /* optional */ }
  }
  return items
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
