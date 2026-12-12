// Read-only eligibility; the existing fixed-price collection allowlist is
// necessary but is NOT an auction release or a finalized ownership proof.
import {Address} from "npm:@ton/core@0.63.1";
import {exactItemIndex,normalizeItemHash,readCollectionPolicy} from "../nft-wallet-assets/shared/v3-collection-policy.ts";
type Asset={nft_address:string;collection_address:string;item_index:string;asset_type:string};
const raw=(x:unknown)=>typeof x==="string"?Address.parse(x).toRawString():null;
export function auctionOwnerMatches(a:Asset,wallet:string,getter:any,account:any,policy:NonNullable<Awaited<ReturnType<typeof readCollectionPolicy>>>){
 try{
  const d=getter?.decoded,hash=normalizeItemHash(account?.code_hash);
  return getter?.success===true&&getter.exit_code===0&&d?.init===true&&raw(d.owner_address)===wallet&&raw(d.collection_address)===a.collection_address&&exactItemIndex(d.index)===a.item_index&&account?.status==="active"&&raw(account.address)===a.nft_address&&!!hash&&policy(a.collection_address,a.asset_type,hash,a.nft_address,a.item_index);
 }catch{return false}
}
export async function checkAuctionAsset(a:Asset,wallet:string,fetcher=fetch){
 const key=Deno.env.get("TONAPI_API_KEY"),headers=key?{Authorization:"Bearer "+key}:{};
 const url="https://tonapi.io/v2/blockchain/accounts/"+encodeURIComponent(a.nft_address);
 const [g,c,policy]=await Promise.all([fetcher(url+"/methods/get_nft_data",{headers,redirect:"error",signal:AbortSignal.timeout(12000)}),fetcher(url,{headers,redirect:"error",signal:AbortSignal.timeout(12000)}),readCollectionPolicy()]);
 if(!g.ok||!c.ok||!policy)throw Error("NFT eligibility unavailable");
 return auctionOwnerMatches(a,wallet,await g.json(),await c.json(),policy);
}
