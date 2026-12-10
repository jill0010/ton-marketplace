import {observeDelivery,noticeText,authorizeDeliveryPilot} from "./delivery.ts";
function eq(a:unknown,b:unknown){if(a!==b)throw Error(String(a)+" != "+String(b))}
const member=(id:number,status:string)=>({user:{id},status});
Deno.test("delivery is bound to numeric recipient and bot admin; failures never imply refund",async()=>{
 const run=async(s:string,r:string,bot="administrator",wrong=false)=>observeDelivery(-100123,"channel",11,22,33,async(m,b)=>m==="getChat"?{id:-100123,type:"channel",username:"channel"}:b.user_id===33?member(33,bot):b.user_id===11?member(11,s):member(wrong?99:22,r));
 eq(await run("member","creator"),"recipient_owner");
 eq(await run("creator","member"),"seller_owner");
 eq(await run("member","member"),"other_owner");
 eq(await run("creator","creator"),"unknown");
 eq(await run("creator","member","member"),"unknown");
 eq(await run("member","creator","administrator",true),"unknown");
});
Deno.test("testnet messages never request real asset transfer",()=>{
 const id="12345678-1234-1234-1234-123456789abc";
 eq(noticeText("delivery","channel","recipient",id).includes("do not transfer a real asset"),true);
 eq(noticeText("cancel","channel","recipient",id).includes("Stop transferring"),true);
});

Deno.test("pilot verifier reuses existing flag, fails closed and authenticates only exact token",async()=>{
 const token="a".repeat(64);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,"0")).join("");
 const config="pilot-v1:"+digest;
 eq(await authorizeDeliveryPilot(config,token),true);
 for(const bad of ["","false","true","pilot-v1:"+token,config+"x"])eq(await authorizeDeliveryPilot(bad,token),false);
 for(const bad of ["","b".repeat(64),token+"a",token.toUpperCase()])eq(await authorizeDeliveryPilot(config,bad),false);
});
