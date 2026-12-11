import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {auctionTerms} from "../_shared/nft-auction-terms.ts";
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
  if(!uuid.test(actor.id??"")||actor.is_anonymous!==true)return out({success:false,error:"Anonymous session required"},401);
  const bodyText=await req.text();if(bodyText.length>8192)return out({success:false,error:"Request too large"},413);
  const body=JSON.parse(bodyText);
  const db=async(path:string,options:RequestInit={})=>{
   const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers??{})},signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error("Database request failed");
   return await r.json();
  };
  const list=(table:string,params:Record<string,string>)=>db(table+"?"+new URLSearchParams(params));
  // No payment or publication action exists in this release.
  if(body.action==="catalog"||body.action==="detail"){
   if(body.action==="detail"&&!uuid.test(body.id??""))return out({success:false,error:"Invalid auction"},400);
   const rows=await list("v4_nft_auctions",{select:fields,network_global_id:"eq.-239",public_visible:"eq.true",...(body.action==="detail"?{id:"eq."+body.id}:{order:"observed_at.desc",limit:"100"})});
   return out({success:true,transactions_enabled:false,items:rows});
  }
  if(!["save-draft","my-bids","my-drafts"].includes(body.action))return out({success:false,error:"Unsupported action"},400);
  const identity=await db("rpc/get_current_ton_wallet_identity",{method:"POST",body:JSON.stringify({p_auth_user_id:actor.id})});
  const w=identity?.[0];
  if(!w||w.network!=="-239"||!raw.test(w.wallet_address??"")||!Number.isFinite(Date.parse(w.proof_expires_at))||Date.parse(w.proof_expires_at)<=Date.now()||body.wallet!==w.wallet_address)return out({success:false,error:"Verified wallet required"},403);
  if(body.action==="my-bids"){
   const items=await list("v4_nft_auction_bids",{select:"auction_ref,bid_id,principal_nano,reserve_nano,state,accepted_at,v4_nft_auctions!inner(id,title,asset_type,network_global_id)",payer_wallet:"eq."+w.wallet_address,"v4_nft_auctions.network_global_id":"eq.-239",order:"accepted_at.desc",limit:"200"});
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,items});
  }
  if(body.action==="my-drafts"){
   const items=await list("v4_nft_auction_drafts",{select:"id,nft_address,title,asset_type,opening_nano,buy_now_nano,updated_at",seller_wallet:"eq."+w.wallet_address,order:"updated_at.desc",limit:"200"});
   return out({success:true,transactions_enabled:false,wallet:w.wallet_address,items});
  }
  const a=body.asset;
  if(!a||!raw.test(a.nft_address??"")||!raw.test(a.collection_address??"")||!["username","phone_number","gift"].includes(a.asset_type)||typeof a.title!=="string"||!a.title.trim()||a.title.length>255||typeof a.item_index!=="string"||!/^(0|[1-9][0-9]{0,77})$/.test(a.item_index)||BigInt(a.item_index)>=(1n<<256n)||typeof body.opening!=="string"||typeof body.buy_now!=="string")return out({success:false,error:"Invalid draft"},400);
  let terms;try{terms=auctionTerms(body.opening,body.buy_now)}catch{return out({success:false,error:"Invalid auction prices"},400)}
  // Wallet identity is verified. Client-supplied NFT metadata remains untrusted
  // draft data and cannot be promoted, deployed or transferred here.
  const row={...terms,seller_wallet:w.wallet_address,nft_address:a.nft_address,collection_address:a.collection_address,item_index:a.item_index,asset_type:a.asset_type,title:a.title.trim(),updated_at:new Date().toISOString()};
  const saved=await db("v4_nft_auction_drafts?on_conflict=seller_wallet,nft_address&select=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=representation"},body:JSON.stringify(row)});
  return out({success:true,transactions_enabled:false,wallet:w.wallet_address,id:saved?.[0]?.id,state:"draft"});
 }catch{return out({success:false,error:"Auction service unavailable"},503)}
});
