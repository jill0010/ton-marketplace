import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {checkedItem,raw,validQuery,callerBearer,type Collection} from "./policy.ts";
import {publicGift,walletOverview,nftSaleHistory,giftAttributes,friendly} from "./detail.ts";
const response=(status:number,data:unknown)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
function fail(stage:string,status=200,providerStatus?:number){
 // Only fixed stage names and numeric HTTP status; never log caller credentials, Telegram ID, query or provider body.
 console.warn(JSON.stringify({event:"ops_nft_lookup_rejected",stage,...(providerStatus===undefined?{}:{provider_status:providerStatus})}));
 return response(status,{status:status===403?"denied":"unavailable"});
}
Deno.serve(async(req)=>{
 if(req.method!=="POST")return response(405,{status:"unavailable"});
 try{
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),apiKey=Deno.env.get("TONAPI_KEY");
 if(!url||!anon)return fail("database_config_missing",503);
 const authorization=callerBearer(req.headers.get("authorization"),req.headers.get("apikey"));
 if(!authorization)return fail("caller_bearer_missing_or_invalid",403);
 const text=await req.text();if(text.length>2048)return response(400,{status:"unavailable"});
 const b=JSON.parse(text);if(typeof b.id!=="string"||!/^[1-9][0-9]{0,19}$/.test(b.id)||!validQuery(b.query))return response(400,{status:"unavailable"});
 const q=b.query;
 // Preserve the caller's credential. Never substitute the Edge service key.
 // PostgREST verifies the JWT signature and role; this RPC is executable only by service_role.
 const db=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const ctx=await db.rpc("v4_ops_customer_lookup_context",{p_id:b.id});
 if(ctx.error)return fail("caller_role_or_context_rpc_rejected",403);
 if(!ctx.data)return fail("lookup_not_authorized",403);
 const reserved=await db.rpc("v4_ops_customer_lookup_reserve",{p_id:b.id});
 if(reserved.error)return fail("lookup_quota_unavailable",503);
 if(reserved.data!==true)return response(200,{status:"rate_limited"});
 if(q.kind==="gift"){
  let gift=null;try{gift=await publicGift(q.value)}catch{}
  const again=await db.rpc("v4_ops_customer_lookup_context",{p_id:b.id});if(again.error||!again.data)return fail("binding_recheck_failed",403);
  return response(200,gift??{status:"unverified"});
 }
 if(!apiKey)return fail("tonapi_key_missing");
 const allow=await db.from("telegram_nft_collection_allowlist").select("asset_type,collection_address,network,enabled").eq("enabled",true).eq("network","-239");
 if(allow.error||!Array.isArray(allow.data))return fail("collection_read_failed");
 const started=Date.now();let lastRequest=0;
 const get=async(path:string)=>{
  const wait=Math.max(0,1050-(Date.now()-lastRequest));if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
  const budget=34000-(Date.now()-started);if(budget<500)throw Error("lookup budget");lastRequest=Date.now();
  const r=await fetch("https://tonapi.io"+path,{redirect:"error",headers:{Accept:"application/json",Authorization:"Bearer "+apiKey},signal:AbortSignal.timeout(Math.min(7000,budget))});
  if(r.status===404)return null;if(!r.ok){console.warn(JSON.stringify({event:"ops_nft_lookup_rejected",stage:"provider_http",provider_status:r.status}));throw Error("provider");}
  return await r.json();
 };
 if(b.mode==="portfolio_prices"){
  const owner=q.kind==="nft_address"?raw(q.value):null,addresses=b.addresses;
  if(!owner||!Array.isArray(addresses)||addresses.length<1||addresses.length>5||addresses.some((a:unknown)=>!raw(a))||new Set(addresses).size!==addresses.length)return response(400,{status:"unavailable"});
  const prices=[];
  for(const address of addresses as string[]){
   try{
    const item=await get("/v2/nfts/"+encodeURIComponent(address));
    const checked=item&&checkedItem(item,address,{kind:"nft_address",value:address},allow.data as Collection[],new Date().toISOString());
    if(!checked||checked.owner_address!==owner)continue;
    const history=await nftSaleHistory(get,address,2);
    if(history)prices.push({address,history});
   }catch{}
  }
  const again=await db.rpc("v4_ops_customer_lookup_context",{p_id:b.id});if(again.error||!again.data)return fail("binding_recheck_failed",403);
  return response(200,{status:"portfolio_prices",owner,prices,source:"TonAPI",observed_at:new Date().toISOString()});
 }
 let address=q.kind==="nft_address"?raw(q.value):null;
 if(q.kind!=="nft_address"){
  const idx=await db.rpc("v4_ops_customer_index_lookup",{p_id:b.id,p_kind:q.kind,p_value:q.value});
  if(idx.error)return fail("index_read_failed");
  if(Array.isArray(idx.data)&&idx.data.length===1)address=raw(idx.data[0]?.nft_address);
  if(q.kind==="username"){
   // Telegram collectible usernames resolve to .t.me domain NFT contracts.
   const d=await get("/v2/dns/"+encodeURIComponent(q.value+".t.me"));
   const resolved=raw(d?.nft_item?.address??d?.item?.address);
   if(resolved&&address&&resolved!==address)return response(200,{status:"ambiguous"});
   if(resolved)address=resolved;
  }
 }
 if(!address)return response(200,{status:"no_match"});
 const item=await get("/v2/nfts/"+encodeURIComponent(address));
 if(!item){
  if(q.kind!=="nft_address")return response(200,{status:"no_match"});
  const account=await get("/v2/accounts/"+encodeURIComponent(address));
  // Do not reinterpret arbitrary NFT contracts as wallets.
  if(!account||account.is_wallet!==true||raw(account.address)!==address)return response(200,{status:"no_match"});
  const wallet=await walletOverview(get,address,allow.data as Collection[],account);
  const again=await db.rpc("v4_ops_customer_lookup_context",{p_id:b.id});if(again.error||!again.data)return fail("binding_recheck_failed",403);
  return response(200,wallet?{status:"wallet_observed",wallet,source:"TonAPI",observed_at:new Date().toISOString()}:{status:"unavailable"});
 }
 const result=checkedItem(item,address,q,allow.data as Collection[],new Date().toISOString());
 if(!result)return response(200,{status:"unverified"});
 // Independent sections degrade without losing the base item observation.
 let history=null,wallet=null;
 try{history=await nftSaleHistory(get,address)}catch{}
 if(result.owner_address)try{wallet=await walletOverview(get,result.owner_address,allow.data as Collection[])}catch{}
 const again=await db.rpc("v4_ops_customer_lookup_context",{p_id:b.id});if(again.error||!again.data)return fail("binding_recheck_failed",403);
 return response(200,{...result,nft_display_address:friendly(result.nft_address),owner_display_address:result.owner_address?friendly(result.owner_address):null,wallet,history,gift_attributes:result.asset_type==="gift"?giftAttributes(item.metadata):[]});
 }catch{return fail("request_or_provider_failed")}
});
