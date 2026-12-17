// R3 C: single-host shared durable fixture ledger. No distributed DB or
// production authority. Sticky lock on uncertain writes; never auto-repair.
import {createHash,createPublicKey,verify} from "node:crypto";
import {lstatSync,fstatSync,mkdirSync,rmdirSync,readdirSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectChannelPolicy,verifyTask,verifySource,responseBytes,verifyAuthenticatedQuorum} from "./channel-admission-r3-authenticated-channel.mjs";
import {inspectR3Request,r3Flags} from "./channel-admission-r3-signer-boundary.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const flags=Object.freeze({...r3Flags,productionTransportVerified:false,distributedLedgerVerified:false});
const result=(classification,extra={})=>Object.freeze({classification,...extra,decision:"NO_GO",...flags});
const blocked=()=>result("ledger_blocked");
const maxEntries=2048,maxEntry=128*1024,maxBytes=64*1024*1024;
function dir(d){need(typeof d==="string"&&isAbsolute(d),"absolute directory");const s=lstatSync(d);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,"private directory")}
function sync(p){const fd=openSync(p,"r");try{fsyncSync(fd)}finally{closeSync(fd)}}
function read(p){const fd=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=maxEntry,"unsafe ledger entry");const b=readFileSync(fd);need(b.length===s.size&&fstatSync(fd).size===s.size,"entry changed");return b}finally{closeSync(fd)}}
const file=n=>String(n).padStart(8,"0")+".json";
function intent(policy,request,input,at){
 exact(input,["challengePacket","taskSignature","sourcePacket"]);
 const p=inspectChannelPolicy(policy),requestHash=inspectR3Request(request,at);
 const taskHash=verifyTask({policy,request,challengePacket:input.challengePacket,taskSignature:input.taskSignature,now:at});
 const sourceHash=verifySource({policy,request,...input,now:at});
 const {index,nonce}=input.challengePacket.challenge,observationId=input.sourcePacket.observation.observationId;
 return {requestHash,policyHash:p.policyHash,index,nonce,observationId,reviewId:request.reviewId,jobId:request.jobId,quoteHash:request.quoteHash,taskHash,sourceHash};
}
function response(policy,request,input,exchange,at){
 exact(exchange,["challengePacket","taskSignature","sourcePacket","packet","responseSignature"]);
 const bound=intent(policy,request,{challengePacket:exchange.challengePacket,taskSignature:exchange.taskSignature,sourcePacket:exchange.sourcePacket},at);
 const orig=intent(policy,request,input,at);
 need(hash(bound)===hash(orig),"reservation binding");
 const b=responseBytes({policy,request,...exchange,now:at}),v=inspectChannelPolicy(policy).roster[orig.index];
 need(typeof exchange.responseSignature==="string"&&/^[a-f0-9]{128}$/.test(exchange.responseSignature)&&verify(null,b,createPublicKey({key:Buffer.from("302a300506032b6570032100"+v.publicKey,"hex"),type:"spki",format:"der"}),Buffer.from(exchange.responseSignature,"hex")),"response authentication");
 return hash(["freegment:r3:durable-response:v1",b.toString("hex"),exchange.responseSignature]);
}
function conflict(slots,b){
 return [...slots.values()].some(({binding:a})=>{
  if(a.nonce===b.nonce||a.observationId===b.observationId)return true;
  // UUID roles may not be substituted across any recorded job.
  if(a.reviewId===b.jobId||a.jobId===b.reviewId||a.reviewId===b.observationId||a.jobId===b.observationId||a.observationId===b.reviewId||a.observationId===b.jobId)return true;
  if(a.requestHash===b.requestHash)return a.index===b.index||a.policyHash!==b.policyHash;
  return a.reviewId===b.reviewId||a.jobId===b.jobId||a.quoteHash===b.quoteHash;
 });
}
function load(d,policy){
 const policyHash=inspectChannelPolicy(policy).policyHash;
 const names=readdirSync(d).filter(n=>n!==".lock").sort();
 need(names.length<=maxEntries&&names.every((n,i)=>n===file(i+1)),"ledger sequence");
 let head="0".repeat(64),total=0,lastAt=0;const slots=new Map();
 for(let i=0;i<names.length;i++){
  const b=read(join(d,names[i]));total+=b.length;need(total<=maxBytes,"ledger bytes");
  const e=JSON.parse(b.toString("utf8"));exact(e,["schemaVersion","sequence","previous","payload","entryHash"]);
  need(e.schemaVersion===1&&e.sequence===i+1&&e.previous===head&&hex(e.entryHash)&&e.entryHash===hash([1,e.sequence,e.previous,e.payload]),"ledger digest");
  const x=e.payload;need(Number.isSafeInteger(x.at)&&x.at>=lastAt&&x.policyHash===policyHash,"ledger time or policy");
  if(x.kind==="reserve"){
   exact(x,["kind","at","policyHash","request","input"]);
   const binding=intent(policy,x.request,x.input,x.at);
   need(binding.observationId!==binding.reviewId&&binding.observationId!==binding.jobId&&!conflict(slots,binding),"ledger claim conflict");
   slots.set(e.entryHash,{binding,request:x.request,input:x.input,reservedAt:x.at,reservationHash:e.entryHash});
  }else{
   exact(x,["kind","at","policyHash","reservationHash","exchange","responseHash"]);need(x.kind==="response","ledger event");
   const slot=slots.get(x.reservationHash);need(slot&&!slot.exchange&&x.at>=slot.reservedAt&&x.responseHash===response(policy,slot.request,slot.input,x.exchange,x.at),"ledger response");
   slot.exchange=x.exchange;slot.responseHash=x.responseHash;slot.completedAt=x.at;
  }
  head=e.entryHash;lastAt=x.at;
 }
 return {slots,head,total,lastAt,sequence:names.length,policyHash};
}
function locked(directory,policy,fn){
 try{
  dir(directory);inspectChannelPolicy(policy);
  const lock=join(directory,".lock");mkdirSync(lock,{mode:0o700});sync(directory);
  // Any exception after lock creation stays blocked, even after process restart.
  try{const out=fn(load(directory,policy));rmdirSync(lock);sync(directory);return out}catch{return blocked()}
 }catch{return blocked()}
}
function append(d,j,payload){
 const sequence=j.sequence+1;need(sequence<=maxEntries&&payload.at>=j.lastAt,"ledger full or time rollback");
 const e={schemaVersion:1,sequence,previous:j.head,payload,entryHash:hash([1,sequence,j.head,payload])};
 const b=Buffer.from(JSON.stringify(e)+"\n");need(b.length<=maxEntry&&j.total+b.length<=maxBytes,"ledger bound");
 const fd=openSync(join(d,file(sequence)),"wx",0o600);try{writeFileSync(fd,b);fsyncSync(fd)}finally{closeSync(fd)}sync(d);return e.entryHash;
}
export function reserveR3SignerTask({directory,policy,request,input,now=Math.floor(Date.now()/1000)}={}){
 let binding;try{binding=intent(policy,request,input,now);need(binding.observationId!==binding.reviewId&&binding.observationId!==binding.jobId,"role collision")}catch{return result("invalid_task")}
 return locked(directory,policy,j=>{
  if(now<j.lastAt)return result("ledger_clock_rollback");
  if(conflict(j.slots,binding))return result("task_already_consumed");
  const reservationHash=append(directory,j,{kind:"reserve",at:now,policyHash:j.policyHash,request,input});
  return result("reserved_fixture_task",{reservationHash,requestHash:binding.requestHash,index:binding.index});
 });
}
export function persistR3SignerResponse({directory,policy,reservationHash,exchange,now=Math.floor(Date.now()/1000)}={}){
 if(!hex(reservationHash))return result("invalid_response");
 return locked(directory,policy,j=>{
  const slot=j.slots.get(reservationHash);if(!slot||slot.exchange)return result("response_blocked");
  if(now<j.lastAt)return result("ledger_clock_rollback");
  let responseHash;try{responseHash=response(policy,slot.request,slot.input,exchange,now)}catch{return result("invalid_response")}
  append(directory,j,{kind:"response",at:now,policyHash:j.policyHash,reservationHash,exchange,responseHash});
  return result("persisted_fixture_response",{reservationHash,responseHash});
 });
}
// Historical recovery only. No fresh authorization and no automatic re-sign.
// An incomplete set may contain valid responses; expose only counts/hashes.
export function recoverR3SigningReview({directory,policy,requestHash}={}){
 if(!hex(requestHash))return blocked();
 return locked(directory,policy,j=>{
  const slots=[...j.slots.values()].filter(s=>s.binding.requestHash===requestHash).sort((a,b)=>a.binding.index-b.binding.index);
  if(!slots.length)return result("not_found");
  const completed=slots.filter(s=>s.exchange),meta={requestHash,reserved:slots.length,persisted:completed.length,ledgerHead:j.head,responseHashes:completed.map(s=>s.responseHash)};
  if(completed.length!==3)return result("quarantined_incomplete_review",meta);
  const at=Math.max(...completed.map(s=>s.completedAt)),exchanges=completed.map(s=>s.exchange);
  const q=verifyAuthenticatedQuorum({policy,request:slots[0].request,exchanges,now:at});
  if(q.classification!=="r3_authenticated_fixture_review_only")return result("quarantined_incomplete_review",meta);
  return result("historical_fixture_review_only",{...meta,transcriptHash:q.transcriptHash,quorumHash:q.quorumHash,verifiedAt:at,exchanges});
 });
}

// Lifecycle adapter reads verified claims, never accepts caller claim lists.
export function inspectR3LedgerClaims({directory,policy}={}){
 return locked(directory,policy,j=>result("verified_fixture_claim_inventory",{ledgerHead:j.head,sequence:j.sequence,lastAt:j.lastAt,claims:[...j.slots.values()].map(s=>({...s.binding}))}));
}
