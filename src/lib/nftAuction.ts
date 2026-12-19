import {anonymousSupabase,ensureAnonymousSession} from "./supabase"
import {runObservedTelegramRequest,type Identity} from "./telegram-login"
import {auctionAlertBody,checkedAuctionAlertStatus} from "./auction-alert-scope"
import {publicAuctionRead} from "./auction-business-scope"
import {runAuctionPageRequest,type AuctionPageScope} from "./auction-page-scope"
export type AuctionRow={id:string;network_global_id:number;auction_address:string;auction_id:string;nft_address:string;seller_wallet:string;asset_type:string;title:string;opening_nano:string;buy_now_nano:string|null;highest_nano:string|null;minimum_step_nano:string;step_bps:number;fee_bps:number;state:string;started_at:number|null;ends_at:number|null;observed_at:number}
export type AuctionBid={auction_ref:string;bid_id:string;principal_nano:string;reserve_nano:string;state:string;accepted_at:number;receipt_hash:string|null;v4_nft_auctions:{id:string;title:string;asset_type:string}}
export type AuctionDraft={id:string;nft_address:string;title:string;asset_type:string;opening_nano:string;buy_now_nano:string|null;updated_at:string}
export async function auctionRequest(body:Record<string,unknown>){
 if(body.action==="alert-status"||body.action==="alert-preference")throw Error("Observed alert authority required")
 if(publicAuctionRead(body.action)){
  await ensureAnonymousSession()
  const {data,error}=await anonymousSupabase.functions.invoke("v4-nft-auctions",{body})
  if(error||data?.success!==true||data.transactions_enabled!==false)throw Error("Auction service unavailable")
  return data
 }
 throw Error("Auction page observation required")
}
export async function auctionPageRequest(scope:AuctionPageScope,body:Record<string,unknown>,live:()=>boolean=()=>true){
 const read=async()=>{const r=await anonymousSupabase.auth.getSession();if(r.error)throw Error("Auction session unavailable");return r.data.session}
 return runAuctionPageRequest(scope,body,read,live,Date.now,async(request,token)=>{
  const {data,error}=await anonymousSupabase.functions.invoke("v4-nft-auctions",{body:request,headers:{Authorization:"Bearer "+token}})
  if(error)throw Error("Auction service unavailable")
  return data
 })
}

export function auctionAlertRequest(wallet:string,identity:Identity,live:()=>boolean,enabled?:boolean){
 const body=auctionAlertBody(wallet,identity,Date.now(),enabled);
 return runObservedTelegramRequest(identity,live,async token=>{
  const {data,error}=await anonymousSupabase.functions.invoke("v4-nft-auctions",{body,headers:{Authorization:"Bearer "+token}});
  if(error)throw Error("Alert request unavailable");
  return checkedAuctionAlertStatus(data,wallet);
 });
}
export type AuctionSettings={revision:number;fee_bps:number;step_bps:number;minimum_step_nano:string;duration_seconds:number;extension_seconds:number;drafts_enabled:boolean}
export type PublicBid={bid_id:string;principal_nano:string;state:string;accepted_at:number}
export const auctionKinds=["all","username","phone_number","gift"] as const
export function auctionKindLabel(kind:string,t:(en:string,zh:string)=>string){const labels:Record<string,string>={all:t("All","全部"),username:t("Usernames","用户名"),phone_number:t("Numbers","号码"),gift:t("Gifts","礼物")};return labels[kind]??kind}

export type AuctionOwnership={kind:"custody"|"delivery"|"return";transaction_hash:string;occurred_at:number}
export type AuctionSubscription={auction_ref:string;created_at:string;v4_nft_auctions:Pick<AuctionRow,"id"|"title"|"asset_type"|"state"|"highest_nano"|"opening_nano"|"ends_at"|"observed_at">}
export type AuctionPreview={auction_ref:string;kind:"bid"|"buy";principal_nano:string;reserve_nano:string;total_nano:string;observed_at:number;expires_at:number;preview_only:true}
