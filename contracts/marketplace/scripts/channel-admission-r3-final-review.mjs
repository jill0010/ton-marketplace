// R3 final: non-executable joint review of independently verified fixture
// signing and observer transcripts. Never proof of actual channel delivery.
import {createHash} from "node:crypto";
import {inspectR3FinalSignerSnapshot} from "./channel-admission-r3-key-lifecycle.mjs";
import {inspectTelegramPolicy,inspectTelegramRequest,verifyR3TelegramPair,telegramFlags} from "./channel-admission-r3-telegram-observers.mjs";
import {inspectR3TelegramSnapshot} from "./channel-admission-r3-telegram-journal.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const flags=Object.freeze({...telegramFlags,distributedLedgerVerified:false,productionKeyLifecycleVerified:false,externalHeadAnchorVerified:false,independentFinalSecurityReviewVerified:false,liveCrossServiceAtomicityVerified:false,mayMigrate:false});
const result=(classification,extra={})=>Object.freeze({classification,...extra,decision:"NO_GO",...flags});
const gaps=Object.freeze(["independent_live_signer_custody","independent_telegram_observer_services","authenticated_encrypted_transport","distributed_atomic_claims_and_revocation","external_immutable_archive","native_positive_chain_proof","independent_final_security_review"]);
// Bind all Telegram request identity fields via its verified digest and
// both complete signed observations via the evidence digest. This is a
// dedicated fixture commitment in quoteHash, not a real executable quote.
export function r3FinalObservationCommitment({telegramPolicy,telegramRequest,packets,now}={}){
 const v=verifyR3TelegramPair({policy:telegramPolicy,request:telegramRequest,packets,now});
 need(v.classification==="telegram_fixture_pair_review_only","ownership unresolved");
 return hash(["freegment:r3:NON_EXECUTABLE:joint-observation:v1",telegramPolicy.lifecycleHead,telegramPolicy.keyVersion,v.requestHash,v.evidenceHash]);
}
export function reviewR3FinalFixture({lifecycleDirectory,trust,expectedHead,version,signerRequest,exchanges,telegramDirectory,telegramPolicy,telegramRequest,packets,expectedJournalHead,now}={}){
 let stage="input";
 try{
  need(hex(expectedHead)&&hex(expectedJournalHead)&&Number.isSafeInteger(now)&&telegramPolicy.lifecycleHead===expectedHead&&telegramPolicy.keyVersion===version,"version pins");
  const tp=inspectTelegramPolicy(telegramPolicy),requestHash=inspectTelegramRequest(telegramPolicy,telegramRequest,now);
  need(signerRequest.reviewId===telegramRequest.reviewId&&signerRequest.issuedAt>=telegramRequest.issuedAt&&telegramRequest.expiresAt>=signerRequest.issuedAt,"same review and time");
  stage="observation";
  const v=verifyR3TelegramPair({policy:telegramPolicy,request:telegramRequest,packets,now});
  need(v.classification==="telegram_fixture_pair_review_only","ownership conflict");
  need(signerRequest.quoteHash===r3FinalObservationCommitment({telegramPolicy,telegramRequest,packets,now}),"observation commitment");
  stage="journal";
  const snapshot=()=>inspectR3TelegramSnapshot({directory:telegramDirectory,policy:telegramPolicy,requestHash});
  const j=snapshot();
  const checkJournal=x=>need(x.classification==="telegram_snapshot_review_only"&&x.journalHead===expectedJournalHead&&x.projection.classification==="persisted_telegram_fixture_review_only"&&x.projection.evidenceHash===v.evidenceHash&&x.projection.observedOutcome===v.observedOutcome,"missing/conflicting journal or stale head");
  checkJournal(j);
  stage="signer";
  const signer=()=>inspectR3FinalSignerSnapshot({directory:lifecycleDirectory,trust,expectedHead,version,request:signerRequest,exchanges,now});
  const s=signer();
  need(s.classification==="final_signer_snapshot_review_only","inactive or incomplete signer");
  need(telegramRequest.issuedAt>=s.activeAt&&v.records.every(x=>x.observedAt<=signerRequest.issuedAt),"observation order");
  stage="role_isolation";
  need(tp.observers.every(o=>!s.usedRoleKeys.includes(o.publicKey)&&!s.sourceIds.includes(o.sourceId)),"observer overlaps signing roles");
  const observationIds=exchanges.map(x=>x.sourcePacket.observation.observationId);
  need(v.records.every(x=>!observationIds.includes(x.observationId)),"cross-domain observation reuse");
  // Re-read both snapshots before returning. Not a distributed transaction:
  // a later mutation/revocation invalidates current review, not history.
  stage="recheck";checkJournal(snapshot());
  const again=signer();need(again.classification===s.classification&&again.head===s.head&&again.ledgerHead===s.ledgerHead&&again.transcriptHash===s.transcriptHash,"signer changed");
  const record={version,lifecycleHead:s.head,signerLedgerHead:s.ledgerHead,signerRequestHash:s.requestHash,transcriptHash:s.transcriptHash,telegramJournalHead:j.journalHead,telegramRequestHash:requestHash,telegramEvidenceHash:v.evidenceHash,observedOutcome:v.observedOutcome};
  return result("r3_joint_fixture_review_only",{record,reviewHash:hash(["freegment:r3:joint-review:v1",record]),remainingGaps:[...gaps]});
 }catch{return result("quarantined_r3_joint_review",{stage})}
}
