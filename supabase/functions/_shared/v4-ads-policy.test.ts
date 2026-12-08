import {languages,safeTarget,amountNano,matchesLanguage} from "./v4-ads-policy.ts";
function assert(x:boolean){if(!x)throw Error("Assertion failed")}
function rejects(f:()=>unknown){let ok=false;try{f()}catch{ok=true}assert(ok)}
Deno.test("strict language targeting has no fallback",()=>{assert(matchesLanguage(languages(["zh","ru"]),"zh"));assert(!matchesLanguage(["zh"],"zh-TW"));rejects(()=>languages([]));rejects(()=>languages(["en","en"]));rejects(()=>languages(["all"]));});
Deno.test("only safe external HTTPS syntax or explicit official local routes",()=>{assert(safeTarget("https://t.me/example")==="https://t.me/example");assert(safeTarget("/ads",true)==="/ads");for(const u of ["javascript:alert(1)","http://example.com","https://a:b@example.com","//example.com","/ads","https://127.0.0.1","https://foo.local"])rejects(()=>safeTarget(u));});
Deno.test("credit amounts are exact integer nanoTON",()=>{assert(amountNano("1000000000")==="1000000000");for(const n of [1,"0","-1","1.1","1e9","1000000000000001"])rejects(()=>amountNano(n));});
