import test from "node:test";
import assert from "node:assert/strict";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
test("429 Retry-After, successful retry and duplicate lookup memoization",async()=>{
 let time=0,calls=0;const delays=[];
 const reader=createFixtureLocatorReader({clock:()=>time,wait:async ms=>{delays.push(ms);time+=ms},apiKey:"",
 fetcher:async()=>{calls++;return calls===1?new Response("",{status:429,headers:{"retry-after":"7"}}):Response.json({ok:true,result:{seqno:1}})}});
 const params={workchain:-1,shard:"-9223372036854775808",seqno:1};
 assert.equal((await reader.get("/api/v2/lookupBlock",params)).ok,true);
 await reader.get("/api/v2/lookupBlock",params);
 assert.equal(calls,2);assert.ok(delays.includes(7000));
 const cached=createFixtureLocatorReader({snapshot:reader.exportSnapshot(),fetcher:async()=>{throw Error("network not allowed")}});
 assert.equal((await cached.get("/api/v2/lookupBlock",params)).result.seqno,1);
 await assert.rejects(cached.get("/api/v2/lookupBlock",{...params,seqno:2}),/absent/);
});
test("nontransient errors fail without retry; excessive retry window fails closed",async()=>{
 for(const status of [403,429]){
  let count=0;const r=createFixtureLocatorReader({wait:async()=>{},clock:()=>0,fetcher:async()=>{count++;return new Response("",{status,headers:{"retry-after":"999"}})}});
  await assert.rejects(r.get("/api/v3/transactions",{}),status===403?/403/:/too long/);
  assert.equal(count,1);
 }
});
