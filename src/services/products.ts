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
    status: item.status as "listed" | "sold",
    listingMode: item.listing_kind === "auction" ? "auction" : "sale",
    auctionEndsAt: item.auction_ends_at ?? null,
    createdAt: item.created_at,
  }
}

const PRODUCT_SELECT = "id, name, type, description, price, currency, image_url, product_metadata, marketplace_contract_address, marketplace_product_id, nft_item_address, status, delivery_mode, listing_kind, auction_ends_at, created_at"

export async function getListedProducts(): Promise<Product[]> {
  const { data, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("status", "listed")
    .order("created_at", { ascending: false })

  if (error) throw new Error(`读取商品失败：${error.message}`)

  return (data as DatabaseProduct[]).flatMap((item) => {
    const product = toProduct(item)
    const metadata=product?.productMetadata;
    const expiry=metadata?.v4_sale_expires_at;
    const unavailable=metadata?.v4_sale_available===false||(typeof expiry==="number"&&expiry>0&&expiry<=Math.floor(Date.now()/1000));
    return product && !unavailable && product.listingMode !== "auction" ? [product] : []
  })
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
