// P3.5 B: read-only candidate. No DB, wallet, payment transition, delivery or refund.
// No externally supplied verification boolean can enter the native proof path.
import {mkdtempSync,writeFileSync,rmSync,readFileSync,lstatSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,isAbsolute} from "node:path";
import {createHash} from "node:crypto";
import {Cell} from "@ton/core";
import {acquireAdmissionPaymentEvidence} from "./channel-admission-evidence-acquire.mjs";
import {authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {acquireHistoricalAdmissionAccounts} from "./channel-admission-historical-account.mjs";
import {verifyHistoricalAdmissionPayment} from "./channel-admission-chain-proof.mjs";
import {archiveAdmissionEvidence} from "./channel-admission-evidence-archive.mjs";
import {fetchHistoricalTestnetBlock,fetchCurrentTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
import {verifyTestnetMasterchainAnchor,verifyTestnetMasterchainContinuity} from "./v3-testnet-masterchain-proof.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {authenticatedBlockGenUtime} from "./v3-testnet-current-vault-proof.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
const need=(x,m)=>{if(!x)throw Error(m)};
const hash=b=>createHash("sha256").update(b).digest("hex");
const flags=Object.freeze({paymentConfirmed:false,mayMarkPaid:false,mayNotifyDelivery:false,maySign:false,mayBroadcast:false,refundAuthorized:false});
function block(id){
 const canonical=parseLiteBlockId(id,-1),m=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(canonical);
 return {canonical,seqno:Number(m[1]),rootHash:m[2].toLowerCase(),fileHash:m[3].toLowerCase()};
}
// Provisional review policy, not a claim about TON consensus finality.
export const ADMISSION_MIN_MC_DEPTH=12;
export function inspectAdmissionHeadPolicy({buyerAnchor,admissionAnchor,head,headTime,now,fundedAt}={}){
 const a=block(buyerAnchor),b=block(admissionAnchor),c=block(head);
 need(a.seqno<=b.seqno&&(a.seqno!==b.seqno||a.canonical===b.canonical),"Conflicting historical anchors");
 need(c.seqno-b.seqno>=ADMISSION_MIN_MC_DEPTH,"Insufficient review depth");
 need(Number.isSafeInteger(headTime)&&Number.isSafeInteger(now)&&Number.isSafeInteger(fundedAt)&&headTime>=fundedAt&&headTime<=now+5&&headTime>=now-120,"Stale or invalid authenticated head time");
 return {depth:c.seqno-b.seqno,head:c.canonical,...flags};
}
function privateBoc(path){
 need(typeof path==="string"&&isAbsolute(path),"Staged account preimage required");
 const st=lstatSync(path);need(st.isFile()&&!st.isSymbolicLink()&&(st.mode&0o077)===0&&st.size>0&&st.size<=8*1024*1024,"Unsafe staged account preimage");
 const bytes=readFileSync(path);need(bytes.length>0&&bytes.length<=8*1024*1024,"Account preimage size");
 return bytes;
}
function stage(dir,name,bytes,max){
 need(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=max,"Bounded proof bytes required");
 const path=join(dir,name);writeFileSync(path,bytes,{flag:"wx",mode:0o600});return path;
}
function quarantine(stage){
 return Object.freeze({classification:"quarantined",stage,networkGlobalId:-3,historicalPaymentAuthenticated:false,latestAdmissionStateVerified:false,reviewDepthSatisfied:false,...flags});
}
// Explicit stage boundaries; all errors fail closed. No retry of a transaction
// and no blanket classification of an unknown transfer as a refund.
export async function reviewAdmissionFinalityOnce({target,config,job,request,submissions,reviewTime,oldAccountFile,newAccountFile,local,previousHead,archiveDirectory}={}){
 let dir,phase="input";
 try{
  need(target?.networkGlobalId===-3&&request?.networkGlobalId===-3&&target.admission===job?.snapshot?.admission_address&&target.buyer===job?.snapshot?.buyer_wallet,"Unbound target");
  need(isAbsolute(local?.binary??"")&&isAbsolute(local?.config??"")&&isAbsolute(archiveDirectory??""),"Native verifier and private archive required");
  need((oldAccountFile===undefined)===(newAccountFile===undefined),"Both staged account files required together");
  phase="discovery";
  const discovery=await acquireAdmissionPaymentEvidence({target});
  dir=mkdtempSync(join(tmpdir(),"admission-proof-"));
  const locator=(x,name)=>{const {blockBytes,...rest}=x;return {...rest,blockFile:stage(dir,name,blockBytes,32*1024*1024)}};
  const proof={networkGlobalId:-3,admission:target.admission,buyer:locator(discovery.buyer,"buyer.boc"),admissionTransaction:locator(discovery.admissionTransaction,"admission.boc")};
  phase="historical_accounts";
  let old,next;
  if(oldAccountFile!==undefined){old=privateBoc(oldAccountFile);next=privateBoc(newAccountFile)}
  else{
   const a=authenticateChannelTransaction(proof.admissionTransaction,target.admission,local);
   ({old,next}=await acquireHistoricalAdmissionAccounts({account:target.admission,anchor:a.masterchainBlock,transaction:a.transaction}));
  }
  proof.oldAccountFile=stage(dir,"old.boc",old,8*1024*1024);proof.newAccountFile=stage(dir,"new.boc",next,8*1024*1024);
  phase="historical_proof";
  const h=verifyHistoricalAdmissionPayment({config,job,request,submissions,reviewTime,proof,local});
  need(h.admissionTransactionHash===target.transactionHash&&h.messageHash===target.messageHash,"Observed message or transaction changed");
  phase="head_acquisition";
  const historical=block(h.admissionMasterchainBlock),current=await fetchCurrentTestnetVaultProof({account:h.admission,minMasterchainSeqno:historical.seqno+ADMISSION_MIN_MC_DEPTH});
  const head=block(current.masterchainBlock),opts={binary:local.binary,config:local.config,serverIndex:local.serverIndex??0};
  phase="head_authentication";
  const anchor=verifyTestnetMasterchainAnchor({...opts,seqno:head.seqno,rootHash:head.rootHash,fileHash:head.fileHash});
  need(anchor.masterchainBlock===head.canonical&&anchor.masterchainProofVerified===true,"Unauthenticated head");
  const roots=Cell.fromBoc(current.masterchainBytes);
  need(roots.length===1&&roots[0].hash().toString("hex")===head.rootHash&&hash(current.masterchainBytes)===head.fileHash,"Head bytes mismatch");
  const time=authenticatedBlockGenUtime(current.masterchainBytes,head.canonical);
  inspectAdmissionHeadPolicy({buyerAnchor:h.buyerMasterchainBlock,admissionAnchor:h.admissionMasterchainBlock,head:head.canonical,headTime:time,now:Math.floor(Date.now()/1000),fundedAt:h.fundedAt});
  phase="continuity";
  const prior=previousHead===undefined?null:block(previousHead);
  if(prior)need(prior.seqno<=head.seqno&&(prior.seqno!==head.seqno||prior.canonical===head.canonical),"Previously observed head conflicts");
  for(const earlier of new Set([h.buyerMasterchainBlock,h.admissionMasterchainBlock,...(prior&&prior.seqno<head.seqno?[prior.canonical]:[])])){
   const segment=verifyTestnetMasterchainContinuity({...opts,earlier,later:head.canonical});
   need(segment.segmentAuthenticated===true&&segment.later===head.canonical&&segment.earlier===earlier,"Historical anchor conflict");
  }
  phase="current_account";
  const desc=verifyRefundShardDescriptor(current.masterchainBytes,head.canonical,current.shardBlock,h.admission);
  need(desc.exactDescriptorMatched===true,"Current shard descriptor mismatch");
  const state=verifyNativeAccountProof({proof:current.accountProofBytes,shardBlock:current.shardBlock,account:h.admission,expectedAccountHash:h.postStateHash,expectedCodeHash:h.codeHash,expectedLastTransactionHash:h.admissionTransactionHash,expectedLastTransactionLt:h.admissionLt,accountBoc:current.accountStateBytes,networkGlobalId:-3});
  need(state.blockToStateRootVerified===true&&state.shardStateToAccountDictionaryPathVerified===true,"Current account membership mismatch");
  phase="freshness";
  const depth=inspectAdmissionHeadPolicy({buyerAnchor:h.buyerMasterchainBlock,admissionAnchor:h.admissionMasterchainBlock,head:head.canonical,headTime:time,now:Math.floor(Date.now()/1000),fundedAt:h.fundedAt});
  phase="archive";
  const buyerMc=await fetchHistoricalTestnetBlock({blockId:h.buyerMasterchainBlock,workchain:-1});
  const admissionMc=h.admissionMasterchainBlock===h.buyerMasterchainBlock?buyerMc:await fetchHistoricalTestnetBlock({blockId:h.admissionMasterchainBlock,workchain:-1});
  const archived=archiveAdmissionEvidence({directory:archiveDirectory,identity:{networkGlobalId:-3,reviewId:h.reviewId,historicalEvidenceHash:h.evidenceHash,head:head.canonical},files:{
   "buyer-shard.boc":discovery.buyer.blockBytes,"admission-shard.boc":discovery.admissionTransaction.blockBytes,"buyer-masterchain.boc":buyerMc,"admission-masterchain.boc":admissionMc,"old-account.boc":old,"new-account.boc":next,"current-masterchain.boc":current.masterchainBytes,"current-account-proof.boc":current.accountProofBytes,"current-account.boc":current.accountStateBytes
  }});
  phase="freshness";
  inspectAdmissionHeadPolicy({buyerAnchor:h.buyerMasterchainBlock,admissionAnchor:h.admissionMasterchainBlock,head:head.canonical,headTime:time,now:Math.floor(Date.now()/1000),fundedAt:h.fundedAt});
  const evidence={fundedAt:h.fundedAt,archiveHash:archived.archiveHash,historicalEvidenceHash:h.evidenceHash,networkGlobalId:-3,reviewId:h.reviewId,admission:h.admission,bodyHash:h.bodyHash,quoteHash:h.quoteHash,amountNano:h.amountNano,buyerTransactionHash:h.buyerTransactionHash,admissionTransactionHash:h.admissionTransactionHash,messageHash:h.messageHash,postStateHash:h.postStateHash,head:head.canonical,headSeqno:head.seqno,headTime:time,depth:depth.depth,shardBlock:current.shardBlock,previousHead:prior?.canonical??null};
  return Object.freeze({...evidence,evidenceHash:hash(JSON.stringify(evidence)),classification:"authenticated_historical_review_only",historicalPaymentAuthenticated:true,latestAdmissionStateVerified:true,reviewDepthSatisfied:true,independentLiveSignerEvidenceVerified:false,...flags});
 }catch{return quarantine(phase)}
 finally{if(dir)rmSync(dir,{recursive:true,force:true})}
}
