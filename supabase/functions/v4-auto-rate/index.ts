// Legacy URL, new cache-only behavior. No wallet, TON RPC or blockchain send.
import {rateDb} from "../_shared/v4-cached-rate.ts";
import {deriveV4AutoRate} from "../_shared/v4-auto-rate-policy.ts";
import {v4ControlAllows} from "../_shared/v4-admin-control.ts";
async function tokenMatches(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const aa=new Uint8Array(x),bb=new Uint8Array(y);let diff=0;for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0;
}
async function spot(url:string){
 const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(8000),headers:{accept:"application/json","cache-control":"no-cache"}});
 if(!response.ok)throw Error("Source unavailable");return response.json();
}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json({...body,transactionSubmitted:false},{status,headers:{"cache-control":"no-store"}});
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await tokenMatches(req.headers.get("x-v4-auto-rate-token"),Deno.env.get("V4_AUTO_RATE_TOKEN")))return reply(403,{success:false});
  if((await req.text())!=="{}")return reply(400,{success:false});
  if(Deno.env.get("V4_OFFCHAIN_RATE_CACHE_ENABLED")!=="true"||!await v4ControlAllows("rate"))return reply(503,{success:false});
  const db=rateDb(),{data:prior,error}=await db.from("v4_spot_rate_cache").select("rate_micros,observed_at_epoch").eq("id",1).maybeSingle();
  if(error)throw Error("Rate cache unavailable");
  const [okx,bybit]=await Promise.all([spot("https://www.okx.com/api/v5/market/ticker?instId=TON-USDT"),spot("https://api.bybit.com/v5/market/orderbook?category=spot&symbol=TONUSDT&limit=1")]);
  const quote=deriveV4AutoRate(okx,bybit,Date.now(),prior?BigInt(prior.rate_micros):0n,prior?Number(prior.observed_at_epoch):0);
  const {data:stored,error:storeError}=await db.rpc("v4_store_spot_rate",{p_rate:quote.micros.toString(),p_observed:quote.observedAt});
  if(storeError||stored!==true)return reply(409,{success:false,error:"Cache observation not accepted"});
  return reply(200,{success:true,state:"cached",observedAt:quote.observedAt});
 }catch{return reply(503,{success:false,error:"Rate cache refresh unavailable"});}
});
