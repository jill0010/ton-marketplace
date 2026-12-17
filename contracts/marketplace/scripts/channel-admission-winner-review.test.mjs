import test from "node:test";
import assert from "node:assert/strict";
import {Address,Dictionary,beginCell,storeAccount} from "@ton/core";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {inspectWinnerAccount,reviewWinnerSettlement as review,reviewWinnerReopening as reopen,reviewWinnerBatch as batch} from "./channel-admission-winner-review.mjs";
const h=n=>n.toString(16).padStart(64,"0"),addr=n=>Address.parseRaw("0:"+h(n)),now=1700090001;
const code=beginCell().storeUint(123,16).endCell();
function fixture(id=1,{rejected=false,unknown=false,feeBps=333}={}){
 const admission=addr(id+100),seller=addr(id+200),buyer=addr(id+300),payer=addr(id+400),asset=h(id+500),price=1000000001n,reserve=200000000n,total=price+reserve;
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));[1n,2n,3n].forEach((k,i)=>keys.set(i,k));
 const terms=beginCell().storeUint(0x43414131,32).storeInt(-3,32).storeAddress(admission).storeUint(BigInt("0x"+asset),256).storeUint(1,64).storeBit(true).storeRef(beginCell().storeAddress(seller).storeCoins(price).storeCoins(reserve).storeUint(feeBps,16).endCell()).endCell();
 const w=beginCell().storeAddress(buyer).storeUint(id,128).storeUint(BigInt("0x"+h(id+600)),256).storeCoins(total).storeUint(0,8).endCell();
 const rs=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()),pr=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()),ce=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Bool());
 const ramount=rejected?1200000000n:0n,held=ramount;
 let rows=[],records=[{messageHash:h(id+1000),transactionHash:h(id+2000),sender:buyer.toRawString(),destination:admission.toRawString(),amountNano:String(total),kind:"accepted"}];
 if(rejected){const r=beginCell().storeAddress(payer).storeUint(99,128).storeUint(99,256).storeCoins(ramount).storeUint(1,8).endCell();rs.set(1n,r);const m={messageHash:h(id+3000),transactionHash:h(id+4000),sender:payer.toRawString(),destination:admission.toRawString(),amountNano:String(ramount),kind:"rejected"};records.push(m);rows.push({index:"1",payer:m.sender,receiptHash:r.hash().toString("hex"),messageHash:m.messageHash,transactionHash:m.transactionHash,amountNano:m.amountNano,reason:1})}
 const ledger=beginCell().storeDict(rs).storeDict(pr).storeDict(ce).storeCoins(held).storeCoins(0).storeCoins(0).storeCoins(0).endCell();
 const data=beginCell().storeUint(BigInt("0x"+asset),256).storeInt(-3,32).storeDict(keys).storeUint(1,64).storeBit(false).storeRef(terms).storeRef(w).storeUint(1700000000,64).storeCoins(total).storeCoins(ramount).storeUint(rejected?1:0,64).storeRef(ledger).endCell();
 const balance=total+held+200000000n+(unknown?1000n:0n);
 const account={addr:admission,storageStats:{used:{cells:1n,bits:1n},storageExtra:null,lastPaid:1700000000,duePayment:null},storage:{lastTransLt:1n,balance:{coins:balance},state:{type:"active",state:{code,data}}}};
 const root=beginCell().storeBit(true).store(storeAccount(account)).endCell(),accountBoc=root.toBoc(),pin={networkGlobalId:-3,admission:admission.toRawString(),assetCommitment:asset,stateHash:root.hash().toString("hex"),codeHash:code.hash().toString("hex")};
 const inbounds=records.map(({kind,...m})=>m);if(unknown)inbounds.push({messageHash:h(id+5000),transactionHash:h(id+6000),sender:payer.toRawString(),destination:pin.admission,amountNano:"1000"});
 const snapshot={...pin,head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),acceptedPrincipal:String(total),rejectedPrincipal:String(ramount),rejectedCount:String(rows.length),balanceNano:String(balance),accounting:{held:String(held),inFlight:"0",paid:"0",deficit:"0"},receipts:rows,records,inbounds};
 const decision={...pin,snapshotHash:reviewAdmissionFundsRecovery(snapshot).snapshotHash,epoch:"1",orderId:id.toString(16).padStart(32,"0"),receiptHash:w.hash().toString("hex"),quoteHash:h(id+600),termsHash:terms.hash().toString("hex"),evidenceHash:h(id+7000),expiresAt:now+300,outcome:"delivery_review",ownership:"recipient_owner",costsNano:"10000001"};
 return {accountBoc,pin,snapshot,openingOperatingNano:"200000000",decision,now};
}
const deny=r=>{for(const k of ["maySettle","mayReopen","mayBroadcast","maySign","paymentConfirmed","realOrderCreated","refundAuthorized","mayMigrate","independentProofVerified","productionReady"])assert.equal(r[k],false,k)};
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
