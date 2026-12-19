import {runBoundAnonymous} from "./anonymous-operation-scope.ts";
import {auctionPageMatches,type AuctionPageScope} from "./auction-page-scope.ts";
type Normalize=(x:string)=>string;
export type BuyerListing={uuid:string;version:"v3-mainnet"|"v4-mainnet";productId:string;marketplace:string;item:string;seller:string;kind:string;price:string;anchor:string};
const raw=/^0:[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const uint=(v:unknown,zero=false)=>typeof v==="string"&&/^(0|[1-9][0-9]{0,19})$/.test(v)&&BigInt(v)<(1n<<64n)&&(zero||v!=="0");
export function fixedBuyerTarget(x:BuyerListing):string|null{
 if(!uuid.test(x.uuid)||!["v3-mainnet","v4-mainnet"].includes(x.version)||!["username","number","phone_number","gift"].includes(x.kind)||!uint(x.productId)||!uint(x.price)||!uint(x.anchor,true)||![x.marketplace,x.item,x.seller].every(a=>raw.test(a)))return null;
 return "fixed-buyer:"+JSON.stringify([x.uuid,x.version,x.productId,x.marketplace,x.item,x.seller,x.kind,x.price,x.anchor]);
}
export async function verifyBuyerPage<T>(page:AuctionPageScope,listing:BuyerListing,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 if(!page.live()||!live()||page.target!==fixedBuyerTarget(listing)||page.wallet===listing.seller)throw Error("Buyer listing page changed");
 const before=await read();if(!auctionPageMatches(page,before,now()))throw Error("Buyer native session changed");
 return runBoundAnonymous(before,read,()=>page.live()&&live(),now,dispatch);
}
export async function runFixedBuyerRequest<T extends {data:unknown;error:unknown}>(page:AuctionPageScope,listing:BuyerListing,endpoint:string,body:Record<string,unknown>,normalize:Normalize,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(body:Record<string,unknown>,token:string)=>Promise<T>):Promise<T>{
 const b=structuredClone(body),l=Object.freeze({...listing}),same=(a:unknown,v:string)=>typeof a==="string"&&normalize(a)===v;
 if(b.product_id!==l.productId||!same(b.marketplace_address,l.marketplace))throw Error("Buyer product or contract changed");
 const quote=endpoint==="marketplace-v2-state"&&b.action==="v4-checkout-quote";
 const intent=endpoint==="marketplace-v3-mainnet-purchase-intent",status=endpoint==="marketplace-v3-mainnet-order-status";
 if(!quote&&!intent&&!status)throw Error("Unsupported buyer action");
 if(quote){if(l.version!=="v4-mainnet"||b.network_global_id!==-239||!same(b.item_address,l.item)||!same(b.seller_address,l.seller)||b.price_nano!==l.price)throw Error("Buyer quote scope changed")}
 else if(!same(b.buyer_address,page.wallet))throw Error("Buyer wallet changed");
 if(intent&&(b.product_uuid!==l.uuid||b.price_nano!==l.price||(l.version==="v4-mainnet"?b.chain_version!=="v4-mainnet":b.chain_version!==undefined)))throw Error("Buyer intent scope changed");
 return verifyBuyerPage(page,l,read,live,now,async token=>{
  const result=await dispatch(b,token),d=result.data as Record<string,unknown>|null;
  if(result.error||d?.success!==true)return result;
  if(d.maySign!==false||d.mayBroadcast!==false||d.product_id!==l.productId)throw Error("Buyer response authority mismatch");
  if(status&&(d.network!=="mainnet"||!same(d.buyer_wallet_raw,page.wallet)||!same(d.marketplace_raw,l.marketplace)||typeof d.found!=="boolean"))throw Error("Buyer status scope mismatch");
  if(intent&&(d.network!=="mainnet"||!same(d.buyer_wallet_raw,page.wallet)||!same(d.marketplace_raw,l.marketplace)||(l.anchor==="0"&&d.price_nano!==l.price)))throw Error("Buyer intent response mismatch");
  if(quote&&(d.checkout_enabled!==false||d.chain_version!=="v4-mainnet"||d.network_global_id!==-239||!same(d.marketplace_address,l.marketplace)||!same(d.nft_item_address,l.item)||!same(d.seller_address,l.seller)||d.catalog_price_nano!==l.price))throw Error("Buyer quote response mismatch");
  return result;
 });
}
