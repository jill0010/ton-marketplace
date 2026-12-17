import test from "node:test";
import assert from "node:assert/strict";
import {Address,Dictionary,beginCell,storeAccount} from "@ton/core";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {inspectWinnerAccount,reviewWinnerSettlement as review,reviewWinnerReopening as reopen,reviewWinnerBatch as batch} from "./channel-admission-winner-review.mjs";
import {fixture} from "./channel-admission-winner-fixture.mjs";
const h=n=>n.toString(16).padStart(64,"0"),addr=n=>Address.parseRaw("0:"+h(n)),now=1700090001;
const deny=r=>{for(const k of ["maySettle","mayReopen","mayBroadcast","maySign","paymentConfirmed","realOrderCreated","refundAuthorized","mayMigrate","independentProofVerified","productionReady","liveFeeBoundsVerified"])assert.equal(r[k],false,k)};
test("exact funded account and deterministic fee rounding protect both parties",()=>{
 const f=fixture(),a=inspectWinnerAccount(f);assert.equal(a.epoch,"1");assert.equal(a.feeBps,333);
 const r=review(f);assert.equal(r.classification,"settlement_review_only");deny(r);
 assert.equal(r.plan.platformFeeNano,"33300000");assert.equal(r.plan.sellerNano,"966700001");assert.equal(r.plan.buyerNano,"189999999");assert.equal(r.plan.reserveCostNano,"10000001");
 assert.equal(["sellerNano","buyerNano","platformFeeNano","reserveCostNano"].reduce((n,k)=>n+BigInt(r.plan[k]),0n),BigInt(r.plan.principalNano));
 const c=review({...f,decision:{...f.decision,outcome:"cancel_review",ownership:"seller_owner"}});assert.equal(c.classification,"settlement_review_only");assert.equal(c.plan.sellerNano,"0");assert.equal(c.plan.platformFeeNano,"0");assert.equal(c.plan.buyerNano,"1190000000");deny(c);
});
test("wrong identity, costs, proof replay, time, winner trace and state fail closed",()=>{
 const f=fixture();
 for(const patch of [{epoch:"2"},{receiptHash:h(99)},{termsHash:h(99)},{orderId:"0".repeat(32)},{ownership:"seller_owner"},{costsNano:"200000001"},{expiresAt:now},{evidenceHash:f.snapshot.inbounds[0].messageHash},{networkGlobalId:-239}]){
  const r=review({...f,decision:{...f.decision,...patch}});assert.equal(r.classification,"quarantined_winner_review");deny(r);
 }
 const early=1700000100;assert.equal(review({...f,now:early,decision:{...f.decision,outcome:"cancel_review",ownership:"seller_owner",expiresAt:early+300}}).classification,"quarantined_winner_review");
 assert.equal(review({...f,pin:{...f.pin,stateHash:h(99)}}).classification,"quarantined_winner_review");
 const s={...f.snapshot,records:f.snapshot.records.map(x=>({...x,sender:addr(999).toRawString()})),inbounds:f.snapshot.inbounds.map(x=>({...x,sender:addr(999).toRawString()}))};
 assert.equal(review({...f,snapshot:s,decision:{...f.decision,snapshotHash:reviewAdmissionFundsRecovery(s).snapshotHash}}).classification,"quarantined_winner_review");
});
test("unresolved liabilities and unknown money block settlement; reopening never authorizes",()=>{
 for(const opts of [{rejected:true},{unknown:true}]){const r=review(fixture(1,opts));assert.equal(r.classification,"settlement_blocked_review");deny(r);assert.equal(reopen({settlement:r,previousPlanHash:r.planHash,nextEpoch:"2",finalCreditEvidenceHash:h(999)}).classification,"quarantined_winner_review")}
 const r=review(fixture()),q=reopen({settlement:r,previousPlanHash:r.planHash,nextEpoch:"2",finalCreditEvidenceHash:h(999)});assert.equal(q.classification,"reopening_blocked_pending_finality");deny(q);
 assert.equal(reopen({settlement:r,previousPlanHash:r.planHash,nextEpoch:"3",finalCreditEvidenceHash:h(999)}).classification,"quarantined_winner_review");
});
test("cross-order reuse quarantines both assets; duplicate order/asset denied",()=>{
 const a=fixture(1),b=fixture(2),c=fixture(3);
 const rr=batch([a,{...b,decision:{...b.decision,evidenceHash:a.decision.evidenceHash}},c]);
 assert.deepEqual(rr.map(x=>x.classification),["quarantined_cross_order_conflict","quarantined_cross_order_conflict","settlement_review_only"]);rr.forEach(deny);
 assert.ok(batch([a,a]).every(x=>x.classification==="quarantined_cross_order_conflict"));
});
