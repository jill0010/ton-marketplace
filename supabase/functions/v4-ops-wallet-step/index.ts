import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {verifyAdminSignData} from "./verify.ts";
// =====================================================
// 1. 基础配置
// =====================================================

const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev",
  "https://freegment.com",
]);

// The origin is already checked against the exact allowlist. Local development retains the legacy proof domain.
function expectedProofDomain(origin: string): string {
  return origin === "https://freegment.com" ? "freegment.com" : "ton-marketplace-cvj.pages.dev";
}
const EXPECTED_NETWORK = "-239";

const MAX_PROOF_AGE_SECONDS = 600;
const MAX_BODY_BYTES = 200000;
const MAX_STATE_INIT_LENGTH = 100000;

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
});

function jsonResponse(
  data: Record<string, unknown>,
  status: number,
  origin: string,
) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(origin),
  });
}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")??"";
 if(!ALLOWED_ORIGINS.has(origin))return new Response("Forbidden",{status:403});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders(origin)});
 if(req.method!=="POST")return jsonResponse({success:false},405,origin);
 const deny=()=>jsonResponse({success:false,error:"ADMIN_WALLET_SIGNATURE_REJECTED"},403,origin);
 try{
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const bearer=req.headers.get("authorization")??"";
  if(!url||!anon||!service||!/^Bearer [A-Za-z0-9._-]+$/.test(bearer)||bearer.length>10000)return deny();
  const raw=await req.text();if(new TextEncoder().encode(raw).length>MAX_BODY_BYTES)return jsonResponse({success:false},413,origin);
  const body=JSON.parse(raw);
  if(typeof body?.nonce!=="string"||! /^[0-9a-f]{64}$/.test(body.nonce))return deny();
  const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  const caller=createClient(url,anon,{...options,global:{headers:{Authorization:bearer}}});
  const ctx=await caller.rpc("v4_ops_wallet_step_context",{p_nonce:body.nonce});
  const c=ctx.data;
  if(ctx.error||typeof c?.actor!=="string"||typeof c.session!=="string"||typeof c.wallet!=="string"||typeof c.text!=="string"||typeof c.issued_at!=="number")return deny();
  if(!await verifyAdminSignData(body.result,body.state_init,{wallet:c.wallet,domain:expectedProofDomain(origin),text:c.text,issuedAt:c.issued_at}))return deny();
  const admin=createClient(url,service,options);
  const used=await admin.rpc("v4_ops_wallet_step_consume",{p_actor:c.actor,p_session:c.session,p_nonce:body.nonce,p_wallet:c.wallet});
  if(used.error||used.data!==true)return deny();
  return jsonResponse({success:true},200,origin);
 }catch{return deny()}
});
