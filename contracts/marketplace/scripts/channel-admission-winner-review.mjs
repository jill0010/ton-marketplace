// R1 D: offline winner settlement and reopening review, no executable payload.
// Current ChannelAdmissionV1 cannot release a winner or reopen a funded asset.
import {Cell,Dictionary,loadAccount} from "@ton/core";
import {createHash} from "node:crypto";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {reviewAdmissionFeeBudget} from "./channel-admission-fee-budget.mjs";
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const raw=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&!/^0:0+$/.test(x);
const need=(v,m)=>{if(!v)throw Error(m)};
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const cellHash=x=>x.hash().toString("hex");
const n=x=>{need(typeof x==="string"&&/^(0|[1-9][0-9]{0,36})$/.test(x)&&BigInt(x)<(1n<<120n),"amount");return BigInt(x)};
const flags=Object.freeze({fixtureOnly:true,networkGlobalId:-3,mayBroadcast:false,maySign:false,paymentConfirmed:false,realOrderCreated:false,refundAuthorized:false,mayMigrate:false,maySettle:false,mayReopen:false,independentProofVerified:false,productionReady:false,liveFeeBoundsVerified:false});
const deny=()=>Object.freeze({classification:"quarantined_winner_review",...flags});
function receipt(c){
 const s=c.beginParse(),payer=s.loadAddress().toRawString(),orderId=s.loadUintBig(128).toString(16).padStart(32,"0"),quoteHash=s.loadUintBig(256).toString(16).padStart(64,"0"),amountNano=String(s.loadCoins()),reason=s.loadUint(8);s.endParse();
 need(raw(payer)&&!/^0+$/.test(orderId)&&hex(quoteHash),"receipt");
 return {payer,orderId,quoteHash,amountNano,reason,receiptHash:cellHash(c)};
}
// Decode actual account data layout; exact supplied account hash and code
// hash checked, but their live-chain provenance must be independently proved.
export function inspectWinnerAccount({accountBoc,pin}={}){
 need(pin?.networkGlobalId===-3&&raw(pin.admission)&&hex(pin.stateHash)&&hex(pin.codeHash)&&hex(pin.assetCommitment),"pin");
 need(Buffer.isBuffer(accountBoc)&&accountBoc.length>0&&accountBoc.length<=8*1024*1024,"boc");
 const roots=Cell.fromBoc(accountBoc);need(roots.length===1&&!roots[0].isExotic&&cellHash(roots[0])===pin.stateHash,"account hash");
 const a=roots[0].beginParse();need(a.loadBit(),"absent account");const account=loadAccount(a);a.endParse();
 need(account.addr.toRawString()===pin.admission&&account.storage.state.type==="active","account");
 const {code,data}=account.storage.state.state;need(code&&data&&!code.isExotic&&!data.isExotic&&cellHash(code)===pin.codeHash,"code");
 const s=data.beginParse(),asset=s.loadUintBig(256).toString(16).padStart(64,"0"),network=s.loadInt(32),keys=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256)),epoch=s.loadUintBig(64),listed=s.loadBit(),terms=s.loadRef(),winner=s.loadRef(),fundedAt=s.loadUintBig(64),accepted=s.loadCoins(),rejected=s.loadCoins(),count=s.loadUintBig(64),refunds=s.loadRef();s.endParse();
 need(asset===pin.assetCommitment&&network===-3&&epoch>0n&&!listed&&fundedAt>0n&&fundedAt<=BigInt(Number.MAX_SAFE_INTEGER)&&accepted>0n&&keys.size===3&&[0,1,2].every(i=>keys.has(i)&&keys.get(i)>0n)&&new Set([0,1,2].map(i=>String(keys.get(i)))).size===3,"funded account");
 const t=terms.beginParse();need(t.loadUint(32)===0x43414131&&t.loadInt(32)===-3&&t.loadAddress().toRawString()===pin.admission&&t.loadUintBig(256).toString(16).padStart(64,"0")===asset&&t.loadUintBig(64)===epoch&&t.loadBit(),"terms");
 const commercial=t.loadRef().beginParse();t.endParse();
 const seller=commercial.loadAddress().toRawString(),price=commercial.loadCoins(),reserve=commercial.loadCoins(),feeBps=commercial.loadUint(16);commercial.endParse();
 const w=receipt(winner);need(raw(seller)&&seller!==pin.admission&&w.payer!==seller&&w.payer!==pin.admission&&price>0n&&reserve===200000000n&&feeBps<=500&&w.reason===0&&n(w.amountNano)===accepted&&accepted===price+reserve,"winner terms");
 const r=refunds.beginParse(),receipts=r.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()),progress=r.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()),consumed=r.loadDict(Dictionary.Keys.BigUint(256),Dictionary.Values.Bool()),held=r.loadCoins(),inFlight=r.loadCoins(),paid=r.loadCoins(),deficit=r.loadCoins();r.endParse();
 need(count<=1000n&&BigInt(receipts.size)===count&&held+inFlight+paid+deficit===rejected,"refund ledger");
 const rows=[];
 for(let i=1n;i<=count;i++){
  need(receipts.has(i),"receipt gap");const x=receipt(receipts.get(i));need(x.reason>=1&&x.reason<=4,"rejected reason");
  let p={status:0,attempt:0,returnedNano:"0",dispatchHash:"0".repeat(64)};
  if(progress.has(i)){const v=progress.get(i).beginParse();p={status:v.loadUint(8),attempt:v.loadUint(8),returnedNano:String(v.loadCoins()),dispatchHash:v.loadUintBig(256).toString(16).padStart(64,"0")};v.endParse()}
  rows.push({index:String(i),...x,progress:p});
 }
 need(progress.keys().every(i=>receipts.has(i))&&consumed.size<=4000,"orphan progress");
 return Object.freeze({epoch:String(epoch),seller,priceNano:String(price),reserveNano:String(reserve),feeBps,termsHash:cellHash(terms),winner:w,fundedAt:Number(fundedAt),acceptedPrincipal:String(accepted),rejectedPrincipal:String(rejected),rejectedCount:String(count),balanceNano:String(account.storage.balance.coins),accounting:{held:String(held),inFlight:String(inFlight),paid:String(paid),deficit:String(deficit)},rows,consumedEvidence:consumed.keys().map(k=>k.toString(16).padStart(64,"0")).sort(),...flags});
}
export function reviewWinnerSettlement({accountBoc,pin,snapshot,openingOperatingNano,decision,now}={}){
 try{
  const a=inspectWinnerAccount({accountBoc,pin});
  for(const k of ["networkGlobalId","admission","stateHash","assetCommitment"])need(snapshot?.[k]===pin[k],"snapshot pin");
  for(const k of ["acceptedPrincipal","rejectedPrincipal","rejectedCount","balanceNano"])need(snapshot[k]===a[k],"snapshot accounting");
  for(const k of Object.keys(a.accounting))need(snapshot.accounting?.[k]===a.accounting[k],"ledger accounting");
  need(Array.isArray(snapshot.receipts)&&snapshot.receipts.length===a.rows.length,"receipt inventory");
  for(const x of a.rows){
   const y=snapshot.receipts.find(r=>r.index===x.index);need(y&&["payer","receiptHash","amountNano","reason"].every(k=>x[k]===y[k])&&["status","attempt","returnedNano","dispatchHash"].every(k=>x.progress[k]===(y.progress??{status:0,attempt:0,returnedNano:"0",dispatchHash:"0".repeat(64)})[k]),"receipt mismatch");
  }
  const funds=reviewAdmissionFundsRecovery(snapshot),budget=reviewAdmissionFeeBudget({snapshot,openingOperatingNano,events:[]});
  need(funds.snapshotHash&&budget.classification==="fee_budget_review_only","funds review");
  const accepted=snapshot.records.filter(r=>r.kind==="accepted");need(accepted.length===1&&accepted[0].sender===a.winner.payer&&accepted[0].amountNano===a.winner.amountNano,"winner trace");
  need(Number.isSafeInteger(now)&&now>=a.fundedAt&&decision?.networkGlobalId===-3&&decision.admission===pin.admission&&decision.assetCommitment===pin.assetCommitment&&decision.stateHash===pin.stateHash&&decision.snapshotHash===funds.snapshotHash&&decision.epoch===a.epoch&&decision.orderId===a.winner.orderId&&decision.receiptHash===a.winner.receiptHash&&decision.quoteHash===a.winner.quoteHash&&decision.termsHash===a.termsHash,"decision binding");
  need(Number.isSafeInteger(decision.expiresAt)&&decision.expiresAt>now&&decision.expiresAt<=now+900&&hex(decision.evidenceHash)&&!a.consumedEvidence.includes(decision.evidenceHash)&&!snapshot.inbounds.some(m=>[m.messageHash,m.transactionHash].includes(decision.evidenceHash)),"decision evidence");
  // No caller-defined destination or deduction. Platform fee is a separate
  // accounting line, not an executable transfer or a policy approval.
  need(["delivery_review","cancel_review"].includes(decision.outcome),"outcome");
  need(decision.ownership=== (decision.outcome==="delivery_review"?"recipient_owner":"seller_owner"),"ownership");
  if(decision.outcome==="cancel_review")need(now-a.fundedAt>=86400,"cancel too early");
  const price=n(a.priceNano),reserve=n(a.reserveNano),cost=n(decision.costsNano);need(cost<=reserve,"cost");
  const fee=decision.outcome==="delivery_review"?price*BigInt(a.feeBps)/10000n:0n;
  const seller=decision.outcome==="delivery_review"?price-fee:0n;
  const buyer=decision.outcome==="delivery_review"?reserve-cost:price+reserve-cost;
  need(seller+buyer+fee+cost===n(a.acceptedPrincipal),"winner conservation");
  // Strict candidate: unresolved rejected liabilities, unknown gross,
  // or unexplained residual prevent even a clean settlement review.
  const blockers=[];
  if(["held","inFlight","deficit"].some(k=>n(a.accounting[k])>0n))blockers.push("rejected_liabilities");
  if(n(funds.unknownGrossNano)>0n)blockers.push("unclassified_funds");
  if(n(budget.unallocatedNano)>0n)blockers.push("unallocated_balance");
  const plan={admission:pin.admission,assetCommitment:pin.assetCommitment,stateHash:pin.stateHash,snapshotHash:funds.snapshotHash,epoch:a.epoch,orderId:a.winner.orderId,receiptHash:a.winner.receiptHash,quoteHash:a.winner.quoteHash,termsHash:a.termsHash,outcome:decision.outcome,buyer:a.winner.payer,seller:a.seller,buyerNano:String(buyer),sellerNano:String(seller),platformFeeNano:String(fee),reserveCostNano:String(cost),principalNano:a.acceptedPrincipal,evidenceHash:decision.evidenceHash,expiresAt:decision.expiresAt,claims:[accepted[0].messageHash,accepted[0].transactionHash,decision.evidenceHash]};
  return Object.freeze({classification:blockers.length?"settlement_blocked_review":"settlement_review_only",plan,planHash:hash(plan),blockers,...flags});
 }catch{return deny()}
}
// Review-only future epoch handoff. A real versioned migration must prove
// actual final credit, zero liabilities, no duplicate authority and registry
// continuity. Caller booleans cannot authorize reopening.
export function reviewWinnerReopening({settlement,previousPlanHash,nextEpoch,finalCreditEvidenceHash}={}){
 try{
  need(settlement?.classification==="settlement_review_only"&&settlement.maySettle===false&&settlement.mayReopen===false&&settlement.planHash===previousPlanHash&&hex(previousPlanHash)&&hash(settlement.plan)===previousPlanHash&&hex(finalCreditEvidenceHash)&&!settlement.plan.claims.includes(finalCreditEvidenceHash),"review binding");
  need(typeof nextEpoch==="string"&&/^[1-9][0-9]{0,19}$/.test(nextEpoch)&&BigInt(nextEpoch)===BigInt(settlement.plan.epoch)+1n&&BigInt(nextEpoch)<(1n<<64n),"epoch");
  return Object.freeze({classification:"reopening_blocked_pending_finality",previousPlanHash,nextEpoch,finalCreditEvidenceHash,required:["actual_final_credit","zero_remaining_liabilities","canonical_registry_continuity","approved_versioned_transition"],...flags});
 }catch{return deny()}
}
// Batch-wide simulation. Claim exact order/asset/admission plus inbound
// message/transaction and review evidence hashes; reject both sides of a
// conflict. This is not a persistent cross-host settlement ledger.
export function reviewWinnerBatch(inputs){
 if(!Array.isArray(inputs)||inputs.length===0||inputs.length>128)return [];
 const results=inputs.map(reviewWinnerSettlement),used=new Map(),conflicts=new Set();
 for(let i=0;i<results.length;i++){
  const p=results[i].plan;if(!p)continue;
  for(const k of ["asset:"+p.assetCommitment,"account:"+p.admission,"order:"+p.orderId,...p.claims.map(h=>"hash:"+h)]){
   if(used.has(k)){conflicts.add(i);conflicts.add(used.get(k))}else used.set(k,i);
  }
 }
 return results.map((r,i)=>conflicts.has(i)?Object.freeze({classification:"quarantined_cross_order_conflict",...flags}):r);
}
