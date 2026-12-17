import {verifyWalletProof} from "./ton-proof.ts";
import {handleMiniApp} from "./handler.mjs";
// Release policy is read atomically with the authenticated projection, not Secrets.
const keys=["V4_OPS_CUSTOMER_BOT_TOKEN","SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","V4_OFFCHAIN_CATALOG_ENABLED","V4_OFFCHAIN_OBSERVER_ENABLED"];
const runtime=(globalThis as unknown as {EdgeRuntime?:{waitUntil(p:Promise<unknown>):void}}).EdgeRuntime;
Deno.serve(req=>{
 const env=Object.fromEntries(keys.map(key=>[key,Deno.env.get(key)]));
 return handleMiniApp(req,env,fetch,()=>Math.floor(Date.now()/1000),verifyWalletProof,runtime?(event:string)=>{
  const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)return;
  // No retry: a lost persistence response must not cause double counting.
  runtime.waitUntil(fetch(url+"/rest/v1/rpc/v4_ops_customer_mini_app_metric_record",{
   method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},
   body:JSON.stringify({p_event:event}),signal:AbortSignal.timeout(2000)
  }).then(async r=>{await r.body?.cancel();if(!r.ok)console.warn("mini_app_metric_unavailable")}).catch(()=>{console.warn("mini_app_metric_unavailable")}));
 }:null);
});
