import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {fork} from "node:child_process";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {r3RosterHash,inspectR3Request} from "./channel-admission-r3-signer-boundary.mjs";
import {inspectChannelPolicy,verifyChallenge,taskBytes,sourceBytes,verifyAuthenticatedQuorum} from "./channel-admission-r3-authenticated-channel.mjs";
import {recoverR3SigningReview} from "./channel-admission-r3-global-ledger.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const clock=()=>Math.floor(Date.now()/1000),key=()=>generateKeyPairSync("ed25519"),pub=k=>k.publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex"),signed=(k,b)=>sign(null,b,k.privateKey).toString("hex");
const write=(p,v)=>writeFileSync(p,JSON.stringify(v),{mode:0o600});
const next=async c=>{const [m]=await once(c,"message",{signal:AbortSignal.timeout(10000)});return m};
const send=async(c,m)=>{const pending=next(c);c.send(m);return pending};
const deny=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["maySign","mayBroadcast","paymentConfirmed","realOrderCreated","mayMarkPaid","mayNotifyDelivery","refundAuthorized","realPaymentEnabled","realTradeEnabled","productionVerified","independentLiveKeyCustodyVerified","independentLiveSignerEvidenceVerified","independentLiveEvidenceVerified","productionTransportVerified"])assert.equal(r[k],false,k)};
test("shared ledger worker persists each authenticated response before release and recovers exact historical quorum",{timeout:30000},async()=>{
 const d=mkdtempSync(join(tmpdir(),"r3-auth-")),children=[],roots=[];
 try{
  const ledger=join(d,"ledger");mkdirSync(ledger,{mode:0o700});
  for(let i=0;i<3;i++){const root=join(d,"source-"+i);mkdirSync(root,{mode:0o700});mkdirSync(join(root,"claims"),{mode:0o700});roots.push(root);children.push(fork(fileURLToPath(new URL("./channel-admission-r3-ledger-worker.mjs",import.meta.url)),[root,String(i),"source_"+i,ledger],{env:{},execArgv:[],stdio:["ignore","ignore","ignore","ipc"]}))}
  const ready=await Promise.all(children.map(next));assert.ok(ready.every(x=>x.kind==="ready"));const roster=ready.map(x=>x.validator),coordinator=key(),sources=roster.map(()=>key()),evil=key();
  const policy={fixtureOnly:true,networkGlobalId:-3,coordinatorKey:pub(coordinator),roster,sources:roster.map((v,i)=>({index:i,sourceId:v.sourceId,publicKey:pub(sources[i])}))};
  inspectChannelPolicy(policy);
  assert.throws(()=>inspectChannelPolicy({...policy,coordinatorKey:roster[0].publicKey}));
  const issuedAt=clock(),request={fixtureOnly:true,networkGlobalId:-3,purpose:"isolated_review_attestation",reviewId:uid(1),jobId:uid(2),assetCommitment:h(3),anchorHash:h(4),stateHash:h(5),quoteHash:h(6),rosterHash:r3RosterHash(roster),issuedAt,expiresAt:issuedAt+60};
  const job={status:"consumed_fixture_review",request,roster};
  roots.forEach(root=>{write(join(root,"policy.json"),policy);write(join(root,"job.json"),job)});
  const begin=async i=>{const r=await send(children[i],{op:"begin",request});assert.equal(r.kind,"challenge",JSON.stringify(r));verifyChallenge({policy,request,challengePacket:r.challengePacket,now:clock()});return r.challengePacket};
  function exchange(i,challengePacket){
   const taskSignature=signed(coordinator,taskBytes({policy,request,challengePacket,now:clock()}));
   const observation={fixtureOnly:true,networkGlobalId:-3,sourceId:roster[i].sourceId,observationId:uid(100+i),requestHash:inspectR3Request(request,clock()),assetCommitment:request.assetCommitment,anchorHash:request.anchorHash,stateHash:request.stateHash,quoteHash:request.quoteHash,observedAt:clock(),eligibility:"fixture_eligible",chainStatus:"fixture_unfunded"};
   const sourcePacket={observation,signature:signed(sources[i],sourceBytes({policy,request,challengePacket,taskSignature,observation,now:clock()}))};
   return {challengePacket,taskSignature,sourcePacket};
  }
  const first=await begin(0);
  assert.throws(()=>verifyChallenge({policy,request,challengePacket:{...first,challenge:{...first.challenge,nonce:h(99)}},now:clock()}));
  assert.throws(()=>verifyChallenge({policy,request,challengePacket:first,now:first.challenge.expiresAt}));
  const badTask=signed(evil,taskBytes({policy,request,challengePacket:first,now:clock()}));
  assert.equal((await send(children[0],{op:"complete",request,taskSignature:badTask})).kind,"quarantined");
  assert.equal((await send(children[0],{op:"complete",request,taskSignature:badTask})).kind,"quarantined");
  const badSource=exchange(1,await begin(1));write(join(roots[1],"signed-observation.json"),{...badSource.sourcePacket,signature:signed(sources[0],sourceBytes({policy,request,...badSource,observation:badSource.sourcePacket.observation,now:clock()}))});
  assert.equal((await send(children[1],{op:"complete",request,taskSignature:badSource.taskSignature})).kind,"quarantined");
  assert.equal(readdirSync(join(roots[0],"claims")).length,0);assert.equal(readdirSync(join(roots[1],"claims")).length,0);
  const challenges=await Promise.all(children.map((_,i)=>begin(i))),xs=challenges.map((c,i)=>exchange(i,c));
  roots.forEach((root,i)=>write(join(root,"signed-observation.json"),xs[i].sourcePacket));
  const replies=[];
  for(let i=0;i<3;i++){
   replies.push(await send(children[i],{op:"complete",request,taskSignature:xs[i].taskSignature}));
   const recovery=recoverR3SigningReview({directory:ledger,policy,requestHash:inspectR3Request(request,clock())});
   assert.equal(recovery.persisted,i+1);
   assert.equal(recovery.classification,i===2?"historical_fixture_review_only":"quarantined_incomplete_review");
  }
  assert.ok(replies.every(x=>x.kind==="review"),JSON.stringify(replies));const exchanges=replies.map(x=>x.exchange),args={policy,request,exchanges,now:clock()};
  const r=verifyAuthenticatedQuorum(args);assert.equal(r.classification,"r3_authenticated_fixture_review_only");deny(r);
  const recovered=recoverR3SigningReview({directory:ledger,policy,requestHash:r.requestHash});
  assert.equal(recovered.transcriptHash,r.transcriptHash);assert.deepEqual(recovered.exchanges,exchanges);deny(recovered);
  assert.equal(readdirSync(ledger).length,6);
  assert.equal(verifyAuthenticatedQuorum({...args,exchanges:[...exchanges].reverse()}).transcriptHash,r.transcriptHash);
  const mutate=x=>[x,...exchanges.slice(1)];
  for(const patch of [{exchanges:exchanges.slice(0,2)},{exchanges:mutate({...exchanges[0],sourcePacket:exchanges[1].sourcePacket})},{exchanges:mutate({...exchanges[0],challengePacket:exchanges[1].challengePacket})},{exchanges:mutate({...exchanges[0],taskSignature:xs[1].taskSignature})},{exchanges:mutate({...exchanges[0],responseSignature:"0".repeat(128)})},{exchanges:mutate({...exchanges[0],packet:exchanges[1].packet})},{policy:{...policy,coordinatorKey:pub(evil)}},{request:{...request,quoteHash:h(99)}},{now:request.expiresAt}]){
   const q=verifyAuthenticatedQuorum({...args,...patch});assert.equal(q.classification,"quarantined_r3_channel");deny(q);
  }
  // A new valid challenge cannot bypass the previously consumed job.
  const retry=exchange(0,await begin(0));write(join(roots[0],"signed-observation.json"),retry.sourcePacket);
  assert.equal((await send(children[0],{op:"complete",request,taskSignature:retry.taskSignature})).kind,"quarantined");
  roots.forEach(root=>assert.equal(readdirSync(join(root,"claims")).length,4));
  console.log("R3 global fixture ledger: three durable responses, exact recovery, replay denied");
 }finally{await Promise.all(children.map(async c=>{if(c.exitCode!==null||c.signalCode!==null)return;const p=once(c,"exit");c.kill();await p}));rmSync(d,{recursive:true,force:true})}
});
