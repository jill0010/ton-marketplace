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
 const run=(type:string,bot:string,owner:string,username="alpha")=>checkChannel("alpha",11,22,async(method,args)=>method==="getChat"?{id:-100123,type,username,title:"Alpha"}:{user:{id:args.user_id},status:args.user_id===22?bot:owner});
 equal((await run("channel","administrator","creator")).status,"verified");
 equal((await run("channel","administrator","administrator")).status,"not_owner");
 equal((await run("channel","member","creator")).status,"bot_required");
 equal((await run("supergroup","administrator","creator")).status,"unavailable");
 equal((await run("channel","administrator","creator","renamed")).status,"unavailable");
 equal((await checkChannel("alpha",11,22,async()=>null)).status,"unavailable");
});

Deno.test("group verification is opt-in and uses authoritative numeric owner",async()=>{
 const read=async(method:string,args:Record<string,unknown>)=>method==="getChat"?{id:-100123,type:"supergroup",username:"alpha",title:"Forum",is_forum:true}:{user:{id:args.user_id},status:args.user_id===22?"administrator":"creator"};
 equal((await checkChannel("alpha",11,22,read)).status,"unavailable");equal((await checkChannel("alpha",11,22,read,true)).chat_type,"supergroup");
 equal((await checkChannel("alpha",11,22,async(m,b)=>m==="getChat"?await read(m,b):{user:{id:999},status:"creator"},true)).status,"unavailable");
});
