import {checkAi,checkUrl} from "./v4-ads-external-policy.ts";
function eq(a:unknown,b:unknown){if(a!==b)throw Error(String(a)+" != "+String(b))}
Deno.test("AI valid result and failure",async()=>{
 const mock=(value:unknown,status=200)=>((_input:RequestInfo|URL,_init?:RequestInit)=>Promise.resolve(Response.json(value,{status}))) as typeof fetch;
 eq(await checkAi("a","b","key",mock({results:[{flagged:true}]})),"flagged");
 eq(await checkAi("a","b","key",mock({results:[{flagged:false}]})),"clear");
 eq(await checkAi("a","b","key",mock({results:[]})),"unavailable");
 eq(await checkAi("a","b","key",mock({},429)),"unavailable");
});
Deno.test("URL is data, not a fetch target; malformed results fail closed",async()=>{
 const target="https://example.com/path";
 const mock=(value:unknown)=>((input:RequestInfo|URL,init?:RequestInit)=>{const u=new URL(String(input));eq(u.hostname,"webrisk.googleapis.com");eq(u.searchParams.get("uri"),target);eq(init?.redirect,"error");return Promise.resolve(Response.json(value))}) as typeof fetch;
 eq(await checkUrl(target,"key",mock({})),"clear");
 eq(await checkUrl(target,"key",mock({threat:{threatTypes:["MALWARE"],expireTime:new Date(Date.now()+60000).toISOString()}})),"unsafe");
 eq(await checkUrl(target,"key",mock({threat:{threatTypes:["UNKNOWN"]}})),"unavailable");
 eq(await checkUrl(target,"",mock({})),"unavailable");
});
