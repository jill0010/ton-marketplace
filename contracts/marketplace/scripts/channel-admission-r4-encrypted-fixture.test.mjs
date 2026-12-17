import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {readFileSync} from "node:fs";
import {R4_PINS,sha256,minRetention,r4ManifestBytes,r4ReviewBytes} from "./channel-admission-r4-evidence-manifest.mjs";
import {createR4WormFixture} from "./channel-admission-r4-worm-fixture.mjs";
import {stageR4Evidence,inspectR4ManifestObjects,publishR4Manifest,reviewR4Archive} from "./channel-admission-r4-archive.mjs";
import {createR4ReceiptProvider,createR4AuthenticatedStorage,expectedR4StoragePolicy,inspectR4StoragePolicy,inspectR4StorageTrust} from "./channel-admission-r4-storage-receipts.mjs";
import {createR4FixtureKeyService,stageR4EncryptedFixture,encryptedManifestBytes,encryptedReviewBytes,inspectR4EncryptedObjects,publishR4EncryptedFixture,reviewR4EncryptedFixture} from "./channel-admission-r4-encrypted-fixture.mjs";
const now=1700000000,clock=()=>now,retainUntil=now+minRetention,key=()=>generateKeyPairSync("ed25519"),pub=k=>k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex"),sig=(k,b)=>sign(null,b,k.privateKey).toString("hex");
const signer=key(),reviewer=key(),receipt=key(),archiveTrust={fixtureOnly:true,storeId:"fixture_store",writerId:"archive_writer",readerId:"independent_reader",adminId:"storage_admin",manifestKey:pub(signer),reviewKey:pub(reviewer)};
const trust={archiveTrust,receiptKey:pub(receipt),keyServiceId:"fixture_kms",sealRoleId:"sealer",openRoleId:"opener",keyVersion:1},batchId="a".repeat(64),fixtures={fixture_session:{fixtureOnly:true,label:"fixture_session",sample:"SYNTHETIC_SESSION_VALUE"},fixture_observer:{fixtureOnly:true,label:"fixture_observer",sample:"SYNTHETIC_OBSERVER_VALUE"}};
const deny=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["realPaymentEnabled","realTradeEnabled","productionVerified","maySign","mayBroadcast","mayTransferOwnership","immutableExternalArchiveVerified","productionStoragePermissionsVerified","externalRestoreVerified"])assert.equal(r[k],false,k)};
function setup(){
 const store=createR4WormFixture({trust:archiveTrust,clock}),provider=createR4ReceiptProvider({trust,store,privateKey:receipt.privateKey,clock});
 const auth=exchange=>createR4AuthenticatedStorage({trust,exchange:exchange??provider.exchange,clock}),storage=auth(),kms=createR4FixtureKeyService({trust,clock});
 return {store,provider,auth,storage,kms};
}
test("R4 signed policy and challenge receipts protect real pinned public evidence and exact version reads",()=>{
 const {storage,provider,auth}=setup(),args={trust:archiveTrust,...storage,now},files=Object.fromEntries(R4_PINS.map(p=>[p.path,readFileSync(new URL("../../../"+p.path,import.meta.url))]));
 const s=stageR4Evidence({...args,files,createdAt:now,retainUntil});assert.equal(s.classification,"r4_fixture_objects_staged");
 const manifest=s.manifest,manifestSignature=sig(signer,r4ManifestBytes({trust:archiveTrust,manifest,now}));
 inspectR4ManifestObjects({...args,manifest});
 const envelope={manifest,manifestSignature,reviewSignature:sig(reviewer,r4ReviewBytes({trust:archiveTrust,manifest,manifestSignature,now}))};
 const p=publishR4Manifest({...args,envelope});assert.equal(p.classification,"r4_fixture_manifest_published");
 const r=reviewR4Archive({...args,pin:p.pin});assert.equal(r.workflowCount,37);assert.equal(r.classification,"r4_locked_fixture_review_only");deny(r);
 let saved;const replay=auth((q,b)=>{if(q.operation==="head"){if(saved)return saved;saved=provider.exchange(q,b);return saved}return provider.exchange(q,b)});
 const row=manifest.objects[0],selector={key:row.key,versionId:row.versionId};
 replay.reader.headVersion(selector);assert.throws(()=>replay.reader.headVersion(selector),/challenge/);
 assert.throws(()=>auth((q,b)=>{const x=provider.exchange(q,b);return {...x,signature:"0".repeat(128)}}));
 assert.throws(()=>auth((q,b)=>{const x=provider.exchange(q,b);return q.operation==="policy"?{...x,policy:{...x.policy,publicAccess:"allowed"}}:x}));
 assert.throws(()=>inspectR4StorageTrust({...trust,receiptKey:archiveTrust.reviewKey}));
 const policy=expectedR4StoragePolicy(trust);assert.throws(()=>inspectR4StoragePolicy(trust,{...policy,roles:policy.roles.map((x,i)=>i===0?{...x,allow:[...x.allow,"delete_version"]}:x)}));
 const malicious=auth((q,b)=>{const x=provider.exchange(q,b);return q.operation==="read"?{...x,data:Buffer.alloc(x.data.length)}:x});
 assert.equal(reviewR4Archive({...args,reader:malicious.reader,pin:p.pin}).classification,"quarantined_r4_archive");
 console.log("R4 signed fixture storage policy and challenge receipts: exact 37 workflow references, stale/tampered receipts rejected");
});
test("AES-256-GCM envelope, role separation, exact AAD and complete signed encrypted manifest",()=>{
 const {storage,kms,store}=setup(),args={trust,...storage,sealer:kms.seal,opener:kms.open,now};
 try{
  const s=stageR4EncryptedFixture({...args,batchId,fixtures,createdAt:now,retainUntil});assert.equal(s.classification,"r4_encrypted_fixture_staged",JSON.stringify(s));deny(s);
  assert.equal(kms.seal.open,undefined);assert.equal(kms.open.seal,undefined);assert.equal(kms.open.exportKey,undefined);
  const manifest=s.manifest;
  for(const row of manifest.objects){
   const b=store.reader.readVersion({key:row.key,versionId:row.versionId});assert.ok(!b.toString().includes(fixtures[row.label].sample));
   const e=JSON.parse(b.toString());assert.equal(e.algorithm,"AES-256-GCM");assert.equal(e.dataIv.length,24);assert.equal(e.dataTag.length,32);
   assert.deepEqual(kms.open.open(e.context,e),fixtures[row.label]);
   for(const field of ["dataTag","wrapTag","ciphertext","wrappedKey"]){const changed={...e,[field]:(e[field][0]==="0"?"1":"0")+e[field].slice(1)};assert.throws(()=>kms.open.open(e.context,changed))}
   assert.throws(()=>kms.open.open({...e.context,batchId:"b".repeat(64)},e));
   assert.throws(()=>kms.open.open({...e.context,keyVersion:2},e));
  }
  assert.equal(inspectR4EncryptedObjects({...args,manifest}).objectCount,2);
  const manifestSignature=sig(signer,encryptedManifestBytes({trust,manifest,now})),envelope={manifest,manifestSignature,reviewSignature:sig(reviewer,encryptedReviewBytes({trust,manifest,manifestSignature,now}))};
  const p=publishR4EncryptedFixture({...args,envelope});assert.equal(p.classification,"r4_encrypted_fixture_published",JSON.stringify(p));
  const r=reviewR4EncryptedFixture({...args,pin:p.pin});assert.equal(r.classification,"r4_encrypted_fixture_review_only");assert.equal(r.objectCount,2);deny(r);
  assert.ok(!JSON.stringify(r).includes("SYNTHETIC_"));
  assert.equal(reviewR4EncryptedFixture({...args,pin:p.pin,opener:kms.seal}).classification,"quarantined_r4_encrypted_archive");
  const wrong=createR4FixtureKeyService({trust,clock});try{assert.equal(reviewR4EncryptedFixture({...args,pin:p.pin,opener:wrong.open}).classification,"quarantined_r4_encrypted_archive")}finally{wrong.close()}
  kms.close();assert.equal(reviewR4EncryptedFixture({...args,pin:p.pin}).classification,"quarantined_r4_encrypted_archive");
  console.log("R4 encrypted fixture: two ciphertext objects, distinct key roles, AEAD tamper and wrong key denied");
 }finally{kms.close()}
});
test("partial upload and lost signed receipt fail closed, no complete manifest pin or plaintext publication",()=>{
 const {provider,auth,kms,store}=setup();let puts=0,manifestWrites=0,first;
 try{
  const transport=(q,b)=>{
   if(q.operation==="put"){puts++;if(q.key.startsWith("r4/manifest/"))manifestWrites++}
   const x=provider.exchange(q,b);
   if(q.operation==="put"){if(puts===1)first=x.receipt.metadata;if(puts===2)return {...x,signature:"0".repeat(128)}}
   return x;
  };
  const storage=auth(transport),r=stageR4EncryptedFixture({trust,...storage,sealer:kms.seal,batchId,fixtures,createdAt:now,retainUntil,now});
  assert.equal(r.classification,"quarantined_r4_encrypted_archive");assert.equal(r.pin,undefined);assert.equal(r.manifest,undefined);deny(r);
  assert.equal(puts,2);assert.equal(manifestWrites,0);assert.ok(first);assert.throws(()=>store.admin.deleteVersion({key:first.key,versionId:first.versionId}));
  const invalid=stageR4EncryptedFixture({trust,...storage,sealer:kms.seal,batchId,fixtures:{...fixtures,fixture_observer:{...fixtures.fixture_observer,sample:"not a synthetic fixture"}},createdAt:now,retainUntil,now});
  assert.equal(invalid.classification,"quarantined_r4_encrypted_archive");assert.equal(puts,2);
  console.log("R4 partial upload/lost receipt: orphan locked ciphertext retained, no manifest published");
 }finally{kms.close()}
});
