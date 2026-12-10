import {checkChannel,parseChannels,safeTelegramId} from "./offchain-channel.ts";
function equal(actual:unknown,expected:unknown){if(JSON.stringify(actual)!==JSON.stringify(expected))throw Error("Unexpected result: "+JSON.stringify(actual))}
Deno.test("batch normalization and rejection",()=>{
 equal(parseChannels("@Alpha\nhttps://t.me/Beta @alpha"),["alpha","beta"]);
 equal(parseChannels("https://example.com/foo"),null);
 equal(parseChannels(""),null);
 equal(parseChannels(Array.from({length:11},(_,i)=>"@a"+i).join(" ")),null);
 equal(safeTelegramId("9007199254740993"),null);
});
Deno.test("verify only a public channel and actual creator with bot admin",async()=>{
 const run=(type:string,bot:string,owner:string,username="alpha")=>checkChannel("alpha",11,22,async(method,args)=>method==="getChat"?{id:-100123,type,username,title:"Alpha"}:{status:args.user_id===22?bot:owner});
 equal((await run("channel","administrator","creator")).status,"verified");
 equal((await run("channel","administrator","administrator")).status,"not_owner");
 equal((await run("channel","member","creator")).status,"bot_required");
 equal((await run("supergroup","administrator","creator")).status,"unavailable");
 equal((await run("channel","administrator","creator","renamed")).status,"unavailable");
 equal((await checkChannel("alpha",11,22,async()=>null)).status,"unavailable");
});
