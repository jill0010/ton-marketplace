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
import {reserveR3SignerTask,persistR3SignerResponse,recoverR3SigningReview} from "./channel-admission-r3-global-ledger.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const now=1700000000,key=()=>generateKeyPairSync("ed25519"),pub=k=>k.publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex"),signed=(k,b)=>sign(null,b,k.privateKey).toString("hex");
const keys=Array.from({length:3},key),sources=Array.from({length:3},key),coordinator=key();
const roster=keys.map((k,i)=>({index:i,sourceId:"source_"+i,publicKey:pub(k)})),policy={fixtureOnly:true,networkGlobalId:-3,coordinatorKey:pub(coordinator),roster,sources:roster.map((v,i)=>({index:i,sourceId:v.sourceId,publicKey:pub(sources[i])}))};
function fixture(n=1,i=0,{nonce=h(100+n*3+i),observationId=uid(100+n*3+i),reviewId=uid(n*2),jobId=uid(n*2+1),quoteHash=h(1000+n)}={}){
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
function child(args,crash=false){
 const module=new URL("./channel-admission-r3-global-ledger.mjs",import.meta.url).href;
 const script="import {reserveR3SignerTask} from "+JSON.stringify(module)+";const r=reserveR3SignerTask(JSON.parse(process.argv[1]));console.log(JSON.stringify(r));if(process.argv[2]==='crash')process.kill(process.pid,'SIGKILL');";
 return new Promise((resolve,reject)=>{
  const c=spawn(process.execPath,["--input-type=module","-e",script,JSON.stringify(args),crash?"crash":"normal"],{env:{},stdio:["ignore","pipe","pipe"]});let out="",err="";
  c.stdout.on("data",b=>out+=b);c.stderr.on("data",b=>err+=b);c.on("error",reject);c.on("close",(code,signal)=>{try{assert.ok(crash?signal==="SIGKILL":code===0,err);resolve(JSON.parse(out))}catch(e){reject(e)}});
 });
}
test("eight concurrent services contend for one durable task; crash after reservation stays consumed",{timeout:30000},async()=>{
 const directory=mkdtempSync(join(tmpdir(),"r3-race-")),f=fixture();
 try{
  const results=await Promise.all(Array.from({length:8},()=>child({directory,policy,request:f.request,input:f.input,now})));
  assert.equal(results.filter(r=>r.classification==="reserved_fixture_task").length,1);
  assert.ok(results.every(r=>["reserved_fixture_task","ledger_blocked","task_already_consumed"].includes(r.classification)));
  assert.equal(reserveR3SignerTask({directory,...f}).classification,"task_already_consumed");
  const next=fixture(2),r=await child({directory,policy,request:next.request,input:next.input,now},true);
  assert.equal(r.classification,"reserved_fixture_task");
  const recovery=recoverR3SigningReview({directory,policy,requestHash:next.requestHash});assert.equal(recovery.classification,"quarantined_incomplete_review");assert.equal(recovery.persisted,0);assert.equal(recovery.reserved,1);assert.equal(recovery.exchanges,undefined);
  assert.equal(reserveR3SignerTask({directory,...next}).classification,"task_already_consumed");
  console.log("R3 eight-process contention: one reservation; killed process claim retained");
 }finally{rmSync(directory,{recursive:true,force:true})}
});
test("global cross-job claims, verified response persistence, crash lock and corruption fail closed",()=>{
 const directory=mkdtempSync(join(tmpdir(),"r3-claims-")),f=fixture();
 try{
  const r=reserveR3SignerTask({directory,...f});assert.equal(r.classification,"reserved_fixture_task");
  for(const other of [fixture(2,1,{nonce:f.input.challengePacket.challenge.nonce}),fixture(2,1,{observationId:f.input.sourcePacket.observation.observationId}),fixture(2,1,{reviewId:f.request.jobId}),fixture(2,1,{quoteHash:f.request.quoteHash})])assert.equal(reserveR3SignerTask({directory,...other}).classification,"task_already_consumed");
  assert.equal(persistR3SignerResponse({directory,policy,reservationHash:r.reservationHash,exchange:{...f.exchange,responseSignature:"0".repeat(128)},now}).classification,"invalid_response");
  assert.equal(persistR3SignerResponse({directory,policy,reservationHash:r.reservationHash,exchange:f.exchange,now}).classification,"persisted_fixture_response");
  assert.equal(persistR3SignerResponse({directory,policy,reservationHash:r.reservationHash,exchange:f.exchange,now}).classification,"response_blocked");
  const a=recoverR3SigningReview({directory,policy,requestHash:f.requestHash});assert.equal(a.persisted,1);assert.equal(a.classification,"quarantined_incomplete_review");assert.equal(a.maySign,false);
  mkdirSync(join(directory,".lock"),{mode:0o700});
  assert.equal(recoverR3SigningReview({directory,policy,requestHash:f.requestHash}).classification,"ledger_blocked");
  // Deliberate test-only removal of simulated crash lock, never runtime repair.
  rmSync(join(directory,".lock"),{recursive:true});
  const path=join(directory,"00000002.json"),b=JSON.parse(readFileSync(path,"utf8"));b.payload.responseHash=h(12345);writeFileSync(path,JSON.stringify(b));
  assert.equal(recoverR3SigningReview({directory,policy,requestHash:f.requestHash}).classification,"ledger_blocked");
  assert.ok(readdirSync(directory).includes(".lock"));
 }finally{rmSync(directory,{recursive:true,force:true})}
});
