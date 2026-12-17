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

import {createR4FixtureRecoveryVault,r4RecoveryApprovalBytes,r4RecoveryTrustHash} from "./channel-admission-r4-encrypted-fixture.mjs";
import {R4_GENESIS_CHECKPOINT,r4CheckpointBytes,stageR4Backup,publishR4BackupCheckpoint,inspectR4BackupRecovery,restoreR4Backup} from "./channel-admission-r4-backup-recovery.mjs";
const guardianKeys=[key(),key()],checkpointKeys=[key(),key()],backupKeys=[key(),key(),key()];
const backupArchiveTrust={...archiveTrust,storeId:"backup_store",writerId:"backup_writer",readerId:"backup_reader",adminId:"backup_admin",manifestKey:pub(backupKeys[0]),reviewKey:pub(backupKeys[1])};
const backupTrust={...trust,archiveTrust:backupArchiveTrust,receiptKey:pub(backupKeys[2]),keyServiceId:"backup_kms",sealRoleId:"backup_sealer",openRoleId:"backup_opener"};
const recoveryTrust={primary:trust,backup:backupTrust,guardians:guardianKeys.map(pub),checkpointKeys:checkpointKeys.map(pub)};
function sourceArchives(){
 const {storage,store,kms}=setup();kms.close();
 const vault=createR4FixtureRecoveryVault({trust,guardians:recoveryTrust.guardians,clock}),{service,capsule,capsuleHash}=vault.create();
 const files=Object.fromEntries(R4_PINS.map(p=>[p.path,readFileSync(new URL("../../../"+p.path,import.meta.url))]));
 const a={trust:archiveTrust,...storage,now},p=stageR4Evidence({...a,files,createdAt:now,retainUntil});
 assert.equal(p.classification,"r4_fixture_objects_staged");
 const pm=p.manifest,ps=sig(signer,r4ManifestBytes({trust:archiveTrust,manifest:pm,now}));
 const publicPin=publishR4Manifest({...a,envelope:{manifest:pm,manifestSignature:ps,reviewSignature:sig(reviewer,r4ReviewBytes({trust:archiveTrust,manifest:pm,manifestSignature:ps,now}))}}).pin;
 const b={trust,...storage,sealer:service.seal,opener:service.open,now},e=stageR4EncryptedFixture({...b,batchId,fixtures,createdAt:now,retainUntil});
 assert.equal(e.classification,"r4_encrypted_fixture_staged");
 const em=e.manifest,es=sig(signer,encryptedManifestBytes({trust,manifest:em,now}));
 const encryptedPin=publishR4EncryptedFixture({...b,envelope:{manifest:em,manifestSignature:es,reviewSignature:sig(reviewer,encryptedReviewBytes({trust,manifest:em,manifestSignature:es,now}))}}).pin;
 assert.ok(publicPin&&encryptedPin);
 return {storage,store,vault,service,capsule,capsuleHash,publicPin,encryptedPin};
}
function backupStore(){
 const store=createR4WormFixture({trust:backupArchiveTrust,clock}),provider=createR4ReceiptProvider({trust:backupTrust,store,privateKey:backupKeys[2].privateKey,clock});
 const auth=exchange=>createR4AuthenticatedStorage({trust:backupTrust,exchange:exchange??provider.exchange,clock});
 return {store,provider,auth,storage:auth()};
}
function stage(source,b,previous=R4_GENESIS_CHECKPOINT){
 return stageR4Backup({trust:recoveryTrust,sourceReader:source.storage.reader,backupWriter:b.storage.writer,backupReader:b.storage.reader,opener:source.service.open,publicPin:source.publicPin,encryptedPin:source.encryptedPin,capsule:source.capsule,previous,now});
}
function signedCheckpoint(checkpoint){return {checkpoint,signatures:checkpointKeys.map((k,index)=>({index,signature:sig(k,r4CheckpointBytes({trust:recoveryTrust,checkpoint,now}))}))}}
function publish(source,b,checkpoint,previous=R4_GENESIS_CHECKPOINT){return publishR4BackupCheckpoint({trust:recoveryTrust,backupWriter:b.storage.writer,backupReader:b.storage.reader,opener:source.service.open,envelope:signedCheckpoint(checkpoint),previous,now})}
test("R4 independent backup restores all exact public/cipher versions after primary and key service loss",{timeout:30000},()=>{
 const source=sourceArchives(),b=backupStore();let restored;
 try{
  const s=stage(source,b);assert.equal(s.classification,"r4_backup_fixture_staged",JSON.stringify(s));deny(s);
  assert.equal(s.checkpoint.mappings.length,17);assert.ok(s.checkpoint.mappings.every(m=>m.source.versionId!==m.backup.versionId));
  const p=publish(source,b,s.checkpoint);assert.equal(p.classification,"r4_backup_checkpoint_published",JSON.stringify(p));deny(p);
  const args={trust:recoveryTrust,backupReader:b.storage.reader,pin:p.pin,expected:p.anchor,now};
  const info=inspectR4BackupRecovery(args);assert.equal(info.classification,"r4_recovery_capsule_review_only");assert.equal(info.capsuleHash,source.capsuleHash);
  // The primary reader is not an input to restore. Simulate its outage
  // by discarding access, and close the original key-service instance.
  source.service.close();source.storage=null;source.store=null;
  assert.equal(restoreR4Backup({...args,opener:source.service.open}).classification,"quarantined_r4_recovery");
  const approval={fixtureOnly:true,trustHash:r4RecoveryTrustHash(trust,recoveryTrust.guardians),capsuleHash:info.capsuleHash,checkpointHash:info.checkpointHash,nonce:"c".repeat(64),issuedAt:now,expiresAt:now+30};
  const msg=r4RecoveryApprovalBytes({trust,guardians:recoveryTrust.guardians,approval,now}),signatures=guardianKeys.map((k,index)=>({index,signature:sig(k,msg)}));
  const rec={capsule:info.capsule,expectedCapsuleHash:info.capsuleHash,expectedCheckpointHash:info.checkpointHash,approval,signatures};
  assert.throws(()=>source.vault.recover({...rec,signatures:signatures.slice(0,1)}));
  assert.throws(()=>source.vault.recover({...rec,expectedCheckpointHash:"d".repeat(64)}));
  assert.throws(()=>source.vault.recover({...rec,capsule:{...rec.capsule,shares:rec.capsule.shares.slice(1)}}));
  restored=source.vault.recover(rec);assert.equal(restored.seal,undefined);assert.equal(restored.open.exportKey,undefined);
  assert.throws(()=>source.vault.recover(rec),/replay/);
  const r=restoreR4Backup({...args,opener:restored.open});
  assert.equal(r.classification,"r4_backup_fixture_recovered",JSON.stringify(r));assert.equal(r.publicObjects,13);assert.equal(r.encryptedObjects,2);assert.equal(r.mappedVersions,17);assert.equal(r.workflowCount,37);deny(r);
  assert.ok(!JSON.stringify(r).includes("SYNTHETIC_"));
  assert.equal(restoreR4Backup({...args,opener:restored.open,expected:{sequence:2,head:"f".repeat(64)}}).classification,"quarantined_r4_recovery");
  // A later backup object version must never override original mapping.
  const m=s.checkpoint.mappings[0].backup;
  b.store.admin.createLaterVersion({key:m.key,body:Buffer.from("evil latest"),createdAt:now,retainUntil,mode:"COMPLIANCE"});
  assert.equal(restoreR4Backup({...args,opener:restored.open}).classification,"r4_backup_fixture_recovered");
  console.log("R4 disaster fixture: 17 exact original versions, 13 public + 2 encrypted objects, 2/2 key recovery, primary unavailable");
 }finally{restored?.close();source.service.close();source.vault.close()}
});
test("R4 malicious backup substitution, stale checkpoint, incomplete copy and lost receipt fail closed",()=>{
 const source=sourceArchives(),b=backupStore();
 try{
  const s=stage(source,b),c=s.checkpoint;assert.equal(s.classification,"r4_backup_fixture_staged");
  const p=publish(source,b,c);assert.equal(p.classification,"r4_backup_checkpoint_published");
  const args={trust:recoveryTrust,backupReader:b.storage.reader,pin:p.pin,expected:p.anchor,opener:source.service.open,now};
  const m=c.mappings[0].backup;
  for(const reader of [{...b.storage.reader,readVersion:q=>q.key===m.key?Buffer.alloc(m.size):b.storage.reader.readVersion(q)},{...b.storage.reader,headVersion:q=>{if(q.key===m.key)throw Error("missing object");return b.storage.reader.headVersion(q)}}]){
   assert.equal(restoreR4Backup({...args,backupReader:reader}).classification,"quarantined_r4_recovery");
  }
  assert.equal(restoreR4Backup({...args,pin:{...p.pin,versionId:"e".repeat(64)}}).classification,"quarantined_r4_recovery");
  assert.throws(()=>r4CheckpointBytes({trust:recoveryTrust,checkpoint:{...c,mappings:c.mappings.slice(1)},now}));
  const bad=signedCheckpoint(c);bad.signatures[1].signature="0".repeat(128);
  const pubargs={trust:recoveryTrust,backupWriter:b.storage.writer,backupReader:b.storage.reader,opener:source.service.open,previous:R4_GENESIS_CHECKPOINT,now};
  assert.equal(publishR4BackupCheckpoint({...pubargs,envelope:bad}).classification,"quarantined_r4_recovery");
  assert.equal(publishR4BackupCheckpoint({...pubargs,envelope:signedCheckpoint(c),previous:p.anchor}).classification,"quarantined_r4_recovery");
  const partial=backupStore();let puts=0,manifests=0;
  const broken=partial.auth((q,body)=>{const x=partial.provider.exchange(q,body);if(q.operation==="put"){puts++;if(q.key.includes("backup-checkpoint.json"))manifests++;if(puts===3)return {...x,signature:"0".repeat(128)}}return x});
  const r=stage(source,{storage:broken});assert.equal(r.classification,"quarantined_r4_recovery");assert.equal(r.checkpoint,undefined);assert.equal(puts,3);assert.equal(manifests,0);deny(r);
  console.log("R4 backup fixture: missing/tampered version, invalid checkpoint signature, stale parent and partial copy rejected");
 }finally{source.service.close();source.vault.close()}
});

import {reviewR4FinalRecovery} from "./channel-admission-r4-final-review.mjs";
function finalArgs(source,b,p,nonce="e".repeat(64)){
 const original={publicPin:structuredClone(source.publicPin),encryptedPin:structuredClone(source.encryptedPin),capsuleHash:source.capsuleHash};
 const approval={fixtureOnly:true,trustHash:r4RecoveryTrustHash(trust,recoveryTrust.guardians),capsuleHash:original.capsuleHash,checkpointHash:p.anchor.head,nonce,issuedAt:now,expiresAt:now+30};
 const msg=r4RecoveryApprovalBytes({trust,guardians:recoveryTrust.guardians,approval,now}),signatures=guardianKeys.map((k,index)=>({index,signature:sig(k,msg)}));
 return {trust:recoveryTrust,backupExchange:b.provider.exchange,clock,pin:p.pin,expected:p.anchor,original,vault:source.vault,approval,signatures};
}
test("R4 final end-to-end: authenticated backup, independent pins, dual approval, decrypt-only recovery and no primary",{timeout:30000},()=>{
 const source=sourceArchives(),b=backupStore();
 try{
  const s=stage(source,b),p=publish(source,b,s.checkpoint);assert.equal(p.classification,"r4_backup_checkpoint_published");
  const args=finalArgs(source,b,p);
  // Both the primary and original service are unavailable for final review.
  source.service.close();source.storage=null;source.store=null;
  for(const patch of [
   {expected:{sequence:2,head:"f".repeat(64)}},
   {original:{...args.original,capsuleHash:"f".repeat(64)}},
   {original:{...args.original,publicPin:{...args.original.publicPin,versionId:"f".repeat(64)}}},
   {original:{...args.original,encryptedPin:{...args.original.encryptedPin,envelopeHash:"f".repeat(64)}}},
   {signatures:args.signatures.slice(1)},
   {signatures:[args.signatures[0],args.signatures[0]]},
   {approval:{...args.approval,checkpointHash:"f".repeat(64)}},
   {clock:()=>now+30},
   {vault:{recover(){throw Error("untrusted vault must not run")}}}
  ]){
   const r=reviewR4FinalRecovery({...args,...patch});assert.equal(r.classification,"quarantined_r4_final_recovery",JSON.stringify(r));deny(r);
  }
  const row=s.checkpoint.mappings[0].backup;
  b.store.admin.createLaterVersion({key:row.key,body:Buffer.from("malicious latest version"),createdAt:now,retainUntil,mode:"COMPLIANCE"});
  assert.throws(()=>b.store.admin.deleteVersion({key:row.key,versionId:row.versionId}));
  const r=reviewR4FinalRecovery(args);
  assert.equal(r.classification,"r4_final_fixture_recovery_review_only",JSON.stringify(r));
  assert.equal(r.record.publicObjects,13);assert.equal(r.record.encryptedObjects,2);assert.equal(r.record.mappedVersions,17);assert.equal(r.record.stageCount,28);assert.equal(r.record.workflowCount,37);
  assert.equal(r.record.checkpointHash,p.anchor.head);deny(r);
  assert.ok(!JSON.stringify(r).includes("SYNTHETIC_"));
  assert.equal(reviewR4FinalRecovery(args).classification,"quarantined_r4_final_recovery");
  console.log("R4 final: 13 public + 2 encrypted, 17 exact versions, 28 stages / 37 workflows, dual approval, no primary or transaction");
 }finally{source.service.close();source.vault.close()}
});
test("R4 final rejects forged backup receipts, validly signed wrong recovery capsule, and partial restore after approval",{timeout:30000},()=>{
 const source=sourceArchives(),b=backupStore();
 try{
  const s=stage(source,b),p=publish(source,b,s.checkpoint);assert.equal(p.classification,"r4_backup_checkpoint_published");
  const args=finalArgs(source,b,p),row=s.checkpoint.mappings[0].backup;
  const badReceipt=(q,body)=>{const x=b.provider.exchange(q,body);return q.operation==="policy"?{...x,signature:"0".repeat(128)}:x};
  assert.equal(reviewR4FinalRecovery({...args,backupExchange:badReceipt}).stage,"authenticated_storage");
  // Even both checkpoint signers cannot replace a separately retained
  // original capsule pin. Publication of the bad fixture is intentionally
  // possible in C; the final adapter must quarantine it.
  const other=backupStore(),badCapsule={...source.capsule,shares:source.capsule.shares.map((x,i)=>i===0?{...x,tag:(x.tag[0]==="0"?"1":"0")+x.tag.slice(1)}:x)};
  const badStage=stage({...source,capsule:badCapsule},other);assert.equal(badStage.classification,"r4_backup_fixture_staged");
  const bad=publish(source,other,badStage.checkpoint);assert.equal(bad.classification,"r4_backup_checkpoint_published");
  const badArgs=finalArgs(source,other,bad);assert.equal(reviewR4FinalRecovery(badArgs).stage,"checkpoint");
  assert.equal(reviewR4FinalRecovery({...badArgs,expected:p.anchor}).stage,"checkpoint");
  // Malicious read after a valid approval: authenticated receipt still
  // binds original ciphertext/hash, so changed bytes are rejected.
  const corrupt=(q,body)=>{const x=b.provider.exchange(q,body);return q.operation==="read"&&q.key===row.key?{...x,data:Buffer.alloc(x.data.length)}:x};
  const r=reviewR4FinalRecovery({...args,backupExchange:corrupt});assert.equal(r.stage,"restore");deny(r);
  // Uncertain attempt consumed its approval; no silent recovery retry.
  assert.equal(reviewR4FinalRecovery(args).stage,"guardian_approval");
  const fresh=finalArgs(source,b,p,"d".repeat(64));assert.equal(reviewR4FinalRecovery(fresh).classification,"r4_final_fixture_recovery_review_only");
  console.log("R4 final: wrong signed capsule, stale head, forged receipt, partial restore and consumed approval rejected");
 }finally{source.service.close();source.vault.close()}
});
