// Client-only preparation; server re-verifies ownership, prices and wallet before listing.
export const channelBatchLimit=10
export const marketPageSize=50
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
 const matches=assetMatcher(search)
 const filtered=rows.filter(row=>(kind==="all"||(row.chat_type??"channel")===kind)&&matches(row))
 return filtered.sort((a,b)=>{
  if(sort==="price_asc"||sort==="price_desc"){
   const left=BigInt(a.price_nano),right=BigInt(b.price_nano)
   return left===right?0:(left<right?-1:1)*(sort==="price_asc"?1:-1)
  }
  return Date.parse(b.checked_at)-Date.parse(a.checked_at)
 })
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
