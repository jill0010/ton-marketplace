import {legacyWalletAdmission} from "../_shared/admin-wallet-business.ts";
import {newListingPricePolicy} from "../_shared/marketplace-v4-sale-terms.ts";
import {cachedV4Rate} from "../_shared/v4-cached-rate.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {checkAuctionAsset} from "../_shared/nft-auction-eligibility.ts";
import {auctionTerms,auctionNano,nextAuctionBid,AUCTION_RESERVE_NANO} from "../_shared/nft-auction-terms.ts";
const origins=new Set(["https://ton-marketplace-cvj.pages.dev","https://freegment.com","https://www.freegment.com","http://localhost:5173"]);
const raw=/^0:[0-9a-f]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fields="id,network_global_id,auction_address,auction_id,nft_address,seller_wallet,asset_type,title,opening_nano,buy_now_nano,highest_nano,minimum_step_nano,step_bps,fee_bps,state,started_at,ends_at,observed_at";
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")??"";
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store","Content-Type":"application/json"};
 const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return out({success:false,error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),secrets=Deno.env.get("SUPABASE_SECRET_KEYS");
  const key=secrets?JSON.parse(secrets).default:Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!key)throw Error("Server configuration");
  const token=req.headers.get("authorization")??"";
  if(!/^Bearer \S{1,10000}$/i.test(token))return out({success:false,error:"Session required"},401);
  const auth=await fetch(url+"/auth/v1/user",{headers:{apikey:anon,Authorization:token},signal:AbortSignal.timeout(15000)});
  if(!auth.ok)return out({success:false,error:"Session required"},401);
  const actor=await auth.json();
  if(!uuid.test(actor.id??""))return out({success:false,error:"Session required"},401);
  const bodyText=await req.text();if(bodyText.length>8192)return out({success:false,error:"Request too large"},413);
  const body=JSON.parse(bodyText);
  if(["admin-list","admin-broadcast-settings","admin-business-settings","admin-operation","admin-pilot-review"].includes(body?.action)){
   if(actor.id!=="0744f173-3f36-438f-b265-9cb3be95ad78"||actor.is_anonymous!==false)return out({success:false,error:"Administrator required"},403);
   const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
   if(body.action!=="admin-list"){
    const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:claims,error:claimError}=await authClient.auth.getClaims(token.replace(/^Bearer /i,""));
    if(claimError||claims?.claims.sub!==actor.id||(claims.claims.aal!=="aal2"&&!await legacyWalletAdmission(url,token,true)))return out({success:false,error:"MFA required"},403);
    if(body.action==="admin-pilot-review"){
     if(!raw.test(body.address??"")||typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500)return out({success:false,error:"Invalid pilot review"},400);
     const {data,error}=await admin.rpc("v4_auction_request_pilot_review",{p_actor:actor.id,p_address:body.address,p_reason:body.reason});
     if(error)return out({success:false,error:"Review already queued or unavailable"},409);
     return out({success:true,id:data});
    }
    if(!Number.isSafeInteger(body.revision)||body.revision<0||typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>500)return out({success:false,error:"Invalid settings"},400);
    if(body.action==="admin-operation"&&(!uuid.test(body.id??"")||!["hold","restore","review"].includes(body.operation)))return out({success:false,error:"Invalid operation"},400);
    const {error}=body.action==="admin-operation"?await admin.rpc("v4_auction_record_operation",{p_actor:actor.id,p_id:body.id,p_revision:body.revision,p_reason:body.reason,p_action:body.operation}):await admin.rpc(body.action==="admin-business-settings"?"v4_auction_save_business":"v4_auction_save_broadcast",{p_actor:actor.id,p_revision:body.revision,p_reason:body.reason,p_settings:body.settings});if(error)return out({success:false,error:"Settings changed or invalid"},409);return out({success:true});
   }
   if(![-3,-239].includes(body.network)||!["all","waiting_bid","active","ended","delivering","settlement_pending","settled","cancelled","quarantined"].includes(body.state)||!Number.isSafeInteger(body.page)||body.page<0||body.page>10000||typeof body.query!=="string"||body.query.length>100)return out({success:false,error:"Invalid filters"},400);
   let q=admin.from("v4_nft_auctions").select(fields+",evidence_hash,public_visible,operations_hold,operations_revision",{count:"exact"}).eq("network_global_id",body.network);
   if(body.state!=="all")q=q.eq("state",body.state);
   const search=body.query.trim();if(search)q=raw.test(search)?q.eq("auction_address",search):q.ilike("title","%"+search.replace(/[\\%_]/g,m=>"\\"+m)+"%");
   const [rows,settings,notices,audit,business,businessAudit,operations]=await Promise.all([q.order("observed_at",{ascending:false}).order("id").range(body.page*20,body.page*20+19),admin.from("v4_nft_auction_broadcast_settings").select("*").eq("id",1).single(),admin.from("v4_nft_auction_outbox").select("event_key,kind,title,status,attempts,message_id").order("created_at",{ascending:false}).limit(50),admin.from("v4_nft_auction_broadcast_audit").select("revision,reason,created_at").order("revision",{ascending:false}).limit(30),admin.from("v4_auction_business_settings").select("*").eq("id",1).single(),admin.from("v4_auction_business_audit").select("revision,reason,created_at").order("revision",{ascending:false}).limit(30),admin.from("v4_auction_operations_audit").select("auction_ref,revision,action,reason,created_at").order("created_at",{ascending:false}).limit(50)]);
   if(rows.error||settings.error||notices.error||audit.error||business.error||businessAudit.error||operations.error)throw Error("Admin query failed");
   const ids=(rows.data??[]).map(r=>r.id);const bids=ids.length?await admin.from("v4_nft_auction_bids").select("auction_ref,bid_id,state,payer_wallet,principal_nano,reserve_nano,receipt_hash,evidence_hash").in("auction_ref",ids).order("accepted_at",{ascending:false}).limit(200):{data:[],error:null};if(bids.error)throw Error("Bids unavailable");
   const pilots=body.network===-3?await admin.from("v4_nft_auction_testnet_pilots").select("auction_address,auction_id,nft_address,observed_at,snapshot").order("observed_at",{ascending:false}).limit(20):{data:[],error:null};
   const reviews=body.network===-3?await admin.from("v4_auction_pilot_reviews").select("id,auction_address,status,reason,requested_at,finished_at,report").order("requested_at",{ascending:false}).limit(100):{data:[],error:null};
   const listingRequests=body.network===-239?await admin.from("v4_auction_listing_requests").select("id,seller_wallet,nft_address,title,asset_type,opening_nano,buy_now_nano,terms_revision,fee_bps,step_bps,minimum_step_nano,duration_seconds,extension_seconds,state,requested_at").order("requested_at",{ascending:false}).limit(100):{data:[],error:null};
   if(pilots.error||reviews.error||listingRequests.error)throw Error("Pilot or listing requests unavailable");
   return out({success:true,rows:rows.data,bids:bids.data,count:rows.count,settings:settings.data,notices:notices.data,audit:audit.data,business:business.data,businessAudit:businessAudit.data,operations:operations.data,pilots:pilots.data,reviews:reviews.data,listing_requests:listingRequests.data});
  }
  if(actor.is_anonymous!==true)return out({success:false,error:"Anonymous session required"},401);
  const db=async(path:string,options:RequestInit={})=>{
   const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers??{})},signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error("Database request failed");
   return await r.json();
  };
  const list=(table:string,params:Record<string,string>)=>db(table+"?"+new URLSearchParams(params));
  const business=async()=>{const rows=await list("v4_auction_business_settings",{select:"revision,fee_bps,step_bps,minimum_step_nano,duration_seconds,extension_seconds,drafts_enabled",id:"eq.1"});if(!rows?.[0])throw Error("Auction settings unavailable");return rows[0]};
  if(body.action==="terms")return out({success:true,transactions_enabled:false,terms:await business()});
  // No payment or publication action exists in this release.
  if(body.action==="catalog"||body.action==="detail"){
   if(body.action==="detail"&&!uuid.test(body.id??""))return out({success:false,error:"Invalid auction"},400);
   const kind=body.kind??"all",filter=body.filter??"all",page=body.page??0;
   if(!["all","username","phone_number","gift"].includes(kind)||!["all","live","sold"].includes(filter)||!Number.isSafeInteger(page)||page<0||page>1000)return out({success:false,error:"Invalid filters"},400);
   const rows=await list("v4_nft_auctions",{select:fields,network_global_id:"eq.-239",public_visible:"eq.true",operations_hold:"eq.false",...(body.action==="detail"?{id:"eq."+body.id}:{...(kind==="all"?{}:{asset_type:"eq."+kind}),...(filter==="live"?{state:"in.(waiting_bid,active)"}:filter==="sold"?{state:"eq.settled"}:{}),order:filter==="live"?"rank_nano.desc,id.asc":"observed_at.desc,id.asc",limit:"25",offset:String(page*24)})});
   const history=body.action==="detail"&&rows.length===1?await list("v4_nft_auction_bids",{select:"bid_id,principal_nano,state,accepted_at",auction_ref:"eq."+body.id,order:"accepted_at.desc,bid_id.desc",limit:"100"}):[];
   const ownership=body.action==="detail"&&rows.length===1?await list("v4_auction_ownership_history",{select:"kind,transaction_hash,occurred_at",auction_ref:"eq."+body.id,order:"occurred_at.desc,transaction_hash.asc",limit:"100"}):[];
   return out({success:true,transactions_enabled:false,items:rows.slice(0,24),has_more:rows.length>24,history,ownership});
  }
  if(!["save-draft","check-draft","submit-listing","my-listing-requests","cancel-listing","my-bids","my-drafts","subscription","set-subscription","my-subscriptions","bid-preview","alert-status","alert-preference"].includes(body.action))return out({success:false,error:"Unsupported action"},400);
  const identity=await db("rpc/get_current_ton_wallet_identity",{method:"POST",body:JSON.stringify({p_auth_user_id:actor.id})});
  const w=identity?.[0];
  if(!w||w.network!=="-239"||!raw.test(w.wallet_address??"")||!Number.isFinite(Date.parse(w.proof_expires_at))||Date.parse(w.proof_expires_at)<=Date.now()||body.wallet!==w.wallet_address)return out({success:false,error:"Verified wallet required"},403);
  if(["alert-status","alert-preference"].includes(body.action)){
   const client=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
   const {data,error}=await client.auth.getClaims(token.replace(/^Bearer /i,""));
   const session=data?.claims.session_id;
   if(error||data?.claims.sub!==actor.id||typeof session!=="string"||!uuid.test(session))return out({success:false,error:"Session required"},401);
   if(body.action==="alert-preference"){
    if(typeof body.enabled!=="boolean")return out({success:false,error:"Invalid preference"},400);
    const enabled=await db("rpc/v4_auction_alert_preference",{method:"POST",body:JSON.stringify({p_wallet:w.wallet_address,p_actor:actor.id,p_session:session,p_enabled:body.enabled})});
    return out({success:true,wallet:w.wallet_address,enabled,delivery_enabled:false,transactions_enabled:false});
   }
   const identities=await list("v4_telegram_identities",{select:"expires_at,telegram_id",session_id:"eq."+session,actor:"eq."+actor.id,expires_at:"gt."+new Date().toISOString()});
   const prefs=await list("v4_auction_alert_preferences",{select:"session_id,actor,telegram_id",wallet:"eq."+w.wallet_address});
   const p=prefs[0],i=identities[0];
   return out({success:true,wallet:w.wallet_address,telegram_verified:!!i,enabled:!!i&&p?.actor===actor.id&&p?.session_id===session&&p?.telegram_id===i.telegram_id,can_disable:!!p,delivery_enabled:false,transactions_enabled:false});
  }
  if(body.action==="my-subscriptions"){
   const items=await list("v4_auction_subscriptions",{select:"auction_ref,created_at,v4_nft_auctions!inner(id,title,asset_type,state,highest_nano,opening_nano,ends_at,observed_at)",wallet:"eq."+w.wallet_address,"v4_nft_auctions.network_global_id":"eq.-239","v4_nft_auctions.public_visible":"eq.true","v4_nft_auctions.operations_hold":"eq.false",order:"created_at.desc",limit:"100"});
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,items});
  }
  if(["subscription","set-subscription","bid-preview"].includes(body.action)){
   if(!uuid.test(body.id??""))return out({success:false,error:"Invalid auction"},400);
   if(body.action==="subscription"){
    const items=await list("v4_auction_subscriptions",{select:"auction_ref",wallet:"eq."+w.wallet_address,auction_ref:"eq."+body.id});
    return out({success:true,transactions_enabled:false,wallet:w.wallet_address,subscribed:items.length===1});
   }
   if(body.action==="set-subscription"){
    if(typeof body.enabled!=="boolean")return out({success:false,error:"Invalid subscription"},400);
    const subscribed=await db("rpc/v4_auction_set_subscription",{method:"POST",body:JSON.stringify({p_wallet:w.wallet_address,p_id:body.id,p_enabled:body.enabled})});
    return out({success:true,transactions_enabled:false,wallet:w.wallet_address,subscribed});
   }
   const rows=await list("v4_nft_auctions",{select:fields,network_global_id:"eq.-239",public_visible:"eq.true",operations_hold:"eq.false",id:"eq."+body.id});
   const a=rows[0],now=Math.floor(Date.now()/1000);
   if(!a||a.seller_wallet===w.wallet_address||!["waiting_bid","active"].includes(a.state)||a.observed_at>now||now-a.observed_at>120||(a.state==="active"&&a.ends_at<=now))return out({success:false,error:"Auction unavailable or stale"},409);
   let principal;try{if(body.kind==="buy"){if(!a.buy_now_nano)throw Error("No buy now");principal=BigInt(a.buy_now_nano)}else{if(body.kind!=="bid"||typeof body.amount!=="string")throw Error("Invalid bid");principal=auctionNano(body.amount);if(principal<nextAuctionBid(a.opening_nano,a.highest_nano,a.minimum_step_nano,a.step_bps)||(a.buy_now_nano&&principal>=BigInt(a.buy_now_nano)))throw Error("Invalid bid")}}catch{return out({success:false,error:"Bid changed or invalid"},409)}
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,quote:{auction_ref:a.id,kind:body.kind,principal_nano:principal.toString(),reserve_nano:AUCTION_RESERVE_NANO.toString(),total_nano:(principal+AUCTION_RESERVE_NANO).toString(),observed_at:a.observed_at,expires_at:Math.min(now+30,a.observed_at+120,a.ends_at??now+30),preview_only:true}});
  }
  if(body.action==="my-bids"){
   const items=await list("v4_nft_auction_bids",{select:"auction_ref,bid_id,principal_nano,reserve_nano,state,accepted_at,receipt_hash,v4_nft_auctions!inner(id,title,asset_type,network_global_id)",payer_wallet:"eq."+w.wallet_address,"v4_nft_auctions.network_global_id":"eq.-239",order:"accepted_at.desc",limit:"200"});
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,items});
  }
  if(body.action==="my-listing-requests"){
   const items=await list("v4_auction_listing_requests",{select:"id,nft_address,title,opening_nano,buy_now_nano,terms_revision,fee_bps,step_bps,minimum_step_nano,duration_seconds,extension_seconds,state,requested_at",seller_wallet:"eq."+w.wallet_address,order:"requested_at.desc",limit:"100"});
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,items});
  }
  if(body.action==="cancel-listing"){
   if(!uuid.test(body.id??""))return out({success:false,error:"Invalid listing request"},400);
   const cancelled=await db("rpc/v4_auction_cancel_listing",{method:"POST",body:JSON.stringify({p_wallet:w.wallet_address,p_id:body.id})});
   if(cancelled!==true)return out({success:false,error:"Listing request unavailable"},409);
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,cancelled:true});
  }
  if(body.action==="my-drafts"){
   const items=await list("v4_nft_auction_drafts",{select:"id,nft_address,title,asset_type,opening_nano,buy_now_nano,updated_at",seller_wallet:"eq."+w.wallet_address,order:"updated_at.desc",limit:"200"});
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,items});
  }
  const config=await business();if(!config.drafts_enabled)return out({success:false,error:"New drafts paused"},409);
  const a=body.asset;
  if(!a||!raw.test(a.nft_address??"")||!raw.test(a.collection_address??"")||!["username","phone_number","gift"].includes(a.asset_type)||typeof a.title!=="string"||!a.title.trim()||a.title.length>255||typeof a.item_index!=="string"||!/^(0|[1-9][0-9]{0,77})$/.test(a.item_index)||BigInt(a.item_index)>=(1n<<256n)||typeof body.opening!=="string"||typeof body.buy_now!=="string")return out({success:false,error:"Invalid draft"},400);
  let terms;try{terms=auctionTerms(body.opening,body.buy_now)}catch{return out({success:false,error:"Invalid auction prices"},400)}
  // Verify the actual NFT against the existing official collection policy and
  // current getter before saving. Do not treat this readback as custody proof.
  const allow=await list("telegram_nft_collection_allowlist",{select:"asset_type",collection_address:"eq."+a.collection_address,network:"eq.-239",enabled:"eq.true",asset_type:"eq."+a.asset_type,limit:"1"});
  if(allow.length!==1||!await checkAuctionAsset(a,w.wallet_address))return out({success:false,error:"NFT ownership or collection not eligible"},409);
  const existing=await list("v4_nft_auctions",{select:"id",network_global_id:"eq.-239",nft_address:"eq."+a.nft_address,state:"not.in.(settled,cancelled)",limit:"1"});
  if(existing.length)return out({success:false,error:"NFT already in auction"},409);
  if(body.action==="check-draft")return out({success:true,transactions_enabled:false,wallet:w.wallet_address,eligible:true,checked_at:Math.floor(Date.now()/1000),custody_verified:false});
  if(body.action==="submit-listing"){
   if(!Number.isSafeInteger(body.revision)||body.revision!==config.revision)return out({success:false,error:"Auction terms changed"},409);
   let quote;try{quote=await cachedV4Rate()}catch{return out({success:false,error:"Fresh listing rate unavailable"},503)}
   const policy=newListingPricePolicy({priceNano:BigInt(terms.opening_nano),rateMicros:quote.micros,mode:"auction",durationSeconds:0});
   if(policy)return out({success:false,code:policy,error:"Minimum opening bid is 6.15 USD equivalent"},400);
   try{
    const id=await db("rpc/v4_auction_submit_listing",{method:"POST",body:JSON.stringify({p_wallet:w.wallet_address,p_asset:a,p_opening:terms.opening_nano,p_buy_now:terms.buy_now_nano,p_revision:body.revision})});
    if(!uuid.test(id??""))throw Error("Invalid listing result");
    return out({success:true,transactions_enabled:false,wallet:w.wallet_address,id,state:"awaiting_deployment",custody_verified:false});
   }catch{return out({success:false,error:"Listing request changed or already pending"},409)}
  }
  // Wallet identity is verified. Client-supplied NFT metadata remains untrusted
  // draft data and cannot be promoted, deployed or transferred here.
  const row={...terms,seller_wallet:w.wallet_address,nft_address:a.nft_address,collection_address:a.collection_address,item_index:a.item_index,asset_type:a.asset_type,title:a.title.trim(),updated_at:new Date().toISOString()};
  const saved=await db("v4_nft_auction_drafts?on_conflict=seller_wallet,nft_address&select=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify(row)});
  return out({success:true,transactions_enabled:false,wallet:w.wallet_address,id:saved?.[0]?.id,state:"draft"});
 }catch{return out({success:false,error:"Auction service unavailable"},503)}
});
