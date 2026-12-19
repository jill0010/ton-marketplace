// Test-only ports: no network, SDK credentials, wallet signing or ownership.
import {useSyncExternalStore} from "react";
import {collectibleAuctionScope} from "../../supabase/functions/_shared/collectible-auction-scope.ts";
export const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
export const auctionId="44444444-4444-4444-8444-444444444444",requestId="55555555-5555-4555-8555-555555555555";
export const wallet="0:"+"c".repeat(64),secondWallet="0:"+"d".repeat(64);
export const asset={address:"0:"+"a".repeat(64),collection_address:"0:"+"b".repeat(64),item_index:"9007199254740993",type:"username",name:"Synthetic username",description:"",image_url:null,collection_authorized:true};
const enc=x=>btoa(JSON.stringify(x)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
export function session(id=sid,ttl=3600,phase="initial"){return {user:{id:actor,is_anonymous:true},access_token:enc({alg:"HS256"})+"."+enc({sub:actor,session_id:id,aal:"aal1",exp:Math.floor(Date.now()/1000)+ttl,jti:phase})+".c3ludGhldGlj"}}
let current=session(),account={account:{address:wallet,chain:"-239"}};
const authListeners=new Set(),walletListeners=new Set();
export const calls=[],errors=[];
let pending=false,subscribed=false,delay=null;
const reject=m=>{errors.push(m);throw Error(m)};
export function authEvent(event,value){current=value;for(const f of authListeners)f(event,value)}
export function walletEvent(address){account={account:{address,chain:"-239"}};for(const f of walletListeners)f()}
export const getCurrent=()=>current;
export function delayNext(action){if(delay)reject("overlapping fake delay");let release;const wait=new Promise(r=>{release=r});delay={action,wait};return release}
export function resetState(){pending=false;subscribed=false;delay=null}
export const terms={revision:1,fee_bps:500,step_bps:500,minimum_step_nano:"10000000",duration_seconds:3600,extension_seconds:300,drafts_enabled:true};
const observed=Math.floor(Date.now()/1000);
const row={id:auctionId,network_global_id:-239,auction_address:"0:"+"e".repeat(64),auction_id:"1",nft_address:asset.address,seller_wallet:"0:"+"f".repeat(64),asset_type:asset.type,title:"Synthetic auction",opening_nano:"1000000000",buy_now_nano:"2000000000",highest_nano:null,minimum_step_nano:"10000000",step_bps:500,fee_bps:500,state:"waiting_bid",started_at:null,ends_at:null,observed_at:observed};
export const anonymousSupabase={
 auth:{
  getSession:async()=>({data:{session:current},error:null}),
  onAuthStateChange(fn){authListeners.add(fn);queueMicrotask(()=>{if(authListeners.has(fn))fn("INITIAL_SESSION",current)});return {data:{subscription:{unsubscribe(){authListeners.delete(fn)}}}}}
 },
 functions:{async invoke(name,options){
  if(name!=="v4-nft-auctions")reject("unexpected function");
  const b=options.body,a=b.action,token=options.headers?.Authorization;
  const publicRead=["terms","catalog","detail"].includes(a);
  if(!publicRead&&(!current||token!=="Bearer "+current.access_token||b.wallet!==account.account.address))reject("incorrect captured bearer or wallet");
  calls.push({action:a,body:structuredClone(b),phase:publicRead?"public":JSON.parse(atob(current.access_token.split(".")[1].replaceAll("-","+").replaceAll("_","/"))).jti});
  const ok={success:true,transactions_enabled:false,wallet:b.wallet};
  let data;
  switch(a){
   case "terms":data={...ok,terms};break;
   case "detail":if(b.id!==auctionId)reject("wrong auction");data={...ok,items:[row],history:[],ownership:[]};break;
   case "my-listing-requests":data={...ok,items:pending?[{id:requestId,nft_address:asset.address,collection_address:asset.collection_address,item_index:asset.item_index,asset_type:asset.type,state:"awaiting_deployment"}]:[]};break;
   case "save-draft":case "submit-listing":{
    const key=collectibleAuctionScope(a,-239,b.asset);
    if(!key||b.asset.nft_address!==asset.address||b.asset.item_index!==asset.item_index||b.opening!=="1")reject("draft scope mismatch");
    if(a==="submit-listing")pending=true;
    data={...ok,id:requestId,asset_scope:key,state:a==="save-draft"?"draft":"awaiting_deployment"};break}
   case "cancel-listing":if(!pending||b.id!==requestId)reject("wrong cancellation");pending=false;data={...ok,listing_request_id:requestId,cancelled:true};break;
   case "subscription":case "set-subscription":if(b.id!==auctionId)reject("wrong subscription");if(a==="set-subscription")subscribed=b.enabled;data={...ok,auction_ref:auctionId,subscribed};break;
   case "bid-preview":if(b.id!==auctionId||b.kind!=="buy")reject("unexpected quote");data={...ok,quote:{auction_ref:auctionId,kind:"buy",principal_nano:"2000000000",reserve_nano:"200000000",total_nano:"2200000000",observed_at:observed,expires_at:Math.floor(Date.now()/1000)+30,preview_only:true}};break;
   case "my-bids":case "my-drafts":case "my-subscriptions":data={...ok,items:[]};break;
   default:reject("unapproved action "+a);
  }
  if(delay?.action===a){const d=delay;delay=null;await d.wait}
  return {data,error:null};
 }}
};
export const ensureAnonymousSession=async()=>{if(!current)reject("fixture may not create session");return current};
export function useTonWallet(){return useSyncExternalStore(f=>{walletListeners.add(f);return ()=>walletListeners.delete(f)},()=>account)}
const noWallet=()=>reject("wallet action forbidden");
export function useVerifiedTonWallet(){return {isWalletVerified:true,connectAndVerifyWallet:noWallet,connecting:false,verifying:false}}
const t=en=>en;export function useLanguage(){return {t,language:"en"}}
export const telegramIdentityChanged="fixture-telegram-change";
export const readExistingTelegramIdentity=async()=>null;
export const runObservedTelegramRequest=async()=>reject("unexpected notification action");
