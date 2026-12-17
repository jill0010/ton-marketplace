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
test("3/3 governance rotation, 2/3 emergency revocation, 3/3 fresh-key recovery and historical-only old evidence",()=>{
 const directory=mkdtempSync(join(tmpdir(),"r3-lifecycle-"));
 try{
  const g=r3LifecycleGenesisHead(trust);assert.equal(initializeR3Lifecycle({directory,trust}).head,g);
  let a={directory,trust,expectedHead:g,version:1},s=inspectR3Lifecycle(a);
  assert.equal(s.classification,"active_fixture_epoch");
  const fs=[0,1,2].map(i=>fixture(1,i)),exchanges=fs.map(f=>f.exchange);
  for(const f of fs){const r=reserveVersionedR3Task({...a,request:f.request,input:f.input,now});assert.equal(r.classification,"reserved_fixture_task");assert.equal(persistVersionedR3Response({...a,reservationHash:r.reservationHash,exchange:f.exchange,now}).classification,"persisted_fixture_response")}
  const q=reviewVersionedR3Quorum({...a,request:fs[0].request,exchanges,now});assert.equal(q.classification,"active_epoch_fixture_review_only");noGo(q);
  s=inspectR3Lifecycle(a);const replacement=key(),p=proposal(s,"rotate",0,replacement,now+1);
  assert.equal(transition(directory,s,p,replacement,2).classification,"governance_rejected");
  assert.equal(applyR3LifecycleEvent({...a,proposal:p,approvals:approval(p),possession:signed(keys[0],lifecyclePossessionBytes(p)),now:now+1}).classification,"governance_rejected");
  const rotated=transition(directory,s,p,replacement);assert.equal(rotated.classification,"fixture_key_version_advanced");noGo(rotated);
  assert.equal(inspectR3Lifecycle(a).classification,"stale_lifecycle_head");
  a={...a,expectedHead:rotated.head,version:2};s=inspectR3Lifecycle(a);
  assert.equal(s.policy.roster[0].publicKey,pub(replacement));
  assert.equal(reviewVersionedR3Quorum({...a,version:1,request:fs[0].request,exchanges,now:now+2}).classification,"inactive_key_version");
  const old=recoverVersionedR3History({...a,version:1,requestHash:fs[0].requestHash});assert.equal(old.historyClassification,"historical_fixture_review_only");assert.equal(old.transcriptHash,q.transcriptHash);noGo(old);
  const newKeys=[replacement,...keys.slice(1)],opts={activePolicy:s.policy,activeKeys:newKeys,at:now+2};
  const reuse=fixture(1,0,opts);assert.equal(reserveVersionedR3Task({...a,request:reuse.request,input:reuse.input,now:now+2}).classification,"cross_version_replay");
  const f=fixture(2,0,opts),pending=reserveVersionedR3Task({...a,request:f.request,input:f.input,now:now+2});assert.equal(pending.classification,"reserved_fixture_task");
  s=inspectR3Lifecycle(a);const revoke=proposal(s,"revoke",0,null,now+3);
  assert.equal(transition(directory,s,revoke,null,1).classification,"governance_rejected");
  const stopped=transition(directory,s,revoke,null,2);assert.equal(stopped.classification,"fixture_epoch_revoked");
  a={...a,expectedHead:stopped.head,version:3};s=inspectR3Lifecycle(a);assert.equal(s.classification,"revoked_fixture_epoch");
  assert.equal(persistVersionedR3Response({...a,version:2,reservationHash:pending.reservationHash,exchange:f.exchange,now:now+4}).classification,"inactive_key_version");
  assert.equal(reserveVersionedR3Task({...a,request:f.request,input:f.input,now:now+4}).classification,"inactive_key_version");
  const incomplete=recoverVersionedR3History({...a,version:2,requestHash:f.requestHash});assert.equal(incomplete.historyClassification,"quarantined_incomplete_review");assert.equal(incomplete.persisted,0);
  const reused=proposal(s,"recover",0,keys[0],now+4);assert.equal(transition(directory,s,reused,keys[0]).classification,"governance_rejected");
  const fresh=key(),rec=proposal(s,"recover",0,fresh,now+4);
  assert.equal(transition(directory,s,rec,fresh,2).classification,"governance_rejected");
  const restored=transition(directory,s,rec,fresh);assert.equal(restored.classification,"fixture_key_version_advanced");
  a={...a,expectedHead:restored.head,version:4};s=inspectR3Lifecycle(a);assert.equal(s.policy.roster[0].publicKey,pub(fresh));
  const current=fixture(3,0,{activePolicy:s.policy,activeKeys:[fresh,...keys.slice(1)],at:now+5});
  assert.equal(reserveVersionedR3Task({...a,request:current.request,input:current.input,now:now+5}).classification,"reserved_fixture_task");
  assert.equal(recoverVersionedR3History({...a,version:1,requestHash:fs[0].requestHash}).transcriptHash,q.transcriptHash);
  // Closed epoch suffix removal detected by signed ledger pin.
  rmSync(join(directory,"epoch-0001","00000006.json"));assert.equal(inspectR3Lifecycle(a).classification,"lifecycle_blocked");
  console.log("R3 lifecycle: rotation/revocation/recovery, stale key denial, historical evidence retained");
 }finally{rmSync(directory,{recursive:true,force:true})}
});
test("governance role overlap, duplicate approvals, stale proposal and history rollback fail closed",()=>{
 const directory=mkdtempSync(join(tmpdir(),"r3-governance-"));
 try{
  assert.throws(()=>r3LifecycleGenesisHead({...trust,governors:[policy.coordinatorKey,...trust.governors.slice(1)]}));
  const head=initializeR3Lifecycle({directory,trust}).head,a={directory,trust,expectedHead:head},s=inspectR3Lifecycle(a),k=key(),p=proposal(s,"rotate",1,k,now+1),approvals=approval(p);
  assert.equal(applyR3LifecycleEvent({...a,proposal:p,approvals:[approvals[0],approvals[0],approvals[2]],possession:signed(k,lifecyclePossessionBytes(p)),now:now+1}).classification,"governance_rejected");
  assert.equal(transition(directory,s,p,k,3,p.expiresAt).classification,"governance_rejected");
  const r=transition(directory,s,p,k);assert.equal(r.classification,"fixture_key_version_advanced");
  // Entire registry suffix rollback fails against independently retained head.
  rmSync(join(directory,"event-0002.json"));rmSync(join(directory,"epoch-0002"),{recursive:true});
  assert.equal(inspectR3Lifecycle({...a,expectedHead:r.head}).classification,"stale_lifecycle_head");
 }finally{rmSync(directory,{recursive:true,force:true})}
});
