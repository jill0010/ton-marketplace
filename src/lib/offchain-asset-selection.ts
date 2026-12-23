// Client-only preparation; server re-verifies ownership, prices and wallet before listing.
export const channelBatchLimit=10
export const marketPageSize=50
export const offchainCatalogChangeKey="freegment:offchain-catalog-change:v1"
// This signal contains no asset, wallet, customer or authorization data.
export function notifyOffchainCatalogChanged(){
 try{localStorage.setItem(offchainCatalogChangeKey,Date.now()+":"+Math.random())}catch{/* The next focus/refresh still reads the server. */}
}
// The event only invalidates the current read. Never trust its payload as data.
export function observeOffchainCatalog(refresh:()=>void){
 const resume=()=>{if(document.visibilityState==="visible")refresh()}
 const changed=(event:StorageEvent)=>{if(event.key===offchainCatalogChangeKey)resume()}
 document.addEventListener("visibilitychange",resume)
 window.addEventListener("online",resume)
 window.addEventListener("storage",changed)
 return ()=>{
  document.removeEventListener("visibilitychange",resume)
  window.removeEventListener("online",resume)
  window.removeEventListener("storage",changed)
 }
}
// Both sources count the whole eligible inventory, independent of the visible page.
export function offchainInventoryTotal(snapshot:{peers:readonly unknown[]}|undefined,legacyTotal:number|null){
 return snapshot?.peers.length??legacyTotal
}
// The endpoint returns a page, not a count. A full page only establishes a
// lower bound; a shorter nonempty final page establishes the current total.
export function marketPageCount(offset:number,length:number){
 return {count:offset+length,more:length>=marketPageSize}
}
export type SavedChannel={chat_type?:string;chat_id:string;username:string;title:string;state:string;price_nano:string|null}
export function selectableChannel(row:SavedChannel,allowGroups=false){return (allowGroups||row.chat_type!=="supergroup")&&(row.state==="draft"||row.state==="delisted")}
type PublicAsset = Pick<SavedChannel,"username"|"title"|"chat_type">
function assetMatcher(search:string){
 // Telegram stores bare handles even though the UI displays @username.
 const query=search.trim().toLowerCase().replace(/^@/,"")
 return (row:PublicAsset)=>!query||row.username.toLowerCase().includes(query)||row.title.toLowerCase().includes(query)
}
export function filterSavedChannels<T extends SavedChannel>(rows:T[],search:string,state:string){
 const matches=assetMatcher(search)
 return rows.filter(r=>(state==="all"||r.state===state)&&matches(r))
}
export function filterMarketListings<T extends PublicAsset & {price_nano:string;checked_at:string}>(rows:readonly T[],search:string,kind:string,sort:string){
 const query=search.trim().toLowerCase().replace(/^@/,"").slice(0,128)
 const filtered=rows.filter(row=>(kind==="all"||(row.chat_type??"channel")===kind)&&(!query||row.username.toLowerCase().includes(query)||row.title.toLowerCase().includes(query)))
 return filtered.sort((a,b)=>{
  if(sort==="price_asc"||sort==="price_desc"){
   const left=BigInt(a.price_nano),right=BigInt(b.price_nano)
   return left===right?0:(left<right?-1:1)*(sort==="price_asc"?1:-1)
  }
  return Date.parse(b.checked_at)-Date.parse(a.checked_at)
 })
}
// A complete, unfiltered public snapshot can supply every local view instantly.
// Partial snapshots must never be mistaken for global search/price-ranking results.
export type OffchainCatalogPage<T>={available:boolean;items:T[];total:number;matched:number}
// Preserve a restored page until we have the unfiltered response. Only complete
// snapshots can combine groups and channels, and they always fit on one page.
export function assetFilter(snapshot:OffchainCatalogPage<unknown>|null,kind:string,offset:number){
 if(!snapshot?.available)return {paginated:false,kind,offset}
 const paginated=snapshot.total!==snapshot.items.length||snapshot.matched!==snapshot.total||snapshot.total>marketPageSize
 if(paginated)return kind==="peers"?{paginated,kind:"all",offset:0}:{paginated,kind,offset}
 return {paginated,kind:kind==="channel"||kind==="supergroup"?"peers":kind,offset:0}
}
export function marketPageFromSnapshot<T extends PublicAsset & {price_nano:string;checked_at:string}>(snapshot:OffchainCatalogPage<T>|null,kind:string,search:string,sort:string,offset:number):OffchainCatalogPage<T>|null{
 if(!snapshot||!snapshot.available)return null
 const query=search.trim().toLowerCase().replace(/^@/,"").slice(0,128)
 if(kind==="all"&&!query&&sort==="recent"&&offset===0)return snapshot
 if(snapshot.total!==snapshot.items.length||snapshot.matched!==snapshot.total)return null
 // The base snapshot is already in canonical recent order; stable sorting
 // preserves server tie order for identical prices/timestamps.
 const filtered=filterMarketListings(snapshot.items,search,kind,sort)
 return {available:true,total:snapshot.total,matched:filtered.length,items:filtered.slice(offset,offset+marketPageSize)}
}
export function selectChannelBatch(rows:SavedChannel[],previous:string[],ids:string[],allowGroups=false){
 const eligible=new Set(rows.filter(row=>selectableChannel(row,allowGroups)).map(r=>r.chat_id))
 return [...new Set([...previous,...ids])].filter(id=>eligible.has(id)).slice(0,channelBatchLimit)
}
export function nanoPriceInput(value:string|null){
 if(!value||!/^\d{1,18}$/.test(value)||!/[1-9]/.test(value))return ""
 const n=value.padStart(10,"0"),f=n.slice(-9).replace(/0+$/,"")
 return n.slice(0,-9)+(f?"."+f:"")
}
export function prepareChannelBatch(rows:SavedChannel[],ids:string[],allowGroups=false){
 const selected=selectChannelBatch(rows,[],ids,allowGroups)
 const byId=new Map(rows.map(r=>[r.chat_id,r]))
 const batch=selected.map(id=>byId.get(id)!).filter(r=>/^[a-z0-9_]{1,32}$/.test(r.username))
 return {input:batch.map(r=>"@"+r.username).join("\n"),prices:Object.fromEntries(batch.map(r=>[r.username,nanoPriceInput(r.price_nano)]))}
}
export function validBatchPrice(value:string){return /^\d{1,9}(?:\.\d{1,9})?$/.test(value)&&/[1-9]/.test(value)}
