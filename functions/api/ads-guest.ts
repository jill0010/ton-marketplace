import {guestNetwork,signGuest,guestActorProof,makeGuestSession,readGuestSession,GUEST_COOKIE,GUEST_SESSION_TTL} from "../../supabase/functions/_shared/v4-ads-guest.ts";
import {publicCatalogHeaders} from "../../src/lib/public-catalog-transport.ts";
type Env={ADS_GUEST_EDGE_SECRET?:string;VITE_SUPABASE_PUBLISHABLE_KEY?:string};
const origin="https://freegment.com";
const endpoint="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-ads";
const json=(value:unknown,status=200,cookie?:string)=>Response.json(value,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...(cookie?{"Set-Cookie":cookie}:{})}});
const reject=(error:string,status:number)=>json({success:false,error},status);
export async function handleGuestRequest(request:Request,env:Env,fetcher:typeof fetch=fetch,now=Date.now){
 if(request.method!=="POST"||new URL(request.url).origin!==origin||request.headers.get("origin")!==origin)return reject("guest_origin_rejected",403);
 const secret=env.ADS_GUEST_EDGE_SECRET??"",api=env.VITE_SUPABASE_PUBLISHABLE_KEY??"";
 // Only the Cloudflare Pages request's provider-supplied network address is used.
 const ip=request.headers.get("CF-Connecting-IP")??"";
 if(typeof secret!=="string"||secret.length<48)return reject("guest_proxy_secret_unavailable",503);
 if(typeof api!=="string"||!api)return reject("guest_proxy_key_missing",503);
 if(!ip)return reject("guest_proxy_network_missing",503);
 let publicHeaders:Record<string,string>;
 try{publicHeaders=publicCatalogHeaders(api)}catch{return reject("guest_proxy_key_invalid",503)}
 let stage="guest_proxy_request_invalid";
 try{
  const raw=await request.text();if(raw.length>2048)return reject("guest_request_too_large",413);
  const b=JSON.parse(raw);
  if(!b||!["guest-session","guest-view-start","guest-view-visible","guest-click"].includes(b.action))return reject("guest_action_rejected",400);
  const body=JSON.stringify(b.action==="guest-session"?{action:b.action}:b.action==="guest-view-start"?{action:b.action,id:b.id,language:b.language,placement:b.placement}:{action:b.action,receipt:b.receipt});
  stage="guest_proxy_network_invalid";
  const timeMs=now(),network=await guestNetwork(secret,ip);
  stage="guest_proxy_signing_failed";
  let actor=await readGuestSession(secret,request.headers.get("Cookie")??"",timeMs);
  // Cached pre-upgrade clients may still use the previous verified anonymous JWT path.
  const legacyToken=(request.headers.get("authorization")??"").match(/^Bearer ([A-Za-z0-9._-]{20,8192})$/)?.[1];
  let newCookie:string|undefined;
  if(b.action==="guest-session"&&!actor){
   actor=crypto.randomUUID();
   newCookie=GUEST_COOKIE+"="+await makeGuestSession(secret,actor,timeMs)+"; Path=/; Max-Age="+Math.floor(GUEST_SESSION_TTL/1000)+"; Secure; HttpOnly; SameSite=Strict";
  }
  const proof=actor?guestActorProof(actor):null;
  if(!proof&&!legacyToken)return reject("guest_session_required",401);
  const time=String(timeMs),signature=await signGuest(secret,network,time,proof??legacyToken!,body);
  const headers:Record<string,string>={...publicHeaders,"Content-Type":"application/json",Origin:origin,"X-Ads-Guest-Network":network,"X-Ads-Guest-Time":time,"X-Ads-Guest-Signature":signature};
  if(proof&&actor)headers["X-Ads-Guest-Actor"]=actor;
  else headers.Authorization="Bearer "+legacyToken;
  stage="guest_proxy_upstream_transport";
  // Pages compatibility dates may not support redirect:"error". Manual mode never forwards signed headers to a redirect destination.
  const r=await fetcher(endpoint,{method:"POST",redirect:"manual",signal:AbortSignal.timeout(8000),headers,body});
  if(r.redirected||r.type==="opaqueredirect"||(r.status>=300&&r.status<400))return reject("guest_proxy_upstream_redirect_rejected",503);
  stage="guest_proxy_upstream_response_invalid";
  const data=await r.json();
  if(!data||typeof data!=="object"||typeof data.success!=="boolean")return reject(r.status===401||r.status===403?"guest_proxy_upstream_auth_rejected":"guest_proxy_upstream_response_invalid",503);
  // Do not store a newly issued cookie until the downstream signature handshake succeeds.
  return json(data,r.status,r.ok&&data?.success===true?newCookie:undefined);
 }catch(error){
  if(stage==="guest_proxy_request_invalid")return reject(stage,400);
  if(stage==="guest_proxy_upstream_transport"&&error instanceof Error&&(error.name==="TimeoutError"||error.name==="AbortError"))return reject("guest_proxy_upstream_timeout",503);
  return reject(stage,503);
 }
}
export async function onRequest({request,env}:{request:Request;env:Env}){
 return handleGuestRequest(request,env);
}
