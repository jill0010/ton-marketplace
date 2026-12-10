import test from "node:test";
import assert from "node:assert/strict";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
const head="https://testnet.tonapi.io/v2/liteserver/get_masterchain_info_ext?mode=0";
const block="https://testnet.tonapi.io/v2/liteserver/get_block/example";
test("raw proof transport serializes requests, handles 429, and reuses exact response",async()=>{
 let time=0,calls=0;const delays=[];
 const reader=createFixtureRawReader({clock:()=>time,wait:async ms=>{delays.push(ms);time+=ms},fetcher:async()=>{calls++;return calls===1?new Response("",{status:429,headers:{"retry-after":"8"}}):Response.json({block:calls})}});
 const [a,b,c]=await Promise.all([reader.fetcher(head),reader.fetcher(block),reader.fetcher(block)]);
 assert.equal(calls,3);assert.ok(delays.includes(8000));
 assert.deepEqual(await a.json(),{block:2});assert.deepEqual(await b.json(),await c.json());
 const offline=createFixtureRawReader({snapshot:reader.exportSnapshot(),fetcher:()=>{throw Error("unexpected network")}});
 assert.deepEqual(await (await offline.fetcher(block)).json(),{block:3});
 await assert.rejects(offline.fetcher(block+"2"),/missing from snapshot/);
 assert.throws(()=>offline.fetcher("https://tonapi.io/v2/liteserver/get_block/example"),/Unapproved/);
 assert.throws(()=>offline.fetcher(block,{method:"POST"}),/Read-only/);
});
