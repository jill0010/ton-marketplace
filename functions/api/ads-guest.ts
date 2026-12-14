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
 if(secret.length<48||!api||!ip)return reject("guest_proxy_unavailable",503);
 try{
  const publicHeaders=publicCatalogHeaders(api);
  const raw=await request.text();if(raw.length>2048)return reject("guest_request_too_large",413);
  const b=JSON.parse(raw);
  if(!b||!["guest-session","guest-view-start","guest-view-visible","guest-click"].includes(b.action))return reject("guest_action_rejected",400);
  const body=JSON.stringify(b.action==="guest-session"?{action:b.action}:b.action==="guest-view-start"?{action:b.action,id:b.id,language:b.language,placement:b.placement}:{action:b.action,receipt:b.receipt});
  const timeMs=now(),network=await guestNetwork(secret,ip);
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
  const r=await fetcher(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),headers,body});
  const data=await r.json();
  // Do not store a newly issued cookie until the downstream signature handshake succeeds.
  return json(data,r.status,r.ok&&data?.success===true?newCookie:undefined);
 }catch{return reject("guest_proxy_unavailable",503)}
}
export async function onRequest({request,env}:{request:Request;env:Env}){
 return handleGuestRequest(request,env);
}
