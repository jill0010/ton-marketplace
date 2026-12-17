// R3 D: versioned fixture public-key governance. No live custody or private
// key import, no production authority. Trusted external genesis and HEAD pin.
import {createHash,createPublicKey,verify} from "node:crypto";
import {lstatSync,fstatSync,mkdirSync,rmdirSync,readdirSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectChannelPolicy,verifyAuthenticatedQuorum,verifyTask,verifySource} from "./channel-admission-r3-authenticated-channel.mjs";
import {inspectR3Request,r3Flags} from "./channel-admission-r3-signer-boundary.mjs";
import {inspectR3LedgerClaims,reserveR3SignerTask,persistR3SignerResponse,recoverR3SigningReview} from "./channel-admission-r3-global-ledger.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x),digest=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const flags=Object.freeze({...r3Flags,productionTransportVerified:false,distributedLedgerVerified:false,productionKeyLifecycleVerified:false,externalHeadAnchorVerified:false});
const result=(classification,extra={})=>Object.freeze({classification,...extra,decision:"NO_GO",...flags});
const blocked=()=>result("lifecycle_blocked");
const epochName=n=>"epoch-"+String(n).padStart(4,"0"),eventName=n=>"event-"+String(n).padStart(4,"0")+".json";
const maxEpochs=32;
function keyCheck(key,b,s){need(hex(key)&&typeof s==="string"&&/^[0-9a-f]{128}$/.test(s)&&verify(null,b,createPublicKey({key:Buffer.from("302a300506032b6570032100"+key,"hex"),format:"der",type:"spki"}),Buffer.from(s,"hex")),"governance signature")}
function trustOf(trust){
 exact(trust,["fixtureOnly","networkGlobalId","genesisPolicy","governors","createdAt"]);
 need(trust.fixtureOnly===true&&trust.networkGlobalId===-3&&Number.isSafeInteger(trust.createdAt)&&trust.createdAt>0,"genesis trust");
 const p=inspectChannelPolicy(trust.genesisPolicy);
 need(Array.isArray(trust.governors)&&trust.governors.length===3&&trust.governors.every(hex),"three governor pins");
 const used=[p.coordinatorKey,...p.roster.map(v=>v.publicKey),...p.sources.map(v=>v.publicKey),...trust.governors];
 need(new Set(used).size===10,"role key overlap");
 return {head:hash(["freegment:r3:fixture-genesis:v1",-3,p.policyHash,trust.governors,trust.createdAt]),policy:trust.genesisPolicy,used:new Set(used)};
}
export function r3LifecycleGenesisHead(trust){return trustOf(trust).head}
function dir(d){need(typeof d==="string"&&isAbsolute(d),"absolute directory");const s=lstatSync(d);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,"private directory")}
function sync(p){const f=openSync(p,"r");try{fsyncSync(f)}finally{closeSync(f)}}
function write(p,x){const f=openSync(p,"wx",0o600);try{writeFileSync(f,JSON.stringify(x)+"\n");fsyncSync(f)}finally{closeSync(f)}}
function read(p){const f=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(f);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=65536,"unsafe event");const b=readFileSync(f);need(b.length===s.size&&fstatSync(f).size===s.size,"event changed");return JSON.parse(b.toString("utf8"))}finally{closeSync(f)}}
function locked(d,fn){
 try{dir(d);const lock=join(d,".lock");mkdirSync(lock,{mode:0o700});sync(d);
  try{const r=fn();rmdirSync(lock);sync(d);return r}catch{return blocked()}
 }catch{return blocked()}
}
export function initializeR3Lifecycle({directory,trust}={}){
 try{const g=trustOf(trust);return locked(directory,()=>{
  if(readdirSync(directory).some(x=>x!==".lock"))return result("already_initialized");
  mkdirSync(join(directory,epochName(1)),{mode:0o700});sync(directory);
  return result("initialized_fixture_lifecycle",{head:g.head,version:1});
 })}catch{return blocked()}
}
const proposalKeys=["fixtureOnly","networkGlobalId","previousHead","version","action","index","newPublicKey","oldLedgerHead","oldLedgerSequence","effectiveAt","expiresAt"];
export function lifecycleProposalBytes(p){
 exact(p,proposalKeys);
 need(p.fixtureOnly===true&&p.networkGlobalId===-3&&hex(p.previousHead)&&Number.isInteger(p.version)&&p.version>=2&&p.version<=maxEpochs&&["rotate","revoke","recover"].includes(p.action)&&Number.isInteger(p.index)&&p.index>=0&&p.index<3,"proposal identity");
 need(p.action==="revoke"?p.newPublicKey===null:hex(p.newPublicKey),"replacement key");
 need(digest(p.oldLedgerHead)&&Number.isInteger(p.oldLedgerSequence)&&p.oldLedgerSequence>=0&&p.oldLedgerSequence<=2048,"closed ledger pin");
 need(Number.isSafeInteger(p.effectiveAt)&&Number.isSafeInteger(p.expiresAt)&&p.effectiveAt>0&&p.expiresAt>p.effectiveAt&&p.expiresAt-p.effectiveAt<=30,"proposal validity");
 return Buffer.from(JSON.stringify(["freegment:r3:NON_EXECUTABLE:lifecycle-governance:v1",...proposalKeys.map(k=>p[k])]));
}
export function lifecyclePossessionBytes(p){return Buffer.from(JSON.stringify(["freegment:r3:NON_EXECUTABLE:new-key-possession:v1",createHash("sha256").update(lifecycleProposalBytes(p)).digest("hex")]))}
function transition(s,trust,event){
 exact(event,["proposal","approvals","possession","committedAt"]);
 const p=event.proposal,b=lifecycleProposalBytes(p);
 need(p.previousHead===s.head&&p.version===s.version+1&&p.effectiveAt>=s.activeAt&&Number.isSafeInteger(event.committedAt)&&event.committedAt>=p.effectiveAt&&event.committedAt<p.expiresAt&&event.committedAt>=s.activeAt,"governance continuity");
 need(Array.isArray(event.approvals)&&event.approvals.length>=(p.action==="revoke"?2:3)&&event.approvals.length<=3,"governor quorum");
 const seen=new Set();for(const a of event.approvals){exact(a,["index","signature"]);need(Number.isInteger(a.index)&&a.index>=0&&a.index<3&&!seen.has(a.index),"governor index");keyCheck(trust.governors[a.index],b,a.signature);seen.add(a.index)}
 let policy=s.policy,revoked=s.revoked;
 if(p.action==="revoke"){need(revoked===null&&event.possession===null,"already revoked");revoked=p.index}
 else{
  need((p.action==="recover"?revoked===p.index:revoked===null)&&!s.used.has(p.newPublicKey),"invalid replacement or reused key");
  keyCheck(p.newPublicKey,lifecyclePossessionBytes(p),event.possession);
  policy={...policy,roster:policy.roster.map(v=>v.index===p.index?{...v,publicKey:p.newPublicKey}:v)};
  inspectChannelPolicy(policy);s.used.add(p.newPublicKey);revoked=null;
 }
 return {...s,head:hash(["freegment:r3:fixture-lifecycle-event:v1",s.head,event]),version:p.version,policy,revoked,activeAt:event.committedAt};
}
function inventory(d,epoch){
 const r=inspectR3LedgerClaims({directory:join(d,epochName(epoch.version)),policy:epoch.policy});need(r.classification==="verified_fixture_claim_inventory","epoch ledger invalid");return r;
}
function load(d,trust,expectedHead){
 const g=trustOf(trust);need(hex(expectedHead),"external head pin");
 const names=readdirSync(d).filter(n=>n!==".lock").sort(),events=names.filter(n=>n.startsWith("event-"));
 need(events.length<maxEpochs&&events.every((n,i)=>n===eventName(i+2)),"event sequence");
 const expected=[...events,...Array.from({length:events.length+1},(_,i)=>epochName(i+1))].sort();need(JSON.stringify(names)===JSON.stringify(expected),"epoch inventory");
 let s={...g,version:1,revoked:null,activeAt:trust.createdAt},history=[];
 for(const n of events){
  const event=read(join(d,n)),claims=inventory(d,s),p=event.proposal;
  need(claims.ledgerHead===p.oldLedgerHead&&claims.sequence===p.oldLedgerSequence&&claims.lastAt<=event.committedAt,"closed ledger changed");
  if(s.revoked!==null)need(claims.sequence===0,"revoked epoch contains work");
  history.push({...s,claims});s=transition(s,trust,event);
 }
 // Stale pin is a normal rejection, not a reason to strand the lock.
 if(s.head!==expectedHead)return null;
 const claims=inventory(d,s);if(s.revoked!==null)need(claims.sequence===0,"revoked epoch contains work");
 return {...s,claims,history};
}
function withState({directory,trust,expectedHead},fn){
 return locked(directory,()=>{const s=load(directory,trust,expectedHead);return s?fn(s):result("stale_lifecycle_head")});
}
export function inspectR3Lifecycle(args={}){
 return withState(args,s=>result(s.revoked===null?"active_fixture_epoch":"revoked_fixture_epoch",{head:s.head,version:s.version,policy:s.policy,revokedIndex:s.revoked,activeAt:s.activeAt,ledgerHead:s.claims.ledgerHead,ledgerSequence:s.claims.sequence,historyVersions:s.history.map(e=>e.version)}));
}
export function applyR3LifecycleEvent({directory,trust,expectedHead,proposal,approvals,possession,now}={}){
 return withState({directory,trust,expectedHead},s=>{
  let next,event;try{
   need(Number.isSafeInteger(now)&&proposal.effectiveAt<=now&&now<proposal.expiresAt&&now>=s.claims.lastAt&&proposal.oldLedgerHead===s.claims.ledgerHead&&proposal.oldLedgerSequence===s.claims.sequence,"stale governance or ledger pin");
   event={proposal,approvals:[...approvals].sort((a,b)=>a.index-b.index),possession,committedAt:now};next=transition(s,trust,event);
  }catch{return result("governance_rejected")}
  mkdirSync(join(directory,epochName(next.version)),{mode:0o700});
  write(join(directory,eventName(next.version)),event);sync(directory);
  return result(next.revoked===null?"fixture_key_version_advanced":"fixture_epoch_revoked",{head:next.head,version:next.version,revokedIndex:next.revoked});
 });
}
function active(s,version,now){return s.revoked===null&&s.version===version&&Number.isSafeInteger(now)&&now>=s.activeAt}
function oldConflict(s,request,input){
 const obs=input.sourcePacket.observation.observationId,nonce=input.challengePacket.challenge.nonce;
 const ids=new Set([request.reviewId,request.jobId,obs]);
 return s.history.some(e=>e.claims.claims.some(c=>ids.has(c.reviewId)||ids.has(c.jobId)||ids.has(c.observationId)||c.nonce===nonce||c.quoteHash===request.quoteHash));
}
export function reserveVersionedR3Task({directory,trust,expectedHead,version,request,input,now}={}){
 return withState({directory,trust,expectedHead},s=>{
  if(!active(s,version,now)||request?.issuedAt<s.activeAt)return result("inactive_key_version");
  try{inspectR3Request(request,now);verifyTask({policy:s.policy,request,challengePacket:input.challengePacket,taskSignature:input.taskSignature,now});verifySource({policy:s.policy,request,...input,now});if(oldConflict(s,request,input))return result("cross_version_replay")}catch{return result("invalid_task")}
  return reserveR3SignerTask({directory:join(directory,epochName(version)),policy:s.policy,request,input,now});
 });
}
export function persistVersionedR3Response({directory,trust,expectedHead,version,reservationHash,exchange,now}={}){
 return withState({directory,trust,expectedHead},s=>active(s,version,now)?persistR3SignerResponse({directory:join(directory,epochName(version)),policy:s.policy,reservationHash,exchange,now}):result("inactive_key_version"));
}
export function reviewVersionedR3Quorum({directory,trust,expectedHead,version,request,exchanges,now}={}){
 return withState({directory,trust,expectedHead},s=>{
  if(!active(s,version,now)||request?.issuedAt<s.activeAt)return result("inactive_key_version");
  const q=verifyAuthenticatedQuorum({policy:s.policy,request,exchanges,now});
  if(q.classification!=="r3_authenticated_fixture_review_only")return result("versioned_quorum_rejected");
  const saved=recoverR3SigningReview({directory:join(directory,epochName(version)),policy:s.policy,requestHash:q.requestHash});
  if(saved.classification!=="historical_fixture_review_only"||saved.transcriptHash!==q.transcriptHash)return result("versioned_quorum_rejected");
  return result("active_epoch_fixture_review_only",{version,transcriptHash:q.transcriptHash});
 });
}
// Historical verification always uses the original epoch policy and recorded
// completion time, never promotes old evidence to a current authorization.
export function recoverVersionedR3History({directory,trust,expectedHead,version,requestHash}={}){
 return withState({directory,trust,expectedHead},s=>{
  const e=[...s.history,s].find(x=>x.version===version);if(!e)return result("unknown_key_version");
  const r=recoverR3SigningReview({directory:join(directory,epochName(version)),policy:e.policy,requestHash});
  return result("versioned_historical_review_only",{version,historyClassification:r.classification,transcriptHash:r.transcriptHash??null,reserved:r.reserved??0,persisted:r.persisted??0});
 });
}

// Narrow read-only final fixture review. Exposes no mutable lifecycle
// internals; locks out rotation during signer verification. Historical keys
// are included solely for detecting overlapping observer roles.
export function inspectR3FinalSignerSnapshot({directory,trust,expectedHead,version,request,exchanges,now}={}){
 return withState({directory,trust,expectedHead},s=>{
  if(!active(s,version,now)||request?.issuedAt<s.activeAt)return result("inactive_key_version");
  const q=verifyAuthenticatedQuorum({policy:s.policy,request,exchanges,now});
  if(q.classification!=="r3_authenticated_fixture_review_only")return result("versioned_quorum_rejected");
  const saved=recoverR3SigningReview({directory:join(directory,epochName(version)),policy:s.policy,requestHash:q.requestHash});
  if(saved.classification!=="historical_fixture_review_only"||saved.transcriptHash!==q.transcriptHash)return result("versioned_quorum_rejected");
  return result("final_signer_snapshot_review_only",{head:s.head,version:s.version,activeAt:s.activeAt,ledgerHead:saved.ledgerHead,requestHash:q.requestHash,transcriptHash:q.transcriptHash,usedRoleKeys:[...s.used].sort(),sourceIds:s.policy.sources.map(x=>x.sourceId)});
 });
}
