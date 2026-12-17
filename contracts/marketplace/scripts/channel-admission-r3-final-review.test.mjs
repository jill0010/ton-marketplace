import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {r3RosterHash,inspectR3Request,r3AttestationBytes} from "./channel-admission-r3-signer-boundary.mjs";
import {inspectChannelPolicy,challengeBytes,taskBytes,sourceBytes,responseBytes} from "./channel-admission-r3-authenticated-channel.mjs";
import {r3LifecycleGenesisHead,initializeR3Lifecycle,inspectR3Lifecycle,lifecycleProposalBytes,lifecyclePossessionBytes,applyR3LifecycleEvent,reserveVersionedR3Task,persistVersionedR3Response,reviewVersionedR3Quorum,recoverVersionedR3History} from "./channel-admission-r3-key-lifecycle.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const now=1700000000,key=()=>generateKeyPairSync("ed25519"),pub=k=>k.publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex"),signed=(k,b)=>sign(null,b,k.privateKey).toString("hex");
const keys=Array.from({length:3},key),sources=Array.from({length:3},key),coordinator=key();
const roster=keys.map((k,i)=>({index:i,sourceId:"source_"+i,publicKey:pub(k)})),policy={fixtureOnly:true,networkGlobalId:-3,coordinatorKey:pub(coordinator),roster,sources:roster.map((v,i)=>({index:i,sourceId:v.sourceId,publicKey:pub(sources[i])}))};
function fixture(n=1,i=0,{nonce=h(100+n*3+i),observationId=uid(100+n*3+i),reviewId=uid(n*2),jobId=uid(n*2+1),quoteHash=h(1000+n),activePolicy=policy,activeKeys=keys,at=now}={}){
 const policy=activePolicy,keys=activeKeys,roster=policy.roster,now=at;
 const request={fixtureOnly:true,networkGlobalId:-3,purpose:"isolated_review_attestation",reviewId,jobId,assetCommitment:h(10+n),anchorHash:h(20+n),stateHash:h(30+n),quoteHash,rosterHash:r3RosterHash(roster),issuedAt:now,expiresAt:now+60};
 const requestHash=inspectR3Request(request,now),challenge={index:i,policyHash:inspectChannelPolicy(policy).policyHash,requestHash,nonce,issuedAt:now,expiresAt:now+15};
 const challengePacket={challenge,signature:signed(keys[i],challengeBytes({policy,request,challenge,now}))};
 const taskSignature=signed(coordinator,taskBytes({policy,request,challengePacket,now}));
 const observation={fixtureOnly:true,networkGlobalId:-3,sourceId:roster[i].sourceId,observationId,requestHash,assetCommitment:request.assetCommitment,anchorHash:request.anchorHash,stateHash:request.stateHash,quoteHash,observedAt:now,eligibility:"fixture_eligible",chainStatus:"fixture_unfunded"};
 const sourcePacket={observation,signature:signed(sources[i],sourceBytes({policy,request,challengePacket,taskSignature,observation,now}))};
 const packet={...roster[i],requestHash,observation,signature:signed(keys[i],r3AttestationBytes({request,observation,validator:roster[i],now}))};
 const input={challengePacket,taskSignature,sourcePacket};
 const exchange={...input,packet,responseSignature:signed(keys[i],responseBytes({policy,request,...input,packet,now}))};
 return {policy,request,input,exchange,now,requestHash};
}

const governors=Array.from({length:3},key),trust={fixtureOnly:true,networkGlobalId:-3,genesisPolicy:policy,governors:governors.map(pub),createdAt:now};
function approval(p,n=3){return governors.slice(0,n).map((k,i)=>({index:i,signature:signed(k,lifecycleProposalBytes(p))}))}
function proposal(s,action,index,replacement,at){return {fixtureOnly:true,networkGlobalId:-3,previousHead:s.head,version:s.version+1,action,index,newPublicKey:replacement?pub(replacement):null,oldLedgerHead:s.ledgerHead,oldLedgerSequence:s.ledgerSequence,effectiveAt:at,expiresAt:at+30}}
function transition(directory,s,p,replacement,n=3,at=p.effectiveAt){return applyR3LifecycleEvent({directory,trust,expectedHead:s.head,proposal:p,approvals:approval(p,n),possession:replacement?signed(replacement,lifecyclePossessionBytes(p)):null,now:at})}
const noGo=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["maySign","mayBroadcast","paymentConfirmed","realTradeEnabled","realPaymentEnabled","productionVerified"])assert.equal(r[k],false,k)};

import {inspectTelegramPolicy,inspectTelegramRequest,telegramObservationBytes} from "./channel-admission-r3-telegram-observers.mjs";
import {persistR3TelegramReview,inspectR3TelegramSnapshot} from "./channel-admission-r3-telegram-journal.mjs";
import {r3FinalObservationCommitment,reviewR3FinalFixture} from "./channel-admission-r3-final-review.mjs";
const tgKeys=[key(),key()];
function telegram(head,version,{n=1,at=now,observers=tgKeys.map((k,i)=>({index:i,sourceId:"observer_"+i,botId:String(201+i),publicKey:pub(k)})),recipient="creator",seller="member",signingKeys=tgKeys}={}){
 const telegramPolicy={fixtureOnly:true,networkGlobalId:-3,observers,allowedTestChats:["-100123"],lifecycleHead:head,keyVersion:version};
 const telegramRequest={fixtureOnly:true,networkGlobalId:-3,candidateId:uid(800+n),attemptId:uid(850+n),reviewId:uid(n*2),previousEventId:"1",chainEventId:"2",archiveHash:h(90+n),chatId:"-100123",chatType:"channel",username:"fixture_chat",sellerId:"101",recipientId:"102",policyHash:inspectTelegramPolicy(telegramPolicy).policyHash,nonce:h(700+n),issuedAt:at,expiresAt:at+60};
 const requestHash=inspectTelegramRequest(telegramPolicy,telegramRequest,at);
 const packets=observers.map((o,i)=>{
  const observation={fixtureOnly:true,networkGlobalId:-3,index:i,sourceId:o.sourceId,botId:o.botId,requestHash,observationId:uid(900+n*2+i),startedAt:at,observedAt:at,seller:{status:seller,isMember:true},recipient:{status:recipient,isMember:true},outcome:seller==="creator"?"seller_owner":"recipient_owner"};
  return {observation,signature:signed(signingKeys[i],telegramObservationBytes({policy:telegramPolicy,request:telegramRequest,observation,now:at}))};
 });
 return {telegramPolicy,telegramRequest,packets,requestHash};
}
function storeTelegram(directory,tg,at=now){
 const r=persistR3TelegramReview({directory,policy:tg.telegramPolicy,request:tg.telegramRequest,packets:tg.packets,now:at});
 const s=inspectR3TelegramSnapshot({directory,policy:tg.telegramPolicy,requestHash:tg.requestHash});
 return {r,head:s.journalHead};
}
function signerSet(a,tg,n,opts={}){
 const at=opts.at??now,quoteHash=r3FinalObservationCommitment({...tg,now:at});
 const fs=[0,1,2].map(i=>fixture(n,i,{...opts,quoteHash,at}));
 for(const f of fs){
  const x=reserveVersionedR3Task({...a,request:f.request,input:f.input,now:at});assert.equal(x.classification,"reserved_fixture_task");
  assert.equal(persistVersionedR3Response({...a,reservationHash:x.reservationHash,exchange:f.exchange,now:at}).classification,"persisted_fixture_response");
 }
 return {signerRequest:fs[0].request,exchanges:fs.map(x=>x.exchange),fs};
}
test("R3 final persisted 3/3 and dual Telegram signatures bind same review, exact evidence and current epoch; revocation and conflict stop review",()=>{
 const d=mkdtempSync(join(tmpdir(),"r3-joint-")),directory=join(d,"lifecycle"),telegramDirectory=join(d,"telegram");mkdirSync(directory,{mode:0o700});mkdirSync(telegramDirectory,{mode:0o700});
 try{
  const head=initializeR3Lifecycle({directory,trust}).head,a={directory,trust,expectedHead:head,version:1},tg=telegram(head,1),stored=storeTelegram(telegramDirectory,tg);
  assert.equal(stored.r.classification,"persisted_telegram_fixture_review_only");
  const signedSet=signerSet(a,tg,1),{fs,...signer}=signedSet;
  const args={lifecycleDirectory:directory,trust,expectedHead:head,version:1,telegramDirectory,...tg,...signer,expectedJournalHead:stored.head,now};
  const r=reviewR3FinalFixture(args);assert.equal(r.classification,"r3_joint_fixture_review_only",JSON.stringify(r));noGo(r);
  assert.equal(reviewR3FinalFixture({...args,exchanges:[...args.exchanges].reverse(),packets:[...args.packets].reverse()}).reviewHash,r.reviewHash);
  for(const patch of [{exchanges:args.exchanges.slice(0,2)},{packets:args.packets.slice(0,1)},{expectedJournalHead:h(777)},{signerRequest:{...args.signerRequest,quoteHash:h(99)}},{telegramRequest:{...args.telegramRequest,recipientId:"999"}},{version:2},{now:now+60}]){
   const v=reviewR3FinalFixture({...args,...patch});assert.equal(v.classification,"quarantined_r3_joint_review");noGo(v);
  }
  const s=inspectR3Lifecycle(a),p=proposal(s,"revoke",0,null,now+1),stopped=transition(directory,s,p,null,2);
  assert.equal(stopped.classification,"fixture_epoch_revoked");
  assert.equal(reviewR3FinalFixture({...args,now:now+1}).classification,"quarantined_r3_joint_review");
  assert.equal(recoverVersionedR3History({...a,expectedHead:stopped.head,requestHash:fs[0].requestHash}).historyClassification,"historical_fixture_review_only");
  const revoked=inspectR3Lifecycle({...a,expectedHead:stopped.head}),fresh=key(),restored=transition(directory,revoked,proposal(revoked,"recover",0,fresh,now+2),fresh);
  assert.equal(restored.classification,"fixture_key_version_advanced");
  assert.equal(reviewR3FinalFixture({...args,expectedHead:restored.head,version:3,now:now+2}).classification,"quarantined_r3_joint_review");
  // Persist contradictory authentic observations; old evidence now quarantined.
  const conflict=telegram(head,1,{seller:"creator",recipient:"member"});
  const c=storeTelegram(telegramDirectory,conflict);assert.equal(c.r.classification,"quarantined_telegram_conflict");
  assert.equal(reviewR3FinalFixture({...args,expectedJournalHead:c.head}).classification,"quarantined_r3_joint_review");
  console.log("R3 final: durable 3/3 signer and 2/2 observer exact commitment, revocation and conflict denied");
 }finally{rmSync(d,{recursive:true,force:true})}
});
test("final rejects valid signatures under overlapping observer role and incomplete or damaged journals",()=>{
 const d=mkdtempSync(join(tmpdir(),"r3-joint-roles-")),directory=join(d,"lifecycle"),telegramDirectory=join(d,"telegram");mkdirSync(directory,{mode:0o700});mkdirSync(telegramDirectory,{mode:0o700});
 try{
  const head=initializeR3Lifecycle({directory,trust}).head,a={directory,trust,expectedHead:head,version:1};
  const overlap=[{index:0,sourceId:"observer_0",botId:"201",publicKey:pub(governors[0])},{index:1,sourceId:"observer_1",botId:"202",publicKey:pub(tgKeys[1])}];
  const tg=telegram(head,1,{observers:overlap,signingKeys:[governors[0],tgKeys[1]]}),stored=storeTelegram(telegramDirectory,tg),signedSet=signerSet(a,tg,1),{fs,...signer}=signedSet;
  const args={lifecycleDirectory:directory,trust,expectedHead:head,version:1,telegramDirectory,...tg,...signer,expectedJournalHead:stored.head,now};
  assert.equal(reviewR3FinalFixture(args).stage,"role_isolation");
  writeFileSync(join(telegramDirectory,"00000001.json"),"{}");assert.equal(reviewR3FinalFixture(args).stage,"journal");
  noGo(reviewR3FinalFixture(args));
 }finally{rmSync(d,{recursive:true,force:true})}
});
