// Explicit version-addressed external storage interface. R4 A only
// connects the simulated provider. No SDK credentials or production writes.
import {R4_BASELINE,inspectR4SourceFiles,inspectR4Trust,checkR4Retention,objectKey,sha256,r4ManifestBytes,verifyR4SignedManifest,r4Flags} from "./channel-admission-r4-evidence-manifest.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const result=(classification,extra={})=>Object.freeze({classification,...extra,...r4Flags});
const blocked=stage=>result("quarantined_r4_archive",{stage});
function writerRole(w,t){need(w?.roleId===t.writerId&&w.storeId===t.storeId&&typeof w.putLockedObject==="function"&&!["readVersion","headVersion","deleteVersion","shortenRetention"].some(k=>k in w),"writer capability")}
function readerRole(r,t){need(r?.roleId===t.readerId&&r.storeId===t.storeId&&typeof r.headVersion==="function"&&typeof r.readVersion==="function"&&!["putLockedObject","deleteVersion","shortenRetention","createLaterVersion"].some(k=>k in r),"reader capability")}
function metadata(m,t,r,retainUntil){
 need(m&&m.storeId===t.storeId&&m.key===r.key&&m.versionId===r.versionId&&hex(m.versionId)&&m.size===r.size&&m.sha256===r.sha256&&m.mode==="COMPLIANCE"&&m.versioning===true&&m.objectLockEnabled===true&&Number.isSafeInteger(m.retainUntil)&&m.retainUntil>=retainUntil,"object lock or version mismatch");
}
function checkedRead(reader,trust,r,retainUntil){
 const selector={key:r.key,versionId:r.versionId};metadata(reader.headVersion(selector),trust,r,retainUntil);
 const b=reader.readVersion(selector);need(Buffer.isBuffer(b)&&b.length===r.size&&sha256(b)===r.sha256,"stored bytes mismatch");
 metadata(reader.headVersion(selector),trust,r,retainUntil);return b;
}
export function stageR4Evidence({trust,writer,reader,files,createdAt,retainUntil,now}={}){
 let stage="input";
 try{
  const trustHash=inspectR4Trust(trust);writerRole(writer,trust);readerRole(reader,trust);checkR4Retention(createdAt,retainUntil,now);
  need(createdAt===now,"creation time");
  const {rows}=inspectR4SourceFiles(files);stage="objects";
  const objects=rows.map(r=>{const key=objectKey(r.path,r.sha256),body=Buffer.from(files[r.path]);const receipt=writer.putLockedObject({key,body,mode:"COMPLIANCE",createdAt,retainUntil});
   const row={...r,key,versionId:receipt.versionId};metadata(receipt,trust,row,retainUntil);checkedRead(reader,trust,row,retainUntil);return row});
  const manifest={schemaVersion:1,fixtureOnly:true,baseline:R4_BASELINE,decision:"NO_GO",trustHash,storeId:trust.storeId,createdAt,retainUntil,mode:"COMPLIANCE",objects};
  r4ManifestBytes({trust,manifest,now});
  return result("r4_fixture_objects_staged",{manifest});
 }catch{return blocked(stage)}
}
// The reader independently checks all exact versions before signing review.
export function inspectR4ManifestObjects({trust,reader,manifest,now}={}){
 readerRole(reader,trust);r4ManifestBytes({trust,manifest,now});
 const files=Object.fromEntries(manifest.objects.map(r=>[r.path,checkedRead(reader,trust,r,manifest.retainUntil)]));
 return inspectR4SourceFiles(files);
}
export function publishR4Manifest({trust,writer,reader,envelope,now}={}){
 let stage="manifest";
 try{
  writerRole(writer,trust);readerRole(reader,trust);
  const envelopeHash=verifyR4SignedManifest({trust,envelope,now}),m=envelope.manifest;
  need(now===m.createdAt,"fixture publication time");
  inspectR4ManifestObjects({trust,reader,manifest:m,now});stage="manifest_write";
  const body=Buffer.from(JSON.stringify(envelope)),sha=sha256(body),key="r4/manifest/"+sha+"/manifest.json";
  const receipt=writer.putLockedObject({key,body,mode:"COMPLIANCE",createdAt:now,retainUntil:m.retainUntil});
  const pin={key,versionId:receipt.versionId,size:body.length,sha256:sha,envelopeHash,retainUntil:m.retainUntil};
  metadata(receipt,trust,pin,m.retainUntil);checkedRead(reader,trust,pin,m.retainUntil);
  return result("r4_fixture_manifest_published",{pin});
 }catch{return blocked(stage)}
}
// Caller retains exact manifest version and digest out of band. A newer
// object version cannot replace the pinned one. Review only before expiry.
export function reviewR4Archive({trust,reader,pin,now}={}){
 let stage="manifest_pin";
 try{
  inspectR4Trust(trust);readerRole(reader,trust);
  need(pin&&Object.keys(pin).sort().join(",")==="envelopeHash,key,retainUntil,sha256,size,versionId"&&hex(pin.sha256)&&hex(pin.versionId)&&hex(pin.envelopeHash)&&pin.key==="r4/manifest/"+pin.sha256+"/manifest.json"&&Number.isSafeInteger(pin.size)&&pin.size>0&&pin.size<=128*1024&&Number.isSafeInteger(pin.retainUntil)&&Number.isSafeInteger(now)&&now<pin.retainUntil,"manifest pin");
  const b=checkedRead(reader,trust,pin,pin.retainUntil),envelope=JSON.parse(b.toString("utf8"));
  need(verifyR4SignedManifest({trust,envelope,now})===pin.envelopeHash&&envelope.manifest.retainUntil===pin.retainUntil,"signed manifest mismatch");
  stage="objects";const verified=inspectR4ManifestObjects({trust,reader,manifest:envelope.manifest,now});
  return result("r4_locked_fixture_review_only",{manifestHash:pin.envelopeHash,objectCount:verified.rows.length,stageCount:verified.stageCount,workflowCount:verified.workflowCount,fixtureRetentionMatched:true,fixtureManifestSignaturesMatched:true});
 }catch{return blocked(stage)}
}
