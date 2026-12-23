import type { Product } from "../types/product.ts"
import { parseTonToNanotons } from "../../supabase/functions/_shared/ton-amount.ts"
import { nanoToTon, quoteAnchorNano } from "../../supabase/functions/_shared/marketplace-v4-sale-terms.ts"
import type { CatalogSort } from "./catalog.ts"
import { formatTelegramNumber } from "./formatTelegramNumber.ts"
import { PRODUCT_TYPE_LABELS, PRODUCT_TYPE_LABELS_ZH } from "../types/product.ts"

export const kinds = ["username","phone_number","gift","channel","group","bot"] as const
export type Kind = typeof kinds[number]
export function kindLabel(kind:Kind,t:(en:string,zh:string)=>string){
  switch(kind){
    case "username":return t("Collectible Username","收藏用户名")
    case "phone_number":return t("Collectible Number","收藏号码")
    case "gift":return t("Collectible Gift","收藏礼物")
    case "channel":return t("Public channel","公开频道")
    case "group":return t("Public group","公开群组")
    case "bot":return "Bot"
  }
}
export function label(kind: Kind, zh: boolean) {
  const labels = zh ? PRODUCT_TYPE_LABELS_ZH : PRODUCT_TYPE_LABELS
  return { ...labels, phone_number: labels.number, channel: zh ? "频道" : "Channel",
    group: zh ? "群组" : "Group", bot: "Bot" }[kind]
}

// A public projection, never the W04 private row or an instruction to pay.
// The server normalizes customer number/supergroup aliases and supplies a stable
// public key. A seller or payment route is deliberately absent from the view.
export type Listing = Readonly<{
  productId: string; version: number; kind: Kind; title: string; description: string
  listedAt: number; state: "listed" | "unavailable" | "delisted"
  priceMode: "fixed_gram" | "anchored_usdt"; priceUnits: string
}>
export type Rate = Readonly<{micros:string; observedAt:number; validUntil:number}>
export type Preview = Readonly<{
  productId:string; version:number; orderId:string; currency:"GRAM"; network:"TON mainnet"
  grossNano:string; extraNano:string; totalNano:string; recipient:string; reference:string
  issuedAt:number; expiresAt:number
}>
export type Catalog = Readonly<{items:readonly Listing[]; rate:Rate|null}>
export type Selection = Pick<Listing,"productId"|"version">

// Only public fields. The caller must resolve eligibility, key and version on
// the trusted side. No fabricated legacy contract IDs or delivery modes.
type Common = Pick<Listing,"version"|"listedAt"|"state"|"productId">
type CustomerProduct = Pick<Product,"title"|"subtitle"|"priceTonExact"|"status"|"listingMode"|"type"|"productMetadata">
type Peer = {chat_type:"channel"|"supergroup"|"bot"; title:string; username:string;
  reserved:boolean; ownership_verified:boolean; price_nano:string}
export function customerListing(c:Common, p:CustomerProduct|Peer): Listing {
  const {version,listedAt,productId,state}=c
  if ("chat_type" in p) {
    return {version,listedAt,productId,kind:p.chat_type==="supergroup"?"group":p.chat_type,
      title:p.title,description:"@"+p.username,priceMode:"fixed_gram",priceUnits:p.price_nano,
      state:state==="listed" && (p.ownership_verified!==true || p.reserved!==false)?"unavailable":state}
  }
  if(p.listingMode==="auction") throw Error("Auction requires existing auction flow")
  const a=p.productMetadata?.v4_anchor_micros ?? "0"
  const anchored=String(a)!=="0"
  if(anchored && (typeof a!=="string" || p.productMetadata?.chain_version!=="v4-mainnet"))
    throw Error("Invalid anchor metadata")
  return {version,listedAt,productId,kind:p.type==="number"?"phone_number":p.type,
    title:p.title,description:p.subtitle,state:p.status==="listed"?state:"delisted",
    priceMode:anchored?"anchored_usdt":"fixed_gram",
    priceUnits:anchored?String(a):parseTonToNanotons(p.priceTonExact).toString()}
}
export function publicListing(p:Listing):Listing {
  const {productId,version,kind,title,description,listedAt,state,priceMode,priceUnits}=p
  return {productId,version,kind,title,description,listedAt,state,priceMode,priceUnits}
}

const natural = (n:number) => Number.isSafeInteger(n) && n>0
const identifier = (s:string) => typeof s==="string" && /^[A-Za-z0-9_-]{1,96}$/.test(s)
const units = (s:string) => typeof s==="string" && /^[1-9]\d{0,18}$/.test(s) && BigInt(s)<=1000000000000000000n
export function gram(n:bigint) { return nanoToTon(n).replace(/\.?0+$/,"") }
export function titleFor(row:Listing) {
  return row.kind==="phone_number" ? formatTelegramNumber(row.title) : row.title
}
export function catalogView(catalog:Catalog,now:number,category:Kind|"all",query:string,sort:CatalogSort) {
  if(!natural(now)) throw Error("Invalid time")
  const seen = new Set<string>()
  const term = query.trim().toLowerCase()
  const rows = catalog.items.map(publicListing).map(row=>{
    if (!identifier(row.productId) || seen.has(row.productId) || !natural(row.version) ||
        !kinds.includes(row.kind) || !natural(row.listedAt) || row.listedAt>8640000000000 || !row.title?.trim() ||
        typeof row.description!=="string" || !units(row.priceUnits) ||
        !["fixed_gram","anchored_usdt"].includes(row.priceMode) ||
        !["listed","unavailable","delisted"].includes(row.state)) throw Error("Invalid storefront row")
    seen.add(row.productId)
    const {rate}=catalog
    let nano:bigint|null=null
    let anchor:string|null=null
    if (row.priceMode==="fixed_gram") nano=BigInt(row.priceUnits)
    else {
      const a=BigInt(row.priceUnits)
      if(a>1000000000000000n) throw Error("Invalid anchor")
      anchor=String(a/1000000n)+"."+String(a%1000000n).padStart(6,"0")
      if(rate && typeof rate.micros==="string" && natural(rate.observedAt) && natural(rate.validUntil) &&
        rate.observedAt<=now && now<rate.validUntil) {
        try { nano=quoteAnchorNano(row.priceUnits,rate.micros) } catch { nano=null }
      }
    }
    return {row,nano,anchor,observation:anchor===null ? null : rate}
  }).filter(({row})=>row.state!=="delisted" && (category==="all" || row.kind===category) &&
    [row.title,titleFor(row),row.description,row.productId].some(x=>x.toLowerCase().includes(term)))
  if(sort==="newest") rows.sort((a,b)=>b.row.listedAt-a.row.listedAt)
  if(sort==="price-asc" || sort==="price-desc") rows.sort((a,b)=>{
    if(a.nano===b.nano) return 0
    if(a.nano===null || b.nano===null) return a.nano===null?1:-1
    return (a.nano<b.nano?-1:1)*(sort==="price-asc"?1:-1)
  })
  return rows
}
export type DisplayItem=ReturnType<typeof catalogView>[number]
export function matchesPreview(item:DisplayItem,p:Preview,now:number) {
  const rate=item.observation
  return natural(now) && !!p && (!rate || (p.issuedAt>=rate.observedAt && p.expiresAt<=rate.validUntil)) && item.row.state==="listed" && item.nano!==null && p.productId===item.row.productId &&
    p.version===item.row.version && identifier(p.orderId) && p.currency==="GRAM" && p.network==="TON mainnet" &&
    natural(p.issuedAt) && natural(p.expiresAt) && p.expiresAt<=8640000000000 && p.issuedAt<=now && now<p.expiresAt &&
    typeof p.recipient==="string" && /^0:[a-f0-9]{64}$/.test(p.recipient) && !/^0:0+$/.test(p.recipient) &&
    typeof p.reference==="string" && /^[A-Za-z0-9:_-]{1,128}$/.test(p.reference) &&
    units(p.grossNano) && BigInt(p.grossNano)===item.nano && (p.extraNano==="0"||units(p.extraNano)) &&
    units(p.totalNano) && BigInt(p.totalNano)===item.nano+BigInt(p.extraNano)
}

export type OrderSummary = Readonly<{
  orderId:string; productId:string; version:number|null; createdAt:number
  grossNano:string; currency:"GRAM"|"TON"; state:"awaiting"|"review"|"paid"|"delivered"|"refunded"|"cancelled"
}>

// Reconstruct a buyer-visible snapshot; never spread a private database row.
export function orderSummary(row:OrderSummary,legacy=false):OrderSummary {
  const {orderId,productId,version,createdAt,grossNano,currency,state}=row
  if (!identifier(orderId) || !identifier(productId) || !(version===null?legacy:natural(version)) || !natural(createdAt) ||
      createdAt>8640000000000 || !units(grossNano) || (currency!=="GRAM" && !(legacy && currency==="TON")) ||
      (!["awaiting","review","paid","delivered","refunded"].includes(state) && !(legacy && state==="cancelled"))) throw Error("Invalid order")
  return {orderId,productId,version,createdAt,grossNano,currency,state}
}

// Transport types stay independent of browser clocks, storage and DOM.
type Request = {action:"catalog"} | ({action:"detail"} & Selection) |
  {action:"orders"} | {action:"order";orderId:string}
type Response = {action:"hold"} | {action:"catalog";eligibleUntil?:number;catalog:Catalog & {now:number}} |
  {action:"detail";eligibleUntil?:number;item:Listing;now:number;rate:Catalog["rate"]} |
  {action:"orders";orders:readonly OrderSummary[]} | {action:"order";order:OrderSummary}
export type StorefrontRead = (request:Request)=>Promise<Response>
