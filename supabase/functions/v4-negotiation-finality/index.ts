// A scoped proof-worker gateway. No browser may finalize an unlock.
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {Address} from "npm:@ton/core@0.63.1";
import {getV4MainnetBinding} from "../_shared/marketplace-v4-release.ts";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
async function matches(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const aa=new Uint8Array(x),bb=new Uint8Array(y);let diff=0;
 for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0;
}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await matches(req.headers.get("x-v4-negotiation-proof-token"),Deno.env.get("V4_NEGOTIATION_PROOF_TOKEN")))return reply(403,{success:false});
  const binding=getV4MainnetBinding();
  if(!binding)return reply(503,{success:false});
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!key)return reply(503,{success:false});
  const raw=await req.text();if(raw.length>4096)return reply(413,{success:false});const b=JSON.parse(raw);
  const treasury=Address.parse(binding.treasury).toRawString().toLowerCase();
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  if(b.action==="pending"){
   if(b.after!==null&&(typeof b.after!=="string"||!UUID.test(b.after)))return reply(400,{success:false});
   let query=db.from("v4_negotiation_unlocks").select("id,buyer_raw,treasury_raw,payment_ref,created_at,expires_at,amount_nano").eq("network_global_id",-239).eq("state","pending").eq("treasury_raw",treasury).order("id",{ascending:true}).limit(5);
   if(b.after!==null)query=query.gt("id",b.after);
   const {data,error}=await query;
   if(error)return reply(503,{success:false});return reply(200,{success:true,orders:data??[],mayBroadcast:false});
  }
  if(b.action!=="finalize"||!UUID.test(b.id)||!UUID.test(b.payment_ref)||!RAW.test(b.buyer_raw)||b.treasury_raw!==treasury||![b.tx_hash,b.message_hash,b.buyer_tx_hash].every(x=>typeof x==="string"&&HASH.test(x))||!Number.isSafeInteger(b.masterchain_seqno)||b.masterchain_seqno<1||!Number.isSafeInteger(b.paid_at)||b.paid_at<1||b.paid_at>Math.floor(Date.now()/1000))return reply(400,{success:false});
  const {data,error}=await db.rpc("v4_finalize_negotiation",{p_id:b.id,p_buyer:b.buyer_raw,p_treasury:treasury,p_ref:b.payment_ref,p_tx:b.tx_hash,p_msg:b.message_hash,p_buyer_tx:b.buyer_tx_hash,p_mc:b.masterchain_seqno,p_paid_at:new Date(b.paid_at*1000).toISOString()});
  return reply(!error&&data===true?200:409,{success:!error&&data===true,mayBroadcast:false});
 }catch{return reply(503,{success:false});}
});
