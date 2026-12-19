// Local continuity only; a discovery response is not custody, ownership
// or transaction authorization. Existing independent server checks remain.
import {runBoundAnonymous} from "./anonymous-operation-scope.ts";
import {auctionPageMatches,type AuctionPageScope} from "./auction-page-scope.ts";
import {collectibleAuctionScope} from "../../supabase/functions/_shared/collectible-auction-scope.ts";
type Normalize=(value:string)=>string;
type InventoryAsset={address:string;collection_address:string;item_index:string;type:string;collection_authorized?:boolean};
type Observation={generation:number;authorized:WeakMap<object,string>};
const observations=new WeakMap<AuctionPageScope,Observation>();
function assetKey(asset:unknown,normalize:Normalize):string|null{
 if(!asset||typeof asset!=="object")return null;
 const a=asset as InventoryAsset;
 if(typeof a.address!=="string"||typeof a.collection_address!=="string"||a.collection_authorized!==true)return null;
 try{return collectibleAuctionScope("save-draft",-239,{asset_type:a.type,nft_address:normalize(a.address),collection_address:normalize(a.collection_address),item_index:a.item_index})}catch{return null}
}
export function observedInventoryAsset(page:AuctionPageScope|null,asset:unknown,normalize:Normalize):boolean{
 if(!page?.live()||page.target!=="fixed-price-listing"||!asset||typeof asset!=="object")return false;
 const expected=observations.get(page)?.authorized.get(asset);
 return typeof expected==="string"&&assetKey(asset,normalize)===expected;
}
export async function withInventoryPage<T>(page:AuctionPageScope,wallet:string,normalize:Normalize,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 if(page.target!=="fixed-price-listing"||normalize(wallet)!==page.wallet||!page.live()||!live())throw Error("Inventory page scope changed");
 const before=await read();
 if(!auctionPageMatches(page,before,now()))throw Error("Inventory native session changed");
 return runBoundAnonymous(before,read,()=>page.live()&&live(),now,dispatch);
}
export async function readObservedInventory<T extends {data:unknown;error:unknown}>(page:AuctionPageScope,wallet:string,normalize:Normalize,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 // Starting a refresh immediately invalidates the prior grant, including
 // failed/partial reads. An old result cannot restore it.
 const obs={generation:(observations.get(page)?.generation??0)+1,authorized:new WeakMap<object,string>()};
 observations.set(page,obs);
 const current=()=>live()&&observations.get(page)===obs;
 const result=await withInventoryPage(page,wallet,normalize,read,current,now,dispatch);
 if(!current()||!page.live())throw Error("Inventory read superseded");
 const d=result.data as {success?:unknown;wallet_address?:unknown;items?:unknown;partial?:unknown;truncated?:unknown;authorization_unavailable?:unknown}|null;
 if(result.error||!d||d.success!==true||typeof d.wallet_address!=="string"||normalize(d.wallet_address)!==page.wallet||!Array.isArray(d.items))throw Error("Inventory response scope mismatch");
 // Incomplete or unavailable discovery can still be displayed, never used
 // as the source of a new funded operation.
 if(d.partial!==false||d.truncated!==false||d.authorization_unavailable!==false)return result;
 const items=new Set<string>(),indices=new Set<string>(),authorized=new WeakMap<object,string>();
 for(const asset of d.items){
  const key=assetKey(asset,normalize);
  if(!key)continue;
  const raw=normalize(asset.address),idx=JSON.stringify([normalize(asset.collection_address),asset.item_index]);
  if(items.has(raw)||indices.has(idx))throw Error("Ambiguous inventory identity");
  items.add(raw);indices.add(idx);
  authorized.set(asset,key);
 }
 obs.authorized=authorized;
 return result;
}
