import {catalogView, gram, type Catalog, type DisplayItem, type Listing,
  type Selection, type StorefrontRead} from "./unified-storefront.ts"
import {filterMarket, matchesAssetTab, type MarketFact, type MarketFilters, type MarketSnapshot} from "./market-filters.ts"
import {marketPageSize} from "./offchain-asset-selection.ts"
import {createMarketClock} from "./market-clock.ts"
import {publicPeerHandle} from "./username-view.ts"
import type {Product} from "../types/product.ts"

// An explicit dependency of the isolated route tree. No endpoint, session,
// environment toggle or checkout fallback is selected from a URL.
export type {StorefrontRead}

// Start the monotonic clock before dispatch. Time in flight consumes the W06
// validity window, never extends it. Untimed reads do not start a timer.
export type TimedRead<T>={value:T;now?:number;until?:number;withoutRate?:()=>T}
export async function readWithDeadline<T>(load:()=>Promise<TimedRead<T>>){
  const elapsed=createMarketClock(0)
  const {value,now,until,withoutRate}=await load()
  if(until===undefined)return {current:()=>value}
  if(now===undefined||!Number.isSafeInteger(now)||!Number.isSafeInteger(until))throw Error("Unavailable")
  const expired=()=>elapsed.read()>=until-now
  if(expired()){
    const fallback=withoutRate?.()??null
    return {current:()=>fallback}
  }
  return {current:()=>expired()?null:value,
    subscribe:(refresh:()=>void)=>elapsed.subscribe(()=>{if(expired())refresh()})}
}

export async function loadCatalog(read:StorefrontRead){
  const r=await read({action:"catalog"})
  if(r.action!=="catalog")throw Error("Unavailable")
  const {catalog}=r
  // Eligibility is a hard stop even for fixed amounts. Never use a rate fallback.
  if(r.eligibleUntil!==undefined){
    const [row]=catalog.items
    if(catalog.items.length!==1 || !row)throw Error("Unavailable")
    return {value:readCatalog(catalog),now:catalog.now,until:deadline(row,catalog.now,r.eligibleUntil,catalog.rate)}
  }
  // Expiry invalidates anchored amounts, not inventory or fixed GRAM listings.
  return {value:readCatalog(catalog),now:catalog.now,until:catalog.rate?.validUntil,
    withoutRate:()=>readCatalog({...catalog,rate:null})}
}

export type CardProduct = Product | (Pick<Product,"id"|"title"|"subtitle"|"type"|"createdAt"|"status"|"listingMode"|"imageUrl"> &
  {readVersion:number; readGram:string|null})
export type SnapshotPeer = {
  source:"snapshot"; username:string; chat_type:"channel"|"supergroup"
  selection:Selection; price_nano:string|null; reserved:false; ownership_verified:false
}
// A copied review URL without its scoped reader must never resolve through
// the original manual checkout, even when the same ID exists there.
export const versionParam="w08Version"
export function reviewLink(path:string,key:Selection){
  return path+key.productId+"?"+versionParam+"="+key.version
}
export function productLink(p:CardProduct){
  return "readVersion" in p?reviewLink("/product/",{productId:p.id,version:p.readVersion}):"/product/"+p.id
}
export function selectionFor(id:string|undefined,search:string):Selection|null{
  const versions=new URLSearchParams(search).getAll(versionParam)
  const v=versions[0]
  return id&&/^[a-zA-Z0-9_-]{1,96}$/.test(id)&&versions.length===1&&/^[1-9]\d*$/.test(v)&&Number.isSafeInteger(Number(v))
    ?{productId:id,version:Number(v)}:null
}

function visible(row:Listing){
  if(row.state!=="listed"||row.kind==="bot")throw Error("Unavailable")
  if(row.kind!=="group"&&row.kind!=="channel")return row
  // W04 uses approved public_handle. A customer peer is normalized by the
  // server from its username. Never display an editable peer title or bio.
  const title=publicPeerHandle(row.kind,row.title.replace(/^@/,""))
  if(!title||title==="—"||title!==row.title)throw Error("Missing public handle")
  return {...row,title,description:""}
}

export function readCatalog(snapshot:Catalog & {now:number}){
  const products:CardProduct[]=[], peers:SnapshotPeer[]=[], ordered:MarketFact[]=[]
  const handles=new Set<string>()
  const rows=catalogView(snapshot,snapshot.now,"all","","default")
  for(const {row:raw,nano} of rows){
    const row=visible(raw)
    const {productId:id,version,kind,title,listedAt}=row
    const fact={price:nano,listedAt,status:"sale"} as const
    if(kind==="channel"||kind==="group"){
      const username=title.slice(1)
      if(handles.has(username.toLowerCase()))throw Error("Ambiguous handle")
      handles.add(username.toLowerCase())
      peers.push({username,chat_type:kind==="group"?"supergroup":"channel",source:"snapshot",
        selection:{productId:id,version},price_nano:nano?.toString()??null,reserved:false,ownership_verified:false})
      ordered.push({...fact,category:"offchain",key:username})
    }else if(kind!=="bot"){
      const type=kind==="phone_number"?"number":kind
      products.push({id,title,type,subtitle:row.description,status:"listed",createdAt:new Date(listedAt*1000).toISOString(),
        readGram:nano===null?null:gram(nano),readVersion:version})
      ordered.push({...fact,category:type,key:id,number:type==="number"?title:undefined})
    }
  }
  return {market:{now:snapshot.now,ordered},products,peers}
}
export type ProjectedCatalog=ReturnType<typeof readCatalog>
export function peerPage(peers:SnapshotPeer[],market:MarketSnapshot,kind:string,search:string,filters:MarketFilters,offset:number){
  const query=search.trim().replace(/^@/,"").toLowerCase()
  const subset=peers.filter(p=>matchesAssetTab(p.chat_type,kind)&&p.username.toLowerCase().includes(query))
  const rows=filterMarket(subset,p=>p.username,market,"offchain",filters)
  return {available:true,items:rows.slice(offset,offset+marketPageSize),matched:rows.length,total:peers.length}
}

function deadline(row:Listing,now:number,until:number,rate:Catalog["rate"]){
  if(!Number.isSafeInteger(until)||!Number.isSafeInteger(now)||until<=now||until-now>300||
     rate!==null||row.kind!=="channel"||row.priceMode!=="fixed_gram")throw Error("Unavailable")
  return until
}

export async function readItem(read:StorefrontRead,key:Selection,peer:boolean){
  const r=await read({action:"detail",productId:key.productId,version:key.version})
  if(r.action!=="detail"||r.item.productId!==key.productId||r.item.version!==key.version)throw Error("Unavailable")
  const row=visible(r.item)
  if(peer!==(row.kind==="channel"||row.kind==="group"))throw Error("Wrong category")
  const [item]=catalogView({items:[row],rate:r.rate},r.now,"all","","default")
  if(r.eligibleUntil!==undefined)
    return {item,now:r.now,eligibleUntil:deadline(row,r.now,r.eligibleUntil,r.rate)}
  return {item,now:r.now}
}

// A fresh detail read precedes every confirmation. On a changed amount show
// the new detail first. A quote is neither an order nor a transfer instruction.
export function samePrice(a:DisplayItem,b:DisplayItem){
  return a.nano!==null&&a.nano===b.nano&&a.row.productId===b.row.productId&&a.row.version===b.row.version&&
    a.row.kind===b.row.kind&&a.row.title===b.row.title&&a.row.priceMode===b.row.priceMode&&a.row.priceUnits===b.row.priceUnits
}
