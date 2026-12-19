import {runBoundAnonymous} from "./anonymous-operation-scope.ts";
import {nativeSessionScope,type AdminNativeScope} from "./admin-native-scope.ts";
import {sameAdminAuthority} from "./admin-operation-scope.ts";
import {collectibleAuctionScope,collectibleAuctionActions} from "../../supabase/functions/_shared/collectible-auction-scope.ts";
const publicActions=new Set(["terms","catalog","detail"]);
const walletActions=new Set(["save-draft","check-draft","submit-listing","my-listing-requests","cancel-listing","my-bids","my-drafts","subscription","set-subscription","my-subscriptions","bid-preview"]);
export function publicAuctionRead(action:unknown):boolean{return typeof action==="string"&&publicActions.has(action)}
// Keep existing public reads separate. Wallet-scoped operations must use an
// existing anonymous session, captured bearer and exact response binding.
// Request-level continuity also accepts the previously observed page authority.
// A current session cannot replace that authority at click time.
export async function runAuctionBusinessRequest<T>(body:Record<string,unknown>,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(body:Record<string,unknown>,token:string)=>Promise<T>,expected?:AdminNativeScope):Promise<T>{
 const request=structuredClone(body);
 if(typeof request.action!=="string"||!walletActions.has(request.action)||typeof request.wallet!=="string"||!/^0:[0-9a-f]{64}$/.test(request.wallet))throw Error("Invalid scoped auction request");
 const assetAction=collectibleAuctionActions.some(x=>x===request.action);
 const assetScope=assetAction?collectibleAuctionScope(request.action,-239,request.asset):null;
 if(assetAction&&!assetScope)throw Error("Invalid collectible scope");
 if(!live())throw Error("Auction operation invalidated");
 const before=await read();
 if(expected&&!sameAdminAuthority(expected,nativeSessionScope(before,now(),true)))throw Error("Auction page session changed");
 return runBoundAnonymous(before,read,live,now,async token=>{
  const result=await dispatch(request,token);
  if(!result||typeof result!=="object")throw Error("Auction response unavailable");
  const r=result as Record<string,unknown>;
  if(r.success!==true||r.transactions_enabled!==false||r.wallet!==request.wallet||(assetAction&&r.asset_scope!==assetScope))throw Error("Auction response scope mismatch");
  return result;
 });
}
