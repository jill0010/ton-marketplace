// V2 split historical receipt verification. Exact native authenticated
// transactions only; no DB closure or submission permission.
import {Cell,loadMessage} from "@ton/core";
import {createHash} from "node:crypto";
import {buildChannelV2Candidate,prepareChannelV2Decision,assembleChannelV2Decision,channelV2SplitAmounts} from "./channel-escrow-v2.mjs";
import {verifyHistoricalChannelV2Payment,authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
const check=(x,m)=>{if(!x)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&!/^0+$/.test(x.replaceAll("-",""));
function executed(tx,actions=false){
 const d=tx.description;
 check(d?.type==="generic"&&d.aborted===false&&d.destroyed===false&&d.computePhase?.type==="vm"&&d.computePhase.success===true&&!d.bouncePhase,"Unsuccessful transaction");
 if(actions||d.actionPhase)check(d.actionPhase?.success===true&&d.actionPhase.resultCode===0,"Unsuccessful actions");
}
function account(tx,address){check(raw(address)&&tx.address===BigInt("0x"+address.slice(2)),"Wrong transaction account");}
function internal(cell,src,dst,value){
 const m=loadMessage(cell.beginParse());
 check(m.info.type==="internal"&&!m.info.bounced&&m.info.src.toRawString()===src&&m.info.dest.toRawString()===dst&&m.info.value.coins===value,"Wrong message parties or amount");
 return m;
}
// Canonical commitment for a single, immutable bilateral consent record. This
// checks consistency only; source identity and admin approval must be obtained
// from the trusted database, not a browser or caller-provided boolean.
export function channelV2AgreementCommitment(c,a,now){
 const nano=x=>typeof x==="string"&&/^(0|[1-9][0-9]{0,17})$/.test(x);
 check(c?.escrowVersion===2&&c.networkGlobalId===-3&&c.feeBps===0&&a?.orderId===c.orderId&&a.vault===c.vault&&a.codeHash===c.codeHash&&a.buyerWallet===c.buyer&&a.sellerWallet===c.seller&&a.kind==="split","Agreement order mismatch");
 check(uuid(a.agreementId)&&uuid(a.buyerVoteId)&&uuid(a.sellerVoteId)&&uuid(a.adminDecisionId)&&a.buyerVoteId!==a.sellerVoteId&&a.buyerAccepted===true&&a.sellerAccepted===true&&a.adminAccepted===true,"Separate bilateral consent and review required");
 check(nano(a.buyerPrincipalNano)&&nano(a.sellerPrincipalNano)&&BigInt(a.buyerPrincipalNano)+BigInt(a.sellerPrincipalNano)===BigInt(c.priceNano),"Agreement principal mismatch");
 check(Number.isSafeInteger(now)&&[a.createdAt,a.buyerVotedAt,a.sellerVotedAt,a.approvedAt,a.expiresAt].every(Number.isSafeInteger)&&a.createdAt>0&&a.expiresAt>a.createdAt&&a.expiresAt<=a.createdAt+86400&&a.buyerVotedAt>=a.createdAt&&a.sellerVotedAt>=a.createdAt&&a.approvedAt>=Math.max(a.buyerVotedAt,a.sellerVotedAt)&&a.approvedAt<=now&&now<a.expiresAt,"Agreement timing mismatch");
 return digest(["freegment-channel-v2-split",c.orderId,c.vault,c.codeHash,c.buyer,c.seller,c.priceNano,c.reserveNano,a.agreementId,a.buyerPrincipalNano,a.sellerPrincipalNano,a.buyerVoteId,a.sellerVoteId,a.adminDecisionId,a.createdAt,a.buyerVotedAt,a.sellerVotedAt,a.approvedAt,a.expiresAt]);
}

const canonical=x=>Array.isArray(x)?x.map(canonical):x!==null&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export function bindHistoricalV2Payment(c,history,admitted){
 check(admitted?.escrowVersion===2&&admitted.paymentAuthenticated===true&&admitted.unchangedFundedState===true&&admitted.syntheticFixtureOnly===false&&admitted.mayBroadcast===false&&hex(admitted.evidenceHash),"Admitted V2 payment required");
 for(const k of ["orderId","networkGlobalId","vault","amountNano","buyerTransactionHash","vaultTransactionHash","messageHash","postStateHash","fundedAt","buyerMasterchainBlock","vaultMasterchainBlock","codeHash","dataHash","bodyHash"])check(history[k]!==undefined&&history[k]===admitted[k],"Historical payment differs: "+k);
 check(admitted.orderId===c.orderId&&admitted.vault===c.vault&&admitted.codeHash===c.codeHash&&admitted.dataHash===c.dataHash&&admitted.bodyHash===c.bodyHash&&admitted.amountNano===c.totalNano,"Candidate payment mismatch");
 return admitted.evidenceHash;
}
// This derives a statement from trusted DB context; it does not authorize signing.
export function prepareV2ReviewedDecision(c,context,issuedAt,expiresAt){
 const p=context?.payment,r=context?.review;
 check(c?.escrowVersion===2&&c.feeBps===0&&p?.escrowVersion===2&&p.orderId===c.orderId&&p.vault===c.vault&&p.codeHash===c.codeHash&&p.dataHash===c.dataHash&&p.bodyHash===c.bodyHash&&p.amountNano===c.totalNano&&hex(p.evidenceHash)&&p.paymentAuthenticated===true&&p.unchangedFundedState===true&&p.syntheticFixtureOnly===false,"Bound payment required");
 check(Number.isSafeInteger(issuedAt)&&Number.isSafeInteger(p.fundedAt)&&issuedAt>=p.fundedAt&&Number.isSafeInteger(expiresAt)&&expiresAt>issuedAt&&expiresAt<=issuedAt+900,"Decision window mismatch");
 const outcome=context.outcome;
 check([1,2,3].includes(outcome)&&r&&typeof r==="object","Invalid review");
 let agreementHash="0".repeat(64),buyerPrincipalNano="0";
 if(outcome===3){
  check(issuedAt>=p.fundedAt+90000&&expiresAt<=r.expiresAt,"Split protection window");
  agreementHash=channelV2AgreementCommitment(c,r,issuedAt);buyerPrincipalNano=r.buyerPrincipalNano;
 }else{
  const observed=r.observedAt;
  check(Number.isSafeInteger(observed)&&observed>=p.fundedAt&&observed<=issuedAt&&observed>=issuedAt-120&&uuid(r.revision),"Fresh ownership required");
  if(outcome===1)check(r.observation==="recipient_owner","Recipient ownership required");
  else check(r.observation==="seller_owner"&&r.recipientSeenAt===null&&[r.requestedAt,r.noticeAt,r.sentAt].every(Number.isSafeInteger)&&r.requestedAt>=p.fundedAt+86400&&r.sentAt>=r.requestedAt&&r.noticeAt>=r.sentAt&&observed>=r.noticeAt+3600&&issuedAt>=p.fundedAt+90000,"Refund protection required");
 }
 const fields={orderId:c.orderId,networkGlobalId:-3,vault:c.vault,outcome,costsNano:"0",buyerPrincipalNano,agreementHash,expiresAt,evidenceHash:digest(["freegment-channel-v2-review",p.evidenceHash,outcome,canonical(r),agreementHash])};
 return {fields,...prepareChannelV2Decision(c,fields,issuedAt)};
}
export function v2ExpectedPayouts(c,f){
 check(c?.escrowVersion===2&&c.feeBps===0&&f.costsNano==="0","Zero fee/cost pilot only");
 const p=BigInt(c.priceNano),r=BigInt(c.reserveNano);
 check(p>0n&&r===200000000n,"Invalid amounts");
 if(f.outcome===1)return [{kind:1,destination:c.seller,amountNano:p.toString()},{kind:3,destination:c.buyer,amountNano:r.toString()}];
 if(f.outcome===2)return [{kind:4,destination:c.buyer,amountNano:(p+r).toString()}];
 check(f.outcome===3,"Invalid outcome");
 const a=channelV2SplitAmounts(c,f);
 return [{kind:5,destination:a.buyer,amountNano:a.buyerNano},...(BigInt(a.sellerNano)>0n?[{kind:6,destination:a.seller,amountNano:a.sellerNano}]:[])];
}
export function inspectChannelV2Payout(cell,c,f,statementHash){
 check(hex(statementHash),"Invalid statement hash");
 const parsed=loadMessage(cell.beginParse()),b=parsed.body.beginParse();
 check(b.loadUint(32)===0x43480203&&b.loadUintBig(128)===BigInt("0x"+c.orderId.replaceAll("-",""))&&b.loadBuffer(32).toString("hex")===statementHash,"Wrong payout statement");
 const kind=b.loadUint(8);b.endParse();const expected=v2ExpectedPayouts(c,f).find(x=>x.kind===kind);
 check(expected,"Wrong payout kind");
 internal(cell,c.vault,expected.destination,BigInt(expected.amountNano));
 return {...expected,messageHash:hash(cell)};
}
export function inspectChannelV2SplitPayout(cell,c,f,statementHash){
 check(f.outcome===3,"Split required");return inspectChannelV2Payout(cell,c,f,statementHash);
}
// Reconciliation requires the exact persisted review context, not a new
// mutable ownership query after dispatch. Read-only native proof, no send.
export function verifyHistoricalChannelV2Resolution({order,config,paymentProof,context,issuedAt,expiresAt,packets,dispatch,receipts,local,sponsorWallet,attachmentNano}){
 const payment=verifyHistoricalChannelV2Payment({order,config,proof:paymentProof,local});
 const c=buildChannelV2Candidate(order,{...config,now:order.quoteCreatedAt});
 const paymentEvidenceHash=bindHistoricalV2Payment(c,payment,context?.payment);
 const prepared=prepareV2ReviewedDecision(c,context,issuedAt,expiresAt),decision=prepared.fields,signed=assembleChannelV2Decision(c,decision,prepared,packets,issuedAt);
 check(raw(sponsorWallet)&&sponsorWallet!==c.vault&&attachmentNano==="120000000","Invalid sponsor binding");
 const d=authenticateChannelTransaction(dispatch,c.vault,local),tx=d.transaction;
 account(tx,c.vault);executed(tx,true);
 check(tx.now>=issuedAt&&tx.now<=decision.expiresAt&&tx.prevTransactionHash===BigInt("0x"+payment.vaultTransactionHash),"Dispatch does not directly follow verified funding");
 const m=messages(d.transactionCell),signedBody=Cell.fromBoc(Buffer.from(signed.bodyBoc,"base64"))[0];
 check(m.inbound&&hash(internal(m.inbound,sponsorWallet,c.vault,BigInt(attachmentNano)).body)===hash(signedBody),"Wrong signed incoming decision");
 const expected=v2ExpectedPayouts(c,decision);
 check(m.outbound.length===expected.length&&Array.isArray(receipts)&&receipts.length===expected.length,"Unexpected payout or receipt count");
 const seen=new Set(),result=[];
 for(const cell of m.outbound){
  const payout=inspectChannelV2Payout(cell,c,decision,prepared.statementHash);
  check(!seen.has(payout.kind),"Duplicate payout");seen.add(payout.kind);
  const locators=receipts.filter(x=>x.kind===payout.kind);check(locators.length===1,"Missing exact receipt");
  const r=authenticateChannelTransaction(locators[0],payout.destination,local),rt=r.transaction;
  account(rt,payout.destination);executed(rt);
  const rm=messages(r.transactionCell);
  check(rt.now>=tx.now&&rm.inbound&&hash(rm.inbound)===payout.messageHash&&rt.description.creditPhase?.credit?.coins===BigInt(payout.amountNano),"Full receipt not authenticated");
  result.push({...payout,creditedNano:payout.amountNano,transactionHash:hash(r.transactionCell),masterchainBlock:r.masterchainBlock});
 }
 check(expected.every(x=>seen.has(x.kind)),"Missing payout");
 const report={escrowVersion:2,networkGlobalId:-3,orderId:c.orderId,vault:c.vault,outcome:decision.outcome,agreementHash:decision.agreementHash,decisionEvidenceHash:decision.evidenceHash,statementHash:prepared.statementHash,paymentEvidenceHash,dispatchAt:tx.now,dispatchTransactionHash:hash(d.transactionCell),dispatchMasterchainBlock:d.masterchainBlock,receipts:result.sort((a,b)=>a.kind-b.kind),historicalReceiptsAuthenticated:true,mayCloseOrder:false,maySign:false,mayBroadcast:false};
 return {...report,evidenceHash:digest(report)};
}
export function verifyHistoricalChannelV2Split(args){
 check(args?.context?.outcome===3,"Persisted split review required");
 return verifyHistoricalChannelV2Resolution(args);
}
