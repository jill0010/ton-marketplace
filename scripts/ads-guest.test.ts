import routes from "../public/_routes.json" with {type:"json"};
import {onRequest,handleGuestRequest} from "../functions/api/ads-guest.ts";
import {guestNetwork,signGuest,verifyGuest,guestActorProof,makeGuestSession,readGuestSession,GUEST_COOKIE,GUEST_SESSION_TTL} from "../supabase/functions/_shared/v4-ads-guest.ts";
Deno.test("guest signature binds request, network, token and time",async()=>{
 const secret="x".repeat(64),now=Date.now(),time=String(now),network=await guestNetwork(secret,"192.0.2.1"),token="fixture-token",body='{"action":"guest-click"}';
 const sig=await signGuest(secret,network,time,token,body);
 if(!await verifyGuest(secret,network,time,sig,token,body,now))throw Error("valid proof rejected");
 for(const [n,t,b,clock] of [[network,"other",body,now],[network,token,body+" ",now],[await guestNetwork(secret,"192.0.2.2"),token,body,now],[network,token,body,now+31000]] as const){
  if(await verifyGuest(secret,n,time,sig,t,b,clock))throw Error("tampered proof accepted");
 }
});

Deno.test("Pages route manifest explicitly includes both catalog and signed guest proxy",()=>{
 if(!routes.include.includes("/api/catalog")||!routes.include.includes("/api/ads-guest")||routes.exclude.length!==0||routes.include.some(x=>x.includes("*")))throw Error("Pages route registration mismatch");
});
Deno.test("guest route cannot accept direct GET, foreign origin or unconfigured signing",async()=>{
 const url="https://freegment.com/api/ads-guest";
 for(const [method,origin,expected] of [["GET","https://freegment.com",403],["POST","https://example.com",403],["POST","https://freegment.com",503]] as const){
  const res=await onRequest({request:new Request(url,{method,headers:{Origin:origin}}),env:{}});
  if(res.status!==expected||res.headers.get("Cache-Control")!=="no-store"|| (await res.json()).success!==false)throw Error("proxy fails closed");
 }
});

Deno.test("guest cookie is signed, expires, and cannot be substituted",async()=>{
 const secret="x".repeat(64),actor=crypto.randomUUID(),now=Date.now(),value=await makeGuestSession(secret,actor,now),cookie=GUEST_COOKIE+"="+value;
 if(await readGuestSession(secret,cookie,now)!==actor)throw Error("signed cookie rejected");
 for(const [s,c,t] of [[secret,cookie.replace(actor,crypto.randomUUID()),now],["y".repeat(64),cookie,now],[secret,cookie,now+GUEST_SESSION_TTL],[secret,cookie+"; "+cookie,now]] as const)if(await readGuestSession(s,c,t)!==null)throw Error("invalid cookie accepted");
});
Deno.test("Pages guest handshake signs only server-issued actor; no Supabase Auth required",async()=>{
 const secret="x".repeat(64),env={ADS_GUEST_EDGE_SECRET:secret,VITE_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"},now=Date.now(),url="https://freegment.com/api/ads-guest";
 const fake=crypto.randomUUID();let actor="",calls=0,lastBody="";
 const fetcher:typeof fetch=async (input,init)=>{
  calls++;const h=new Headers(init&&"headers" in init?init.headers as HeadersInit:undefined);const received=h.get("X-Ads-Guest-Actor")??"";
  if(!received||received===fake||h.get("Authorization")||h.get("Cookie")||h.has("CF-Connecting-IP")||String(input)!=="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-ads")throw Error("untrusted actor or credential");
  const proof=guestActorProof(received);lastBody=String(init&&"body" in init?init.body:undefined);
  if(!proof||!await verifyGuest(secret,h.get("X-Ads-Guest-Network")??"",h.get("X-Ads-Guest-Time")??"",h.get("X-Ads-Guest-Signature")??"",proof,lastBody,now))throw Error("upstream signature");
  if(actor&&actor!==received)throw Error("actor changed");
  actor=received;return Response.json({success:true,receipt:"fixture"});
 };
 const request=(body:unknown,cookie="")=>new Request(url,{method:"POST",headers:{Origin:"https://freegment.com","CF-Connecting-IP":"192.0.2.1",Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const requestCount=()=>calls, capturedBody=()=>lastBody;
 const denied=await handleGuestRequest(request({action:"guest-click",receipt:fake}),env,fetcher,()=>now);
 if(denied.status!==401||requestCount()!==0)throw Error("click without guest session");
 const ready=await handleGuestRequest(request({action:"guest-session",actor:fake}),env,fetcher,()=>now),cookie=ready.headers.get("Set-Cookie")??"";
 if(ready.status!==200||!cookie.includes("HttpOnly")||!cookie.includes("SameSite=Strict")||requestCount()!==1||capturedBody()!=='{"action":"guest-session"}')throw Error("session handshake");
 const view=await handleGuestRequest(request({action:"guest-view-start",id:fake,language:"zh",placement:"L1",actor:fake,network:"forged"},cookie.split(";")[0]),env,fetcher,()=>now);
 if(view.status!==200||requestCount()!==2||capturedBody()!==JSON.stringify({action:"guest-view-start",id:fake,language:"zh",placement:"L1"}))throw Error("guest receipt request");
 const failed=await handleGuestRequest(request({action:"guest-session"}),env,async()=>Response.json({success:false,error:"guest_signature_rejected"},{status:403}),()=>now);
 if(failed.status!==403||failed.headers.has("Set-Cookie"))throw Error("failed handshake retained session");
});

Deno.test("guest proxy diagnoses missing bindings without echoing credentials",async()=>{
 const secret="x".repeat(64),api="sb_publishable_fixture",url="https://freegment.com/api/ads-guest";
 const request=(ip:string)=>new Request(url,{method:"POST",headers:{Origin:"https://freegment.com","CF-Connecting-IP":ip,"Content-Type":"application/json"},body:'{"action":"guest-session"}'});
 const cases=[
  [{VITE_SUPABASE_PUBLISHABLE_KEY:api},"192.0.2.1","guest_proxy_secret_unavailable"],
  [{ADS_GUEST_EDGE_SECRET:secret},"192.0.2.1","guest_proxy_key_missing"],
  [{ADS_GUEST_EDGE_SECRET:secret,VITE_SUPABASE_PUBLISHABLE_KEY:api},"","guest_proxy_network_missing"],
  [{ADS_GUEST_EDGE_SECRET:secret,VITE_SUPABASE_PUBLISHABLE_KEY:"sb_secret_fixture"},"192.0.2.1","guest_proxy_key_invalid"]
 ] as const;
 for(const [env,ip,code] of cases){
  let called=false;
  const r=await handleGuestRequest(request(ip),env,async()=>{called=true;return Response.json({success:true})});
  const data=await r.json();
  if(called||r.status!==503||data.error!==code||r.headers.has("Set-Cookie"))throw Error("configuration diagnosis");
 }
 const env={ADS_GUEST_EDGE_SECRET:secret,VITE_SUPABASE_PUBLISHABLE_KEY:api};
 const r=await handleGuestRequest(request("192.0.2.1"),env,async()=>{throw new Error("private diagnostic detail")});
 if((await r.json()).error!=="guest_proxy_upstream_transport")throw Error("transport diagnosis");
 const invalid=await handleGuestRequest(request("192.0.2.1"),env,async()=>Response.json({message:"private diagnostic detail"},{status:401}));
 if((await invalid.json()).error!=="guest_proxy_upstream_auth_rejected"||invalid.headers.has("Set-Cookie"))throw Error("upstream diagnosis");
});

Deno.test("Pages legacy redirect mode sends exactly one signed request and rejects redirects",async()=>{
 const env={ADS_GUEST_EDGE_SECRET:"x".repeat(64),VITE_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fixture"};
 const request=()=>new Request("https://freegment.com/api/ads-guest",{method:"POST",headers:{Origin:"https://freegment.com","CF-Connecting-IP":"192.0.2.1","Content-Type":"application/json"},body:'{"action":"guest-session"}'});
 const calls:string[]=[];
 const response=await handleGuestRequest(request(),env,async(input,init)=>{
  calls.push(String(input));
  if(!init||!("redirect" in init)||init.redirect!=="manual")throw Error("unsupported Pages redirect option");
  return Response.json({success:true});
 });
 if(response.status!==200||!response.headers.has("Set-Cookie")||calls.length!==1)throw Error("legacy Pages handshake");
 const redirectCalls:string[]=[];
 const denied=await handleGuestRequest(request(),env,async(input,init)=>{
  redirectCalls.push(String(input));
  if(!init||!("redirect" in init)||init.redirect!=="manual")throw Error("redirect mode");
  return new Response(null,{status:307,headers:{Location:"https://example.com/forbidden"}});
 });
 if(denied.status!==503||(await denied.json()).error!=="guest_proxy_upstream_redirect_rejected"||denied.headers.has("Set-Cookie")||redirectCalls.length!==1)throw Error("redirect was not blocked");
});
