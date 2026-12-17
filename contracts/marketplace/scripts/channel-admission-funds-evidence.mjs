// R1 B: two pinned fixture evidence sources, no live proof or payment authority.
import {createHash,createPublicKey,verify} from "node:crypto";
import {reviewAdmissionFundsRecovery,bindExhaustedRecoveryReview} from "./channel-admission-funds-recovery.mjs";
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const addr=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&!/^0:0+$/.test(x);
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=="00000000-0000-0000-0000-000000000000";
const name=x=>typeof x==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(x);
const need=(v,m)=>{if(!v)throw Error(m)};
const hash=x=>createHash("sha256").update(x).digest("hex");
export const fundsSafetyFlags=Object.freeze({fixtureOnly:true,networkGlobalId:-3,refundAuthorized:false,mayBroadcast:false,maySign:false,paymentConfirmed:false,realOrderCreated:false,mayMigrate:false,independentProofVerified:false});
const deny=()=>Object.freeze({classification:"quarantined_evidence",...fundsSafetyFlags});
function pinValid(pin){
 need(pin?.networkGlobalId===-3&&addr(pin.admission)&&hex(pin.assetCommitment)&&hex(pin.stateHash)&&hex(pin.snapshotHash)&&typeof pin.head==="string"&&/^\(-1,8000000000000000,[1-9][0-9]{0,9}\):[0-9A-F]{64}:[0-9A-F]{64}$/.test(pin.head)&&uuid(pin.reviewId),"invalid pin");
}
function configValid(config){
 need(config?.fixtureOnly===true&&config.networkGlobalId===-3&&Array.isArray(config.sources)&&config.sources.length===2,"fixture sources required");
 need(config.sources.every(s=>name(s.sourceId)&&hex(s.publicKey))&&new Set(config.sources.map(s=>s.sourceId)).size===2&&new Set(config.sources.map(s=>s.publicKey)).size===2,"distinct sources required");
}
function statement(config,pin,index,snapshot,observationId,observedAt){
 configValid(config);pinValid(pin);need(index===0||index===1,"source index");
 need(uuid(observationId)&&Number.isSafeInteger(observedAt)&&observedAt>0,"observation identity");
 for(const k of ["networkGlobalId","admission","assetCommitment","stateHash","head"])need(snapshot?.[k]===pin[k],"snapshot pin mismatch");
 const r=reviewAdmissionFundsRecovery(snapshot);
 need(r.snapshotHash===pin.snapshotHash&&r.fixtureOnly===true&&r.refundAuthorized===false,"snapshot reconciliation failed");
 return {schemaVersion:1,networkGlobalId:-3,reviewId:pin.reviewId,admission:pin.admission,assetCommitment:pin.assetCommitment,stateHash:pin.stateHash,head:pin.head,snapshotHash:r.snapshotHash,index,sourceId:config.sources[index].sourceId,publicKey:config.sources[index].publicKey,observationId,observedAt};
}
export function fundsObservationBytes(s){
 return Buffer.from(JSON.stringify(["freegment:funds-recovery-observation:v1",s.schemaVersion,s.networkGlobalId,s.reviewId,s.admission,s.assetCommitment,s.stateHash,s.head,s.snapshotHash,s.index,s.sourceId,s.publicKey,s.observationId,s.observedAt]));
}
// Each injected fixture reader gets only the lookup identity and pinned head.
// No secret key accepted; the external fixture signs returned statement bytes.
export async function collectFundsObservation({config,pin,index,read,observationId,clock=()=>Math.floor(Date.now()/1000)}={}){
 pinValid(pin);configValid(config);need(index===0||index===1,"source index");need(typeof read==="function"&&typeof clock==="function","reader required");
 const start=clock(),snapshot=await read(Object.freeze({networkGlobalId:-3,admission:pin.admission,assetCommitment:pin.assetCommitment,head:pin.head}));
 const observedAt=clock();need(Number.isSafeInteger(start)&&observedAt>=start&&observedAt-start<=15,"reader time exceeded");
 return {snapshot,statement:statement(config,pin,index,snapshot,observationId,observedAt)};
}
export function verifyFundsObservationPair({config,pin,packets,now=Math.floor(Date.now()/1000)}={}){
 try{
  configValid(config);pinValid(pin);need(Array.isArray(packets)&&packets.length===2&&Number.isSafeInteger(now),"two packets required");
  const ordered=[...packets].sort((a,b)=>a.statement.index-b.statement.index);
  const proof=ordered.map((p,i)=>{
   const s=statement(config,pin,i,p.snapshot,p.statement.observationId,p.statement.observedAt);
   need(JSON.stringify(s)===JSON.stringify(p.statement)&&s.observedAt<=now&&now-s.observedAt<=30,"statement mismatch or stale");
   need(typeof p.signature==="string"&&/^[0-9a-f]{128}$/.test(p.signature),"invalid signature");
   const key=createPublicKey({key:Buffer.from("302a300506032b6570032100"+s.publicKey,"hex"),type:"spki",format:"der"});
   const bytes=fundsObservationBytes(s);need(verify(null,bytes,key,Buffer.from(p.signature,"hex")),"invalid signature");
   return {...s,signature:p.signature,packetHash:hash(Buffer.concat([bytes,Buffer.from(p.signature,"hex")]))};
  });
  need(proof[0].observationId!==proof[1].observationId&&proof[0].packetHash!==proof[1].packetHash&&Math.abs(proof[0].observedAt-proof[1].observedAt)<=15,"duplicate or divergent evidence");
  const snapshot=ordered[0].snapshot,r=reviewAdmissionFundsRecovery(snapshot);
  const claims=snapshot.inbounds.flatMap(m=>[{hash:m.messageHash,kind:"message"},{hash:m.transactionHash,kind:"transaction"}]).sort((a,b)=>a.hash.localeCompare(b.hash));
  const migrations=r.exhausted.map(x=>bindExhaustedRecoveryReview({snapshot,expectedSnapshotHash:r.snapshotHash,receiptIndex:x.index,receiptHash:x.receiptHash,payer:x.payer,dispatchHash:x.dispatchHash}));
  need(migrations.every(x=>x.classification==="migration_review_only"),"migration binding failed");
  const evidence={reviewId:pin.reviewId,admission:pin.admission,assetCommitment:pin.assetCommitment,stateHash:pin.stateHash,head:pin.head,snapshotHash:r.snapshotHash,classification:r.classification,accounting:r.accounting,protectedPrincipalNano:r.protectedPrincipalNano,unknownGrossNano:r.unknownGrossNano,conservativeCoverageShortfallNano:r.conservativeCoverageShortfallNano,unknown:r.unknown,migrations,claims,observers:proof};
  return Object.freeze({classification:"fixture_evidence_review_only",evidence,evidenceHash:hash(JSON.stringify(evidence)),...fundsSafetyFlags});
 }catch{return deny()}
}
