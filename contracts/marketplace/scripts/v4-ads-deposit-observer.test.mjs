import {test} from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {locateAdsDeposit,runAdsDepositObserverOnce,verifyAdsDeposit} from "./v4-ads-deposit-observer.mjs";
const order={id:"00000000-0000-4000-8000-000000000001",wallet_raw:"0:"+"1".repeat(64),treasury_raw:"0:"+"2".repeat(64),amount_nano:"100000001",created_at:"2026-12-08T00:00:00Z",expires_at:"2026-12-08T00:10:00Z"};
const hash="a".repeat(64),body=beginCell().storeUint(0,32).storeStringTail("v4-ads-deposit:"+order.id).endCell().toBoc().toString("base64");
const tx={hash,account:order.treasury_raw,in_msg:{source:order.wallet_raw,destination:order.treasury_raw,value:order.amount_nano,bounced:false,message_content:{body}}};
test("deposit locator matches exact payer, treasury, memo and variable amount",async()=>{
 const f=rows=>async()=>({ok:true,json:async()=>({transactions:rows})});
 assert.equal(await locateAdsDeposit(order,{fetcher:f([tx])}),hash);
 assert.equal(await locateAdsDeposit(order,{fetcher:f([{...tx,in_msg:{...tx.in_msg,value:"100000000"}}])}),null);
 assert.equal(await locateAdsDeposit(order,{fetcher:f([{...tx,in_msg:{...tx.in_msg,source:order.treasury_raw}}])}),null);
 await assert.rejects(locateAdsDeposit(order,{fetcher:f([tx,{...tx,hash:"b".repeat(64)}])}),/Ambiguous/);
});
test("unverified locator cannot credit a balance or renew readiness",async()=>{
 const requests=[];const fetcher=async(_url,opts)=>{requests.push(JSON.parse(opts.body).action);return {ok:true,json:async()=>({success:true,orders:[order],mayBroadcast:false})}};
 const result=await runAdsDepositObserverOnce({token:"x".repeat(48),anonKey:"y".repeat(20),binary:"/lite-client",config:"/mainnet.json",fetcher,locate:async()=>hash,verify:async()=>{throw Error("invalid proof")}});
 assert.deepEqual(requests,["pending"]);assert.equal(result.finalized,0);assert.equal(result.errors,1);
});
test("no match does not count as a payment",async()=>{
 const requests=[];const fetcher=async(_url,opts)=>{requests.push(JSON.parse(opts.body).action);return {ok:true,json:async()=>({success:true,orders:[order],mayBroadcast:false})}};
 const result=await runAdsDepositObserverOnce({token:"x".repeat(48),anonKey:"y".repeat(20),binary:"/lite-client",config:"/mainnet.json",fetcher,locate:async()=>null});
 assert.deepEqual(requests,["pending","heartbeat"]);assert.equal(result.finalized,0);
});

import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {depositCycle} from "./v4-ads-deposit-observer-trigger.mjs";
test("dedicated observer persists cursor and wraps without signing",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"ads-cycle-"));const cursorFile=join(dir,"cursor.json");
 try{
  const seen=[];const observe=async({after})=>{seen.push(after);return {errors:0,nextAfter:after===null?order.id:null,maySign:false,mayBroadcast:false}};
  await depositCycle({cursorFile,options:{},observe});
  assert.equal(JSON.parse(readFileSync(cursorFile,"utf8")).after,order.id);
  await depositCycle({cursorFile,options:{},observe});
  assert.deepEqual(seen,[null,order.id]);
  assert.equal(JSON.parse(readFileSync(cursorFile,"utf8")).after,null);
  await assert.rejects(depositCycle({cursorFile,options:{},observe:async()=>({errors:0,nextAfter:null,maySign:false,mayBroadcast:true})}),/Invalid observer result/);
  writeFileSync(cursorFile,"bad");
  await assert.rejects(depositCycle({cursorFile,options:{},observe}),SyntaxError);
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test("locator retries transient rate limits without treating them as no payment",async()=>{
 let attempts=0;const delays=[];
 const fetcher=async()=>++attempts===1?{ok:false,status:429}:{ok:true,json:async()=>({transactions:[tx]})};
 assert.equal(await locateAdsDeposit(order,{fetcher,wait:async ms=>delays.push(ms)}),hash);
 assert.equal(attempts,2);assert.deepEqual(delays,[2000]);
 await assert.rejects(locateAdsDeposit(order,{fetcher:async()=>({ok:false,status:429}),wait:async()=>{}}),/Ads locator HTTP 429/);
});
test("verified claim is finalized and heartbeat renewed",async()=>{
 const requests=[];
 const claim={action:"finalize",id:order.id,wallet_raw:order.wallet_raw,treasury_raw:order.treasury_raw,amount_nano:order.amount_nano,tx_hash:hash,message_hash:"b".repeat(64),buyer_tx_hash:"c".repeat(64),masterchain_seqno:1,paid_at:1796688001};
 const fetcher=async(_url,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>({success:true,orders:[order],mayBroadcast:false})}};
 const result=await runAdsDepositObserverOnce({token:"x".repeat(48),anonKey:"y".repeat(20),binary:"/lite-client",config:"/mainnet.json",fetcher,locate:async()=>hash,verify:async()=>claim});
 assert.deepEqual(requests.map(x=>x.action),["pending","finalize","heartbeat"]);assert.deepEqual(requests[1],claim);assert.equal(result.finalized,1);assert.equal(result.errors,0);
});
test("finalization rejection is distinguished from proof failure without renewing heartbeat",async()=>{
 const requests=[],diagnostics=[];
 const fetcher=async(_url,opts)=>{const a=JSON.parse(opts.body).action;requests.push(a);return a==="finalize"?{ok:false,status:409}:{ok:true,json:async()=>({success:true,orders:[order],mayBroadcast:false})}};
 const result=await runAdsDepositObserverOnce({token:"x".repeat(48),anonKey:"y".repeat(20),binary:"/lite-client",config:"/mainnet.json",fetcher,locate:async()=>hash,verify:async()=>({action:"finalize",id:order.id,wallet_raw:order.wallet_raw,treasury_raw:order.treasury_raw,amount_nano:order.amount_nano,tx_hash:hash}),onError:e=>diagnostics.push(e)});
 assert.deepEqual(requests,["pending","finalize"]);assert.equal(result.finalized,0);assert.equal(result.errors,1);assert.deepEqual(diagnostics,[{orderId:order.id,phase:"finalize",reason:"Ads finality gateway HTTP 409"}]);
});

test("recipient anchor failures are classified without credit, heartbeat or sensitive error text",async()=>{
 const secret="UNSAFE_PRIVATE_SUBPROCESS_ARGUMENT";
 const failures=[
  [Error("Exact complete proof required"),"recipient anchor: Exact complete proof required"],
  [Object.assign(Error(secret),{status:1,cmd:secret,stderr:secret}),"recipient anchor: Native proof subprocess exit 1"],
  [Object.assign(Error(secret),{stack:"Error: "+secret+"\n at fn (/private/v3-mainnet-payment-proof-acquire.mjs:123:5)"}),"recipient anchor: Unclassified verification error at v3-mainnet-payment-proof-acquire.mjs:123"]
 ];
 for(const [failure,reason] of failures){
  const requests=[],diagnostics=[];
  const fetcher=async(_url,opts)=>{requests.push(JSON.parse(opts.body).action);return {ok:true,json:async()=>({success:true,orders:[order],mayBroadcast:false})}};
  const verify=opts=>verifyAdsDeposit({...opts,readerFactory:()=>({byHash:async()=>{throw failure}})});
  const result=await runAdsDepositObserverOnce({token:"x".repeat(48),anonKey:"y".repeat(20),binary:"/lite-client",config:"/mainnet.json",fetcher,locate:async()=>hash,verify,onError:e=>diagnostics.push(e)});
  assert.deepEqual(requests,["pending"]);assert.equal(result.finalized,0);assert.equal(result.errors,1);
  assert.deepEqual(diagnostics,[{orderId:order.id,phase:"verify",reason}]);
  assert.ok(!JSON.stringify(diagnostics).includes(secret));
 }
});

test("Ads requests isolated native execution and bounded fallback without weakening proof",async()=>{
 let observed;
 await assert.rejects(verifyAdsDeposit({order,transactionHash:hash,binary:"/lite",config:"/config",readerFactory:options=>{observed=options;return {byHash:async()=>{throw Error("unavailable")}}}}),/recipient anchor/);
 assert.equal(observed.privateExtraction,true);assert.equal(observed.maxServerAttempts,3);
});
