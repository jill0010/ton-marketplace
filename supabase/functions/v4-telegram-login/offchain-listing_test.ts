import {priceToNano,observeChannel} from "./offchain-channel.ts";
function equal(a:unknown,b:unknown){if(a!==b)throw Error("Unexpected: "+String(a)+" expected "+String(b))}
Deno.test("exact TON decimal prices",()=>{
 equal(priceToNano("0.000000001"),"1");equal(priceToNano("1.25"),"1250000000");
 for(const v of ["0","-1","1e3","1.0000000001","1000000000",1,null])equal(priceToNano(v),null);
});
Deno.test("observer uses stable chat ID and detects changed username, owner and bot",async()=>{
 const run=(name:unknown,bot:string,seller:string)=>observeChannel(-100123,"alpha",11,22,async(method,args)=>{if(args.chat_id!==-100123)throw Error("Not stable ID");return method==="getChat"?{id:-100123,type:"channel",username:name}:{status:args.user_id===22?bot:seller}});
 equal(await run("alpha","administrator","creator"),"verified");
 equal(await run("beta","administrator","creator"),"username_changed");
 equal(await run("alpha","member","creator"),"bot_required");
 equal(await run("alpha","administrator","member"),"not_owner");
 equal(await observeChannel(-100123,"alpha",11,22,async()=>null),"unavailable");
});
