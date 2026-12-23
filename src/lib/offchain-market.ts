import {supabase} from "./supabase";
export type ChannelListing={ownership_verified?:boolean;chat_type?:"channel"|"supergroup";chat_id:string;username:string;title:string;price_nano:string;checked_at:string;reserved:boolean;public_info?:{member_count:number|null;fetched_at:string}};
export async function channelCatalog(chatId?:string,offset=0){
 const {data,error}=await supabase.functions.invoke("v4-offchain-catalog",{body:{chat_id:chatId??null,offset}});
 if(error||data?.success!==true||!Array.isArray(data.items))throw Error("CATALOG_UNAVAILABLE");
 return {available:data.available===true,items:data.items as ChannelListing[],reservationsEnabled:data.reservationsEnabled===true,purchaseIntentsEnabled:data.purchaseIntentsEnabled===true};
}
export function tonAmount(nano:string){
 if(!/^\d+$/.test(nano))return "—";
 const n=nano.padStart(10,"0"),f=n.slice(-9).replace(/0+$/,"");
 return n.slice(0,-9)+(f?"."+f:"");
}


export type ManualOffchainListing={asset_type:"channel"|"supergroup"|"bot";username:string;title:string;price_nano:string};
export async function manualOffchainCatalog(kind:string,query:string,sort:string,offset:number){
 const {data,error}=await supabase.functions.invoke("v4-offchain-catalog",{body:{manual_only:true,kind,query:query.trim().toLowerCase().replace(/^@/,"").slice(0,128),sort,offset}});
 if(error||data?.success!==true||!Array.isArray(data.items))throw Error("MANUAL_CATALOG_UNAVAILABLE");
 // Old Edge deployments return the ordinary customer list. Never label it as manual.
 if(data.manual!==true)return {available:false,items:[] as ManualOffchainListing[]};
 if(data.items.some((x:ManualOffchainListing)=>!x||!["channel","supergroup","bot"].includes(x.asset_type)||typeof x.username!=="string"||!(/^[a-z0-9_]{1,32}$/.test(x.username))||typeof x.title!=="string"||typeof x.price_nano!=="string"||!(/^[1-9][0-9]{0,18}$/.test(x.price_nano))))throw Error("MANUAL_CATALOG_INVALID");
 return {available:data.available===true,items:data.items as ManualOffchainListing[]};
}

export type UnifiedMarketListing=(
 (ChannelListing & {source:"customer";ownership_verified:true}) |
 {source:"manual";chat_type:"channel"|"supergroup"|"bot";username:string;title:string;price_nano:string;checked_at:string;reserved:false;ownership_verified:boolean}
);
export async function unifiedOffchainCatalog(kind:string,query:string,sort:string,offset:number){
 const {data,error}=await supabase.functions.invoke("v4-offchain-catalog",{body:{unified:true,kind,query:query.trim().toLowerCase().replace(/^@/,"").slice(0,128),sort,offset}});
 if(error||data?.success!==true||!Array.isArray(data.items))throw Error("CATALOG_UNAVAILABLE");
 if(data.available!==true)return {available:false,items:[] as UnifiedMarketListing[],total:0,matched:0};
 if(data.unified!==true||!Number.isSafeInteger(data.total)||!Number.isSafeInteger(data.matched)||data.total<0||data.matched<0||data.matched>data.total||data.items.length>50||data.items.some((x:UnifiedMarketListing)=>{
  if(!x||typeof x.username!=="string"||!(/^[a-z0-9_]{1,32}$/i.test(x.username))||typeof x.title!=="string"||typeof x.price_nano!=="string"||!(/^[1-9][0-9]{0,18}$/.test(x.price_nano))||typeof x.checked_at!=="string"||!Number.isFinite(Date.parse(x.checked_at)))return true;
  if(x.source==="manual")return "chat_id" in x||!["channel","supergroup","bot"].includes(x.chat_type)||x.reserved!==false||typeof x.ownership_verified!=="boolean";
  return x.source!=="customer"||!(x.chat_type==="channel"||x.chat_type==="supergroup")||typeof x.chat_id!=="string"||!(/^-[1-9][0-9]{0,19}$/.test(x.chat_id))||typeof x.reserved!=="boolean"||x.ownership_verified!==true;
 }))throw Error("UNIFIED_CATALOG_INVALID");
 return {available:true,items:data.items as UnifiedMarketListing[],total:data.total as number,matched:data.matched as number};
}


// Manual detail uses an exact public username lookup, never a synthetic chat ID.
export type ManualDetailListing=Pick<Extract<UnifiedMarketListing,{source:"manual"}>,"source"|"chat_type"|"username"|"price_nano"|"reserved"|"ownership_verified">;
export type OffchainDetailListing=(ChannelListing & {source:"customer";ownership_verified:boolean})|ManualDetailListing;
export async function offchainDetail(chatId?:string,manualUsername?:string):Promise<{available:boolean;listing:OffchainDetailListing|null;purchaseIntentsEnabled:boolean}>{
 if(manualUsername!==undefined){
  const username=manualUsername.toLowerCase();
  if(!/^[a-z0-9_]{1,32}$/.test(username))return {available:true,listing:null,purchaseIntentsEnabled:false};
  const {data,error}=await supabase.functions.invoke("v4-offchain-catalog",{body:{manual_username:username}});
  if(error||data?.success!==true||!Array.isArray(data.items))throw Error("CATALOG_UNAVAILABLE");
  if(data.available!==true)return {available:false,listing:null,purchaseIntentsEnabled:false};
  if(data.manualDetail!==true||data.items.length>1)throw Error("MANUAL_DETAIL_INVALID");
  const item=data.items[0] as ManualDetailListing|undefined;
  if(item&&(item.source!=="manual"||item.username!==username||"chat_id" in item||!["channel","supergroup","bot"].includes(item.chat_type)||typeof item.price_nano!=="string"||!(/^[1-9][0-9]{0,18}$/.test(item.price_nano))||item.reserved!==false||typeof item.ownership_verified!=="boolean"))throw Error("MANUAL_DETAIL_INVALID");
  return {available:true,listing:item??null,purchaseIntentsEnabled:false};
 }
 if(!chatId||!/^-[1-9][0-9]{0,19}$/.test(chatId))return {available:true,listing:null,purchaseIntentsEnabled:false};
 const result=await channelCatalog(chatId);
 const item=result.available?result.items.find(row=>row.chat_id===chatId):undefined;
 return {available:result.available,listing:item?{...item,source:"customer",ownership_verified:item.ownership_verified===true}:null,purchaseIntentsEnabled:result.available&&result.purchaseIntentsEnabled};
}
