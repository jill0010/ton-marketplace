import {useSyncExternalStore} from "react";
import {supabase} from "../lib/supabase";
import type {CardProduct} from "../lib/storefront-reader";
import {quoteAnchorNano,nanoToTon} from "../../supabase/functions/_shared/marketplace-v4-sale-terms";
type Rate={micros:string;expiresAt:number};
let rate:Rate|null=null,timer:ReturnType<typeof setInterval>|undefined,busy=false;
const listeners=new Set<()=>void>();
function notify(){for(const listener of listeners)listener();}
async function refresh(){
 if(busy||document.visibilityState==="hidden")return;
 busy=true;
 try{
  const {data,error}=await supabase.functions.invoke("marketplace-v2-state",{body:{action:"v4-unified-rate"}});
  const now=Math.floor(Date.now()/1000);
  if(error||data?.success!==true||data.chain_version!=="v4-mainnet"||data.network_global_id!==-239||! /^[1-9][0-9]{0,9}$/.test(data.rate_micros)||BigInt(data.rate_micros)>1000000000n||!Number.isSafeInteger(data.expires_at)||data.expires_at<=now||data.expires_at>now+90)throw Error("Rate unavailable");
  rate={micros:data.rate_micros,expiresAt:data.expires_at};
 }catch{rate=null;}finally{busy=false;notify();}
}
function subscribe(listener:()=>void){
 listeners.add(listener);
 if(listeners.size===1){void refresh();timer=setInterval(()=>{if(rate&&rate.expiresAt<=Math.floor(Date.now()/1000)){rate=null;notify();}void refresh();},30000);}
 return()=>{listeners.delete(listener);if(!listeners.size){clearInterval(timer);timer=undefined;rate=null;}};
}
const none=()=>null;
const noSubscribe=()=>()=>{};
export function useV4DisplayRate(enabled:boolean){
 return useSyncExternalStore(enabled?subscribe:noSubscribe,enabled?()=>rate:none,none);
}
export function productAnchor(product:CardProduct|null|undefined):string|null{
 if(!product||"readVersion" in product)return null;
 const m=product.productMetadata;
 if(product?.status!=="listed"||m?.chain_version!=="v4-mainnet")return null;
 const value=String(m.v4_anchor_micros??"0");
 return /^[1-9][0-9]{0,15}$/.test(value)&&BigInt(value)<=1000000000000000n?value:null;
}
export function displayProductPrice(product:CardProduct,rate:Rate|null):string|null{
 if("readVersion" in product)return product.readGram;
 const a=productAnchor(product);
 if(!a)return product.priceTonExact;
 if(!rate||rate.expiresAt<=Math.floor(Date.now()/1000))return null;
 try{return nanoToTon(quoteAnchorNano(a,rate.micros)).replace(/\.?0+$/,"")||"0";}catch{return null;}
}
export function anchorLabel(anchor:string){return (BigInt(anchor)/1000000n).toString()+"."+(BigInt(anchor)%1000000n).toString().padStart(6,"0");}
