// P3.5 initial read-only historical proof candidate. No order or settlement writes.
import {Address,Cell,beginCell,Dictionary,loadAccount,loadMessage,loadTransaction} from "@ton/core";
import {readFileSync,statSync} from "node:fs";
import {isAbsolute} from "node:path";
import {createHash} from "node:crypto";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {assembleBoundFixtureQuorum} from "./channel-admission-independent-review.mjs";
const need=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const num=x=>BigInt("0x"+x);
const raw=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&x!=="0:"+"0".repeat(64);
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
function account(bytes,expectedHash,address,codeHash){
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=8*1024*1024,"Invalid account BOC");
 const roots=Cell.fromBoc(bytes);
 need(roots.length===1&&!roots[0].isExotic&&Buffer.isBuffer(expectedHash)&&roots[0].hash().equals(expectedHash),"Account state hash mismatch");
 const s=roots[0].beginParse();need(s.loadBit(),"Absent account");
 const a=loadAccount(s);s.endParse();
 need(a.addr.toRawString()===address&&a.storage.state.type==="active","Account mismatch");
 const init=a.storage.state.state;
 need(init.code&&init.data&&!init.code.isExotic&&!init.data.isExotic&&hash(init.code)===codeHash,"Code mismatch");
 return {data:init.data,balance:a.storage.balance.coins};
}
function readStorage(cell){
 const s=cell.beginParse(),asset=s.loadUintBig(256),network=s.loadInt(32),keys=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256)),epoch=s.loadUintBig(64),listed=s.loadBit(),terms=s.loadRef(),winner=s.loadRef(),fundedAt=s.loadUintBig(64),accepted=s.loadCoins(),rejected=s.loadCoins(),count=s.loadUintBig(64),refunds=s.loadRef();s.endParse();
 return {asset,network,keys,epoch,listed,terms,winner,fundedAt,accepted,rejected,count,refunds};
}
// Examine exact old/new account cells committed by the admission transaction.
// Prior refund liabilities must be unchanged; a successful VM alone is not acceptance.
export function inspectAdmissionAcceptedTransition(candidate,tx,oldBytes,newBytes){
 need(candidate?.networkGlobalId===-3&&candidate.mayBroadcast===false&&raw(candidate.admission)&&raw(candidate.buyer)&&hex(candidate.codeHash)&&hex(candidate.assetCommitment)&&hex(candidate.quoteHash)&&hex(candidate.termsHash)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(candidate.reviewId),"Invalid candidate");
 need(Number.isSafeInteger(tx?.now)&&tx.now>=candidate.createdAt&&tx.now<=candidate.payUntil,"Outside signed quote");
 const old=account(oldBytes,tx.stateUpdate?.oldHash,candidate.admission,candidate.codeHash),next=account(newBytes,tx.stateUpdate?.newHash,candidate.admission,candidate.codeHash);
 const a=readStorage(old.data),b=readStorage(next.data),amount=BigInt(candidate.amountNano);
 need(amount>200000000n&&a.network===-3&&b.network===-3&&a.asset===num(candidate.assetCommitment)&&b.asset===a.asset&&a.epoch===BigInt(candidate.epoch)&&b.epoch===a.epoch&&a.epoch>0n,"Wrong asset or epoch");
 need(Array.isArray(candidate.validators)&&candidate.validators.length===3&&new Set(candidate.validators).size===3&&candidate.validators.every(hex)&&a.keys.size===3&&b.keys.size===3&&candidate.validators.every((k,i)=>a.keys.get(i)===num(k)&&b.keys.get(i)===num(k)),"Validator mismatch");
 need(a.listed&&!b.listed&&a.accepted===0n&&a.fundedAt===0n&&a.winner.bits.length===0&&a.winner.refs.length===0&&b.accepted===amount&&b.fundedAt===BigInt(tx.now),"Not first accepted payment");
 need(hash(a.terms)===candidate.termsHash&&hash(b.terms)===candidate.termsHash&&a.rejected===b.rejected&&a.count===b.count&&hash(a.refunds)===hash(b.refunds),"Terms or refund liabilities changed");
 const receipt=b.winner.beginParse();
 need(receipt.loadAddress().toRawString()===candidate.buyer&&receipt.loadUintBig(128)===num(candidate.reviewId.replaceAll("-",""))&&receipt.loadUintBig(256)===num(candidate.quoteHash)&&receipt.loadCoins()===amount&&receipt.loadUint(8)===0,"Winner receipt mismatch");receipt.endParse();
 need(next.balance>=amount,"Accepted principal not covered");
 return Object.freeze({acceptedTransitionMatched:true,postStateHash:tx.stateUpdate.newHash.toString("hex"),fundedAt:tx.now,mayMarkPaid:false,mayNotifyDelivery:false,mayBroadcast:false});
}
function executed(tx,buyer){
 const p=tx.description;need(p?.type==="generic"&&p.aborted===false&&p.computePhase?.type==="vm"&&p.computePhase.success===true,"Failed execution");
 if(buyer||p.actionPhase)need(p.actionPhase?.success===true&&p.actionPhase.resultCode===0,"Failed action");
}
export function inspectAdmissionPaymentCells(c,buyerCell,admissionCell){
 need(c?.networkGlobalId===-3&&c.mayBroadcast===false&&buyerCell instanceof Cell&&admissionCell instanceof Cell&&hash(buyerCell)!==hash(admissionCell),"Invalid transaction cells");
 const bt=loadTransaction(buyerCell.beginParse()),at=loadTransaction(admissionCell.beginParse());
 const buyer=Address.parseRaw(c.buyer),dest=Address.parseRaw(c.admission);
 need(bt.address===num(buyer.hash.toString("hex"))&&at.address===num(dest.hash.toString("hex")),"Wrong account");
 executed(bt,true);executed(at,false);
 need(bt.now>=c.createdAt&&at.now>=bt.now&&at.now<=c.payUntil,"Wrong time window");
 const sent=messages(buyerCell),received=messages(admissionCell);
 need(received.inbound,"No inbound message");
 const mh=hash(received.inbound);need(sent.outbound.filter(x=>hash(x)===mh).length===1,"Missing exact message link");
 const msg=loadMessage(received.inbound.beginParse());
 need(msg.info.type==="internal"&&!msg.info.bounced&&msg.info.src.equals(buyer)&&msg.info.dest.equals(dest)&&msg.info.value.coins===BigInt(c.amountNano)&&!msg.init&&hash(msg.body)===c.bodyHash,"Wrong payment message");
 const s=msg.body.beginParse();need(s.loadUint(32)===0x43410102&&hash(s.loadRef())===c.quoteHash,"Wrong signed quote");s.loadRef();s.endParse();
 return {buyerTransactionHash:hash(buyerCell),admissionTransactionHash:hash(admissionCell),messageHash:mh};
}
function read(path){need(typeof path==="string"&&isAbsolute(path),"Absolute evidence file required");const s=statSync(path);need(s.isFile()&&s.size>0&&s.size<=8*1024*1024,"Evidence file size");const b=readFileSync(path);need(b.length>0&&b.length<=8*1024*1024,"Evidence size changed");return b}
// Historical only. Reconstruct the signed candidate from independently assembled
// bound fixtures, then authenticate both exact transactions using native proofs.
// Signer evidence remains fixture-only; never use this output to settle a trade.
export function verifyHistoricalAdmissionPayment({config,job,request,submissions,reviewTime,proof,local}={}){
 need(request?.networkGlobalId===-3&&proof?.networkGlobalId===-3,"Testnet only");
 const assembled=assembleBoundFixtureQuorum({config,job,request,submissions,now:reviewTime});
 const s=job.snapshot,e=submissions[0].evidence;
 const c={networkGlobalId:-3,mayBroadcast:false,reviewId:request.reviewId,admission:s.admission_address,buyer:s.buyer_wallet,assetCommitment:s.asset_commitment,codeHash:s.code_hash,termsHash:request.termsHash,quoteHash:request.quoteHash,bodyHash:hash(assembled.body),amountNano:assembled.report.amountNano,epoch:e.chain.epoch,validators:config.policy.validators,createdAt:Math.floor(Date.parse(e.review.createdAt)/1000),payUntil:request.payUntil};
 need(proof.admission===c.admission,"Wrong proof destination");
 const buyer=authenticateChannelTransaction(proof.buyer,c.buyer,local),admission=authenticateChannelTransaction(proof.admissionTransaction,c.admission,local);
 const m=inspectAdmissionPaymentCells(c,buyer.transactionCell,admission.transactionCell),state=inspectAdmissionAcceptedTransition(c,admission.transaction,read(proof.oldAccountFile),read(proof.newAccountFile));
 const evidence={networkGlobalId:-3,reviewId:c.reviewId,admission:c.admission,bodyHash:c.bodyHash,quoteHash:c.quoteHash,amountNano:c.amountNano,codeHash:c.codeHash,buyerLt:String(buyer.transaction.lt),admissionLt:String(admission.transaction.lt),...m,postStateHash:state.postStateHash,fundedAt:state.fundedAt,buyerMasterchainBlock:buyer.masterchainBlock,admissionMasterchainBlock:admission.masterchainBlock};
 return Object.freeze({...evidence,evidenceHash:createHash("sha256").update(JSON.stringify(evidence)).digest("hex"),historicalPaymentAuthenticated:true,latestAdmissionStateVerified:false,independentLiveSignerEvidenceVerified:false,paymentConfirmed:false,mayMarkPaid:false,mayNotifyDelivery:false,mayBroadcast:false});
}
