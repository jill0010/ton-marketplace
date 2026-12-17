// Review-only integration ports; no network listener or deployed entrypoint.
import type {AuthPorts} from "./auth.ts";
import {r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
import {routeCandidate,type RouterPorts} from "./router.ts";
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
export function liveIdentityLookup(rpc:Rpc):AuthPorts["lookupLiveIdentity"]{
 return async(actor,session)=>{
  try{
   const r=await rpc("r5_lookup_live_identity",{p_actor:actor,p_session:session});
   if(r.error||!Array.isArray(r.data)||r.data.length!==1)return null;
   const x=r.data[0];
   if(!x||x.actor!==actor||x.session_id!==session||typeof x.telegram_id!=="string"||typeof x.verified_at!=="string"||typeof x.expires_at!=="string"||x.live!==true)return null;
   return {actor,session_id:session,telegram_id:x.telegram_id,verified_at:x.verified_at,expires_at:x.expires_at,live:true};
  }catch{return null}
 };
}
const safe={payment_enabled:false,may_broadcast:false,ownership_transfer_enabled:false,fixture_only:true};
const allowedHeaders=new Set(["authorization","apikey","x-client-info","content-type"]);
function headers(origin?:string):Record<string,string>{
 return {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Vary":"Origin, Access-Control-Request-Method, Access-Control-Request-Headers",...(origin?{"Access-Control-Allow-Origin":origin}:{})};
}
function out(status:number,code:string,origin?:string){
 return Response.json({success:false,code,...safe},{status,headers:headers(origin)});
}
export async function handleCandidateRequest(req:Request,p:RouterPorts,bodyTimeoutMs=5000,dispatch=routeCandidate):Promise<Response>{
 const origin=req.headers.get("origin")??"";
 if(p.environment!=="staging")return out(503,"R5_NOT_RELEASED");
 if(origin!==p.approvedOrigin||origin!=="https://"+r5StagingProofDomain)return out(403,"R5_ORIGIN_DENIED");
 if(req.method==="OPTIONS"){
  const requested=req.headers.get("access-control-request-method");
  const names=(req.headers.get("access-control-request-headers")??"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(requested!=="POST"||names.some(x=>!allowedHeaders.has(x)))return out(403,"R5_PREFLIGHT_DENIED");
  return new Response(null,{status:204,headers:{...headers(origin),"Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":[...allowedHeaders].join(", "),"Access-Control-Max-Age":"0"}});
 }
 if(req.method!=="POST")return out(405,"R5_METHOD_DENIED",origin);
 if((req.headers.get("content-type")??"").split(";")[0].trim().toLowerCase()!=="application/json")return out(415,"R5_CONTENT_TYPE",origin);
 const length=req.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>16384))return out(413,"R5_BODY_LIMIT",origin);
 if(!Number.isSafeInteger(bodyTimeoutMs)||bodyTimeoutMs<1||bodyTimeoutMs>10000)return out(503,"R5_NOT_RELEASED",origin);
 const reader=req.body?.getReader();if(!reader)return out(400,"R5_INVALID_REQUEST",origin);
 let timer:ReturnType<typeof setTimeout>|undefined,timedOut=false;
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{timedOut=true;reject(Error("body timeout"))},bodyTimeoutMs)});
 try{
  let size=0;const parts:Uint8Array[]=[];
  for(;;){
   const x=await Promise.race([reader.read(),timeout]);
   if(x.done)break;
   size+=x.value.byteLength;
   if(size>16384){void reader.cancel().catch(()=>{});return out(413,"R5_BODY_LIMIT",origin)}
   parts.push(x.value);
  }
  clearTimeout(timer);
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}
  const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  const r=await dispatch(req.method,origin,req.headers.get("authorization"),body,p);
  return Response.json(r.body,{status:r.status,headers:headers(origin)});
 }catch{
  if(timedOut){void reader.cancel().catch(()=>{});return out(408,"R5_BODY_TIMEOUT",origin)}
  return out(400,"R5_INVALID_REQUEST",origin);
 }finally{clearTimeout(timer);reader.releaseLock()}
}
