// R1 C — offline normalized fixture accounting; no transaction or live fee quote.
// Fees are disjoint account debits, NOT raw overlapping TON fee fields.
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
const flags=Object.freeze({fixtureOnly:true,networkGlobalId:-3,refundAuthorized:false,mayBroadcast:false,maySign:false,paymentConfirmed:false,realOrderCreated:false,mayMigrate:false,independentProofVerified:false,liveFeeBoundsVerified:false});
const MAX=(1n<<120n)-1n;
const nano=v=>{if(typeof v!=="string"||!/^(0|[1-9][0-9]{0,36})$/.test(v)||BigInt(v)>MAX)throw Error("invalid_amount");return BigInt(v)};
const hex=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v)&&!/^0+$/.test(v);
const need=(v,m)=>{if(!v)throw Error(m)};
const keys=["storage","gas","forward","other"];
// Provisional emulator limits, not a network fee schedule or commercial policy.
const limits={storage:20000000n,gas:30000000n,forward:20000000n,other:0n,total:50000000n,window:200000000n,reserve:50000000n,refundContribution:100000000n,micro:10000000n,microCount:16};
const zero="0".repeat(64);
export function reviewAdmissionFeeBudget({snapshot,openingOperatingNano,events}={}){
 let eventIndex=0;
 try{
  const r=reviewAdmissionFundsRecovery(snapshot);
  need(r.snapshotHash&&r.classification!=="quarantined_custody_shortfall","opening_custody_unverified");
  need(Array.isArray(events)&&events.length<=1024,"trace_bound");
  let balance=nano(snapshot.balanceNano),operating=nano(openingOperatingNano),unknown=nano(r.unknownGrossNano),held=nano(r.accounting.held),flight=nano(r.accounting.inFlight),paid=nano(r.accounting.paid),deficit=nano(r.accounting.deficit);
  const accepted=nano(snapshot.acceptedPrincipal),rejected=nano(snapshot.rejectedPrincipal);
  const residual=balance-accepted-held-unknown-operating;
  need(residual>=0n&&operating>=limits.reserve,"opening_operating_reserve");
  const receipts=new Map(snapshot.receipts.map(x=>[x.index,{payer:x.payer,receiptHash:x.receiptHash,amount:nano(x.amountNano),status:x.progress?.status??0,attempt:x.progress?.attempt??0,returned:nano(x.progress?.returnedNano??"0"),dispatchHash:x.progress?.dispatchHash??zero}]));
  const seen=new Set(snapshot.inbounds.flatMap(m=>[m.messageHash,m.transactionHash]));
  const dispatches=new Set([...receipts.values()].map(x=>x.dispatchHash).filter(x=>x!==zero));
  const evidence=new Set(),feesWindow=[],micros=[],totals=Object.fromEntries(keys.map(k=>[k,0n]));
  let lastTime=0,totalFees=0n,peakWindow=0n,peakMicros=0;
  const coverage=()=>{need(held+flight+paid+deficit===rejected,"liability_conservation");need(balance===accepted+held+unknown+operating+residual,"balance_conservation");need(operating>=limits.reserve,"operating_reserve_shortfall")};
  coverage();
  for(const e of events){
   need(e&&Number.isSafeInteger(e.at)&&e.at>0&&e.at>=lastTime,"nonmonotonic_trace");lastTime=e.at;
   need(hex(e.transactionHash)&&!seen.has(e.transactionHash),"transaction_replay");seen.add(e.transactionHash);
   const incoming=nano(e.inNano),outgoing=nano(e.outNano);
   if(e.kind==="storage_tick"){need(e.messageHash===null&&incoming===0n&&outgoing===0n,"invalid_storage_tick")}
   else{need(hex(e.messageHash)&&!seen.has(e.messageHash),"message_replay");seen.add(e.messageHash)}
   need(nano(e.beforeNano)===balance,"balance_chain_mismatch");
   need(e.fees&&Object.keys(e.fees).sort().join(",")===[...keys].sort().join(","),"fee_breakdown");
   const fee=keys.reduce((n,k)=>{const a=nano(e.fees[k]);need(a<=limits[k],"fee_component_limit");totals[k]+=a;return n+a},0n);
   need(fee<=limits.total,"per_transaction_fee_limit");
   while(feesWindow.length&&feesWindow[0].at<=e.at-60)feesWindow.shift();
   feesWindow.push({at:e.at,fee});const window=feesWindow.reduce((n,x)=>n+x.fee,0n);need(window<=limits.window,"rolling_fee_limit");if(window>peakWindow)peakWindow=window;
   if(e.kind==="unknown_inbound"){
    need(incoming>0n&&outgoing===0n,"unclassified_outflow");
    // No inferred revenue or operating credit, even for very small deposits.
    unknown+=incoming;
    if(incoming<limits.micro){
     while(micros.length&&micros[0]<=e.at-60)micros.shift();
     micros.push(e.at);peakMicros=Math.max(peakMicros,micros.length);need(micros.length<=limits.microCount,"micro_inbound_pressure");
    }
   }else if(e.kind==="operating_topup"){
    // This classification is supplied by fixture evidence; NOT an arbitrary
    // inbound transaction which a caller can promote to spendable funds.
    need(incoming>0n&&outgoing===0n&&hex(e.fundingEvidenceHash)&&!evidence.has(e.fundingEvidenceHash)&&!seen.has(e.fundingEvidenceHash),"operating_funding_unverified");
    evidence.add(e.fundingEvidenceHash);seen.add(e.fundingEvidenceHash);operating+=incoming;
   }else if(e.kind!=="storage_tick"){
    need(["refund_dispatch","refund_return","refund_credit"].includes(e.kind),"unknown_event");
    const q=receipts.get(e.receiptIndex);
    need(q&&q.payer===e.payer&&q.receiptHash===e.receiptHash&&Number.isInteger(e.attempt),"receipt_binding");
    if(e.kind==="refund_dispatch"){
     const normal=(q.status===0&&q.attempt===0)||(q.status===3&&q.attempt===1),exceptional=q.status===3&&q.attempt===2;
     need((normal||exceptional)&&e.attempt===q.attempt+1&&e.previousDispatchHash===q.dispatchHash&&hex(e.dispatchHash)&&!dispatches.has(e.dispatchHash),"dispatch_state");
     if(exceptional){need(hex(e.reviewEvidenceHash)&&!evidence.has(e.reviewEvidenceHash)&&!seen.has(e.reviewEvidenceHash),"recovery_evidence_replay");evidence.add(e.reviewEvidenceHash);seen.add(e.reviewEvidenceHash)}
     const shortfall=q.status===3?q.amount-q.returned:0n;
     need(incoming===shortfall+limits.refundContribution&&outgoing===q.amount&&fee<=limits.refundContribution,"refund_funding_isolation");
     need(held>=q.amount-shortfall&&deficit>=shortfall,"refund_liability");
     held+=shortfall-q.amount;deficit-=shortfall;flight+=q.amount;
     operating+=limits.refundContribution;dispatches.add(e.dispatchHash);Object.assign(q,{status:1,attempt:e.attempt,returned:0n,dispatchHash:e.dispatchHash});
    }else{
     need(q.status===1&&e.attempt===q.attempt&&e.dispatchHash===q.dispatchHash&&outgoing===0n&&flight>=q.amount,"refund_result_binding");
     if(e.kind==="refund_return"){
      need(incoming>0n&&incoming<=q.amount,"returned_principal");
      flight-=q.amount;held+=incoming;deficit+=q.amount-incoming;Object.assign(q,{status:3,returned:incoming});
     }else{
      need(incoming===limits.refundContribution&&hex(e.creditEvidenceHash)&&!evidence.has(e.creditEvidenceHash)&&!seen.has(e.creditEvidenceHash),"credit_evidence_or_funding");
      evidence.add(e.creditEvidenceHash);seen.add(e.creditEvidenceHash);flight-=q.amount;paid+=q.amount;q.status=2;operating+=incoming;
     }
    }
   }
   // Every normalized fee debit is paid from explicitly attributed operating
   // funds; neither accepted principal, held principal, nor unknown gross pays.
   need(operating>=fee,"operating_fee_shortfall");operating-=fee;totalFees+=fee;
   const next=balance+incoming-outgoing-fee;need(next>=0n&&next===nano(e.afterNano),"balance_delta_mismatch");balance=next;coverage();eventIndex++;
  }
  return Object.freeze({classification:"fee_budget_review_only",eventsReviewed:eventIndex,openingSnapshotHash:r.snapshotHash,closingBalanceNano:String(balance),operatingRemainingNano:String(operating),unallocatedNano:String(residual),protectedPrincipalNano:String(accepted+held),unknownGrossNano:String(unknown),accounting:{held:String(held),inFlight:String(flight),paid:String(paid),deficit:String(deficit)},feesNano:Object.fromEntries(keys.map(k=>[k,String(totals[k])])),totalFeesNano:String(totalFees),peakRollingFeesNano:String(peakWindow),peakMicroCount:peakMicros,...flags});
 }catch(e){return Object.freeze({classification:"quarantined_fee_review",eventIndex,reason:typeof e?.message==="string"&&/^[a-z_]+$/.test(e.message)?e.message:"invalid_trace",...flags})}
}
