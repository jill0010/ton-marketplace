// DEV only. Request-scoped dependencies are supplied by a trusted backend,
// never deserialized from the caller. No HTTP listener, write, wallet or grant.
import { priceOfficial, validRate } from "./w06-official-quotes.ts"
import { isOrderOwnedByVerifiedWallet } from "../verify-manual-product-payment/shared/order-identity.ts"
import { catalogView, customerListing, orderSummary, publicListing,
  type Catalog, type Listing, type OrderSummary, type Selection } from "../../../src/lib/unified-storefront.ts"
import type { Product } from "../../../src/types/product.ts"

type Buyer = {userId:string;walletAddress:string}
type LegacyOrder = OrderSummary & {buyer_user_id:string;buyer_wallet_raw:string}
type LegacyListing =
  | {product:Product;version:number;anchorMicros:string}
  | {peer:Extract<Parameters<typeof customerListing>[1],{chat_type:string}>; key:Selection;listedAt:number}
type Trusted = {
  // Same read snapshot for route checks, official rows and customer inputs.
  query:(text:string,values:readonly unknown[])=>Promise<readonly {item:unknown}[]>
  // Bound inside the same trusted snapshot by a restricted projection owner.
  projected?:readonly {item:unknown}[]
  releases:readonly Selection[]
  customers:()=>Promise<readonly LegacyListing[]>
  clock:()=>number
  rate:Parameters<typeof validRate>[0]
  policy:Parameters<typeof validRate>[1]
  verifiedBuyer:()=>Promise<Buyer|null>
  legacyOrders:(buyer:Buyer,id:string|null)=>Promise<readonly LegacyOrder[]>
}
const uuid=(v:unknown):v is string=>typeof v==="string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v)
const positive=(n:unknown)=>Number.isSafeInteger(n) && Number(n)>0
function hold():never { throw Error("W08_READ_HOLD") }
function exact(v:unknown,keys:string[]):v is Record<string,unknown>{
  return !!v && typeof v==="object" && Object.getPrototypeOf(v)===Object.prototype &&
    Reflect.ownKeys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k))
}

// Resolve by ID with the existing customer service, not cached browser data.
// Explicit terms come from the trusted detail loader: a missing anchor in the
// legacy public transport does not establish a fixed price.
function normalize(input:LegacyListing):Listing[] {
  if("peer" in input){
    const {key,listedAt,peer}=input
    if(peer.reserved!==false || peer.ownership_verified!==true ||
      !["channel","supergroup"].includes(peer.chat_type) || !/^peer_[a-z0-9_-]+$/.test(key.productId)) return []
    if(typeof peer.username!=="string"||!/^[a-z0-9_]{1,32}$/i.test(peer.username))return []
    return [customerListing({...key,listedAt,state:"listed"},{...peer,title:"@"+peer.username})]
  }
  const {product:p,version,anchorMicros}=input
  if(p.status!=="listed" || p.listingMode==="auction" || !uuid(p.id) ||
      !["TON","GRAM"].includes(p.currency) || !["escrow","manual"].includes(p.deliveryMode) ||
      !["username","number","gift"].includes(p.type)) return []
  if(typeof anchorMicros!=="string" || !/^(0|[1-9]\d{0,15})$/.test(anchorMicros)) return []
  const metadata=p.productMetadata
  if(metadata?.v4_anchor_micros!=null && String(metadata.v4_anchor_micros)!==anchorMicros) return []
  if(anchorMicros!=="0" && metadata?.chain_version!=="v4-mainnet") return []
  return [customerListing({productId:p.id,version,listedAt:Math.floor(Date.parse(p.createdAt)/1000),state:"listed"},
    {...p,productMetadata:{chain_version:metadata?.chain_version,v4_anchor_micros:anchorMicros}})]
}

async function catalog(t:Trusted,detailId?:string){
  const release=new Map<string,number>()
  for(const {productId,version} of t.releases){
    if(!uuid(productId) || !positive(version) || release.has(productId)) hold()
    release.set(productId,version)
  }
  const rows=t.projected??await t.query("SELECT item FROM w08_private.catalog($1::jsonb) AS c(item)",
    [JSON.stringify(Object.fromEntries(release))])
  const official=rows.map(({item})=>{
    const row=publicListing(item as Listing)
    if(!uuid(row.productId) || release.get(row.productId)!==row.version ||
        row.state!=="listed" || row.kind==="bot") hold()
    if(row.kind==="channel"||row.kind==="group"){
      if(typeof row.title!=="string"||!/^@[a-z][a-z0-9_]{3,31}$/.test(row.title))hold()
      return {...row,description:""}
    }
    return row
  })
  const existing=(await t.customers()).flatMap(normalize)
  const ids=existing.map(p=>p.productId).filter(uuid)
  const routes=ids.length?await t.query(
    "SELECT id::text AS item FROM unnest($1::uuid[]) AS p(id) WHERE w07_private.route(id)='existing'",[ids]):[]
  const confirmed=new Set(routes.map(r=>r.item))
  const items=[...official,...existing.filter(p=>!uuid(p.productId)||confirmed.has(p.productId))]
  const now=t.clock()
  let rate:Catalog["rate"]=null
  if(items.some(row=>row.priceMode==="anchored_usdt")){
    try {
      const {micros,observedAt,validUntil}=validRate(t.rate,t.policy,now)
      rate={micros,observedAt,validUntil}
    } catch { /* unavailable quotes stay null; fixed listings are independent */ }
  }
  const view=catalogView({items,rate},now,"all","","newest")
  const handles=new Map<string,string>()
  // Verify the public calculation against W06 in the same read snapshot.
  // Do not freeze a payment quote or fabricate an order for a price review.
  for(const {row,nano} of view){
    // Channels and groups share a case-insensitive namespace across both sources.
    // Check both sides of a collision, without blocking unrelated direct details.
    if(row.kind==="channel"||row.kind==="group"){
      const handle=row.title.toLowerCase(), prior=handles.get(handle)
      if(prior!==undefined&&(detailId===undefined||detailId===prior||detailId===row.productId))hold()
      handles.set(handle,row.productId)
    }
    if(uuid(row.productId)&&nano!==null&&priceOfficial(row,now,t.rate,t.policy).grossNano!==nano.toString())hold()
  }
  return {items:view.map(x=>x.row),rate,now}
}

async function history(t:Trusted,id:string|null){
  const auth=await t.verifiedBuyer()
  if(!auth || !uuid(auth.userId) || typeof auth.walletAddress!=="string" ||
     !/^0:[a-f0-9]{64}$/.test(auth.walletAddress) || /^0:0+$/.test(auth.walletAddress)) hold()
  const buyer={userId:auth.userId,walletAddress:auth.walletAddress}
  const rows=id===null||uuid(id)?await t.query(
    "SELECT item FROM w08_private.history($1::uuid,$2::text,$3::uuid) AS h(item)",
    [buyer.userId,buyer.walletAddress,id]):[]
  const orders=rows.map(({item})=>orderSummary(item as OrderSummary))
  for(const row of await t.legacyOrders({...buyer},id)){
    if(!isOrderOwnedByVerifiedWallet(row,buyer)) hold()
    orders.push(orderSummary(row,true))
  }
  const current=await t.verifiedBuyer()
  if(!current || current.userId!==buyer.userId || current.walletAddress!==buyer.walletAddress ||
    new Set(orders.map(o=>o.orderId)).size!==orders.length ||
    (id!==null && orders.some(o=>o.orderId!==id))) hold()
  return orders.sort((a,b)=>b.createdAt-a.createdAt || a.orderId.localeCompare(b.orderId))
}

// All responses are read-only. A stale selection, unknown key or malformed input
// has no fallback to another payment route. Never expose provider/SQL error text.
export async function readStorefront(request:unknown,t:Trusted){
  try {
    if(exact(request,["action"]) && request.action==="catalog")
      return {action:"catalog",catalog:await catalog(t)} as const
    if(exact(request,["action","productId","version"]) && request.action==="detail" &&
       typeof request.productId==="string" && positive(request.version)){
      const {items,now,rate}=await catalog(t,request.productId)
      const item=items.find(p=>p.productId===request.productId && p.version===request.version)
      if(!item) hold()
      return {action:"detail",item,now,rate} as const
    }
    if(exact(request,["action"]) && request.action==="orders")
      return {action:"orders",orders:await history(t,null)} as const
    if(exact(request,["action","orderId"]) && request.action==="order" &&
      typeof request.orderId==="string" && /^[A-Za-z0-9_-]{1,96}$/.test(request.orderId)){
      const [order]=await history(t,request.orderId)
      if(!order) hold()
      return {action:"order",order} as const
    }
    return hold()
  } catch { return {action:"hold"} as const }
}
