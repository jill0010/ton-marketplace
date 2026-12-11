import test from "node:test";
import assert from "node:assert/strict";
import {createAccountReader} from "./nft-auction-deployment.mjs";
const address="0:"+"a".repeat(64);
const success=()=>new Response(JSON.stringify({ok:true,result:{state:"uninitialized",balance:"0",last_transaction_id:{lt:"0"},code:"",data:""}}));
test("read-only 429 retry respects provider delay and spaces account requests",async()=>{
 const delays=[],requests=[];let count=0;
 const read=createAccountReader({apiKey:"",pause:async ms=>delays.push(ms),fetcher:async (url,opts)=>{
  requests.push([url.href,opts.redirect]);return ++count===1?new Response(null,{status:429,headers:{"Retry-After":"5"}}):success();
 }});
 const x=await read(address);await read(address);
 assert.deepEqual(delays,[5000,2500]);assert.equal(requests.length,3);
 assert.ok(requests.every(([url,redirect])=>url.startsWith("https://testnet.toncenter.com/")&&redirect==="error"));
 assert.deepEqual(x,{state:"uninitialized",balanceNano:"0",lastTransactionLt:"0",codeEmpty:true,dataEmpty:true});
});
test("bounded retries, long cooldown and other HTTP errors fail closed",async()=>{
 let n=0;const delays=[];
 const reader=createAccountReader({pause:async ms=>delays.push(ms),fetcher:async()=>{n++;return new Response(null,{status:429})}});
 await assert.rejects(reader(address),/HTTP 429/);assert.equal(n,5);assert.deepEqual(delays,[3000,6000,12000,24000]);
 for(const status of [429,500]){
  let calls=0;
  const r=createAccountReader({pause:async()=>{throw Error("unexpected retry")},fetcher:async()=>{calls++;return new Response(null,{status,headers:{"Retry-After":"120"}})}});
  await assert.rejects(r(address),/cooldown|HTTP 500/);assert.equal(calls,1);
 }
});
