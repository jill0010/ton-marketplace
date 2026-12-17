// R4 A: exact previously accepted public repository evidence, not live
// customer archives. Detached fixture signatures; no production authority.
import {createHash,createPublicKey,verify} from "node:crypto";
export const R4_BASELINE="b9abc2aec49c297456e793be46c5f7e8ba7c7434";
export const R4_PINS=Object.freeze([
  {
    "path": "docs/operations/V4_OFFCHAIN_P3_7_FINAL_NO_GO.md",
    "blobSha": "1cd0d9e9c7e954ad1d3a381e725824a3a9a2f0d4",
    "size": 4296
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json",
    "blobSha": "9b55d0f157f48fbaec65848aadc5f4e87318a11b",
    "size": 604
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_P3_ACCEPTANCE_ARCHIVE.md",
    "blobSha": "c4d298dd891df6b6ef573d2ebbfc4b02fc294492",
    "size": 12170
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_P3_ACCEPTANCE_EVIDENCE.json",
    "blobSha": "e88419a35555ff04dcf72cb7579e84813c8d7aa0",
    "size": 10283
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R1_ACCEPTANCE_ARCHIVE.md",
    "blobSha": "5e9bfcd83af23cb52439fb6448e45b24c04b8642",
    "size": 3682
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R1_ACCEPTANCE_EVIDENCE.json",
    "blobSha": "5d2230ada9a78ed72d20d72ebbf262af0305913f",
    "size": 3490
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R1_FINAL_NO_GO.md",
    "blobSha": "06a4b224b957634eed5888fa4e9cdf19bf82a84f",
    "size": 3167
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R2_ACCEPTANCE_ARCHIVE.md",
    "blobSha": "2138ae1ac49252a6047d6175667decd82a9588a1",
    "size": 3460
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R2_ACCEPTANCE_EVIDENCE.json",
    "blobSha": "7f22ceb5f45dc26d761774b2af379b3b32ed252a",
    "size": 4640
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R2_FINAL_NO_GO.md",
    "blobSha": "1f7f66f370906c1a9df11176dafe474a3a7c5e8a",
    "size": 4190
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R3_ACCEPTANCE_ARCHIVE.md",
    "blobSha": "c831863769276750d21c7fdf51ac79fd430a8eae",
    "size": 3432
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R3_ACCEPTANCE_EVIDENCE.json",
    "blobSha": "6082ac0e20c11ebb75906d670397ad74f1008e52",
    "size": 4853
  },
  {
    "path": "docs/operations/V4_OFFCHAIN_R3_FINAL_NO_GO.md",
    "blobSha": "89d783b7becb3e243646accafad4423c88221f3d",
    "size": 3412
  }
].map(Object.freeze));
const need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
export const sha256=b=>createHash("sha256").update(b).digest("hex");
const blob=b=>createHash("sha1").update(Buffer.from("blob "+b.length+"\0")).update(b).digest("hex");
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const pack=x=>Buffer.from(JSON.stringify(x));
const phases=[["P3","1955165dd70a3d770879b0a6265b3e0f2913b322",11],["R1","9e01108cdb4b0262d2ee6918ea52108eab68f8df",5],["R2","a424511d664c5e7b322ba62f1a73aa19a3e13349",6],["R3","7b4758024bde19615b814f2c28eea885a9f8ff79",6]];
const blockers=["native_positive_chain_proof","independent_live_signer_custody","independent_telegram_observer_services","physical_wallet_device_acceptance","immutable_external_archive_and_restore","production_permissions_and_runtime_flags","p2_4_contract_release_prerequisites","independent_final_security_review"];
export const r4Flags=Object.freeze({fixtureOnly:true,decision:"NO_GO",realPaymentEnabled:false,realTradeEnabled:false,productionVerified:false,maySign:false,mayBroadcast:false,mayTransferOwnership:false,mayMarkPaid:false,paymentConfirmed:false,mayNotifyDelivery:false,realOrderCreated:false,refundAuthorized:false,mayMigrate:false,immutableExternalArchiveVerified:false,productionStoragePermissionsVerified:false,externalRestoreVerified:false});
export const minRetention=365*86400,maxRetention=10*365*86400;
function noGo(x){need(x.decision==="NO_GO"&&x.realPaymentEnabled===false&&x.realTradeEnabled===false&&x.productionVerified===false,"release decision");exact(x.blockers,blockers);need(Object.values(x.blockers).every(v=>v==="not_verified"),"release blockers")}
export function inspectR4SourceFiles(files){
 exact(files,R4_PINS.map(p=>p.path));
 const rows=R4_PINS.map(p=>{const b=files[p.path];need(Buffer.isBuffer(b)&&b.length===p.size&&blob(b)===p.blobSha,"pinned blob mismatch");return {...p,sha256:sha256(b)}});
 noGo(JSON.parse(files["docs/operations/V4_OFFCHAIN_P3_7_RELEASE_BLOCKERS.json"].toString("utf8")));
 const runs=new Set();
 for(const [phase,commit,count] of phases){
  const a=JSON.parse(files["docs/operations/V4_OFFCHAIN_"+phase+"_ACCEPTANCE_EVIDENCE.json"].toString("utf8"));
  noGo(a);need(a.repository==="jill0010/ton-marketplace"&&a.branch==="feature/v4-unified"&&a.acceptedCandidateCommit===commit&&a.candidateCi==="passed"&&a.stages.length===count&&a.stages.at(-1).commit===commit,"stage record");
  for(const s of a.stages){
   need(/^[a-f0-9]{40}$/.test(s.commit),"commit");
   const ws=phase==="R1"?[{id:s.runId,conclusion:s.conclusion,url:s.url}]:s.workflows;
   need(Array.isArray(ws)&&ws.length>0,"workflows");
   for(const w of ws){const id=w.id??w.runId;need(Number.isSafeInteger(id)&&id>0&&!runs.has(id)&&w.conclusion==="success"&&(phase==="R1"||w.status==="completed")&&w.url==="https://github.com/jill0010/ton-marketplace/actions/runs/"+id,"workflow evidence");runs.add(id)}
  }
 }
 return {rows,stageCount:28,workflowCount:runs.size};
}
export function inspectR4Trust(t){
 exact(t,["fixtureOnly","storeId","writerId","readerId","adminId","manifestKey","reviewKey"]);
 need(t.fixtureOnly===true&&[t.storeId,t.writerId,t.readerId,t.adminId].every(x=>typeof x==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(x))&&new Set([t.storeId,t.writerId,t.readerId,t.adminId]).size===4&&hex(t.manifestKey)&&hex(t.reviewKey)&&t.manifestKey!==t.reviewKey,"fixture role pins");
 return sha256(pack(["freegment:r4:fixture-trust:v1",t.storeId,t.writerId,t.readerId,t.adminId,t.manifestKey,t.reviewKey]));
}
export function objectKey(path,sha){need(R4_PINS.some(p=>p.path===path)&&hex(sha),"object key");return "r4/evidence/"+sha+"/"+path.split("/").at(-1)}
export function checkR4Retention(createdAt,retainUntil,now){
 need(Number.isSafeInteger(createdAt)&&createdAt>0&&Number.isSafeInteger(retainUntil)&&retainUntil-createdAt>=minRetention&&retainUntil-createdAt<=maxRetention&&Number.isSafeInteger(now)&&createdAt<=now&&now<retainUntil,"retention bounds");
}
function rowFields(r){
 exact(r,["path","blobSha","size","sha256","key","versionId"]);
 need(hex(r.sha256)&&r.key===objectKey(r.path,r.sha256)&&hex(r.versionId),"version identity");
 return [r.path,r.blobSha,r.size,r.sha256,r.key,r.versionId];
}
export function r4ManifestBytes({trust,manifest,now}){
 const trustHash=inspectR4Trust(trust);exact(manifest,["schemaVersion","fixtureOnly","baseline","decision","trustHash","storeId","createdAt","retainUntil","mode","objects"]);
 need(manifest.schemaVersion===1&&manifest.fixtureOnly===true&&manifest.baseline===R4_BASELINE&&manifest.decision==="NO_GO"&&manifest.trustHash===trustHash&&manifest.storeId===trust.storeId&&manifest.mode==="COMPLIANCE","manifest identity");
 checkR4Retention(manifest.createdAt,manifest.retainUntil,now);
 need(Array.isArray(manifest.objects)&&manifest.objects.length===R4_PINS.length,"manifest inventory");
 const rows=manifest.objects.map((r,i)=>{const p=R4_PINS[i];need(r.path===p.path&&r.blobSha===p.blobSha&&r.size===p.size,"manifest pin");return rowFields(r)});
 need(new Set(manifest.objects.map(x=>x.versionId)).size===rows.length,"version reuse");
 return pack(["freegment:r4:NON_EXECUTABLE:manifest:v1",1,trustHash,manifest.baseline,manifest.storeId,manifest.createdAt,manifest.retainUntil,manifest.mode,manifest.decision,rows]);
}
function signature(key,b,s){need(typeof s==="string"&&/^[a-f0-9]{128}$/.test(s)&&verify(null,b,createPublicKey({key:Buffer.from("302a300506032b6570032100"+key,"hex"),format:"der",type:"spki"}),Buffer.from(s,"hex")),"manifest signature")}
export function verifyR4SignedManifest({trust,envelope,now}){
 exact(envelope,["manifest","manifestSignature","reviewSignature"]);
 const bytes=r4ManifestBytes({trust,manifest:envelope.manifest,now});
 signature(trust.manifestKey,bytes,envelope.manifestSignature);
 const reviewBytes=r4ReviewBytes({trust,manifest:envelope.manifest,manifestSignature:envelope.manifestSignature,now});
 signature(trust.reviewKey,reviewBytes,envelope.reviewSignature);
 return sha256(pack([bytes.toString("hex"),envelope.manifestSignature,envelope.reviewSignature]));
}
export function r4ReviewBytes({trust,manifest,manifestSignature,now}){
 const b=r4ManifestBytes({trust,manifest,now});signature(trust.manifestKey,b,manifestSignature);
 return pack(["freegment:r4:NON_EXECUTABLE:independent-review:v1",sha256(b),manifestSignature]);
}
