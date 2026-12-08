import {discoverTonInvoice,verifyTonInvoice} from "../_shared/v4-premium-ton-proof.ts";
import {discoverTronInvoice,verifyTronInvoice} from "../_shared/v4-premium-tron-proof.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {discoverEvmInvoice,verifyEvmInvoice} from "../_shared/v4-premium-evm-proof.ts";
import {notifyPremiumPayment} from "../_shared/v4-premium-payment-notification.ts";
async function equal(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const aa=new Uint8Array(x),bb=new Uint8Array(y);let d=0;for(let j=0;j<aa.length;j++)d|=aa[j]^bb[j];return d===0;
}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await equal(req.headers.get("x-v4-premium-observer-token"),Deno.env.get("V4_PREMIUM_OBSERVER_TOKEN")))return reply(403,{success:false});
  if(Deno.env.get("V4_PREMIUM_AUTO_SCAN_ENABLED")!=="true")return reply(503,{success:false,error:"Observer not released"});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:pending,error}=await db.rpc("v4_claim_premium_evm_scan");
  if(error)return reply(503,{success:false});
  const i=Array.isArray(pending)?pending[0]:pending;
  let confirmed=false,scanError=false;
  if(i?.id){
   try{
    const tron=i.network==="TRX",ton=i.network==="TON";
    if(Deno.env.get(ton?"V4_PREMIUM_TON_VERIFY_ENABLED":tron?"V4_PREMIUM_TRON_VERIFY_ENABLED":"V4_PREMIUM_EVM_VERIFY_ENABLED")!=="true")throw Error("Network observer disabled");
    const hashes=ton?await discoverTonInvoice(i):tron?await discoverTronInvoice(i):await discoverEvmInvoice(i);
    const matches=[];
    // If a candidate cannot be resolved, retry rather than silently accepting a different one.
    for(const hash of hashes)matches.push(ton?await verifyTonInvoice(i,hash):tron?await verifyTronInvoice(i,hash):await verifyEvmInvoice(i,hash));
    if(matches.length===1){
     const p=matches[0],{data,error}=await db.rpc(ton?"v4_promote_premium_ton_payment":tron?"v4_promote_premium_tron_payment":"v4_promote_premium_evm_payment",{p_invoice_id:i.id,p_event_id:p.eventId,p_evidence:p});
     if(error||data!==i.id)throw Error("Reconciliation failed");
     confirmed=true;
    }else if(matches.length>1){throw Error("Multiple candidate payments; review required")}
   }catch{scanError=true}
   await db.rpc("v4_finish_premium_evm_scan",{p_invoice_id:i.id,p_lease_id:i.lease_id,p_failed:scanError});
  }
  // Independent retry of confirmed but unnotified orders.
  const {data:notifications}=await db.rpc("v4_pending_premium_paid_notifications");
  let notified=0;
  for(const row of (Array.isArray(notifications)?notifications:[]).slice(0,3))if(await notifyPremiumPayment(db,row.order_id))notified++;
  return reply(scanError?503:200,{success:!scanError,scanned:!!i?.id,confirmed,notified,mayBroadcast:false});
 }catch{return reply(503,{success:false,mayBroadcast:false})}
});
