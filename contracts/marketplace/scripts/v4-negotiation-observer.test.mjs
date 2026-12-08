import {test} from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {locateNegotiationReceipt,runNegotiationObserverOnce} from "./v4-negotiation-observer.mjs";
const order={id:"00000000-0000-4000-8000-000000000001",payment_ref:"00000000-0000-4000-8000-000000000002",buyer_raw:"0:"+"1".repeat(64),treasury_raw:"0:"+"2".repeat(64),amount_nano:"1000000000",created_at:"2026-12-08T00:00:00Z",expires_at:"2026-12-08T00:05:00Z"};
const hash="a".repeat(64);
const body=beginCell().storeUint(0,32).storeStringTail("v4-negotiation:"+order.payment_ref).endCell().toBoc().toString("base64");
const tx={hash,account:order.treasury_raw,in_msg:{source:order.buyer_raw,destination:order.treasury_raw,value:"1000000000",bounced:false,message_content:{body}}};
test("locator is exact and rejects ambiguity",async()=>{
 const fetcher=rows=>async()=>({ok:true,json:async()=>({transactions:rows})});
 assert.equal(await locateNegotiationReceipt(order,{fetcher:fetcher([tx])}),hash);
 assert.equal(await locateNegotiationReceipt(order,{fetcher:fetcher([{...tx,in_msg:{...tx.in_msg,value:"999999999"}}])}),null);
 await assert.rejects(locateNegotiationReceipt(order,{fetcher:fetcher([tx,{...tx,hash:"b".repeat(64)}])}),/Ambiguous/);
});
test("a locator cannot finalize without the proof verifier",async()=>{
 const requests=[];const fetcher=async(_url,opts)=>{const b=JSON.parse(opts.body);requests.push(b.action);return {ok:true,json:async()=>({success:true,orders:[order],mayBroadcast:false})};};
 const result=await runNegotiationObserverOnce({token:"x".repeat(48),anonKey:"y".repeat(20),binary:"/lite-client",config:"/mainnet.json",fetcher,locate:async()=>hash,verify:async()=>{throw Error("invalid proof")}});
 assert.deepEqual(requests,["pending"]);assert.equal(result.finalized,0);assert.equal(result.deferred,1);
});
