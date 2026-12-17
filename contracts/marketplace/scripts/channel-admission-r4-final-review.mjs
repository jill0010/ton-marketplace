// R4 final fixture review. One entry point ties authenticated backup reads,
// independently retained pins and dual guardian approval to actual AEAD
// recovery. No live cloud access, payments or production authorization.
import {sha256,R4_BASELINE} from "./channel-admission-r4-evidence-manifest.mjs";
import {createR4AuthenticatedStorage,verifyR4Detached,r4BFlags} from "./channel-admission-r4-storage-receipts.mjs";
import {inspectR4BackupRecovery,restoreR4Backup} from "./channel-admission-r4-backup-recovery.mjs";
import {r4RecoveryApprovalBytes,recoverR4FixtureViaVault} from "./channel-admission-r4-encrypted-fixture.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const flags=Object.freeze({...r4BFlags,productionBackupVerified:false,productionKeyRecoveryVerified:false,externalCheckpointVerified:false,independentFinalSecurityReviewVerified:false});
const result=(classification,extra={})=>Object.freeze({classification,...extra,...flags});
const pinKeys=["key","versionId","size","sha256","envelopeHash","retainUntil"];
function samePin(a,b){exact(a,pinKeys);exact(b,pinKeys);return pinKeys.every(k=>a[k]===b[k])}
function checkInfo(info,expected,original){
 need(info.classification==="r4_recovery_capsule_review_only"&&info.checkpointHash===expected.head&&info.sequence===expected.sequence,"checkpoint unavailable");
 need(info.capsuleHash===original.capsuleHash&&samePin(info.publicPin,original.publicPin)&&samePin(info.encryptedPin,original.encryptedPin),"original archive substitution");
}
// original and expected must come from a separately trusted fixture capture,
// not be derived from the untrusted backup being restored. No external
// trusted anchor implementation is claimed by this API.
export function reviewR4FinalRecovery({trust,backupExchange,clock,pin,expected,original,vault,approval,signatures}={}){
 let stage="input",service;
 try{
  exact(original,["publicPin","encryptedPin","capsuleHash"]);
  need(hex(original.capsuleHash)&&typeof clock==="function"&&typeof backupExchange==="function","recovery inputs");
  const now=clock();need(Number.isSafeInteger(now)&&now>0,"clock");
  // Copy pins once so the transport cannot substitute caller input mid-read.
  const p=structuredClone(pin),a=structuredClone(expected),o=structuredClone(original),t=structuredClone(trust),ap=structuredClone(approval),sigs=structuredClone(signatures);
  stage="authenticated_storage";
  const {reader:backupReader}=createR4AuthenticatedStorage({trust:t.backup,exchange:backupExchange,clock});
  const args={trust:t,backupReader,pin:p,expected:a,now};
  stage="checkpoint";
  const info=inspectR4BackupRecovery(args);checkInfo(info,a,o);
  stage="guardian_approval";
  need(ap.capsuleHash===info.capsuleHash&&ap.checkpointHash===info.checkpointHash,"approval identity");
  const message=r4RecoveryApprovalBytes({trust:t.primary,guardians:t.guardians,approval:ap,now:clock()});
  need(Array.isArray(sigs)&&sigs.length===2,"two independent guardians");
  const seen=new Set();
  for(const s of sigs){exact(s,["index","signature"]);need([0,1].includes(s.index)&&!seen.has(s.index),"guardian identity");verifyR4Detached(t.guardians[s.index],message,s.signature);seen.add(s.index)}
  service=recoverR4FixtureViaVault(vault,{capsule:info.capsule,expectedCapsuleHash:o.capsuleHash,expectedCheckpointHash:a.head,approval:ap,signatures:sigs});
  need(service&&!("seal" in service)&&typeof service.open?.open==="function"&&typeof service.close==="function"&&!("exportKey" in service.open),"decrypt-only recovery");
  stage="restore";
  const replay=restoreR4Backup({...args,now:clock(),opener:service.open});
  need(replay.classification==="r4_backup_fixture_recovered"&&replay.checkpointHash===a.head&&replay.sequence===a.sequence&&replay.publicObjects===13&&replay.encryptedObjects===2&&replay.mappedVersions===17&&replay.stageCount===28&&replay.workflowCount===37,"incomplete archive");
  stage="recheck";
  checkInfo(inspectR4BackupRecovery({...args,now:clock()}),a,o);
  const record={baseline:R4_BASELINE,sequence:a.sequence,checkpointHash:a.head,publicManifestHash:o.publicPin.envelopeHash,encryptedManifestHash:o.encryptedPin.envelopeHash,capsuleHash:o.capsuleHash,publicObjects:replay.publicObjects,encryptedObjects:replay.encryptedObjects,mappedVersions:replay.mappedVersions,stageCount:replay.stageCount,workflowCount:replay.workflowCount};
  return result("r4_final_fixture_recovery_review_only",{record,reviewHash:sha256(Buffer.from(JSON.stringify(["freegment:r4:NON_EXECUTABLE:final-recovery-review:v1",record])))});
 }catch{return result("quarantined_r4_final_recovery",{stage})}
 finally{service?.close()}
}
