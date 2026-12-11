import {anonymousSupabase,ensureAnonymousSession} from "./supabase"
export type AuctionRow={id:string;network_global_id:number;auction_address:string;auction_id:string;nft_address:string;seller_wallet:string;asset_type:string;title:string;opening_nano:string;buy_now_nano:string|null;highest_nano:string|null;minimum_step_nano:string;step_bps:number;fee_bps:number;state:string;started_at:number|null;ends_at:number|null;observed_at:number}
export type AuctionBid={auction_ref:string;bid_id:string;principal_nano:string;reserve_nano:string;state:string;accepted_at:number;v4_nft_auctions:{id:string;title:string;asset_type:string}}
export type AuctionDraft={id:string;nft_address:string;title:string;asset_type:string;opening_nano:string;buy_now_nano:string|null;updated_at:string}
export async function auctionRequest(body:Record<string,unknown>){
 await ensureAnonymousSession()
 const {data,error}=await anonymousSupabase.functions.invoke("v4-nft-auctions",{body})
 if(error||data?.success!==true||data.transactions_enabled!==false)throw Error("Auction service unavailable")
 return data
}
