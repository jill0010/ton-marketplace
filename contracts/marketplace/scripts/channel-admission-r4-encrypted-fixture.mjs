// R4 B: synthetic sensitive evidence only, envelope encryption under a
// separate in-memory key-service fixture. Never import production secrets.
import {randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {sha256,checkR4Retention} from "./channel-admission-r4-evidence-manifest.mjs";
import {inspectR4StorageTrust,r4BFlags,verifyR4Detached} from "./channel-admission-r4-storage-receipts.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const bytes=(domain,...x)=>Buffer.from(JSON.stringify(["freegment:r4:NON_EXECUTABLE:"+domain+":v1",...x]));
const result=(classification,extra={})=>Object.freeze({classification,...extra,...r4BFlags});
const blocked=stage=>result("quarantined_r4_encrypted_archive",{stage});
const labels=["fixture_session","fixture_observer"];
function contextBytes(trust,c,now){
 const t=inspectR4StorageTrust(trust);exact(c,["fixtureOnly","batchId","label","createdAt","retainUntil","keyVersion","keyServiceId","trustHash"]);
 need(c.fixtureOnly===true&&hex(c.batchId)&&labels.includes(c.label)&&c.keyVersion===trust.keyVersion&&c.keyServiceId===trust.keyServiceId&&c.trustHash===t,"encryption context");
 checkR4Retention(c.createdAt,c.retainUntil,now);
 return bytes("encryption-context",t,c.batchId,c.label,c.createdAt,c.retainUntil,c.keyServiceId,c.keyVersion);
}
function validPlain(c,p){
 // Deliberately accept only small synthetic fixtures, not arbitrary files.
 exact(p,["fixtureOnly","label","sample"]);
 need(p.fixtureOnly===true&&p.label===c.label&&typeof p.sample==="string"&&/^SYNTHETIC_[A-Z0-9_]{1,256}$/.test(p.sample),"synthetic evidence only");
}
function encode(key,iv,aad,plain){
 const c=createCipheriv("aes-256-gcm",key,iv,{authTagLength:16});c.setAAD(aad);
 return {ciphertext:Buffer.concat([c.update(plain),c.final()]).toString("hex"),tag:c.getAuthTag().toString("hex")};
}
function decode(key,iv,aad,ciphertext,tag){
 need(typeof ciphertext==="string"&&/^(?:[a-f0-9]{2})+$/.test(ciphertext)&&ciphertext.length<=8192&&typeof tag==="string"&&/^[a-f0-9]{32}$/.test(tag),"ciphertext bounds");
 const d=createDecipheriv("aes-256-gcm",key,iv,{authTagLength:16});d.setAAD(aad);d.setAuthTag(Buffer.from(tag,"hex"));
 return Buffer.concat([d.update(Buffer.from(ciphertext,"hex")),d.final()]);
}
export function createR4FixtureKeyService({trust,clock}){
 inspectR4StorageTrust(trust);return buildKeyService({trust,clock,kek:randomBytes(32)});
}
function buildKeyService({trust,clock,kek,readOnly=false}){
 inspectR4StorageTrust(trust);const used=new Set();let closed=false;
 function iv(){need(!closed&&used.size<8192,"key service unavailable");let b;do{b=randomBytes(12)}while(used.has(b.toString("hex")));used.add(b.toString("hex"));return b}
 const seal=Object.freeze({roleId:trust.sealRoleId,keyServiceId:trust.keyServiceId,keyVersion:trust.keyVersion,seal(context,plain){
  need(!closed,"key service closed");const aad=contextBytes(trust,context,clock());validPlain(context,plain);
  const dek=randomBytes(32),dataIv=iv(),wrapIv=iv(),p=Buffer.from(JSON.stringify(plain));
  try{
   const data=encode(dek,dataIv,aad,p),wrapped=encode(kek,wrapIv,bytes("dek-wrap",sha256(aad),dataIv.toString("hex")),dek);
   return {schemaVersion:1,algorithm:"AES-256-GCM",context:structuredClone(context),dataIv:dataIv.toString("hex"),wrapIv:wrapIv.toString("hex"),ciphertext:data.ciphertext,dataTag:data.tag,wrappedKey:wrapped.ciphertext,wrapTag:wrapped.tag};
  }finally{dek.fill(0);p.fill(0)}
 }});
 const open=Object.freeze({roleId:trust.openRoleId,keyServiceId:trust.keyServiceId,keyVersion:trust.keyVersion,open(context,e){
  need(!closed,"key service closed");const aad=contextBytes(trust,context,clock());
  exact(e,["schemaVersion","algorithm","context","dataIv","wrapIv","ciphertext","dataTag","wrappedKey","wrapTag"]);
  need(e.schemaVersion===1&&e.algorithm==="AES-256-GCM"&&contextBytes(trust,e.context,clock()).equals(aad)&&[e.dataIv,e.wrapIv].every(x=>typeof x==="string"&&/^[a-f0-9]{24}$/.test(x))&&e.dataIv!==e.wrapIv&&typeof e.wrappedKey==="string"&&/^[a-f0-9]{64}$/.test(e.wrappedKey),"cipher envelope");
  const dek=decode(kek,Buffer.from(e.wrapIv,"hex"),bytes("dek-wrap",sha256(aad),e.dataIv),e.wrappedKey,e.wrapTag);
  let p;try{need(dek.length===32,"wrapped key");p=decode(dek,Buffer.from(e.dataIv,"hex"),aad,e.ciphertext,e.dataTag);const out=JSON.parse(p.toString("utf8"));validPlain(context,out);return out}finally{dek.fill(0);p?.fill(0)}
 }});
 return Object.freeze({...(readOnly?{}:{seal}),open,close(){closed=true;kek.fill(0);used.clear()}});
}
function role(x,t,op){
 need(x?.roleId===(op==="seal"?t.sealRoleId:t.openRoleId)&&x.keyServiceId===t.keyServiceId&&x.keyVersion===t.keyVersion&&typeof x[op]==="function" ,"key role");
 // Opposite operation and raw key export not present.
 need(!((op==="seal"?"open":"seal") in x)&&!("exportKey" in x),"opposite key capability");
}

function storageRole(x,t,op){const a=t.archiveTrust;need(x?.storeId===a.storeId&&x.roleId===(op==="put"?a.writerId:a.readerId)&&typeof x[op==="put"?"putLockedObject":"readVersion"]==="function","storage role");if(op==="read")need(typeof x.headVersion==="function"&&!("putLockedObject" in x),"read only");else need(!("readVersion" in x)&&!("headVersion" in x),"write only")}
function metadata(m,t,r,retainUntil){
 need(m&&m.storeId===t.archiveTrust.storeId&&m.key===r.key&&m.versionId===r.versionId&&hex(m.versionId)&&m.size===r.size&&m.sha256===r.sha256&&m.mode==="COMPLIANCE"&&m.versioning===true&&m.objectLockEnabled===true&&Number.isSafeInteger(m.retainUntil)&&m.retainUntil>=retainUntil,"exact version retention");
}
function checked(reader,t,r,retainUntil){
 const q={key:r.key,versionId:r.versionId};metadata(reader.headVersion(q),t,r,retainUntil);
 const b=reader.readVersion(q);need(Buffer.isBuffer(b)&&b.length===r.size&&sha256(b)===r.sha256,"cipher bytes");
 metadata(reader.headVersion(q),t,r,retainUntil);return b;
}
function put(writer,t,body,key,createdAt,retainUntil){
 const m=writer.putLockedObject({key,body,createdAt,retainUntil,mode:"COMPLIANCE"}),row={key,versionId:m.versionId,size:body.length,sha256:sha256(body)};
 metadata(m,t,row,retainUntil);return row;
}
function context(t,m,label){return {fixtureOnly:true,batchId:m.batchId,label,createdAt:m.createdAt,retainUntil:m.retainUntil,keyVersion:t.keyVersion,keyServiceId:t.keyServiceId,trustHash:inspectR4StorageTrust(t)}}
export function encryptedManifestBytes({trust,manifest:m,now}){
 exact(m,["schemaVersion","fixtureOnly","decision","trustHash","batchId","createdAt","retainUntil","objects"]);
 need(m.schemaVersion===1&&m.fixtureOnly===true&&m.decision==="NO_GO"&&m.trustHash===inspectR4StorageTrust(trust)&&hex(m.batchId),"encrypted manifest");
 checkR4Retention(m.createdAt,m.retainUntil,now);
 need(Array.isArray(m.objects)&&m.objects.length===2,"complete encrypted inventory");
 const rows=m.objects.map((r,i)=>{
  exact(r,["label","key","versionId","size","sha256"]);
  need(r.label===labels[i]&&hex(r.versionId)&&hex(r.sha256)&&Number.isSafeInteger(r.size)&&r.size>0&&r.size<=16384&&r.key==="r4/evidence/"+r.sha256+"/"+r.label+".enc.json","encrypted object identity");
  return [r.label,r.key,r.versionId,r.size,r.sha256];
 });
 need(m.objects[0].versionId!==m.objects[1].versionId&&m.objects[0].sha256!==m.objects[1].sha256,"cipher object reuse");
 return bytes("encrypted-manifest",m.trustHash,m.batchId,m.createdAt,m.retainUntil,m.decision,rows);
}
export function encryptedReviewBytes({trust,manifest,manifestSignature,now}){
 const b=encryptedManifestBytes({trust,manifest,now});verifyR4Detached(trust.archiveTrust.manifestKey,b,manifestSignature);
 return bytes("encrypted-manifest-review",sha256(b),manifestSignature);
}
function verifyEnvelope(trust,e,now){
 exact(e,["manifest","manifestSignature","reviewSignature"]);
 const b=encryptedReviewBytes({trust,manifest:e.manifest,manifestSignature:e.manifestSignature,now});
 verifyR4Detached(trust.archiveTrust.reviewKey,b,e.reviewSignature);return sha256(bytes("encrypted-envelope",sha256(b),e.reviewSignature));
}
export function stageR4EncryptedFixture({trust,writer,reader,sealer,batchId,fixtures,createdAt,retainUntil,now}={}){
 let stage="input";
 try{
  inspectR4StorageTrust(trust);storageRole(writer,trust,"put");storageRole(reader,trust,"read");role(sealer,trust,"seal");
  checkR4Retention(createdAt,retainUntil,now);need(createdAt===now&&hex(batchId),"batch identity");exact(fixtures,labels);
  const manifest={schemaVersion:1,fixtureOnly:true,decision:"NO_GO",trustHash:inspectR4StorageTrust(trust),batchId,createdAt,retainUntil,objects:[]};
  // Prevalidate all inputs before any write. Partial writes are intentionally
  // not removed or published; no manifest pin until all objects verified.
  for(const label of labels)validPlain(context(trust,manifest,label),fixtures[label]);
  stage="cipher_objects";
  for(const label of labels){
   const c=context(trust,manifest,label),e=sealer.seal(c,fixtures[label]),body=Buffer.from(JSON.stringify(e)),key="r4/evidence/"+sha256(body)+"/"+label+".enc.json";
   const row={label,...put(writer,trust,body,key,createdAt,retainUntil)};checked(reader,trust,row,retainUntil);manifest.objects.push(row);
  }
  encryptedManifestBytes({trust,manifest,now});
  return result("r4_encrypted_fixture_staged",{manifest});
 }catch{return blocked(stage)}
}
export function inspectR4EncryptedObjects({trust,reader,opener,manifest,now}={}){
 storageRole(reader,trust,"read");role(opener,trust,"open");encryptedManifestBytes({trust,manifest,now});
 for(const row of manifest.objects){
  const c=context(trust,manifest,row.label),e=JSON.parse(checked(reader,trust,row,manifest.retainUntil).toString("utf8"));
  validPlain(c,opener.open(c,e));
 }
 return {objectCount:manifest.objects.length};
}
export function publishR4EncryptedFixture({trust,writer,reader,opener,envelope,now}={}){
 try{
  storageRole(writer,trust,"put");const envelopeHash=verifyEnvelope(trust,envelope,now),m=envelope.manifest;
  need(m.createdAt===now,"publication time");inspectR4EncryptedObjects({trust,reader,opener,manifest:m,now});
  const body=Buffer.from(JSON.stringify(envelope)),key="r4/manifest/"+sha256(body)+"/encrypted-manifest.json";
  const row=put(writer,trust,body,key,m.createdAt,m.retainUntil);checked(reader,trust,row,m.retainUntil);
  return result("r4_encrypted_fixture_published",{pin:{...row,envelopeHash,retainUntil:m.retainUntil}});
 }catch{return blocked("manifest")}
}
export function reviewR4EncryptedFixture({trust,reader,opener,pin,now}={}){
 try{
  storageRole(reader,trust,"read");exact(pin,["key","versionId","size","sha256","envelopeHash","retainUntil"]);
  need(hex(pin.sha256)&&hex(pin.versionId)&&hex(pin.envelopeHash)&&pin.key==="r4/manifest/"+pin.sha256+"/encrypted-manifest.json"&&Number.isSafeInteger(pin.size)&&pin.size>0&&pin.size<=128*1024&&Number.isSafeInteger(now)&&Number.isSafeInteger(pin.retainUntil)&&now<pin.retainUntil,"manifest pin");
  const e=JSON.parse(checked(reader,trust,pin,pin.retainUntil).toString("utf8"));
  need(verifyEnvelope(trust,e,now)===pin.envelopeHash&&e.manifest.retainUntil===pin.retainUntil,"manifest identity");
  const r=inspectR4EncryptedObjects({trust,reader,opener,manifest:e.manifest,now});
  return result("r4_encrypted_fixture_review_only",{...r,manifestHash:pin.envelopeHash,fixtureCipherIntegrityMatched:true});
 }catch{return blocked("review")}
}

// Separate two-custodian escrow fixture. Two independently wrapped XOR
// shares, both approvals required; recovered service is DECRYPT ONLY to
// avoid reusing a historical KEK's nonce space. Vault itself is in memory.
function recoveryTrust(trust,guardians){
 const t=inspectR4StorageTrust(trust),a=trust.archiveTrust;
 need(Array.isArray(guardians)&&guardians.length===2&&guardians.every(hex)&&new Set([...guardians,a.manifestKey,a.reviewKey,trust.receiptKey]).size===5,"recovery guardian separation");
 return sha256(bytes("recovery-trust",t,guardians));
}
export function r4RecoveryApprovalBytes({trust,guardians,approval:a,now}){
 const t=recoveryTrust(trust,guardians);
 exact(a,["fixtureOnly","trustHash","capsuleHash","checkpointHash","nonce","issuedAt","expiresAt"]);
 need(a.fixtureOnly===true&&a.trustHash===t&&[a.capsuleHash,a.checkpointHash,a.nonce].every(hex)&&Number.isSafeInteger(now)&&Number.isSafeInteger(a.issuedAt)&&Number.isSafeInteger(a.expiresAt)&&a.issuedAt>0&&a.issuedAt<=now&&now<a.expiresAt&&a.expiresAt-a.issuedAt<=30,"recovery approval");
 return bytes("key-recovery-approval",t,a.capsuleHash,a.checkpointHash,a.nonce,a.issuedAt,a.expiresAt);
}
export function r4RecoveryTrustHash(trust,guardians){return recoveryTrust(trust,guardians)}
const fixtureRecoveryVaults=new WeakSet();
export function createR4FixtureRecoveryVault({trust,guardians,clock}){
 const trustHash=recoveryTrust(trust,guardians),wrapKeys=[randomBytes(32),randomBytes(32)],used=new Set();let closed=false,created=false;
 const xor=(a,b)=>Buffer.from(a.map((v,i)=>v^b[i]));
 function capsuleBytes(c){
  exact(c,["schemaVersion","fixtureOnly","trustHash","keyVersion","shares"]);
  need(c.schemaVersion===1&&c.fixtureOnly===true&&c.trustHash===trustHash&&c.keyVersion===trust.keyVersion&&Array.isArray(c.shares)&&c.shares.length===2,"recovery capsule");
  for(let i=0;i<2;i++){const s=c.shares[i];exact(s,["index","iv","ciphertext","tag"]);need(s.index===i&&/^[a-f0-9]{24}$/.test(s.iv)&&/^[a-f0-9]{64}$/.test(s.ciphertext)&&/^[a-f0-9]{32}$/.test(s.tag),"wrapped share")}
  return Buffer.from(JSON.stringify(c));
 }
 const vault=Object.freeze({
  create(){
   need(!closed&&!created,"one escrow key version");created=true;
   const kek=randomBytes(32),a=randomBytes(32),b=xor(kek,a),parts=[a,b];
   try{
    const shares=parts.map((part,index)=>{const iv=randomBytes(12),x=encode(wrapKeys[index],iv,bytes("escrow-share",trustHash,trust.keyVersion,index),part);return {index,iv:iv.toString("hex"),...x}});
    const capsule={schemaVersion:1,fixtureOnly:true,trustHash,keyVersion:trust.keyVersion,shares};
    const service=buildKeyService({trust,clock,kek:Buffer.from(kek)});
    return {service,capsule,capsuleHash:sha256(capsuleBytes(capsule))};
   }finally{kek.fill(0);a.fill(0);b.fill(0)}
  },
  recover({capsule,expectedCapsuleHash,expectedCheckpointHash,approval,signatures}){
   need(!closed&&hex(expectedCheckpointHash)&&hex(expectedCapsuleHash)&&sha256(capsuleBytes(capsule))===expectedCapsuleHash,"pinned capsule");
   need(approval.capsuleHash===expectedCapsuleHash&&approval.checkpointHash===expectedCheckpointHash&&!used.has(approval.nonce)&&used.size<1024,"recovery binding/replay");
   const msg=r4RecoveryApprovalBytes({trust,guardians,approval,now:clock()});
   need(Array.isArray(signatures)&&signatures.length===2,"two guardians");
   const seen=new Set();for(const s of signatures){exact(s,["index","signature"]);need([0,1].includes(s.index)&&!seen.has(s.index),"guardian index");verifyR4Detached(guardians[s.index],msg,s.signature);seen.add(s.index)}
   used.add(approval.nonce);
   let a,b,kek;try{
    const unwrap=(s,i)=>decode(wrapKeys[i],Buffer.from(s.iv,"hex"),bytes("escrow-share",trustHash,trust.keyVersion,i),s.ciphertext,s.tag);
    a=unwrap(capsule.shares[0],0);b=unwrap(capsule.shares[1],1);need(a.length===32&&b.length===32,"share size");kek=xor(a,b);
    return buildKeyService({trust,clock,kek:Buffer.from(kek),readOnly:true});
   }finally{a?.fill(0);b?.fill(0);kek?.fill(0)}
  },
  close(){closed=true;wrapKeys.forEach(k=>k.fill(0));used.clear()}
 });
 fixtureRecoveryVaults.add(vault);return vault;
}
// Only the local fixture vault implementation is accepted by the final
// adapter. This is not independent process or HSM attestation.
export function recoverR4FixtureViaVault(vault,args){
 need(fixtureRecoveryVaults.has(vault),"unrecognized fixture recovery vault");return vault.recover(args);
}
