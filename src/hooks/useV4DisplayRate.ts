import {useEffect,useState,useSyncExternalStore} from "react";
import {Address} from "@ton/core";
import {supabase} from "../lib/supabase";
import type {CardProduct} from "../lib/storefront-reader";
import {quoteAnchorNano,nanoToTon,parseUnifiedSaleTerms} from "../../supabase/functions/_shared/marketplace-v4-sale-terms";
type Rate={micros:string;expiresAt:number};
let rate:Rate|null=null,timer:ReturnType<typeof setInterval>|undefined,expiryTimer:ReturnType<typeof setTimeout>|undefined,busy=false;
const listeners=new Set<()=>void>();
function notify(){for(const listener of listeners)listener();}
async function refresh(){
 if(busy||document.visibilityState==="hidden")return;
 busy=true;
 try{
  const {data,error}=await supabase.functions.invoke("marketplace-v2-state",{body:{action:"v4-unified-rate"}});
  const now=Math.floor(Date.now()/1000);
  if(error||data?.success!==true||data.chain_version!=="v4-mainnet"||data.network_global_id!==-239||data.unified_protocol!==1||typeof data.rate_micros!=="string"||! /^[1-9][0-9]{0,9}$/.test(data.rate_micros)||BigInt(data.rate_micros)>1000000000n||!Number.isSafeInteger(data.expires_at)||data.expires_at<=now||data.expires_at>now+90||!Number.isSafeInteger(data.observed_at)||data.observed_at<now-55||data.observed_at>now||data.expires_at!==data.observed_at+90)throw Error("Rate unavailable");
  rate=listeners.size?{micros:data.rate_micros,expiresAt:data.expires_at}:null;
 }catch{rate=null;}finally{
  busy=false;
  clearTimeout(expiryTimer);
  if(rate)expiryTimer=setTimeout(()=>{rate=null;notify();},Math.max(0,rate.expiresAt*1000-Date.now()));
  notify();
 }
}
function visibilityRefresh(){
 if(document.visibilityState==="visible"){
  if(rate&&rate.expiresAt<=Math.floor(Date.now()/1000)){rate=null;notify();}
  void refresh();
 }
}
function subscribe(listener:()=>void){
 listeners.add(listener);
 if(listeners.size===1){document.addEventListener("visibilitychange",visibilityRefresh);void refresh();timer=setInterval(()=>{if(rate&&rate.expiresAt<=Math.floor(Date.now()/1000)){rate=null;notify();}void refresh();},30000);}
 return()=>{listeners.delete(listener);if(!listeners.size){clearInterval(timer);clearTimeout(expiryTimer);document.removeEventListener("visibilitychange",visibilityRefresh);timer=undefined;rate=null;}};
}
const none=()=>null;
const noSubscribe=()=>()=>{};
export function useV4DisplayRate(enabled:boolean){
 return useSyncExternalStore(enabled?subscribe:noSubscribe,enabled?()=>rate&&rate.expiresAt>Math.floor(Date.now()/1000)?rate:null:none,none);
}
// Forward-only storefront: absent or malformed terms are not a fixed price.
// TON is the existing database spelling for native GRAM settlement.
export function productPriceKind(product:CardProduct|null|undefined):"fixed"|"anchor"|null{
 if(!product||"readVersion" in product)return null;
 const m=product.productMetadata;
 if(!product||product.status!=="listed"||product.listingMode!=="sale"||product.deliveryMode!=="escrow"||
    (product.currency!=="TON"&&product.currency!=="GRAM")||m?.chain_version!=="v4-mainnet"||
    m.v4_unified_protocol!==1||m.v4_sale_available!==true||m.v3_mainnet_product_id!=null||m.v3_testnet_product_id!=null)return null;
 try{
  const id=m.v4_mainnet_product_id,contract=m.v4_mainnet_marketplace_address;
  if(typeof id!=="string"||!/^[1-9][0-9]{0,19}$/.test(id)||BigInt(id)>0xffff_ffff_ffff_ffffn||
     id!==product.marketplaceProductId||typeof contract!=="string"||!product.marketplaceContractAddress||
     !product.nftItemAddress||!product.sellerWalletRaw||
     !Address.parse(contract).equals(Address.parse(product.marketplaceContractAddress)))return null;
  const canonical=Address.parseFriendly(contract);
  if(canonical.isTestOnly||canonical.address.workChain!==0)return null;
  Address.parse(product.nftItemAddress);Address.parse(product.sellerWalletRaw);
  const terms=parseUnifiedSaleTerms({expiresAt:m.v4_sale_expires_at,anchorMicros:m.v4_anchor_micros});
  if(terms.expiresAt!==0&&terms.expiresAt<=Math.floor(Date.now()/1000))return null;
  if(terms.anchorMicros!=="0")return "anchor";
  if(!/^(0|[1-9][0-9]{0,9})(\.[0-9]{1,9})?$/.test(product.priceTonExact))return null;
  const [whole,fraction=""]=product.priceTonExact.split(".");
  const nano=BigInt(whole)*1000000000n+BigInt(fraction.padEnd(9,"0"));
  return nano>0n&&nano<=1000000000000000000n?"fixed":null;
 }catch{return null;}
}
// Refresh display at the already-existing listing deadline; no price-lock window.
export function useV4PriceExpiry(products:readonly (CardProduct|null|undefined)[]){
 const [revision,setRevision]=useState(0);
 const now=Math.floor(Date.now()/1000);
 const next=products.reduce<number>((min,p)=>{
  if(!p||"readVersion" in p)return min;
  const expiry=p.productMetadata?.v4_sale_expires_at;
  return typeof expiry==="number"&&Number.isSafeInteger(expiry)&&expiry>now&&expiry<=0xffffffff?Math.min(min,expiry):min;
 },Infinity);
 useEffect(()=>{
  if(!Number.isFinite(next))return;
  const repaint=()=>setRevision(x=>x+1);
  const timeout=setTimeout(repaint,Math.min(2147483647,Math.max(1,next*1000-Date.now())));
  document.addEventListener("visibilitychange",repaint);
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",repaint);};
 },[next,revision]);
 return revision;
}
export function productAnchor(product:CardProduct|null|undefined):string|null{
 return product&&!("readVersion" in product)&&productPriceKind(product)==="anchor"?product.productMetadata!.v4_anchor_micros as string:null;
}
export function displayProductPrice(product:CardProduct,rate:Rate|null):string|null{
 if("readVersion" in product)return product.readGram;
 const kind=productPriceKind(product);
 if(kind==="fixed")return product.priceTonExact;
 if(kind!=="anchor"||!rate||!Number.isSafeInteger(rate.expiresAt)||rate.expiresAt<=Math.floor(Date.now()/1000)||
    typeof rate.micros!=="string")return null;
 try{return nanoToTon(quoteAnchorNano(productAnchor(product)!,rate.micros)).replace(/\.?0+$/,"")||"0";}catch{return null;}
}
export function anchorLabel(anchor:string){return (BigInt(anchor)/1000000n).toString()+"."+(BigInt(anchor)%1000000n).toString().padStart(6,"0");}
