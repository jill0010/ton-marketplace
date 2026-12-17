// Cross-module adapter integration, synthetic RPC responses, no live TON proof.
import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {archiveAdmissionEvidence,restoreAdmissionArchive,verifyAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
import {createIsolatedAdmissionOrder,reviewIsolatedAdmissionDelivery} from "./channel-admission-order-candidate.mjs";
import {collectDeliveryObservation,deliveryObservationBytes} from "./channel-admission-delivery-evidence.mjs";
import {recoverCandidateOnce,recordNoticeSimulationOnce} from "./channel-admission-candidate-recovery.mjs";
const uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const attemptId=uid(1),candidateId=uid(2),reviewId=uid(3),noticeId=uid(4);
const flags={fixtureOnly:true,networkGlobalId:-3,paymentConfirmed:false,realOrderCreated:false,mayMarkPaid:false,mayBroadcast:false,mayNotifyDelivery:false,refundAuthorized:false};
function assertNonpayable(r){for(const k of ["paymentConfirmed","realOrderCreated","mayBroadcast","mayNotifyDelivery","refundAuthorized"])assert.equal(r[k],false,k)}
test("archive -> order -> two signatures -> review -> notice -> quarantine",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"p37-security-e2e-")),backup=mkdtempSync(join(tmpdir(),"p37-final-backup-")),restored=mkdtempSync(join(tmpdir(),"p37-final-restore-"));
 try{
  const identity={networkGlobalId:-3,reviewId,historicalEvidenceHash:"a".repeat(64),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64)};
  const raw=Object.fromEntries(["buyer-shard","admission-shard","buyer-masterchain","admission-masterchain","old-account","new-account","current-masterchain","current-account-proof","current-account"].map((n,i)=>[n+".boc",Buffer.from([i+1])]));
  const archive=archiveAdmissionEvidence({directory:dir,identity,files:raw});
  const chain={eventId:"1",status:"review_only",paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,evidence:{...identity,archiveHash:archive.archiveHash,classification:"authenticated_historical_review_only",historicalPaymentAuthenticated:true,latestAdmissionStateVerified:true,reviewDepthSatisfied:true,independentLiveSignerEvidenceVerified:false}};
  const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")];
  const pin={attemptId,candidateId,reviewId,previousEventId:"2",chainEventId:"1",archiveHash:archive.archiveHash,chatId:"-100123",chatType:"channel",username:"fixture_chat",sellerId:"101",recipientId:"102"};
  const config={fixtureOnly:true,networkGlobalId:-3,allowedTestChats:[pin.chatId],observers:keys.map((k,i)=>({sourceId:"observer_"+i,botId:String(201+i),publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex")}))};
  const packets=await Promise.all(keys.map(async(k,i)=>{
   const bot=config.observers[i].botId;
   const read=async(method,args)=>{
    assert.ok(["getMe","getChat","getChatMember"].includes(method));
    return method==="getMe"?{id:Number(bot),is_bot:true}:method==="getChat"?{id:Number(pin.chatId),type:pin.chatType,username:pin.username}:{user:{id:Number(args.user_id)},status:args.user_id===bot?"administrator":args.user_id===pin.recipientId?"creator":"member"};
   };
   const p=await collectDeliveryObservation({config,pin,index:i,observationId:uid(10+i),read});
   return {...p,signature:sign(null,deliveryObservationBytes(p),k.privateKey).toString("hex")};
  }));
  let o=null,n=null;const calls=[];
  const rpc=async(name,args)=>{
   calls.push(name);let data;
   switch(name){
    case "v4_offchain_read_chain_review":assert.equal(args.p_attempt,attemptId);data=chain;break;
    case "v4_offchain_create_order_candidate":assert.deepEqual(args,{p_attempt:attemptId,p_chain_event:"1",p_archive:archive.archiveHash});o??={attemptId,candidateId,eventId:"2",chainEventId:"1",state:"awaiting_delivery_simulation",...flags};data=o;break;
    case "v4_offchain_read_order_candidate":assert.equal(args.p_candidate,candidateId);data=o;break;
    case "v4_offchain_review_candidate_delivery":assert.equal(args.p_previous,"2");assert.equal(args.p_evidence.observedOutcome,"recipient_owner");assert.equal(args.p_evidence.observers.length,2);assert.equal(args.p_actor,null);o={...o,eventId:"3",state:"delivery_review"};data=o;break;
    case "v4_offchain_recover_order_candidate":assert.equal(args.p_attempt,attemptId);data=o;break;
    case "v4_offchain_reconcile_order_candidate":assert.equal(args.p_chain_event,"1");if(args.p_archive_failed)o={...o,eventId:"4",chainEventId:"5",state:"quarantined"};data=o;break;
    case "v4_offchain_prepare_candidate_notice":assert.equal(args.p_event,"3");n={noticeId,candidateId,eventId:"3",kind:"delivery_review",outcome:"pending_simulation",fixtureOnly:true,maySend:false,mayNotifyDelivery:false,realOrderCreated:false,paymentConfirmed:false};data=n;break;
    case "v4_offchain_read_candidate_notice":assert.equal(args.p_notice,noticeId);data=n;break;
    case "v4_offchain_record_candidate_notice_simulation":assert.equal(args.p_outcome,"simulated");n={...n,outcome:"simulated"};data=n;break;
    default:throw Error("Unexpected RPC "+name);
   }
   return {data,error:null};
  };
  const args={attemptId,archiveDirectory:dir,rpc};
  const created=await createIsolatedAdmissionOrder(args);assert.equal(created.candidateId,candidateId);assertNonpayable(created);
  const review={...args,candidateId,previousEventId:"2",requestId:uid(20),action:"observe_ownership",config,pin,packets};
  const tampered=await reviewIsolatedAdmissionDelivery({...review,packets:[packets[0],{...packets[1],signature:"0".repeat(128)}]});assert.equal(tampered.state,"blocked");assert.equal(calls.filter(x=>x==="v4_offchain_review_candidate_delivery").length,0);
  const accepted=await reviewIsolatedAdmissionDelivery(review);assert.equal(accepted.state,"delivery_review");assertNonpayable(accepted);
  assert.equal((await reviewIsolatedAdmissionDelivery(review)).state,"blocked");assert.equal(calls.filter(x=>x==="v4_offchain_review_candidate_delivery").length,1);
  const copied=restoreAdmissionArchive({sourceDirectory:dir,destinationDirectory:backup,archiveHash:archive.archiveHash,expected:identity});
  assert.equal(copied.externalImmutableBackupVerified,false);
  rmSync(join(dir,archive.archiveHash),{recursive:true,force:true});
  const recoveredArchive=restoreAdmissionArchive({sourceDirectory:backup,destinationDirectory:restored,archiveHash:archive.archiveHash,expected:identity});
  assert.equal(recoveredArchive.archiveHash,archive.archiveHash);
  const recovered=await recoverCandidateOnce({...args,archiveDirectory:restored,prepareNotice:true});assert.equal(recovered.notice.noticeId,noticeId);assertNonpayable(recovered);
  const simulated=await recordNoticeSimulationOnce({noticeId,candidateId,requestId:uid(21),outcome:"simulated",rpc});assert.equal(simulated.outcome,"simulated");assert.equal(simulated.maySend,false);
  writeFileSync(join(restored,archive.archiveHash,"old-account.boc"),Buffer.from([99]));
  assert.equal(verifyAdmissionArchive({directory:backup,archiveHash:archive.archiveHash,expected:identity}).integrityMatched,true);
  const quarantine=await recoverCandidateOnce({...args,archiveDirectory:restored,prepareNotice:true});assert.equal(quarantine.state,"quarantined");assert.equal(quarantine.notice,null);assertNonpayable(quarantine);
  assert.equal(calls.filter(x=>x==="v4_offchain_create_order_candidate").length,1);assert.equal(calls.filter(x=>x==="v4_offchain_prepare_candidate_notice").length,1);
 }finally{for(const d of [dir,backup,restored])rmSync(d,{recursive:true,force:true})}
});
