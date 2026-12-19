import {runBoundAnonymous} from "./anonymous-operation-scope.ts";
import {auctionPageMatches,type AuctionPageScope} from "./auction-page-scope.ts";
import {collectibleAuctionScope} from "../../supabase/functions/_shared/collectible-auction-scope.ts";
type Normalize=(address:string)=>string;
type Asset={address:string;collection_address:string;item_index:string;type:string};
type Terms={expiresAt:number;anchorMicros:string};
type Receipt={productId:string;queryId:string;escrowId:string};
export type FixedListingScope={page:AuctionPageScope;assetKey:string;price:string;terms:Readonly<Terms>|null;live:()=>boolean;finish:()=>void};
const raw=/^0:[a-f0-9]{64}$/;
function key(wallet:unknown,asset:Asset,normalize:Normalize){
 if(typeof wallet!=="string"||!raw.test(normalize(wallet)))return null;
 return collectibleAuctionScope("save-draft",-239,{asset_type:asset.type,nft_address:normalize(asset.address),collection_address:normalize(asset.collection_address),item_index:asset.item_index});
}
export function createFixedListingScope(page:AuctionPageScope,asset:Asset,price:string,terms:Terms|undefined,normalize:Normalize):FixedListingScope{
 if(!page.live()||page.target!=="fixed-price-listing"||typeof price!=="string"||!/^\d+(\.\d{1,9})?$/.test(price)||Number(price)<=0||Number(price)>1000000000)throw Error("Invalid fixed listing observation");
 const assetKey=key(page.wallet,asset,normalize);if(!assetKey)throw Error("Invalid fixed listing asset");
 const op=page.begin();if(!op)throw Error("Fixed listing operation busy or sealed");
 return Object.freeze({page,assetKey,price,terms:terms?Object.freeze({...terms}):null,live:op.live,finish:op.finish});
}
export function fixedListingAssetMatches(scope:FixedListingScope,wallet:string,asset:Asset,normalize:Normalize){
 return scope.live()&&normalize(wallet)===scope.page.wallet&&key(wallet,asset,normalize)===scope.assetKey;
}
function uint64(v:unknown,zero=false):boolean{
 return typeof v==="string"&&/^(0|[1-9][0-9]{0,19})$/.test(v)&&BigInt(v)<(1n<<64n)&&(zero||v!=="0");
}
export async function verifyFixedListingSession<T>(scope:FixedListingScope,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 if(!scope.live()||!live())throw Error("Fixed listing operation invalidated");
 const before=await read();
 if(!auctionPageMatches(scope.page,before,now()))throw Error("Fixed listing native session changed");
 return runBoundAnonymous(before,read,()=>scope.live()&&live(),now,dispatch);
}
// Only the already existing listing endpoints are admitted. This is local
// continuity, not server-side ownership, receipt or transaction admission.
// Preserve the original wire addresses; canonicalize only for comparisons.
export async function runFixedListingRequest<T>(scope:FixedListingScope,endpoint:string,body:Record<string,unknown>,receipt:Receipt|undefined,normalize:Normalize,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(body:Record<string,unknown>,token:string)=>Promise<T>):Promise<T>{
 const b=structuredClone(body),a=b.action;
 if(typeof b.wallet_address!=="string"||normalize(b.wallet_address)!==scope.page.wallet)throw Error("Fixed listing wallet changed");
 const walletRead=endpoint==="nft-wallet-assets"&&a===undefined&&Object.keys(b).length===1;
 const market=endpoint==="marketplace-v2-state"&&["next-listing-ids","recover-unregistered-listing","escrow-registration","v4-listing-prepare","v4-listing-status"].some(x=>x===a);
 const sync=endpoint==="publish-nft-product"&&(a===undefined||a==="v4-sync-listing");
 if(!walletRead&&!market&&!sync)throw Error("Unsupported fixed listing action");
 if(!walletRead){
  if(typeof b.item_address!=="string"||typeof b.collection_address!=="string"||typeof b.item_index!=="string"||typeof b.kind!=="string"||!fixedListingAssetMatches(scope,b.wallet_address,{address:b.item_address,collection_address:b.collection_address,item_index:b.item_index,type:b.kind},normalize))throw Error("Fixed listing asset changed");
  if((a==="escrow-registration"||a==="v4-listing-prepare"||a==="v4-listing-status"||sync)&&b.price!==scope.price)throw Error("Fixed listing price changed");
  const v4=a==="v4-listing-prepare"||a==="v4-listing-status"||a==="v4-sync-listing";
  if(v4){
   const terms=b.sale_terms as Terms|undefined;
   if(b.network_global_id!==-239||!scope.terms||!terms||terms.expiresAt!==scope.terms.expiresAt||terms.anchorMicros!==scope.terms.anchorMicros||(a==="v4-sync-listing"&&b.chain_version!=="v4-mainnet"))throw Error("Fixed listing terms or network changed");
  }else if((b.network_global_id!==undefined&&b.network_global_id!==-239)||b.chain_version!==undefined)throw Error("Fixed listing network changed");
  if(a==="recover-unregistered-listing"||a==="escrow-registration"||sync){
   if(!receipt||!uint64(b.product_id)||!uint64(b.query_id)||b.product_id!==receipt.productId||b.query_id!==receipt.queryId||(sync&&(!uint64(b.escrow_id)||b.escrow_id!==receipt.escrowId)))throw Error("Fixed listing receipt changed");
  }
 }
 return verifyFixedListingSession(scope,read,live,now,token=>dispatch(b,token));
}
