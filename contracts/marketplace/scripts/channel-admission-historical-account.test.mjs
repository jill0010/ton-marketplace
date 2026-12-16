import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,storeAccount} from "@ton/core";
import {matchHistoricalAccountPreimage,acquireHistoricalAdmissionAccounts} from "./channel-admission-historical-account.mjs";
import {reviewAndJournalAdmission} from "./channel-admission-chain-journal.mjs";
const account="0:"+"a".repeat(64),code=beginCell().endCell();
function cell(n){const a={addr:Address.parseRaw(account),storageStats:{used:{cells:0n,bits:0n},storageExtra:null,lastPaid:0,duePayment:null},storage:{lastTransLt:42n,balance:{coins:100n},state:{type:"active",state:{code,data:beginCell().storeUint(n,8).endCell()}}}};return beginCell().storeBit(true).store(storeAccount(a)).endCell()}
const old=cell(1),next=cell(2),root="A".repeat(64),file="B".repeat(64),anchor="(-1,8000000000000000,100):"+root+":"+file;
const block=seqno=>({workchain:-1,shard:"8000000000000000",seqno,root_hash:root,file_hash:file});
test("exact authenticated transaction preimages only",()=>{
 assert.deepEqual(matchHistoricalAccountPreimage(old.toBoc(),account,old.hash()),old.toBoc());
 assert.throws(()=>matchHistoricalAccountPreimage(old.toBoc(),account,next.hash()));
 assert.throws(()=>matchHistoricalAccountPreimage(old.toBoc(),"0:"+"b".repeat(64),old.hash()));
});
test("read-only historical acquisition skips nonmatching older account and rejects missing exact old state",async()=>{
 const calls=[];const fetcher=async(url,init)=>{assert.equal(init.method,"GET");assert.equal(init.redirect,"error");const decoded=decodeURIComponent(url);calls.push(decoded);const n=Number(/8000000000000000,(\d+),/.exec(decoded)[1]);return Response.json({id:block(n),state:(n===98?old:next).toBoc().toString("base64")})};
 const locatorReader={get:async(_,q)=>({ok:true,result:block(q.seqno)})};
 const args={account,anchor,transaction:{stateUpdate:{oldHash:old.hash(),newHash:next.hash()}},fetcher,locatorReader};
 const r=await acquireHistoricalAdmissionAccounts(args);assert.deepEqual(r.old,old.toBoc());assert.equal(r.mayMarkPaid,false);assert.equal(calls.length,3);
 await assert.rejects(acquireHistoricalAdmissionAccounts({...args,transaction:{stateUpdate:{oldHash:cell(3).hash(),newHash:next.hash()}}}),/pre-state unavailable/);
});
test("sticky quarantine never runs verifier; uncertain journal read never grants payment",async()=>{
 let calls=0;const r=await reviewAndJournalAdmission({attemptId:"12345678-1234-1234-1234-123456789abc",rpc:async()=>{calls++;return {data:{eventId:"1",status:"quarantined"},error:null}}});
 assert.equal(calls,1);assert.equal(r.classification,"quarantined");assert.equal(r.journalRecorded,true);assert.equal(r.mayMarkPaid,false);
 const denied=await reviewAndJournalAdmission({attemptId:"12345678-1234-1234-1234-123456789abc",rpc:async()=>{throw Error("unavailable")}});
 assert.equal(denied.journalRecorded,false);assert.equal(denied.mayBroadcast,false);
});
