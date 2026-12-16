// Offline review ONLY. This is not an RPC reader, proof verifier, signer or payout authorizer.
// Inputs must be independently reconstructed from finalized chain traces before operational use.
const raw=/^0:[0-9a-f]{64}$/;
const hash=/^[0-9a-f]{64}$/;
const nano=/^[1-9][0-9]{0,35}$/;
const validHash=x=>typeof x==="string"&&hash.test(x)&&!/^0+$/.test(x);
const validAddress=x=>typeof x==="string"&&raw.test(x);
const validAmount=x=>typeof x==="string"&&nano.test(x);
const safe=(reason)=>Object.freeze({classification:reason,refundAuthorized:false,mayBroadcast:false});
export function classifyAdmissionInboundForReview({networkGlobalId,admission,inbound,records}={}){
  if(networkGlobalId!==-3||!validAddress(admission)||!inbound||!Array.isArray(records))return safe("invalid_review_input");
  const m=inbound;
  if(!validHash(m.messageHash)||!validHash(m.transactionHash)||!validAddress(m.sender)||m.destination!==admission||!validAmount(m.amountNano))return safe("invalid_review_input");
  if(records.some(r=>!r||!validHash(r.messageHash)||!validHash(r.transactionHash)||!validAddress(r.sender)||r.destination!==admission||!validAmount(r.amountNano)||!["accepted","rejected","operational","returned"].includes(r.kind)))return safe("invalid_review_input");
  // Never match by amount, sender or quote hash alone. A single transaction
  // must have only one reconciled inbound identity at this account.
  const matches=records.filter(r=>r.messageHash===m.messageHash||r.transactionHash===m.transactionHash);
  if(matches.length===0)return safe("unclassified_manual_review");
  if(matches.length!==1)return safe("conflicting_records");
  const r=matches[0];
  if(r.messageHash!==m.messageHash||r.transactionHash!==m.transactionHash||r.sender!==m.sender||r.destination!==m.destination||r.amountNano!==m.amountNano)return safe("conflicting_records");
  return safe("matched_"+r.kind);
}
