// R1 A: offline liability reconciliation, NOT a transfer or migration authorizer.
// All inputs are bounded fixture snapshots; live proof provenance is not verified.
import {createHash} from "node:crypto";
import {classifyAdmissionInboundForReview} from "./channel-admission-inbound-review.mjs";
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const addr=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&!/^0:0+$/.test(x);
const MAX=(1n<<120n)-1n;
const amount=x=>{if(typeof x!=="string"||!/^(0|[1-9][0-9]{0,36})$/.test(x)||BigInt(x)>MAX)throw Error("invalid amount");return BigInt(x)};
const need=(x,m)=>{if(!x)throw Error(m)};
const flags=Object.freeze({fixtureOnly:true,networkGlobalId:-3,refundAuthorized:false,mayBroadcast:false,maySign:false,paymentConfirmed:false,realOrderCreated:false,mayMigrate:false,independentProofVerified:false});
const blocked=()=>Object.freeze({classification:"quarantined_invalid_snapshot",...flags});
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const index=x=>typeof x==="string"&&/^[1-9][0-9]{0,19}$/.test(x)&&BigInt(x)<(1n<<64n);
const keys=["held","inFlight","paid","deficit"];
// Reconstruct all rejected liabilities from original receipts and current progress.
// Identical quote/receipt hashes are permitted for duplicate deposits: unique
// receipt index and exact inbound message/transaction identities distinguish them.
export function reviewAdmissionFundsRecovery(input={}){
 try{
  const {networkGlobalId,admission,assetCommitment,stateHash,head,acceptedPrincipal,rejectedPrincipal,rejectedCount,balanceNano,accounting,receipts,inbounds,records}=input;
  need(networkGlobalId===-3&&addr(admission)&&hex(assetCommitment)&&hex(stateHash)&&typeof head==="string"&&/^\(-1,8000000000000000,[1-9][0-9]{0,9}\):[0-9A-F]{64}:[0-9A-F]{64}$/.test(head),"snapshot identity");
  need(Array.isArray(receipts)&&receipts.length<=1000&&Array.isArray(inbounds)&&inbounds.length<=4000&&Array.isArray(records)&&records.length<=4000,"bounded snapshot");
  need(String(receipts.length)===rejectedCount,"incomplete receipts");
  const accepted=amount(acceptedPrincipal),rejected=amount(rejectedPrincipal),balance=amount(balanceNano);
  const sum={held:0n,inFlight:0n,paid:0n,deficit:0n},seen=new Set(),usedHashes=new Set(),claims=[],exhausted=[];
  let total=0n;
  for(const row of receipts){
   need(row&&index(row.index)&&BigInt(row.index)<=BigInt(receipts.length)&&!seen.has(row.index)&&addr(row.payer)&&row.payer!==admission&&hex(row.receiptHash)&&hex(row.messageHash)&&hex(row.transactionHash)&&row.messageHash!==row.transactionHash,"receipt identity");
   seen.add(row.index);
   for(const h of [row.messageHash,row.transactionHash]){need(!usedHashes.has(h),"duplicate inbound identity");usedHashes.add(h)}
   const principal=amount(row.amountNano);need(principal>200000000n&&Number.isInteger(row.reason)&&row.reason>=1&&row.reason<=4,"invalid rejected receipt");
   total+=principal;
   const {status,attempt,returnedNano,dispatchHash}=row.progress??{status:0,attempt:0,returnedNano:"0",dispatchHash:"0".repeat(64)};
   const returned=amount(returnedNano);
   need(Number.isInteger(status)&&Number.isInteger(attempt)&&attempt>=0&&attempt<=3,"invalid progress");
   if(status===0){need(attempt===0&&returned===0n&&dispatchHash==="0".repeat(64),"invalid held");sum.held+=principal}
   else{
    need(attempt>=1&&hex(dispatchHash),"invalid dispatch");
    if(status===1||status===2){need(returned===0n,"invalid returned amount");sum[status===1?"inFlight":"paid"]+=principal}
    else if(status===3){need(returned>0n&&returned<=principal,"invalid bounce");sum.held+=returned;sum.deficit+=principal-returned}
    else throw Error("invalid status");
   }
   const matching=records.filter(r=>r?.messageHash===row.messageHash||r?.transactionHash===row.transactionHash);
   need(matching.length===1&&matching[0].kind==="rejected"&&matching[0].messageHash===row.messageHash&&matching[0].transactionHash===row.transactionHash&&matching[0].sender===row.payer&&matching[0].destination===admission&&matching[0].amountNano===row.amountNano,"missing exact rejected trace");
   const binding={index:row.index,payer:row.payer,receiptHash:row.receiptHash,messageHash:row.messageHash,transactionHash:row.transactionHash,amountNano:row.amountNano,reason:row.reason,status,attempt,returnedNano,dispatchHash};
   claims.push(binding);
   if(status===3&&attempt===3)exhausted.push({index:row.index,payer:row.payer,receiptHash:row.receiptHash,dispatchHash,principalNano:row.amountNano,retainedNano:returnedNano,deficitNano:String(principal-returned),state:"exhausted_recovery_review_only"});
  }
  need(total===rejected&&keys.every(k=>sum[k]===amount(accounting?.[k]))&&keys.reduce((v,k)=>v+sum[k],0n)===rejected,"liability conservation mismatch");
  // Full inventory of supplied inbound traces: every classified record must
  // have one exact counterpart. Unknown funds are never operational surplus.
  const observed=new Set(),unknown=[],classified=[];
  for(const m of inbounds){
   const result=classifyAdmissionInboundForReview({networkGlobalId,admission,inbound:m,records});
   need(result.classification==="unclassified_manual_review"||result.classification.startsWith("matched_"),"invalid or conflicting inbound");
   need(m.messageHash!==m.transactionHash,"cross-kind hash");
   for(const h of [m.messageHash,m.transactionHash]){need(!observed.has(h),"inbound replay");observed.add(h)}
   const identity={messageHash:m.messageHash,transactionHash:m.transactionHash,sender:m.sender,destination:m.destination,amountNano:m.amountNano,classification:result.classification};
   if(result.classification==="unclassified_manual_review")unknown.push(identity);else classified.push(identity);
  }
  need(classified.length===records.length,"incomplete trace inventory");
  const rejectedTraces=classified.filter(r=>r.classification==="matched_rejected");
  need(rejectedTraces.length===claims.length&&claims.every(r=>rejectedTraces.some(t=>t.messageHash===r.messageHash&&t.transactionHash===r.transactionHash)),"unbound rejected trace");
  const acceptedTraces=classified.filter(r=>r.classification==="matched_accepted");
  need(accepted===0n?acceptedTraces.length===0:acceptedTraces.length===1&&amount(acceptedTraces[0].amountNano)===accepted,"unbound accepted principal");
  const retained=accepted+sum.held,unknownGross=unknown.reduce((n,m)=>n+amount(m.amountNano),0n);
  // Unknown gross incoming value is not proven net custody; a conservative
  // hold is reported, never a withdrawable balance or a new booked liability.
  const required=retained+unknownGross;
  const sorted=x=>x.sort((a,b)=>a.messageHash.localeCompare(b.messageHash));
  claims.sort((a,b)=>BigInt(a.index)<BigInt(b.index)?-1:1);
  exhausted.sort((a,b)=>BigInt(a.index)<BigInt(b.index)?-1:1);
  const ledger=Object.fromEntries(keys.map(k=>[k,String(sum[k])]));
  const snapshot={networkGlobalId:-3,admission,assetCommitment,stateHash,head,acceptedPrincipal,rejectedPrincipal,rejectedCount,balanceNano,accounting:ledger,receipts:claims,classified:sorted(classified),unknown:sorted(unknown)};
  return Object.freeze({classification:balance<required?"quarantined_custody_shortfall":unknown.length?"unclassified_funds_review_only":exhausted.length?"exhausted_recovery_review_only":"reconciled_review_only",snapshotHash:digest(snapshot),accounting:ledger,protectedPrincipalNano:String(retained),unknownGrossNano:String(unknownGross),conservativeCoverageShortfallNano:String(balance<required?required-balance:0n),exhausted,unknown,...flags});
 }catch{return blocked()}
}
// A future migration requires a separate approved contract/proof protocol.
// This function only binds a review to the same immutable snapshot. It
// cannot clear liabilities, change payee, build a message or authorize send.
export function bindExhaustedRecoveryReview({snapshot,expectedSnapshotHash,receiptIndex,receiptHash,payer,dispatchHash}={}){
 const r=reviewAdmissionFundsRecovery(snapshot);
 const entry=r.exhausted?.find(x=>x.index===receiptIndex);
 if(!entry||!hex(expectedSnapshotHash)||r.snapshotHash!==expectedSnapshotHash||entry.receiptHash!==receiptHash||entry.payer!==payer||entry.dispatchHash!==dispatchHash)return blocked();
 return Object.freeze({classification:"migration_review_only",snapshotHash:r.snapshotHash,reviewHash:digest([r.snapshotHash,entry.index,entry.receiptHash,entry.payer,entry.dispatchHash]),...entry,state:"exhausted_recovery_review_only",...flags});
}
