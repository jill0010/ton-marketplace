// Read-only historical payout reconciliation and offline quorum assembly.
// A supplied snapshot is never a proof; the public verifier authenticates it
// again from native proof files. Dispatch != recipient receipt.
import {Cell,beginCell,loadMessage} from "@ton/core";
import {createHash} from "node:crypto";
import {authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {observeAuction} from "./nft-auction-observer.mjs";
import {prepareAuctionSettlementStatement} from "./nft-auction-integration.mjs";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const HEX=/^[a-f0-9]{64}$/;
function executed(tx,action=false){
 const d=tx.description;
 check(d?.type==="generic"&&d.aborted===false&&d.destroyed===false&&d.computePhase?.type==="vm"&&d.computePhase.success===true&&!d.bouncePhase,"Failed transaction");
 if(action||d.actionPhase)check(d.actionPhase?.success===true&&d.actionPhase.resultCode===0,"Failed actions");
}
export function expectedAuctionPayouts(s,kind,id){
 check(s?.networkGlobalId===-3&&!s.quarantined,"Quarantined or wrong network");
 const bid=s.bids.find(b=>b.id===id);check(bid,"Unknown bid");
 if(kind==="refund"){
  check(id!==s.leading&&bid.status===2,"Refund not dispatched");
  return [{kind:0,destination:bid.payer,amountNano:(BigInt(bid.principalNano)+BigInt(bid.reserveNano)).toString()}];
 }
 check(kind==="settlement"&&id===s.leading&&bid.status===4&&s.state===9&&s.bouncedMask===0&&HEX.test(s.decisionHash)&&!/^0+$/.test(s.decisionHash),"Settlement not dispatched");
 const principal=BigInt(bid.principalNano),reserve=BigInt(bid.reserveNano),fee=principal*BigInt(s.feeBps)/10000n;
 const seller=BigInt(s.sellerAmount),treasury=BigInt(s.treasuryAmount),buyer=BigInt(s.buyerAmount);
 check(seller===principal-fee&&treasury>=fee&&treasury-fee<=reserve&&buyer===reserve-(treasury-fee),"Inconsistent settlement allocation");
 return [{kind:1,destination:s.seller,amountNano:s.sellerAmount},{kind:2,destination:s.treasury,amountNano:s.treasuryAmount},{kind:3,destination:bid.payer,amountNano:s.buyerAmount}].filter(x=>BigInt(x.amountNano)>0n);
}
export function inspectAuctionPayout(cell,s,kind,id){
 const m=loadMessage(cell.beginParse()),b=m.body.beginParse();
 let leg;
 if(kind==="refund"){check(b.loadUint(32)===0x41554306&&b.loadUintBig(64)===BigInt(id),"Wrong refund ID");leg=0}
 else{check(b.loadUint(32)===0x41554308&&b.loadUintBig(64)===BigInt(s.auctionId)&&b.loadBuffer(32).toString("hex")===s.decisionHash,"Wrong settlement binding");leg=b.loadUint(8)}
 b.endParse();
 const p=expectedAuctionPayouts(s,kind,id).find(x=>x.kind===leg);
 check(p&&m.info.type==="internal"&&!m.info.bounced&&m.info.src.toRawString()===s.auction&&m.info.dest.toRawString()===p.destination&&m.info.value.coins===BigInt(p.amountNano),"Wrong payout recipient or amount");
 return {...p,messageHash:hash(cell)};
}
export function verifyAuctionReceipts({policy,currentProof,local,kind,bidId,dispatch,receipts,dispatchBodyHash,now=Math.floor(Date.now()/1000)}){
 const {snapshot:s}=observeAuction(policy,currentProof,local,now);
 const expected=expectedAuctionPayouts(s,kind,bidId),d=authenticateChannelTransaction(dispatch,s.auction,local);executed(d.transaction,true);
 const dm=messages(d.transactionCell);check(dm.inbound,"Missing dispatch input");
 const input=loadMessage(dm.inbound.beginParse()),b=input.body.beginParse();
 check(input.info.type==="internal"&&!input.info.bounced&&input.info.dest.toRawString()===s.auction,"Wrong dispatch input");
 if(dispatchBodyHash!==undefined)check(HEX.test(dispatchBodyHash)&&hash(input.body)===dispatchBodyHash&&input.info.src.toRawString()===policy.sponsor,"Dispatch differs from admitted sponsor task");
 if(kind==="refund"){check(b.loadUint(32)===0x41554305&&b.loadUintBig(64)===BigInt(bidId),"Wrong refund dispatch");b.endParse()}
 else{check(b.loadUint(32)===0x41554307&&hash(b.loadRef())===s.decisionHash,"Wrong signed settlement dispatch");b.loadRef();b.endParse()}
 check(d.transaction.now<=s.chainTime&&dm.outbound.length===expected.length&&Array.isArray(receipts)&&receipts.length===expected.length,"Incomplete dispatch receipts");
 const seen=new Set(),result=[];
 for(const cell of dm.outbound){
  const p=inspectAuctionPayout(cell,s,kind,bidId);check(!seen.has(p.kind),"Duplicate payout leg");seen.add(p.kind);
  const locators=receipts.filter(r=>r.kind===p.kind);check(locators.length===1,"Missing exact recipient proof");
  const r=authenticateChannelTransaction(locators[0],p.destination,local);executed(r.transaction);
  const m=messages(r.transactionCell);
  check(r.transaction.now>=d.transaction.now&&r.transaction.now<=s.chainTime&&m.inbound&&hash(m.inbound)===p.messageHash&&r.transaction.description.creditPhase?.credit?.coins===BigInt(p.amountNano),"Recipient credit not proven");
  result.push({...p,transactionHash:hash(r.transactionCell),masterchainBlock:r.masterchainBlock});
 }
 check(expected.every(p=>seen.has(p.kind)),"Missing payout leg");
 const report={networkGlobalId:-3,auction:s.auction,auctionId:s.auctionId,bidId,kind,dispatchHash:hash(d.transactionCell),anchor:s.anchor,receipts:result.sort((a,b)=>a.kind-b.kind),historicalReceiptsAuthenticated:true,mayCloseOrder:false,maySign:false,mayBroadcast:false};
 return {...report,evidenceHash:createHash("sha256").update(JSON.stringify(report)).digest("hex")};
}
// Accept detached signatures only. The independent proof-backed signers are
// not installed by this module; no seeds or wallet credentials are accepted.
export function assembleAuctionSettlement(s,policy,decision,prepared,packets,now){
 const p=prepareAuctionSettlementStatement(s,policy,decision,now);
 check(p.statementHash===prepared?.statementHash&&p.statementBoc===prepared?.statementBoc,"Statement mismatch");
 check(JSON.stringify(s.validators)===JSON.stringify(policy.validators),"Validator pin mismatch");
 const statement=Cell.fromBase64(p.statementBoc),bundle=aggregateQuorum(statement,policy.validators,packets);
 const body=beginCell().storeUint(0x41554307,32).storeRef(statement).storeRef(bundle).endCell();
 return {statementHash:p.statementHash,bodyBoc:body.toBoc().toString("base64"),bodyHash:hash(body),quorumVerified:true,maySign:false,mayBroadcast:false};
}
