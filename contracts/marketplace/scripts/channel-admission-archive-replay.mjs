// Independently re-run historical and current account verification using
// archived bytes, original signed job/evidence and pinned native trust anchor.
// Native lite-client may perform read-only proof queries; not offline replay.
import {Cell} from "@ton/core";
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,isAbsolute} from "node:path";
import {createHash} from "node:crypto";
import {verifyAdmissionArchive,restoreAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
import {verifyHistoricalAdmissionPayment} from "./channel-admission-chain-proof.mjs";
import {verifyTestnetMasterchainAnchor,verifyTestnetMasterchainContinuity} from "./v3-testnet-masterchain-proof.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {authenticatedBlockGenUtime} from "./v3-testnet-current-vault-proof.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
import {inspectAdmissionHeadPolicy} from "./channel-admission-finality.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hash=b=>createHash("sha256").update(b).digest("hex");
const flags={paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,mayNotifyDelivery:false,maySign:false,refundAuthorized:false,independentLiveSignerEvidenceVerified:false,externalImmutableBackupVerified:false,offlineReplayVerified:false};
function block(id,wc){
 const canonical=parseLiteBlockId(id,wc),m=/^\((-1|0),([0-9A-F]{16}),(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(canonical);
 need(m&&Number(m[1])===wc,"Invalid replay block ID");return {canonical,seqno:Number(m[3]),rootHash:m[4].toLowerCase(),fileHash:m[5].toLowerCase()};
}
export function verifyReplayBlockBytes(bytes,id,wc){
 const b=block(id,wc),roots=Cell.fromBoc(bytes);
 need(roots.length===1&&roots[0].hash().toString("hex")===b.rootHash&&hash(bytes)===b.fileHash,"Archived block hash mismatch");return b;
}
export function replayAdmissionArchive({archiveDirectory,expected,config,job,request,submissions,reviewTime,locators,local}={}){
 let dir,phase="input";
 try{
  need(expected?.networkGlobalId===-3&&expected.classification==="authenticated_historical_review_only"&&request?.networkGlobalId===-3&&request.reviewId===expected.reviewId&&isAbsolute(local?.binary??"")&&isAbsolute(local?.config??""),"Invalid replay request");
  need(expected.paymentConfirmed===false&&expected.mayMarkPaid===false&&expected.mayBroadcast===false&&expected.independentLiveSignerEvidenceVerified===false,"Unsafe replay evidence");
  phase="archive";dir=mkdtempSync(join(tmpdir(),"admission-replay-"));
  restoreAdmissionArchive({sourceDirectory:archiveDirectory,destinationDirectory:dir,archiveHash:expected.archiveHash,expected});
  const root=join(dir,expected.archiveHash),read=n=>readFileSync(join(root,n));
  phase="block_binding";
  const current=verifyReplayBlockBytes(read("current-masterchain.boc"),expected.head,-1);
  const loc=(l,n,mcName)=>{
   const mc=verifyReplayBlockBytes(read(mcName),l?.masterchainBlock,-1);
   verifyReplayBlockBytes(read(n),l?.shardBlock,0);
   return {account:l.account,lt:l.lt,hash:l.hash,shardBlock:l.shardBlock,masterchainSeqno:mc.seqno,masterchainRootHash:mc.rootHash,masterchainFileHash:mc.fileHash,blockFile:join(root,n)};
  };
  const proof={networkGlobalId:-3,admission:expected.admission,buyer:loc(locators?.buyer,"buyer-shard.boc","buyer-masterchain.boc"),admissionTransaction:loc(locators?.admissionTransaction,"admission-shard.boc","admission-masterchain.boc"),oldAccountFile:join(root,"old-account.boc"),newAccountFile:join(root,"new-account.boc")};
  phase="historical_proof";
  const h=verifyHistoricalAdmissionPayment({config,job,request,submissions,reviewTime,proof,local});
  need(h.evidenceHash===expected.historicalEvidenceHash&&["reviewId","admission","bodyHash","quoteHash","amountNano","buyerTransactionHash","admissionTransactionHash","messageHash","postStateHash","fundedAt"].every(k=>h[k]===expected[k]),"Replayed historical identity mismatch");
  phase="head_authentication";
  const opts={binary:local.binary,config:local.config,serverIndex:local.serverIndex??0};
  const a=verifyTestnetMasterchainAnchor({...opts,seqno:current.seqno,rootHash:current.rootHash,fileHash:current.fileHash});
  need(a.masterchainProofVerified===true&&a.masterchainBlock===current.canonical,"Head not authenticated");
  const time=authenticatedBlockGenUtime(read("current-masterchain.boc"),current.canonical);
  // Historical replay checks policy at original authenticated head time, not
  // present-day freshness; it cannot authorize a current delivery transition.
  const depth=inspectAdmissionHeadPolicy({buyerAnchor:h.buyerMasterchainBlock,admissionAnchor:h.admissionMasterchainBlock,head:current.canonical,headTime:time,now:time,fundedAt:h.fundedAt});
  need(expected.headTime===time&&expected.headSeqno===current.seqno&&expected.depth===depth.depth,"Recorded head policy mismatch");
  phase="continuity";
  if(expected.previousHead){const p=block(expected.previousHead,-1);need(p.seqno<=current.seqno&&(p.seqno!==current.seqno||p.canonical===current.canonical),"Previous head conflict")}
  for(const earlier of new Set([h.buyerMasterchainBlock,h.admissionMasterchainBlock,...(expected.previousHead&&expected.previousHead!==current.canonical?[expected.previousHead]:[])])){
   const s=verifyTestnetMasterchainContinuity({...opts,earlier,later:current.canonical});
   need(s.segmentAuthenticated===true&&s.earlier===earlier&&s.later===current.canonical,"Replay continuity mismatch");
  }
  phase="current_account";
  const d=verifyRefundShardDescriptor(read("current-masterchain.boc"),current.canonical,expected.shardBlock,h.admission);
  need(d.exactDescriptorMatched===true,"Replay shard mismatch");
  const state=verifyNativeAccountProof({proof:read("current-account-proof.boc"),shardBlock:expected.shardBlock,account:h.admission,expectedAccountHash:h.postStateHash,expectedCodeHash:h.codeHash,expectedLastTransactionHash:h.admissionTransactionHash,expectedLastTransactionLt:h.admissionLt,accountBoc:read("current-account.boc"),networkGlobalId:-3});
  need(state.blockToStateRootVerified===true&&state.shardStateToAccountDictionaryPathVerified===true,"Replay account mismatch");
  const e={fundedAt:h.fundedAt,archiveHash:expected.archiveHash,historicalEvidenceHash:h.evidenceHash,networkGlobalId:-3,reviewId:h.reviewId,admission:h.admission,bodyHash:h.bodyHash,quoteHash:h.quoteHash,amountNano:h.amountNano,buyerTransactionHash:h.buyerTransactionHash,admissionTransactionHash:h.admissionTransactionHash,messageHash:h.messageHash,postStateHash:h.postStateHash,head:current.canonical,headSeqno:current.seqno,headTime:time,depth:depth.depth,shardBlock:expected.shardBlock,previousHead:expected.previousHead??null};
  need(hash(JSON.stringify(e))===expected.evidenceHash,"Replay final evidence hash mismatch");
  return Object.freeze({classification:"historical_replay_review_only",archiveHash:expected.archiveHash,evidenceHash:expected.evidenceHash,nativeReplayVerified:true,currentFreshnessVerified:false,...flags});
 }catch{return Object.freeze({classification:"quarantined",stage:phase,nativeReplayVerified:false,currentFreshnessVerified:false,...flags})}
 finally{if(dir)rmSync(dir,{recursive:true,force:true})}
}
