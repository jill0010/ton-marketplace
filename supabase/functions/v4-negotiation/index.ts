import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {Address} from "npm:@ton/core@0.63.1";
import {getV4MainnetBinding} from "../_shared/marketplace-v4-release.ts";
import {normalizeTelegramContact,negotiationListingEligible} from "../_shared/v4-negotiation-policy.ts";

const origins=new Set(["https://ton-marketplace-cvj.pages.dev","http://localhost:5173"]);
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")??"";
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{success:false});
 try{
  const body=await req.json();
  if(!body||typeof body!=="object"||!["seller-status","seller-set"].includes(body.action)||typeof body.product_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.product_id))return reply(400,{success:false,error:"Invalid request"});
  const binding=getV4MainnetBinding();
  if(!binding)return reply(503,{success:false,error:"V4 is not configured"});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
  if(!url||!secret||!token)return reply(401,{success:false,error:"Verified seller session required"});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:identity,error:authError}=await db.auth.getUser(token);
  if(authError||!identity.user?.id)return reply(401,{success:false,error:"Verified seller session required"});
  const {data:rows,error:proofError}=await db.rpc("get_current_ton_wallet_identity",{p_auth_user_id:identity.user.id});
  if(proofError||!Array.isArray(rows)||rows.length!==1||rows[0].network!=="-239"||!(Date.parse(rows[0].proof_expires_at)>Date.now()))return reply(403,{success:false,error:"Fresh wallet proof required"});
  const seller=Address.parse(rows[0].wallet_address).toRawString().toLowerCase(),market=Address.parse(binding.marketplace).toRawString().toLowerCase();
  const {data:product,error:productError}=await db.from("products").select("id,status,delivery_mode,listing_kind,product_metadata,seller_wallet_raw,marketplace_contract_address").eq("id",body.product_id).maybeSingle();
  if(productError||!product||product.seller_wallet_raw!==seller||product.marketplace_contract_address!==market||!negotiationListingEligible(product,Math.floor(Date.now()/1000)))return reply(403,{success:false,error:"Active fixed-price seller listing required"});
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
