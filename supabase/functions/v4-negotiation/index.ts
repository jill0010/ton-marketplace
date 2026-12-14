import {v4ControlAllows} from "../_shared/v4-admin-control.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {Address,beginCell,toNano} from "npm:@ton/core@0.63.1";
import {getV4MainnetBinding,v4MainnetReleaseReady} from "../_shared/marketplace-v4-release.ts";
import {normalizeTelegramContact,negotiationListingEligible} from "../_shared/v4-negotiation-policy.ts";

const origins=new Set(["https://ton-marketplace-cvj.pages.dev","https://freegment.com","http://localhost:5173"]);
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")??"";
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{success:false});
 try{
  const body=await req.json();
  if(!body||typeof body!=="object"||!["seller-status","seller-set","availability","buyer-status","buyer-prepare"].includes(body.action)||typeof body.product_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.product_id))return reply(400,{success:false,error:"Invalid request"});
  const binding=getV4MainnetBinding();
  if(!binding)return reply(503,{success:false,error:"V4 is not configured"});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
  if(!url||!secret||!token)return reply(401,{success:false,error:"Verified seller session required"});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:identity,error:authError}=await db.auth.getUser(token);
  if(authError||!identity.user?.id)return reply(401,{success:false,error:"Verified seller session required"});
  const market=Address.parse(binding.marketplace).toRawString().toLowerCase();
  const {data:product,error:productError}=await db.from("products").select("id,type,price,status,delivery_mode,listing_kind,product_metadata,seller_wallet_raw,marketplace_contract_address,marketplace_product_id,nft_item_address").eq("id",body.product_id).maybeSingle();
  if(productError||!product||product.marketplace_contract_address!==market)return reply(404,{success:false,error:"Listing unavailable"});
  const eligible=negotiationListingEligible(product,Math.floor(Date.now()/1000));
  const released=v4MainnetReleaseReady(k=>Deno.env.get(k))&&Deno.env.get("V4_NEGOTIATION_RELEASE_APPROVED")==="true";
  const {data:active,error:activeError}=await db.from("v4_negotiation_contacts").select("id,seller_raw").eq("product_id",product.id).is("revoked_at",null).maybeSingle();
  if(activeError)return reply(503,{success:false,error:"Negotiation unavailable"});
  const available=!!active&&active.seller_raw===product.seller_wallet_raw&&eligible&&released&&
   await v4ControlAllows("checkout",product.type==="number"?"phone_number":product.type,product.nft_item_address)&&
   await v4ControlAllows("negotiation",product.type==="number"?"phone_number":product.type,product.nft_item_address);
  if(body.action==="availability")return reply(200,{success:true,available,amount_nano:"1000000000"});
  const {data:rows,error:proofError}=await db.rpc("get_current_ton_wallet_identity",{p_auth_user_id:identity.user.id});
  if(proofError||!Array.isArray(rows)||rows.length!==1||rows[0].network!=="-239"||!(Date.parse(rows[0].proof_expires_at)>Date.now()))return reply(403,{success:false,error:"Fresh wallet proof required"});
  const seller=Address.parse(rows[0].wallet_address).toRawString().toLowerCase();
  if(body.action==="buyer-status"||body.action==="buyer-prepare"){
   const {data:u,error:ue}=await db.from("v4_negotiation_unlocks").select("id,state,contact_id,expires_at,tx_hash").eq("product_id",product.id).eq("buyer_raw",seller).maybeSingle();
   if(ue)return reply(503,{success:false,error:"Unlock status unavailable"});
   if(u?.state==="paid"){
    const {data:c,error:ce}=await db.from("v4_negotiation_contacts").select("telegram_handle").eq("id",u.contact_id).eq("product_id",product.id).single();
    if(ce||!c||!u.tx_hash)return reply(503,{success:false,error:"Paid contact unavailable; contact support"});
    return reply(200,{success:true,state:"paid",contact:c.telegram_handle,order_id:u.id});
   }
   if(u)return reply(200,{success:true,state:u.state,order_id:u.id,expires_at:u.expires_at});
   if(body.action==="buyer-status")return reply(200,{success:true,state:"none",available});
   if(!available||!active||seller===product.seller_wallet_raw||body.confirm!==true)return reply(409,{success:false,error:"Negotiation unavailable"});
   // Reuse the existing live V4 listing and custody guard. Never accept a
   // client-supplied price, NFT, seller, contract or fee destination.
   const quote=await fetch(url+"/functions/v1/marketplace-v2-state",{method:"POST",headers:{"content-type":"application/json",origin,authorization:"Bearer "+token,apikey:req.headers.get("apikey")??""},body:JSON.stringify({action:"v4-checkout-quote",network_global_id:-239,marketplace_address:market,product_id:String(product.marketplace_product_id),price_nano:toNano(String(product.price)).toString(),item_address:product.nft_item_address,seller_address:product.seller_wallet_raw}),redirect:"error",signal:AbortSignal.timeout(15000)});
   const q=await quote.json();
   if(!quote.ok||q.success!==true||q.quote_verified!==true)return reply(409,{success:false,error:"Live listing unavailable"});
   const treasury=Address.parse(binding.treasury).toRawString().toLowerCase();
   const {data:prepared,error:pe}=await db.rpc("v4_prepare_negotiation",{p_product_id:product.id,p_buyer:seller,p_marketplace:market,p_treasury:treasury,p_contact_id:active.id});
   if(pe||!prepared)return reply(409,{success:false,error:"Unlock preparation unavailable"});
   if(prepared.created!==true)return reply(200,{success:true,state:prepared.state,order_id:prepared.id});
   const memo="v4-negotiation:"+prepared.payment_ref;
   const payload=beginCell().storeUint(0,32).storeStringTail(memo).endCell().toBoc().toString("base64");
   return reply(200,{success:true,state:"prepared",order_id:prepared.id,network:"-239",buyer:seller,treasury,amount_nano:"1000000000",payment_ref:prepared.payment_ref,payload,valid_until:Math.floor(Date.parse(prepared.expires_at)/1000)});
  }
  if(product.seller_wallet_raw!==seller||!eligible)return reply(403,{success:false,error:"Active fixed-price seller listing required"});
  if(body.action==="seller-set"){
   if(body.enabled!==true&&body.enabled!==false)return reply(400,{success:false,error:"Explicit consent required"});
   const handle=body.enabled?normalizeTelegramContact(body.contact):null;
   const {error}=await db.rpc("v4_set_negotiation_contact",{p_product_id:product.id,p_seller_raw:seller,p_marketplace_raw:market,p_handle:handle});
   if(error)return reply(409,{success:false,error:"Contact setting not saved"});
   return reply(200,{success:true,enabled:body.enabled,contact:handle,checkout_enabled:false});
  }
  const {data:contact,error}=await db.from("v4_negotiation_contacts").select("telegram_handle").eq("product_id",product.id).eq("seller_raw",seller).is("revoked_at",null).maybeSingle();
  if(error)return reply(503,{success:false,error:"Contact setting unavailable"});
  return reply(200,{success:true,enabled:!!contact,contact:contact?.telegram_handle??null,checkout_enabled:false});
 }catch{return reply(400,{success:false,error:"Negotiation setting unavailable"});}
});
