import {observeDelivery,noticeText} from "./delivery.ts";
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
