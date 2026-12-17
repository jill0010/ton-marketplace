import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {R4_PINS,inspectR4SourceFiles,sha256,r4ManifestBytes,r4ReviewBytes,minRetention} from "./channel-admission-r4-evidence-manifest.mjs";
import {createR4WormFixture} from "./channel-admission-r4-worm-fixture.mjs";
import {stageR4Evidence,inspectR4ManifestObjects,publishR4Manifest,reviewR4Archive} from "./channel-admission-r4-archive.mjs";
const now=1700000000,retainUntil=now+minRetention,key=()=>generateKeyPairSync("ed25519"),pub=k=>k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex"),sig=(k,b)=>sign(null,b,k.privateKey).toString("hex");
const signer=key(),reviewer=key(),trust={fixtureOnly:true,storeId:"fixture_store",writerId:"archive_writer",readerId:"independent_reader",adminId:"storage_admin",manifestKey:pub(signer),reviewKey:pub(reviewer)};
const source=()=>Object.fromEntries(R4_PINS.map(p=>[p.path,readFileSync(new URL("../../../"+p.path,import.meta.url))]));
const deny=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["realPaymentEnabled","realTradeEnabled","productionVerified","maySign","mayBroadcast","mayTransferOwnership","paymentConfirmed","refundAuthorized","immutableExternalArchiveVerified","productionStoragePermissionsVerified","externalRestoreVerified"])assert.equal(r[k],false,k)};
function fixture(){
 const store=createR4WormFixture({trust,clock:()=>now}),files=source(),args={trust,writer:store.writer,reader:store.reader,now};
 const staged=stageR4Evidence({...args,files,createdAt:now,retainUntil});assert.equal(staged.classification,"r4_fixture_objects_staged",JSON.stringify(staged));deny(staged);
 const manifest=staged.manifest,manifestSignature=sig(signer,r4ManifestBytes({trust,manifest,now}));
 assert.equal(inspectR4ManifestObjects({trust,reader:store.reader,manifest,now}).stageCount,28);
 const reviewSignature=sig(reviewer,r4ReviewBytes({trust,manifest,manifestSignature,now})),envelope={manifest,manifestSignature,reviewSignature};
 const published=publishR4Manifest({...args,envelope});assert.equal(published.classification,"r4_fixture_manifest_published",JSON.stringify(published));deny(published);
 return {store,files,args,envelope,pin:published.pin};
}
test("R4 real pinned P3/R1/R2/R3 evidence, dual manifest signatures and exact locked object versions",()=>{
 const {store,args,pin,envelope}=fixture(),r=reviewR4Archive({...args,pin});
 assert.equal(r.classification,"r4_locked_fixture_review_only",JSON.stringify(r));assert.equal(r.objectCount,13);assert.equal(r.stageCount,28);deny(r);
 assert.equal(store.writer.readVersion,undefined);assert.equal(store.reader.putLockedObject,undefined);assert.equal(store.writer.deleteVersion,undefined);assert.equal(store.reader.shortenRetention,undefined);
 const row=envelope.manifest.objects[0],selector={key:row.key,versionId:row.versionId};
 assert.throws(()=>store.admin.deleteVersion(selector),/retention/);
 assert.throws(()=>store.admin.shortenRetention({...selector,retainUntil:now+1}),/shorten/);
 const body=Buffer.from("new version cannot replace old pin");
 assert.throws(()=>store.writer.putLockedObject({key:row.key,body,mode:"COMPLIANCE",createdAt:now,retainUntil}),/conditional/);
 const newVersion=store.admin.createLaterVersion({key:row.key,body,mode:"COMPLIANCE",createdAt:now,retainUntil});
 assert.notEqual(newVersion.versionId,row.versionId);
 assert.equal(reviewR4Archive({...args,pin}).classification,"r4_locked_fixture_review_only");
 const corrupted=store.reader.readVersion(selector);corrupted[0]^=255;assert.equal(sha256(store.reader.readVersion(selector)),row.sha256);
 console.log("R4 actual 13 pinned repository files, 28 stages, "+r.workflowCount+" workflows, locked version and independent manifest review fixture");
});
test("R4 rejects missing/substituted original evidence and untrusted role or retention",()=>{
 const f=source(),path=R4_PINS[0].path;assert.throws(()=>inspectR4SourceFiles({...f,[path]:Buffer.from("fake")}));
 const missing={...f};delete missing[path];assert.throws(()=>inspectR4SourceFiles(missing));
 const store=createR4WormFixture({trust,clock:()=>now}),args={trust,writer:store.writer,reader:store.reader,files:f,createdAt:now,retainUntil,now};
 for(const patch of [{retainUntil:now+1},{reader:store.writer},{writer:store.admin},{trust:{...trust,reviewKey:trust.manifestKey}},{files:missing}]){
  const r=stageR4Evidence({...args,...patch});assert.equal(r.classification,"quarantined_r4_archive");deny(r);
 }
});
test("R4 rejects manifest signature tamper, substituted version, missing lock metadata, expired retention and wrong pin",()=>{
 const {args,pin,envelope,store}=fixture();
 for(const changed of [{...envelope,manifestSignature:"0".repeat(128)},{...envelope,reviewSignature:"0".repeat(128)},{...envelope,manifest:{...envelope.manifest,objects:envelope.manifest.objects.slice(1)}},{...envelope,manifest:{...envelope.manifest,decision:"GO"}}]){
  const r=publishR4Manifest({...args,envelope:changed});assert.equal(r.classification,"quarantined_r4_archive");deny(r);
 }
 const row=envelope.manifest.objects[0],read=store.reader;
 for(const reader of [{...read,headVersion:q=>({...read.headVersion(q),mode:"GOVERNANCE"})},{...read,headVersion:q=>({...read.headVersion(q),retainUntil:now+1})},{...read,readVersion:q=>q.key===row.key?Buffer.alloc(row.size):read.readVersion(q)},{...read,headVersion:q=>({...read.headVersion(q),versionId:"a".repeat(64)})}]){
  const r=reviewR4Archive({...args,pin,reader});assert.equal(r.classification,"quarantined_r4_archive");deny(r);
 }
 for(const patch of [{pin:{...pin,versionId:"a".repeat(64)}},{pin:{...pin,envelopeHash:"a".repeat(64)}},{now:retainUntil},{reader:store.writer}]){
  const r=reviewR4Archive({...args,pin,...patch});assert.equal(r.classification,"quarantined_r4_archive");deny(r);
 }
});
