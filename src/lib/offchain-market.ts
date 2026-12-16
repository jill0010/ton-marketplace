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
