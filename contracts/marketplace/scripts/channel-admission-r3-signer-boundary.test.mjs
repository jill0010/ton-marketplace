import test from "node:test";
import assert from "node:assert/strict";
import {fork} from "node:child_process";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
import {mkdtempSync,mkdirSync,writeFileSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {r3RosterHash,inspectR3Request,verifyR3FixtureQuorum} from "./channel-admission-r3-signer-boundary.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const clock=()=>Math.floor(Date.now()/1000);
const write=(p,v)=>writeFileSync(p,JSON.stringify(v),{mode:0o600});
const next=async child=>{const [m]=await once(child,"message",{signal:AbortSignal.timeout(10000)});return m};
const send=async(child,m)=>{const pending=next(child);child.send(m);return pending};
const deny=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["maySign","mayBroadcast","paymentConfirmed","realOrderCreated","mayMarkPaid","mayNotifyDelivery","refundAuthorized","realPaymentEnabled","realTradeEnabled","productionVerified","independentLiveKeyCustodyVerified","independentLiveSignerEvidenceVerified","independentLiveEvidenceVerified"])assert.equal(r[k],false,k)};
test("three isolated subprocess keys, separate evidence, sticky job claims and nonexecutable 3/3 quorum",{timeout:30000},async()=>{
 const d=mkdtempSync(join(tmpdir(),"r3-isolated-")),children=[],roots=[];
 try{
  for(let i=0;i<3;i++){
   const root=join(d,"source-"+i);mkdirSync(root,{mode:0o700});mkdirSync(join(root,"claims"),{mode:0o700});roots.push(root);
   children.push(fork(fileURLToPath(new URL("./channel-admission-r3-signer-worker.mjs",import.meta.url)),[root,String(i),"source_"+i],{env:{},execArgv:[],stdio:["ignore","ignore","ignore","ipc"]}));
  }
  const ready=await Promise.all(children.map(next));assert.ok(ready.every(m=>m.kind==="ready"));const roster=ready.map(m=>m.validator);
  assert.equal(new Set(roster.map(v=>v.publicKey)).size,3);
  assert.ok(ready.every(m=>Object.keys(m).sort().join(",")==="kind,validator"));
  const issuedAt=clock(),request={fixtureOnly:true,networkGlobalId:-3,purpose:"isolated_review_attestation",reviewId:uid(1),jobId:uid(2),assetCommitment:h(3),anchorHash:h(4),stateHash:h(5),quoteHash:h(6),rosterHash:r3RosterHash(roster),issuedAt,expiresAt:issuedAt+60};
  const job={status:"consumed_fixture_review",request,roster},requestHash=inspectR3Request(request,clock());
  const observations=roster.map((v,i)=>({fixtureOnly:true,networkGlobalId:-3,sourceId:v.sourceId,observationId:uid(100+i),requestHash,assetCommitment:request.assetCommitment,anchorHash:request.anchorHash,stateHash:request.stateHash,quoteHash:request.quoteHash,observedAt:clock(),eligibility:"fixture_eligible",chainStatus:"fixture_unfunded"}));
  roots.forEach((r,i)=>{write(join(r,"job.json"),job);write(join(r,"observation.json"),observations[i])});
  assert.equal((await send(children[0],{op:"sign",request})).kind,"quarantined");
  assert.equal((await send(children[0],{op:"review",request,observation:observations[0]})).kind,"quarantined");
  assert.equal((await send(children[0],{op:"review",request:{...request,networkGlobalId:-239}})).kind,"quarantined");
  write(join(roots[1],"observation.json"),{...observations[1],stateHash:h(99)});
  assert.equal((await send(children[1],{op:"review",request})).kind,"quarantined");
  write(join(roots[1],"observation.json"),observations[1]);
  const replies=await Promise.all(children.map(c=>send(c,{op:"review",request})));assert.ok(replies.every(x=>x.kind==="review"),JSON.stringify(replies));
  const packets=replies.map(x=>x.packet),args={roster,request,packets,now:clock()},r=verifyR3FixtureQuorum(args);
  assert.equal(r.classification,"r3_fixture_quorum_review_only");deny(r);
  assert.equal(verifyR3FixtureQuorum({...args,packets:[...packets].reverse()}).quorumHash,r.quorumHash);
  for(const patch of [{packets:packets.slice(0,2)},{packets:[packets[0],packets[0],packets[2]]},{packets:[{...packets[0],signature:"0".repeat(128)},...packets.slice(1)]},{packets:[{...packets[0],observation:{...packets[0].observation,sourceId:roster[1].sourceId}},...packets.slice(1)]},{request:{...request,jobId:uid(9)}},{now:request.expiresAt},{roster:[roster[0],{...roster[1],publicKey:roster[0].publicKey},roster[2]]}]){
   const q=verifyR3FixtureQuorum({...args,...patch});assert.equal(q.classification,"quarantined_r3_quorum");deny(q);
  }
  const replay=await Promise.all(children.map(c=>send(c,{op:"review",request})));assert.ok(replay.every(x=>x.kind==="quarantined"));
  for(const root of roots)assert.equal(readdirSync(join(root,"claims")).length,3);
  console.log("R3 three separate ephemeral signer processes: 3/3 review quorum, replay denied, no transaction authority");
 }finally{await Promise.all(children.map(async c=>{if(c.exitCode!==null||c.signalCode!==null)return;const p=once(c,"exit");c.kill();await p}));rmSync(d,{recursive:true,force:true})}
});
