// Client-only preparation; server re-verifies ownership, prices and wallet before listing.
export const channelBatchLimit=10
export type SavedChannel={chat_type?:string;chat_id:string;username:string;title:string;state:string;price_nano:string|null}
export function selectableChannel(row:SavedChannel,allowGroups=false){return (allowGroups||row.chat_type!=="supergroup")&&(row.state==="draft"||row.state==="delisted")}
export function filterSavedChannels<T extends SavedChannel>(rows:T[],search:string,state:string){
 const query=search.trim().toLowerCase().replace(/^@/,"")
 return rows.filter(r=>(state==="all"||r.state===state)&&(!query||r.username.toLowerCase().includes(query)||r.title.toLowerCase().includes(query)))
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
