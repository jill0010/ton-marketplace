import test from "node:test";
import assert from "node:assert/strict";
import {recoverCandidateOnce,recordNoticeSimulationOnce} from "./channel-admission-candidate-recovery.mjs";
const a="12345678-1234-1234-1234-123456789abc",c="abcdefab-1234-1234-1234-123456789abc",n="abcdefab-1234-1234-1234-123456789def";
const flags={fixtureOnly:true,paymentConfirmed:false,realOrderCreated:false,mayNotifyDelivery:false,mayBroadcast:false,refundAuthorized:false,mayMarkPaid:false,networkGlobalId:-3};
test("lost response recovery does not recreate orders; missing archive reconciles to quarantine",async()=>{
 const calls=[],o={attemptId:a,candidateId:c,eventId:"1",chainEventId:"2",state:"cancel_review",...flags};
 const r=await recoverCandidateOnce({attemptId:a,archiveDirectory:"/missing-archive",prepareNotice:true,rpc:async(name,args)=>{
  calls.push([name,args]);return {data:calls.length===1?o:calls.length===2?{eventId:"2",status:"review_only",paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,evidence:{archiveHash:"a".repeat(64)}}:{...o,state:"quarantined",eventId:"3",chainEventId:"4"}};
 }});
 assert.equal(r.state,"quarantined");assert.equal(r.maySend,false);assert.equal(calls.length,3);assert.equal(calls[2][1].p_archive_failed,true);
 const absent=await recoverCandidateOnce({attemptId:a,rpc:async()=>({data:null})});assert.equal(absent.state,"not_found");
});
test("notice simulation rejects foreign identifiers, real sends and unknown RPC outcome without retry",async()=>{
 const row={noticeId:n,candidateId:c,eventId:"1",kind:"cancel_review",outcome:"pending_simulation",fixtureOnly:true,maySend:false,mayNotifyDelivery:false,realOrderCreated:false,paymentConfirmed:false};
 let calls=0;const rpc=async()=>{calls++;return {data:row}};
 assert.equal((await recordNoticeSimulationOnce({noticeId:n,candidateId:c,requestId:a,outcome:"sent",rpc})).state,"blocked");assert.equal(calls,0);
 const r=await recordNoticeSimulationOnce({noticeId:n,candidateId:c,requestId:a,outcome:"simulation_unknown",rpc:async()=>{calls++;if(calls===2)throw Error("commit unknown");return {data:row}}});
 assert.equal(r.state,"blocked");assert.equal(calls,2);assert.equal(r.maySend,false);
});
