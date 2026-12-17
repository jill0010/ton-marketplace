import test from "node:test";
import assert from "node:assert/strict";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {mkdtempSync,rmSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {independentReviewRequest,runIndependentFixtureSigner,assembleIndependentFixtureQuorum,runBoundFixtureSigner,assembleBoundFixtureQuorum,provisionBoundFixtureArtifact} from "./channel-admission-independent-review.mjs";
import {beginCell,Dictionary} from "@ton/core";
import {deriveAdmissionIdentity} from "./channel-admission-registry.mjs";
import {admissionTermsCell,prepareAdmissionPaymentReview as prepare,assembleAdmissionPaymentReview as assemble} from "./channel-admission-payment-review.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const seeds=["1","2","3"].map(x=>x.repeat(64));
const validators=seeds.map(s=>createPublicKey(createPrivateKey({key:Buffer.from("302e020100300506032b657004220420"+s,"hex"),type:"pkcs8",format:"der"})).export({type:"spki",format:"der"}).subarray(-32).toString("hex"));
const now=1700000000,iso=n=>new Date(n*1000).toISOString(),raw=x=>"0:"+x.repeat(64),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
function fixture(){
 const code=beginCell().storeUint(17,8).endCell(),namespaceKey=Buffer.alloc(32,7),recipientKey=Buffer.alloc(32,8),policy={networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash:code.hash().toString("hex"),validators};
 const candidate=deriveAdmissionIdentity("-1001234567890",policy,code,namespaceKey);
 const snapshot={registry_network:-3,payment_enabled:false,may_broadcast:false,intent_id:uid(1),purchase_epoch:uid(2),policy_revision:uid(3),buyer_session:uid(4),recipient_session:uid(4),buyer_id:"111",seller_id:"222",recipient_id:"111",recipient_username:"buyer",buyer_wallet:raw("a"),seller_wallet:raw("b"),chat_id:candidate.chatId,admission_address:candidate.address,asset_commitment:candidate.assetCommitment,code_hash:candidate.codeHash,data_hash:candidate.dataHash,price_nano:"20000000000",reserve_nano:"200000000",fee_bps:0,expires_at:iso(now+600),buyer_wallet_expires_at:iso(now+600),recipient_verified_at:iso(now-20)};
 const review={id:uid(5),consumedAt:null,paymentEnabled:false,maySign:false,mayBroadcast:false,snapshot,observedAt:iso(now-2),createdAt:iso(now-1),expiresAt:iso(now+20)};
 const t={networkGlobalId:-3,listed:true,admission:candidate.address,assetCommitment:candidate.assetCommitment,epoch:"7",seller:snapshot.seller_wallet,priceNano:snapshot.price_nano,reserveNano:snapshot.reserve_nano,feeBps:0};
 const chain={...t,codeHash:candidate.codeHash,acceptedPrincipalNano:"0",termsHash:admissionTermsCell(t).hash().toString("hex")};
 return {review,registryRecords:[candidate],policy,code,namespaceKey,recipientKey,chain,now};
}
function packets(p){return seeds.map((s,i)=>signApprovedStatement(p.quote,p.report.quoteHash,i,s))}
test("canonical exact amount and 3/3 quorum produce only offline body",()=>{
 const f=fixture(),p=prepare(f),r=assemble(f,p,packets(p)),b=r.body.beginParse();
 assert.equal(b.loadUint(32),0x43410102);assert.equal(b.loadRef().hash().toString("hex"),p.report.quoteHash);
 const sigs=b.loadRef().beginParse().loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());b.endParse();
 assert.equal(sigs.size,3);assert.equal(r.report.amountNano,"20200000000");assert.equal(r.report.maySign,false);assert.equal(r.report.mayBroadcast,false);assert.equal(r.report.paymentEnabled,false);assert.equal(r.report.independentEvidenceVerified,false);
});
test("missing duplicate swapped or tampered signatures fail closed",()=>{
 const f=fixture(),p=prepare(f),q=packets(p);
 for(const bad of [q.slice(0,2),[q[0],q[0],q[2]],[{...q[0],signature:"0".repeat(128)},q[1],q[2]],[{...q[0],publicKey:q[1].publicKey},q[1],q[2]]])assert.throws(()=>assemble(f,p,bad));
});
test("stale review, consumed review, changed registry, chain terms or network rejected",()=>{
 const f=fixture();
 for(const bad of [{...f,now:now+20},{...f,review:{...f.review,consumedAt:iso(now)}},{...f,registryRecords:[]},{...f,chain:{...f.chain,epoch:"8"}},{...f,chain:{...f.chain,acceptedPrincipalNano:"1"}},{...f,chain:{...f.chain,networkGlobalId:-239}},{...f,policy:{...f.policy,validators:[...validators].reverse()}},{...f,review:{...f.review,snapshot:{...f.review.snapshot,price_nano:"21000000000"}}}])assert.throws(()=>prepare(bad));
});
test("recipient, buyer, review ID and deadline changes invalidate old signatures",()=>{
 const f=fixture(),p=prepare(f),q=packets(p);
 for(const patch of [{recipient_id:"333"},{buyer_wallet:raw("c")}]){const g={...f,review:{...f.review,snapshot:{...f.review.snapshot,...patch}}};assert.notEqual(prepare(g).report.quoteHash,p.report.quoteHash);assert.throws(()=>assemble(g,p,q));}
 for(const patch of [{id:uid(6)},{expiresAt:iso(now+19)}]){const g={...f,review:{...f.review,...patch}};assert.notEqual(prepare(g).report.quoteHash,p.report.quoteHash);assert.throws(()=>assemble(g,p,q));}
});

function independentFixture(){
 const f=fixture();
 f.review.snapshot.chat_type="channel";f.review.snapshot.username="fixturechannel";
 const anchorHash="a".repeat(64),accountBlockHash="b".repeat(64);
 const config={fixtureOnly:true,sourceIds:["reviewer-a","reviewer-b","reviewer-c"],botId:"444",policy:f.policy,code:f.code,namespaceKey:f.namespaceKey,recipientKey:f.recipientKey};
 const request=independentReviewRequest(f,anchorHash);
 const evidence=i=>({sourceId:config.sourceIds[i],observationId:uid(20+i),checkedAt:now,review:structuredClone(f.review),currentSnapshot:structuredClone(f.review.snapshot),registryRecords:structuredClone(f.registryRecords),chain:{...f.chain,anchorHash,accountBlockHash,checkedAt:now},telegram:{checkedAt:now,chatId:f.review.snapshot.chat_id,chatType:"channel",username:"fixturechannel",namedChatId:f.review.snapshot.chat_id,sellerId:"222",sellerStatus:"creator",botId:"444",botStatus:"administrator",recipientId:"111",recipientUsername:"buyer"}});
 return {config,request,evidence};
}
async function independentRun(f,i,dir,patch=x=>x){
 return runIndependentFixtureSigner({config:f.config,index:i,request:f.request,journalDirectory:dir,nowSeconds:()=>now,readEvidence:async lookup=>{
  assert.deepEqual(lookup,{reviewId:f.request.reviewId,anchorHash:f.request.anchorHash});
  return patch(f.evidence(i));
 }});
}
async function withJournal(fn){
 const dir=mkdtempSync(join(tmpdir(),"admission-review-"));
 try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}
}
test("three fixture readers independently reconstruct and attest exact quote; persistent claims prevent replay",async()=>withJournal(async dir=>{
 const f=independentFixture(),submissions=await Promise.all([0,1,2].map(i=>independentRun(f,i,dir)));
 const r=assembleIndependentFixtureQuorum({config:f.config,request:f.request,submissions,now});
 assert.equal(r.report.fixtureAuditQuorumVerified,true);assert.equal(r.report.independentEvidenceVerified,false);assert.equal(r.report.mayBroadcast,false);assert.equal(r.report.productionReady,false);
 assert.equal(readdirSync(dir).length,3);
 // New function invocation with the same persisted journal simulates restart.
 await assert.rejects(independentRun(f,0,dir),/EEXIST/);
}));
test("stale, revoked, altered or mismatched evidence fails before claim",async()=>withJournal(async dir=>{
 const f=independentFixture();
 for(const patch of [
  e=>({...e,checkedAt:now-11}),
  e=>({...e,currentSnapshot:{...e.currentSnapshot,buyer_wallet:raw("c")}}),
  e=>({...e,review:{...e.review,consumedAt:iso(now)}}),
  e=>({...e,telegram:{...e.telegram,sellerStatus:"member"}}),
  e=>({...e,telegram:{...e.telegram,botStatus:"member"}}),
  e=>({...e,telegram:{...e.telegram,recipientUsername:"changed"}}),
  e=>({...e,chain:{...e.chain,anchorHash:"c".repeat(64)}}),
  e=>({...e,sourceId:"reviewer-b"})
 ])await assert.rejects(independentRun(f,0,dir,patch));
 assert.equal(readdirSync(dir).length,0);
}));
test("local concurrent signing attempts release only one packet pair",async()=>withJournal(async dir=>{
 const f=independentFixture();
 const r=await Promise.allSettled([independentRun(f,0,dir),independentRun(f,0,dir)]);
 assert.equal(r.filter(x=>x.status==="fulfilled").length,1);assert.equal(r.filter(x=>x.status==="rejected").length,1);
}));
test("quorum rejects missing, duplicate, tampered, expired and conflicting evidence",async()=>withJournal(async dir=>{
 const f=independentFixture(),a=await Promise.all([0,1].map(i=>independentRun(f,i,dir)));
 const third=await independentRun(f,2,dir,e=>({...e,chain:{...e.chain,accountBlockHash:"d".repeat(64)}}));
 const collect=(submissions,t=now)=>assembleIndependentFixtureQuorum({config:f.config,request:f.request,submissions,now:t});
 assert.throws(()=>collect(a));assert.throws(()=>collect([a[0],a[0],third]));assert.throws(()=>collect([...a,third]),/Conflicting account block/);
 assert.throws(()=>collect([...a,{...third,auditPacket:{...third.auditPacket,signature:"0".repeat(128)}}]));
 assert.throws(()=>collect([...a,{...third,evidence:{...third.evidence,observationId:a[0].evidence.observationId}}]));
 assert.throws(()=>collect([...a,third],now+20));
}));
test("fixture node refuses shared source configuration and non-fixture mode",async()=>withJournal(async dir=>{
 const f=independentFixture();
 for(const config of [{...f.config,fixtureOnly:false},{...f.config,sourceIds:["same","same","same"]}])await assert.rejects(independentRun({...f,config},0,dir));
 assert.equal(readdirSync(dir).length,0);
}));

test("bound signer requires consumed job snapshot and one durable claim before release",async()=>withJournal(async dir=>{
 const f=independentFixture(),job={review_id:f.request.reviewId,request:f.request,snapshot:f.evidence(0).review.snapshot,consumed_at:iso(now),expires_at:iso(f.request.payUntil),payment_enabled:false,may_sign:false,may_broadcast:false};
 const claims=new Set(),digests=new Map();
 const run=(index,override={})=>runBoundFixtureSigner({config:f.config,index,request:f.request,journalDirectory:dir,nowSeconds:()=>now,readJob:async()=>job,readEvidence:async()=>f.evidence(index),claimJob:async c=>{if(claims.has(c.index))return false;claims.add(c.index);digests.set(c.index,c.evidenceHash);return true;},...override});
 await assert.rejects(run(0,{readJob:async()=>({...job,request:{...job.request,quoteHash:"9".repeat(64)}})}));
 await assert.rejects(run(0,{claimJob:async()=>false}));
 assert.equal(readdirSync(dir).length,0);
 const submissions=await Promise.all([0,1,2].map(i=>run(i)));
 assert.equal(assembleBoundFixtureQuorum({config:f.config,job,request:f.request,submissions,now}).report.mayBroadcast,false);
 let writes=0;
 const args={config:f.config,job,request:f.request,submissions,now,rpc:async(name,p)=>{writes++;assert.equal(name,"v4_offchain_provision_payment_fixture");assert.equal(p.p_review,f.request.reviewId);assert.deepEqual(p.p_artifact.evidenceHashes,[0,1,2].map(i=>digests.get(i)));assert.equal(p.p_artifact.fixtureOnly,true);return {data:writes===1,error:null}}};
 const provisioned=await provisionBoundFixtureArtifact(args);assert.equal(provisioned.mayBroadcast,false);assert.equal("bodyBoc" in provisioned,false);
 await assert.rejects(provisionBoundFixtureArtifact(args));
 await assert.rejects(run(0),/Durable signer claim rejected/);
 assert.throws(()=>assembleBoundFixtureQuorum({config:f.config,job,request:f.request,submissions:[{...submissions[0],jobReviewId:"wrong"},...submissions.slice(1)],now}));
}));

test("historical bundle replays original 3/3 bound fixture context without storing HMAC keys",async()=>withJournal(async dir=>{
 const {prepareHistoricalReplayContext,replayHistoricalSignedContext,archiveHistoricalReplayBundle,replayHistoricalBundleOffline}=await import("./channel-admission-r2-historical-bundle.mjs");
 const f=independentFixture(),job={review_id:f.request.reviewId,request:f.request,snapshot:f.evidence(0).review.snapshot,consumed_at:iso(now),expires_at:iso(f.request.payUntil),payment_enabled:false,may_sign:false,may_broadcast:false};
 const submissions=await Promise.all([0,1,2].map(index=>runBoundFixtureSigner({config:f.config,index,request:f.request,journalDirectory:dir,nowSeconds:()=>now,readJob:async()=>job,readEvidence:async()=>f.evidence(index),claimJob:async()=>true})));
 const assembled=assembleBoundFixtureQuorum({config:f.config,job,request:f.request,submissions,now});
 const mc="(-1,8000000000000000,58834989):"+"A".repeat(64)+":"+"B".repeat(64),shardBlock="(0,8000000000000000,100):"+"C".repeat(64)+":"+"D".repeat(64);
 const locators={buyer:{account:job.snapshot.buyer_wallet,lt:"1",hash:"1".repeat(64),masterchainBlock:mc,shardBlock},admissionTransaction:{account:job.snapshot.admission_address,lt:"2",hash:"2".repeat(64),masterchainBlock:mc,shardBlock}};
 const expected={networkGlobalId:-3,reviewId:job.review_id,admission:job.snapshot.admission_address,bodyHash:assembled.body.hash().toString("hex"),quoteHash:f.request.quoteHash,amountNano:assembled.report.amountNano,evidenceHash:"3".repeat(64),buyerTransactionHash:locators.buyer.hash,admissionTransactionHash:locators.admissionTransaction.hash,messageHash:"4".repeat(64),postStateHash:"5".repeat(64),fundedAt:now,buyerMasterchainBlock:mc,admissionMasterchainBlock:mc,paymentConfirmed:false,mayBroadcast:false};
 const context=prepareHistoricalReplayContext({config:f.config,job,request:f.request,submissions,reviewTime:now,locators,expected}),codeBoc=f.config.code.toBoc();
 assert.doesNotMatch(JSON.stringify(context),/namespaceKey|recipientKey|privateKey/);
 assert.equal(replayHistoricalSignedContext({context,codeBoc,trustedConfig:f.config}).bodyHash,expected.bodyHash);
 assert.throws(()=>replayHistoricalSignedContext({context,codeBoc,trustedConfig:{...f.config,recipientKey:Buffer.alloc(32,9)}}));
 const tampered=structuredClone(context);tampered.submissions[0].auditPacket.signature="0".repeat(128);
 assert.throws(()=>replayHistoricalSignedContext({context:tampered,codeBoc,trustedConfig:f.config}));
 const archive=mkdtempSync(join(tmpdir(),"r2-fixture-"));
 try{
  const files={"context.json":Buffer.from(JSON.stringify(context)),"code.boc":codeBoc,...Object.fromEntries(["buyer-shard","admission-shard","buyer-masterchain","admission-masterchain","old-account","new-account"].map(n=>[n+".boc",Buffer.from([1])]))};
  const a=archiveHistoricalReplayBundle({directory:archive,files}),r=replayHistoricalBundleOffline({directory:archive,archiveHash:a.archiveHash,trustedConfig:f.config});
  assert.equal(r.stage,"block_membership");assert.equal(r.nativeReplayVerified,false);assert.equal(r.mayMarkPaid,false);
 }finally{rmSync(archive,{recursive:true,force:true})}
}));
