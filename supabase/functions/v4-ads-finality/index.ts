// Dedicated read-only proof observer ingress. The public browser cannot
// submit a receipt, set balances, or mark a deposit as paid.
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {UUID,amountNano} from "../_shared/v4-ads-policy.ts";
const RAW=/^0:[0-9a-f]{64}$/,HASH=/^[0-9a-f]{64}$/;
async function matches(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 let diff=0;const aa=new Uint8Array(x),bb=new Uint8Array(y);for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0;
}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await matches(req.headers.get("x-v4-ads-proof-token"),Deno.env.get("V4_ADS_PROOF_TOKEN")))return reply(403,{success:false});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const raw=await req.text();if(raw.length>4096)return reply(413,{success:false});
  const b=JSON.parse(raw),db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  if(b.action==="pending"){
   if(b.after!==null&&(typeof b.after!=="string"||!UUID.test(b.after)))return reply(400,{success:false});
   const {data,error}=await db.rpc("ads_deposit_pending",{p_after:b.after});
   if(error||!Array.isArray(data))return reply(503,{success:false});
   return reply(200,{success:true,orders:data,mayBroadcast:false});
  }
  if(b.action==="heartbeat"){
   const {error}=await db.rpc("ads_deposit_heartbeat");
   return reply(error?503:200,{success:!error,mayBroadcast:false});
  }
  if(b.action!=="finalize"||typeof b.id!=="string"||!UUID.test(b.id)||!RAW.test(b.wallet_raw)||!RAW.test(b.treasury_raw)||b.wallet_raw===b.treasury_raw||![b.tx_hash,b.message_hash,b.buyer_tx_hash].every(x=>typeof x==="string"&&HASH.test(x))||!Number.isSafeInteger(b.masterchain_seqno)||b.masterchain_seqno<1||!Number.isSafeInteger(b.paid_at)||b.paid_at<1||b.paid_at>Math.floor(Date.now()/1000))return reply(400,{success:false});
  const amount=amountNano(b.amount_nano);
  const {data,error}=await db.rpc("ads_finalize_deposit",{p_id:b.id,p_wallet:b.wallet_raw,p_treasury:b.treasury_raw,p_amount:amount,p_tx:b.tx_hash,p_msg:b.message_hash,p_buyer_tx:b.buyer_tx_hash,p_mc:b.masterchain_seqno,p_paid_at:new Date(b.paid_at*1000).toISOString()});
  return reply(!error&&data===true?200:409,{success:!error&&data===true,mayBroadcast:false});
 }catch{return reply(503,{success:false});}
});
