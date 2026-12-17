// Final R1 fixture integration, never a settlement or migration authorizer.
import {createHash} from "node:crypto";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {verifyFundsObservationPair,fundsSafetyFlags} from "./channel-admission-funds-evidence.mjs";
import {readFundsRecoveryReview} from "./channel-admission-funds-journal.mjs";
import {reviewAdmissionFeeBudget} from "./channel-admission-fee-budget.mjs";
import {reviewWinnerSettlement,reviewWinnerReopening} from "./channel-admission-winner-review.mjs";
const flags=Object.freeze({...fundsSafetyFlags,maySettle:false,mayReopen:false,liveFeeBoundsVerified:false,productionReady:false});
const deny=reason=>Object.freeze({classification:"quarantined_final_review",reason,...flags});
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function reviewFinalAdmissionFunds({directory,config,pin,packets,now,accountBoc,accountPin,snapshot,openingOperatingNano,events,decision,nextEpoch,finalCreditEvidenceHash}={}){
 try{
  const funds=reviewAdmissionFundsRecovery(snapshot);
  if(!funds.snapshotHash||funds.snapshotHash!==pin?.snapshotHash)return deny("snapshot_mismatch");
  if(["networkGlobalId","admission","assetCommitment","stateHash"].some(k=>accountPin?.[k]!==pin[k]))return deny("account_pin_mismatch");
  const signed=verifyFundsObservationPair({config,pin,packets,now});
  if(signed.classification!=="fixture_evidence_review_only")return deny("signature_evidence");
  const stored=readFundsRecoveryReview({directory,assetCommitment:pin.assetCommitment});
  if(stored.classification!=="persisted_review_only"||stored.evidenceHash!==signed.evidenceHash||stored.evidence.snapshotHash!==funds.snapshotHash)return deny("journal_evidence");
  const budget=reviewAdmissionFeeBudget({snapshot,openingOperatingNano,events});
  if(budget.classification!=="fee_budget_review_only")return deny("fee_budget");
  const used=new Set([...signed.evidence.claims.map(x=>x.hash),...signed.evidence.observers.map(x=>x.packetHash),signed.evidenceHash,stored.entryHash,funds.snapshotHash]);
  for(const e of events){
   for(const k of ["transactionHash","messageHash","fundingEvidenceHash","reviewEvidenceHash","creditEvidenceHash","dispatchHash"]){
    const h=e[k];if(h==null)continue;
    // dispatchHash intentionally repeats on dispatch/return/credit for one receipt.
    // Reserve it for cross-module decision checks, not another fee-trace validator.
    used.add(h);
   }
  }
  if(used.has(decision?.evidenceHash)||used.has(finalCreditEvidenceHash)||decision?.evidenceHash===finalCreditEvidenceHash)return deny("cross_module_evidence_replay");
  const settlement=reviewWinnerSettlement({accountBoc,pin:accountPin,snapshot,openingOperatingNano,decision,now});
  if(!settlement.planHash)return deny("winner_review");
  // The fee review may describe later events, but the winner parser reviewed
  // the opening BOC. Require a new independently pinned closing snapshot.
  const blockers=[...settlement.blockers];
  if(events.length>0)blockers.push("fresh_closing_account_required");
  const reopening=blockers.length?null:reviewWinnerReopening({settlement,previousPlanHash:settlement.planHash,nextEpoch,finalCreditEvidenceHash});
  if(!blockers.length&&reopening.classification!=="reopening_blocked_pending_finality")return deny("reopening_review");
  // Re-read to detect a conflict that arrived during review. No global lock is
  // held across the entire calculation, so this is not an authorization CAS.
  const last=readFundsRecoveryReview({directory,assetCommitment:pin.assetCommitment});
  if(last.classification!=="persisted_review_only"||last.entryHash!==stored.entryHash||last.evidenceHash!==stored.evidenceHash)return deny("journal_changed");
  const record={snapshotHash:funds.snapshotHash,evidenceHash:signed.evidenceHash,journalEntryHash:stored.entryHash,planHash:settlement.planHash,feeBudgetHash:hash(budget),blockers,reopening:reopening?.classification??"not_reviewable"};
  return Object.freeze({classification:blockers.length?"final_review_blocked":"final_fixture_review_only",record,reviewHash:hash(record),accounting:budget.accounting,exhausted:funds.exhausted,...flags});
 }catch{return deny("invalid_review")}
}
