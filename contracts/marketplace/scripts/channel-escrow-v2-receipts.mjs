// V2 split historical receipt verification. Exact native authenticated
// transactions only; no DB closure or submission permission.
import {Cell,loadMessage,loadTransaction} from "@ton/core";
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
export function inspectChannelV2SplitPayout(cell,c,f,statementHash){
 check(hex(statementHash),"Invalid statement hash");
 const amounts=channelV2SplitAmounts(c,f),parsed=loadMessage(cell.beginParse()),b=parsed.body.beginParse();
 check(b.loadUint(32)===0x43480203&&b.loadUintBig(128)===BigInt("0x"+c.orderId.replaceAll("-",""))&&b.loadBuffer(32).toString("hex")===statementHash,"Wrong payout statement");
 const kind=b.loadUint(8);b.endParse();check(kind===5||kind===6,"Wrong payout kind");
 const destination=kind===5?amounts.buyer:amounts.seller,amountNano=kind===5?amounts.buyerNano:amounts.sellerNano;
 check(BigInt(amountNano)>0n,"Unexpected zero payout");internal(cell,c.vault,destination,BigInt(amountNano));
 return {kind,destination,amountNano,messageHash:hash(cell)};
}
export function verifyHistoricalChannelV2Split({order,config,paymentProof,decision,agreement,issuedAt,packets,dispatch,receipts,local,sponsorWallet,attachmentNano}){
 // Do not trust flags from the supplied payment report. Authenticate the
 // funding transactions and post-state again using the existing native path.
 const payment=verifyHistoricalChannelV2Payment({order,config,proof:paymentProof,local});
 const c=buildChannelV2Candidate(order,{...config,now:order.quoteCreatedAt});
 check(decision?.outcome===3&&Number.isSafeInteger(issuedAt)&&issuedAt>=payment.fundedAt+90000&&decision.agreementHash===channelV2AgreementCommitment(c,agreement,issuedAt),"Split agreement or protection window mismatch");
 check(decision.expiresAt<=agreement.expiresAt&&decision.evidenceHash===digest(["freegment-channel-v2-evidence",payment.evidenceHash,decision.agreementHash]),"Decision evidence mismatch");
 const prepared=prepareChannelV2Decision(c,decision,issuedAt),signed=assembleChannelV2Decision(c,decision,prepared,packets,issuedAt);
 check(raw(sponsorWallet)&&sponsorWallet!==c.vault&&typeof attachmentNano==="string"&&/^[1-9][0-9]{0,17}$/.test(attachmentNano),"Invalid sponsor binding");
 const d=authenticateChannelTransaction(dispatch,c.vault,local),tx=d.transaction;
 account(tx,c.vault);executed(tx,true);
 check(tx.now>=issuedAt&&tx.now<=decision.expiresAt&&tx.prevTransactionHash===BigInt("0x"+payment.vaultTransactionHash),"Dispatch does not directly follow verified funding");
 const m=messages(d.transactionCell),signedBody=Cell.fromBoc(Buffer.from(signed.bodyBoc,"base64"))[0];
 check(m.inbound&&hash(internal(m.inbound,sponsorWallet,c.vault,BigInt(attachmentNano)).body)===hash(signedBody),"Wrong signed incoming decision");
 const expected=channelV2SplitAmounts(c,decision),count=1+(BigInt(expected.sellerNano)>0n?1:0);
 check(m.outbound.length===count&&Array.isArray(receipts)&&receipts.length===count,"Unexpected payout or receipt count");
 const seen=new Set(),result=[];
 for(const cell of m.outbound){
  const payout=inspectChannelV2SplitPayout(cell,c,decision,prepared.statementHash);
  check(!seen.has(payout.kind),"Duplicate payout");seen.add(payout.kind);
  const locators=receipts.filter(x=>x.kind===payout.kind);check(locators.length===1,"Missing exact receipt");
  const r=authenticateChannelTransaction(locators[0],payout.destination,local),rt=r.transaction;
  account(rt,payout.destination);executed(rt);
  const rm=messages(r.transactionCell);
  check(rt.now>=tx.now&&rm.inbound&&hash(rm.inbound)===payout.messageHash&&rt.description.creditPhase?.credit?.coins===BigInt(payout.amountNano),"Full receipt not authenticated");
  result.push({...payout,transactionHash:hash(r.transactionCell),masterchainBlock:r.masterchainBlock});
 }
 check(seen.has(5)&&(count===1||seen.has(6)),"Missing buyer or seller");
 const report={escrowVersion:2,networkGlobalId:-3,orderId:c.orderId,vault:c.vault,agreementHash:decision.agreementHash,statementHash:prepared.statementHash,paymentEvidenceHash:payment.evidenceHash,dispatchTransactionHash:hash(d.transactionCell),dispatchMasterchainBlock:d.masterchainBlock,receipts:result.sort((a,b)=>a.kind-b.kind),historicalReceiptsAuthenticated:true,mayCloseOrder:false,maySign:false,mayBroadcast:false};
 return {...report,evidenceHash:digest(report)};
}
