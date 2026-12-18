import {supabase} from "./supabase";
export type ChannelListing={chat_type?:"channel"|"supergroup";chat_id:string;username:string;title:string;price_nano:string;checked_at:string;reserved:boolean;public_info?:{avatar_data:string|null;member_count:number|null;description:string|null;fetched_at:string}};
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
