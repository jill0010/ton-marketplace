import {test} from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {locateAdsDeposit,runAdsDepositObserverOnce} from "./v4-ads-deposit-observer.mjs";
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
