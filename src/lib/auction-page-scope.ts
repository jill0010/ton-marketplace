import {nativeSessionScope,type AdminNativeScope} from "./admin-native-scope.ts";
import {sameAdminAuthority} from "./admin-operation-scope.ts";
import {runAuctionBusinessRequest} from "./auction-business-scope.ts";
import {collectibleAuctionScope} from "../../supabase/functions/_shared/collectible-auction-scope.ts";
const raw=/^0:[0-9a-f]{64}$/,uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const auctionDraftTarget=(asset:unknown):string|null=>{const k=collectibleAuctionScope("save-draft",-239,asset);return k?"draft:"+k:null};
export const auctionDetailTarget=(id:unknown):string|null=>typeof id==="string"&&uuid.test(id)?"detail:"+id:null;
export type AuctionPageScope={wallet:string;target:string;authority:AdminNativeScope;live:()=>boolean;seal:()=>void;begin:()=>{live:()=>boolean;finish:()=>void}|null};
const observedListingRequests=new WeakMap<AuctionPageScope,string|null>();
// In-memory page observation only, never a server capability. Seal rather
// than silently replace it after native identity changes or local teardown.
export function createAuctionPageScope(wallet:string,target:string,session:unknown,now:number):AuctionPageScope|null{
 const authority=nativeSessionScope(session,now,true);
 if(!authority||!raw.test(wallet)||!(target==="history"||target==="fixed-price-listing"||target.startsWith("fixed-buyer:[")||target.startsWith("draft:[")||target.startsWith("detail:")&&uuid.test(target.slice(7))))return null;
 let active=true,busy=false,seq=0;
 return Object.freeze({wallet,target,authority:Object.freeze(authority),live:()=>active,seal(){active=false;busy=false;++seq},begin(){
  if(!active||busy)return null;
  busy=true;const n=++seq;let ended=false;
  return {live:()=>active&&!ended&&n===seq,finish(){if(ended)return;ended=true;if(n===seq)busy=false}};
 }});
}
export function auctionPageMatches(scope:AuctionPageScope,session:unknown,now:number){
 return scope.live()&&sameAdminAuthority(scope.authority,nativeSessionScope(session,now,true));
}
export async function runAuctionPageRequest<T>(scope:AuctionPageScope,body:Record<string,unknown>,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(body:Record<string,unknown>,token:string)=>Promise<T>):Promise<T>{
 const request=structuredClone(body);
 if(!scope.live()||request.wallet!==scope.wallet)throw Error("Auction page scope changed");
 const action=request.action;
 let allowed=false;
 if(scope.target==="history")allowed=["my-bids","my-drafts","my-subscriptions"].some(x=>x===action);
 else if(scope.target.startsWith("detail:"))allowed=scope.target===auctionDetailTarget(request.id)&&["subscription","set-subscription","bid-preview"].some(x=>x===action);
 else if(scope.target.startsWith("draft:")){
  allowed=action==="my-listing-requests"||(action==="cancel-listing"&&typeof request.id==="string"&&uuid.test(request.id)&&observedListingRequests.get(scope)===request.id)||(["save-draft","check-draft","submit-listing"].some(x=>x===action)&&scope.target===auctionDraftTarget(request.asset));
 }
 if(!allowed)throw Error("Auction page action or object changed");
 const result=await runAuctionBusinessRequest(request,read,()=>scope.live()&&live(),now,async(b,token)=>{
  const result=await dispatch(b,token);
  const r=result as Record<string,unknown>|null;
  if((action==="subscription"||action==="set-subscription")&&r?.auction_ref!==request.id||action==="cancel-listing"&&r?.listing_request_id!==request.id)throw Error("Auction response object changed");
  return result;
 },scope.authority);
 // Publish a cancellation ID only after the response and native continuity
 // checks succeeded, and only for this exact collectible page.
 if(!scope.live()||!live())throw Error("Auction page scope changed");
 const r=result as Record<string,unknown>;
 if(action==="my-listing-requests"){
  observedListingRequests.delete(scope);
  if(!Array.isArray(r.items))throw Error("Invalid listing request snapshot");
  const matches=r.items.filter(x=>x&&typeof x==="object"&&x.state==="awaiting_deployment"&&auctionDraftTarget(x)===scope.target);
  if(matches.length>1||matches.some(x=>typeof x.id!=="string"||!uuid.test(x.id)))throw Error("Ambiguous listing request snapshot");
  observedListingRequests.set(scope,matches[0]?.id??null);
 }else if(action==="submit-listing"){
  if(typeof r.id!=="string"||!uuid.test(r.id)||r.state!=="awaiting_deployment")throw Error("Invalid submitted listing request");
  observedListingRequests.set(scope,r.id);
 }else if(action==="cancel-listing"){
  if(r.cancelled!==true)throw Error("Cancellation not confirmed");
  observedListingRequests.set(scope,null);
 }
 return result;
}
