// Legacy URL, new cache-only behavior. No wallet, TON RPC or blockchain send.
import {rateDb} from "../_shared/v4-cached-rate.ts";
import {deriveV4AutoRate} from "../_shared/v4-auto-rate-policy.ts";
import {v4ControlAllows} from "../_shared/v4-admin-control.ts";
async function tokenMatches(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const aa=new Uint8Array(x),bb=new Uint8Array(y);let diff=0;for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0;
}
class SourceError extends Error {
 constructor(readonly source:"okx"|"gate",readonly reason:"http"|"network"|"json",readonly status?:number){super("Spot source unavailable");}
}
async function spot(source:"okx"|"gate",url:string){
 let response:Response;
 try{response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(8000),headers:{accept:"application/json","cache-control":"no-cache"}});}
 catch{throw new SourceError(source,"network");}
 if(!response.ok)throw new SourceError(source,"http",response.status);
 try{return await response.json();}catch{throw new SourceError(source,"json");}
}
const policyReasons:Record<string,string>={
 "Invalid spot price":"invalid_price","Spot price out of range":"price_range","Stale spot quote":"stale_quote",
 "Invalid or wide spot spread":"wide_spread","Invalid prior quote":"invalid_prior","Unexpected market response":"unexpected_market",
 "Spot sources disagree":"source_disagreement","Rate out of contract range":"rate_range",
 "Rate movement requires review":"rate_movement","Nonmonotonic rate":"nonmonotonic"
};
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json({...body,transactionSubmitted:false},{status,headers:{"cache-control":"no-store"}});
 let authenticated=false,stage="authentication";
 const fail=(status:number,reason:string,extra:Record<string,unknown>={})=>{
  console.warn(JSON.stringify({event:"v4_rate_refresh_failed",reason,...extra}));
  return reply(status,{success:false,error:"Rate cache refresh unavailable",reason,...extra});
 };
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await tokenMatches(req.headers.get("x-v4-auto-rate-token"),Deno.env.get("V4_AUTO_RATE_TOKEN")))return reply(403,{success:false});
  authenticated=true;
  if((await req.text())!=="{}")return reply(400,{success:false});
  if(Deno.env.get("V4_OFFCHAIN_RATE_CACHE_ENABLED")!=="true")return fail(503,"cache_disabled");
  stage="control";
  if(!await v4ControlAllows("rate"))return fail(503,"rate_control_denied");
  stage="cache_read";
  const db=rateDb(),{data:prior,error}=await db.from("v4_spot_rate_cache").select("rate_micros,observed_at_epoch").eq("id",1).maybeSingle();
  if(error)return fail(503,"cache_read_failed");
  stage="source";
  const [okx,gate]=await Promise.all([spot("okx","https://www.okx.com/api/v5/market/ticker?instId=GRAM-USDT"),spot("gate","https://api.gateio.ws/api/v4/spot/order_book?currency_pair=GRAM_USDT&limit=1")]);
  stage="policy";
  const quote=deriveV4AutoRate(okx,gate,Date.now(),prior?BigInt(prior.rate_micros):0n,prior?Number(prior.observed_at_epoch):0);
  stage="cache_write";
  const {data:stored,error:storeError}=await db.rpc("v4_store_spot_rate",{p_rate:quote.micros.toString(),p_observed:quote.observedAt});
  if(storeError||stored!==true)return fail(409,storeError?"cache_write_failed":"cache_observation_rejected");
  console.info(JSON.stringify({event:"v4_rate_refresh_cached",sources:["okx","gate"],market:"GRAM/USDT",observedAt:quote.observedAt,rateMicros:quote.micros.toString()}));
  return reply(200,{success:true,state:"cached",observedAt:quote.observedAt});
 }catch(e){
  if(!authenticated)return reply(403,{success:false});
  if(e instanceof SourceError)return fail(503,"source_"+e.reason,{source:e.source,...(e.status===undefined?{}:{sourceStatus:e.status})});
  const reason=stage==="policy"&&e instanceof Error&&Object.hasOwn(policyReasons,e.message)?policyReasons[e.message]:stage+"_failed";
  return fail(503,reason);
 }
});
