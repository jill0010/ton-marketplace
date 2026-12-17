// R4 C: exact original-version mappings to a second fixture store.
// No actual external storage, trusted external clock or production restore.
import {sha256,minRetention,checkR4Retention} from "./channel-admission-r4-evidence-manifest.mjs";
import {inspectR4StorageTrust,verifyR4Detached,r4BFlags} from "./channel-admission-r4-storage-receipts.mjs";
import {reviewR4Archive} from "./channel-admission-r4-archive.mjs";
import {reviewR4EncryptedFixture,r4RecoveryTrustHash} from "./channel-admission-r4-encrypted-fixture.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x),digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const bytes=(domain,...x)=>Buffer.from(JSON.stringify(["freegment:r4:NON_EXECUTABLE:"+domain+":v1",...x]));
const flags=Object.freeze({...r4BFlags,productionBackupVerified:false,productionKeyRecoveryVerified:false,externalCheckpointVerified:false});
const result=(classification,extra={})=>Object.freeze({classification,...extra,...flags});
const blocked=stage=>result("quarantined_r4_recovery",{stage});
export const R4_GENESIS_CHECKPOINT=Object.freeze({sequence:0,head:"0".repeat(64)});
function trustHash(t){
 exact(t,["primary","backup","checkpointKeys","guardians"]);
 const a=inspectR4StorageTrust(t.primary),b=inspectR4StorageTrust(t.backup),p=t.primary.archiveTrust,q=t.backup.archiveTrust;
 const ids=x=>[x.archiveTrust.storeId,x.archiveTrust.writerId,x.archiveTrust.readerId,x.archiveTrust.adminId,x.keyServiceId,x.sealRoleId,x.openRoleId];
 need(new Set([...ids(t.primary),...ids(t.backup)]).size===14,"store role overlap");
 need(Array.isArray(t.checkpointKeys)&&t.checkpointKeys.length===2&&t.checkpointKeys.every(hex),"checkpoint keys");
 const keys=[p.manifestKey,p.reviewKey,t.primary.receiptKey,q.manifestKey,q.reviewKey,t.backup.receiptKey,...t.checkpointKeys,...t.guardians];
 need(new Set(keys).size===10,"independent checkpoint/guardian/store roles");
 return sha256(bytes("backup-trust",a,b,t.checkpointKeys,r4RecoveryTrustHash(t.primary,t.guardians)));
}
function anchor(a){exact(a,["sequence","head"]);need(Number.isSafeInteger(a.sequence)&&a.sequence>=0&&a.sequence<1000000&&digest(a.head)&&(a.sequence===0?a.head===R4_GENESIS_CHECKPOINT.head:hex(a.head)),"checkpoint anchor")}
function role(x,t,op){const a=t.archiveTrust;need(x?.storeId===a.storeId&&x.roleId===(op==="put"?a.writerId:a.readerId)&&typeof x[op==="put"?"putLockedObject":"readVersion"]==="function","storage role");if(op==="read")need(typeof x.headVersion==="function"&&!("putLockedObject" in x),"read only");else need(!("readVersion" in x)&&!("headVersion" in x),"write only")}
function row(r){
 exact(r,["key","versionId","size","sha256"]);
 need(typeof r.key==="string"&&/^r4\/(evidence|manifest)\/[a-f0-9]{64}\/[A-Za-z0-9_.-]{1,128}$/.test(r.key)&&hex(r.versionId)&&hex(r.sha256)&&Number.isSafeInteger(r.size)&&r.size>0&&r.size<=128*1024,"version row");
 return [r.key,r.versionId,r.size,r.sha256];
}
function pin(p,filename){
 exact(p,["key","versionId","size","sha256","envelopeHash","retainUntil"]);
 row({key:p.key,versionId:p.versionId,size:p.size,sha256:p.sha256});
 need(hex(p.envelopeHash)&&Number.isSafeInteger(p.retainUntil)&&p.key==="r4/manifest/"+p.sha256+"/"+filename,"manifest pin");
 return [p.key,p.versionId,p.size,p.sha256,p.envelopeHash,p.retainUntil];
}
const versionKey=r=>r.key+"\0"+r.versionId;
const strip=r=>({key:r.key,versionId:r.versionId,size:r.size,sha256:r.sha256});
function meta(m,t,r,until){
 need(m&&m.storeId===t.archiveTrust.storeId&&m.key===r.key&&m.versionId===r.versionId&&m.size===r.size&&m.sha256===r.sha256&&m.mode==="COMPLIANCE"&&m.objectLockEnabled===true&&m.versioning===true&&Number.isSafeInteger(m.retainUntil)&&m.retainUntil>=until,"version or retention mismatch");
}
function read(reader,t,r,until){
 row(r);const q={key:r.key,versionId:r.versionId};meta(reader.headVersion(q),t,r,until);
 const b=reader.readVersion(q);need(Buffer.isBuffer(b)&&b.length===r.size&&sha256(b)===r.sha256,"backup bytes mismatch");
 meta(reader.headVersion(q),t,r,until);return Buffer.from(b);
}
function put(writer,t,key,body,at,until){
 const m=writer.putLockedObject({key,body,mode:"COMPLIANCE",createdAt:at,retainUntil:until}),r={key,versionId:m.versionId,size:body.length,sha256:sha256(body)};
 row(r);meta(m,t,r,until);return r;
}
export function r4CheckpointBytes({trust,checkpoint:c,now}){
 const t=trustHash(trust);exact(c,["schemaVersion","fixtureOnly","decision","trustHash","sequence","previousHead","createdAt","retainUntil","backupRetainUntil","publicPin","encryptedPin","capsule","mappings"]);
 need(c.schemaVersion===1&&c.fixtureOnly===true&&c.decision==="NO_GO"&&c.trustHash===t&&Number.isSafeInteger(c.sequence)&&c.sequence>=1&&c.sequence<=1000000&&digest(c.previousHead)&&(c.sequence===1?c.previousHead===R4_GENESIS_CHECKPOINT.head:hex(c.previousHead)),"checkpoint identity");
 const p=pin(c.publicPin,"manifest.json"),e=pin(c.encryptedPin,"encrypted-manifest.json");
 need(Number.isSafeInteger(now)&&Number.isSafeInteger(c.createdAt)&&c.createdAt<=now&&now<c.retainUntil&&c.retainUntil===Math.min(c.publicPin.retainUntil,c.encryptedPin.retainUntil)&&c.backupRetainUntil>=Math.max(c.publicPin.retainUntil,c.encryptedPin.retainUntil),"checkpoint retention");
 checkR4Retention(c.createdAt,c.backupRetainUntil,now);
 const capsule=row(c.capsule);need(c.capsule.key==="r4/evidence/"+c.capsule.sha256+"/recovery-capsule.json","capsule key");
 need(Array.isArray(c.mappings)&&c.mappings.length===17,"complete backup inventory");
 const source=new Set(),dest=new Set([c.capsule.versionId]),keys=new Set([c.capsule.key]);
 const mappings=c.mappings.map(m=>{
  exact(m,["source","backup","sourceRetainUntil"]);const a=row(m.source),b=row(m.backup),k=versionKey(m.source);
  need(!source.has(k)&&!dest.has(m.backup.versionId)&&!keys.has(m.backup.key)&&m.source.key===m.backup.key&&m.source.size===m.backup.size&&m.source.sha256===m.backup.sha256&&m.source.versionId!==m.backup.versionId&&[c.publicPin.retainUntil,c.encryptedPin.retainUntil].includes(m.sourceRetainUntil),"backup mapping");
  source.add(k);dest.add(m.backup.versionId);keys.add(m.backup.key);return [a,b,m.sourceRetainUntil];
 });
 need(source.has(versionKey(c.publicPin))&&source.has(versionKey(c.encryptedPin)),"manifest mapping");
 return bytes("backup-checkpoint",t,c.sequence,c.previousHead,c.createdAt,c.retainUntil,c.backupRetainUntil,p,e,capsule,mappings);
}
function verifyCheckpoint(t,envelope,now){
 exact(envelope,["checkpoint","signatures"]);const b=r4CheckpointBytes({trust:t,checkpoint:envelope.checkpoint,now});
 need(Array.isArray(envelope.signatures)&&envelope.signatures.length===2,"checkpoint quorum");
 for(let i=0;i<2;i++){const s=envelope.signatures[i];exact(s,["index","signature"]);need(s.index===i,"checkpoint signer");verifyR4Detached(t.checkpointKeys[i],b,s.signature)}
 return sha256(bytes("signed-checkpoint",sha256(b),envelope.signatures.map(x=>x.signature)));
}
// Verify source archives before copying; all source bytes are identified
// by the signed original manifests. No latest-version fallback.
export function stageR4Backup({trust,sourceReader,backupWriter,backupReader,opener,publicPin,encryptedPin,capsule,previous,now}={}){
 let stage="input";
 try{
  const t=trustHash(trust);anchor(previous);role(sourceReader,trust.primary,"read");role(backupWriter,trust.backup,"put");role(backupReader,trust.backup,"read");
  pin(publicPin,"manifest.json");pin(encryptedPin,"encrypted-manifest.json");
  stage="source";
  need(reviewR4Archive({trust:trust.primary.archiveTrust,reader:sourceReader,pin:publicPin,now}).classification==="r4_locked_fixture_review_only","public archive");
  need(reviewR4EncryptedFixture({trust:trust.primary,reader:sourceReader,opener,pin:encryptedPin,now}).classification==="r4_encrypted_fixture_review_only","encrypted archive");
  const rows=[];
  for(const p of [publicPin,encryptedPin]){
   const b=read(sourceReader,trust.primary,strip(p),p.retainUntil),e=JSON.parse(b.toString("utf8"));
   for(const r of [...e.manifest.objects,p])rows.push({source:strip(r),sourceRetainUntil:p.retainUntil});
  }
  need(rows.length===17&&new Set(rows.map(r=>versionKey(r.source))).size===17,"source inventory");
  const retainUntil=Math.min(publicPin.retainUntil,encryptedPin.retainUntil),backupRetainUntil=Math.max(publicPin.retainUntil,encryptedPin.retainUntil,now+minRetention);
  checkR4Retention(now,backupRetainUntil,now);
  const cap=Buffer.from(JSON.stringify(capsule));need(cap.length>0&&cap.length<=4096&&capsule?.trustHash===r4RecoveryTrustHash(trust.primary,trust.guardians)&&capsule.keyVersion===trust.primary.keyVersion,"capsule identity");
  stage="copy";
  const mappings=rows.map(r=>{const b=read(sourceReader,trust.primary,r.source,r.sourceRetainUntil),backup=put(backupWriter,trust.backup,r.source.key,b,now,backupRetainUntil);read(backupReader,trust.backup,backup,backupRetainUntil);return {...r,backup}});
  const capRow=put(backupWriter,trust.backup,"r4/evidence/"+sha256(cap)+"/recovery-capsule.json",cap,now,backupRetainUntil);
  read(backupReader,trust.backup,capRow,backupRetainUntil);
  const checkpoint={schemaVersion:1,fixtureOnly:true,decision:"NO_GO",trustHash:t,sequence:previous.sequence+1,previousHead:previous.head,createdAt:now,retainUntil,backupRetainUntil,publicPin,encryptedPin,capsule:capRow,mappings};
  r4CheckpointBytes({trust,checkpoint,now});
  return result("r4_backup_fixture_staged",{checkpoint});
 }catch{return blocked(stage)}
}
// Read all exact backup versions before constructing a *local logical*
// replay adapter for original version IDs. Never claim the original cloud
// objects are available or that destination IDs equal source IDs.
function replayBackup({trust,reader,checkpoint:c,opener,now}){
 role(reader,trust.backup,"read");r4CheckpointBytes({trust,checkpoint:c,now});
 const copies=new Map(c.mappings.map(m=>[versionKey(m.source),{m,body:read(reader,trust.backup,m.backup,c.backupRetainUntil)}]));
 const seen=new Set(),get=q=>{const k=versionKey(q),x=copies.get(k);need(x,"missing mapped original version");seen.add(k);return x};
 const original=trust.primary.archiveTrust;
 const replay=Object.freeze({roleId:original.readerId,storeId:original.storeId,
  headVersion(q){const {m}=get(q);return {...m.source,storeId:original.storeId,mode:"COMPLIANCE",retainUntil:m.sourceRetainUntil,versioning:true,objectLockEnabled:true}},
  readVersion(q){return Buffer.from(get(q).body)}
 });
 const p=reviewR4Archive({trust:original,reader:replay,pin:c.publicPin,now}),e=reviewR4EncryptedFixture({trust:trust.primary,reader:replay,opener,pin:c.encryptedPin,now});
 need(p.classification==="r4_locked_fixture_review_only"&&e.classification==="r4_encrypted_fixture_review_only"&&seen.size===copies.size,"complete original replay");
 return {publicObjects:p.objectCount,encryptedObjects:e.objectCount,workflowCount:p.workflowCount,stageCount:p.stageCount,mappedVersions:seen.size};
}
export function publishR4BackupCheckpoint({trust,backupWriter,backupReader,opener,envelope,previous,now}={}){
 try{
  anchor(previous);role(backupWriter,trust.backup,"put");const head=verifyCheckpoint(trust,envelope,now),c=envelope.checkpoint;
  need(c.sequence===previous.sequence+1&&c.previousHead===previous.head&&c.createdAt===now,"stale checkpoint parent");
  replayBackup({trust,reader:backupReader,checkpoint:c,opener,now});
  read(backupReader,trust.backup,c.capsule,c.backupRetainUntil);
  const body=Buffer.from(JSON.stringify(envelope)),r=put(backupWriter,trust.backup,"r4/manifest/"+sha256(body)+"/backup-checkpoint.json",body,now,c.backupRetainUntil);
  read(backupReader,trust.backup,r,c.backupRetainUntil);
  return result("r4_backup_checkpoint_published",{pin:{...r,sequence:c.sequence,head,retainUntil:c.backupRetainUntil},anchor:{sequence:c.sequence,head}});
 }catch{return blocked("checkpoint_publish")}
}
function loadCheckpoint({trust,backupReader,pin:p,expected,now}){
 anchor(expected);role(backupReader,trust.backup,"read");
 exact(p,["key","versionId","size","sha256","sequence","head","retainUntil"]);
 need(p.sequence===expected.sequence&&p.head===expected.head&&p.key==="r4/manifest/"+p.sha256+"/backup-checkpoint.json"&&Number.isSafeInteger(p.retainUntil)&&now<p.retainUntil,"stale checkpoint pin");
 const body=read(backupReader,trust.backup,strip(p),p.retainUntil),envelope=JSON.parse(body.toString("utf8")),head=verifyCheckpoint(trust,envelope,now),c=envelope.checkpoint;
 need(head===expected.head&&c.sequence===expected.sequence&&c.backupRetainUntil===p.retainUntil,"checkpoint substitution");
 const capsule=JSON.parse(read(backupReader,trust.backup,c.capsule,c.backupRetainUntil).toString("utf8"));
 need(capsule?.trustHash===r4RecoveryTrustHash(trust.primary,trust.guardians)&&capsule.keyVersion===trust.primary.keyVersion,"capsule identity");
 return {c,capsule,head};
}
// Obtain only encrypted recovery capsule and its exact signed checkpoint
// binding for guardian approval. No raw key or plaintext returned.
export function inspectR4BackupRecovery({trust,backupReader,pin,expected,now}={}){
 try{const {c,capsule,head}=loadCheckpoint({trust,backupReader,pin,expected,now});return result("r4_recovery_capsule_review_only",{capsule,capsuleHash:c.capsule.sha256,checkpointHash:head,sequence:c.sequence,publicPin:structuredClone(c.publicPin),encryptedPin:structuredClone(c.encryptedPin)})}catch{return blocked("checkpoint")}
}
export function restoreR4Backup({trust,backupReader,pin,expected,opener,now}={}){
 try{
  const {c,head}=loadCheckpoint({trust,backupReader,pin,expected,now});
  const r=replayBackup({trust,reader:backupReader,checkpoint:c,opener,now});
  return result("r4_backup_fixture_recovered",{...r,checkpointHash:head,sequence:c.sequence,fixtureExactVersionReplayMatched:true});
 }catch{return blocked("restore")}
}
