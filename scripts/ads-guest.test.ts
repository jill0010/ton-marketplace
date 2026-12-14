import routes from "../public/_routes.json" with {type:"json"};
import {onRequest} from "../functions/api/ads-guest.ts";
import {guestNetwork,signGuest,verifyGuest} from "../supabase/functions/_shared/v4-ads-guest.ts";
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
