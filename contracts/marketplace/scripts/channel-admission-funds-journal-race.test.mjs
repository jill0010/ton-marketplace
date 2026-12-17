import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,rmSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {collectFundsObservation,fundsObservationBytes} from "./channel-admission-funds-evidence.mjs";
import {persistFundsRecoveryReview,readFundsRecoveryReview} from "./channel-admission-funds-journal.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0"),now=1700000000;
test("eight isolated processes contend for one cross-asset hash claim; no second review",async()=>{
 const d=mkdtempSync(join(tmpdir(),"funds-race-"));
 try{
  const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")],config={fixtureOnly:true,networkGlobalId:-3,sources:keys.map((k,i)=>({sourceId:"source_"+i,publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex")}))};
  const fixtures=await Promise.all(Array.from({length:8},(_,i)=>i+1).map(async n=>{
   const admission="0:"+h(n+100),m={messageHash:h(1),transactionHash:h(n+200),sender:"0:"+h(50),destination:admission,amountNano:"300000000"};
   const snapshot={networkGlobalId:-3,admission,assetCommitment:h(n+300),stateHash:h(n+400),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),acceptedPrincipal:"0",rejectedPrincipal:"0",rejectedCount:"0",balanceNano:"300000000",accounting:{held:"0",inFlight:"0",paid:"0",deficit:"0"},receipts:[],inbounds:[m],records:[]};
   const pin={networkGlobalId:-3,reviewId:uid(n),admission,assetCommitment:snapshot.assetCommitment,stateHash:snapshot.stateHash,head:snapshot.head,snapshotHash:reviewAdmissionFundsRecovery(snapshot).snapshotHash};
   const packets=await Promise.all(keys.map(async(k,i)=>{const p=await collectFundsObservation({config,pin,index:i,observationId:uid(n*100+i),clock:()=>now,read:async()=>snapshot});return {...p,signature:sign(null,fundsObservationBytes(p.statement),k.privateKey).toString("hex")}}));
   return {directory:d,config,pin,packets,now};
  }));
  const worker="import {persistFundsRecoveryReview as p} from "+JSON.stringify(new URL("./channel-admission-funds-journal.mjs",import.meta.url).href)+";let s='';for await(const b of process.stdin)s+=b;console.log(p(JSON.parse(s)).classification)";
  const results=await Promise.all(fixtures.map(f=>new Promise((resolve,reject)=>{
   const cp=spawn(process.execPath,["--input-type=module","-e",worker],{stdio:["pipe","pipe","pipe"]});let out="",err="";
   cp.stdout.on("data",x=>out+=x);cp.stderr.on("data",x=>err+=x);cp.on("error",reject);cp.on("close",c=>c===0?resolve(out.trim()):reject(Error(err)));cp.stdin.end(JSON.stringify(f));
  })));
  assert.equal(results.filter(x=>x==="persisted_review_only").length,1);
  assert.ok(results.every(x=>["persisted_review_only","quarantined_conflict","journal_blocked"].includes(x)));
  // Lock contention alone does not record a conflict; explicit resubmission
  // after a known denial is a new review, never a payment retry.
  const winner=results.indexOf("persisted_review_only");
  const other=(winner+1)%fixtures.length;
  assert.equal(persistFundsRecoveryReview(fixtures[other]).classification,"quarantined_conflict");
  assert.equal(readFundsRecoveryReview({directory:d,assetCommitment:fixtures[winner].pin.assetCommitment}).classification,"quarantined_conflict");
  assert.ok(!readdirSync(d).includes(".lock"));
 }finally{rmSync(d,{recursive:true,force:true})}
});
