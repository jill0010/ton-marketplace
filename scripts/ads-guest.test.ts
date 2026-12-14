import {guestNetwork,signGuest,verifyGuest} from "../supabase/functions/_shared/v4-ads-guest.ts";
Deno.test("guest signature binds request, network, token and time",async()=>{
 const secret="x".repeat(64),now=Date.now(),time=String(now),network=await guestNetwork(secret,"192.0.2.1"),token="fixture-token",body='{"action":"guest-click"}';
 const sig=await signGuest(secret,network,time,token,body);
 if(!await verifyGuest(secret,network,time,sig,token,body,now))throw Error("valid proof rejected");
 for(const [n,t,b,clock] of [[network,"other",body,now],[network,token,body+" ",now],[await guestNetwork(secret,"192.0.2.2"),token,body,now],[network,token,body,now+31000]] as const){
  if(await verifyGuest(secret,n,time,sig,t,b,clock))throw Error("tampered proof accepted");
 }
});
