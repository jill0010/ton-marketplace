// Private single-host append-only fixture journal. Not distributed consensus,
// not WORM; one trusted owner and directory across all assets is mandatory.
import {createHash} from "node:crypto";
import {lstatSync,mkdirSync,readdirSync,readFileSync,openSync,writeFileSync,fsyncSync,closeSync,rmdirSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {verifyFundsObservationPair,fundsSafetyFlags} from "./channel-admission-funds-evidence.mjs";
const hash=x=>createHash("sha256").update(x).digest("hex");
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const need=(v,m)=>{if(!v)throw Error(m)};
const blocked=()=>Object.freeze({classification:"journal_blocked",...fundsSafetyFlags});
const maxFile=8*1024*1024,maxEvents=1024,maxJournal=128*1024*1024;
function privateDir(d){
 need(typeof d==="string"&&isAbsolute(d),"absolute path");
 const s=lstatSync(d);need(s.isDirectory()&&!s.isSymbolicLink()&&(s.mode&0o077)===0&&s.uid===process.getuid(),"private owned directory");
}
function sync(p){const f=openSync(p,"r");try{fsyncSync(f)}finally{closeSync(f)}}
function read(p){
 const f=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const s=lstatSync(p);need(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=maxFile,"unsafe entry");const b=readFileSync(f);need(b.length===s.size,"entry changed");return b}finally{closeSync(f)}
}
const filename=i=>String(i).padStart(8,"0")+".json";
function load(d){
 const files=readdirSync(d).filter(n=>n!==".lock").sort();
 need(files.length<=maxEvents&&files.every((n,i)=>n===filename(i+1)),"journal sequence mismatch");
 let previous="0".repeat(64),total=0;const entries=[];
 for(let i=0;i<files.length;i++){
  const b=read(join(d,files[i]));total+=b.length;need(total<=maxJournal,"journal bound");
  const x=JSON.parse(b.toString("utf8"));
  need(x?.schemaVersion===1&&x.sequence===i+1&&x.previous===previous&&hex(x.entryHash)&&x.entryHash===hash(JSON.stringify([x.schemaVersion,x.sequence,x.previous,x.payload])),"journal integrity mismatch");
  need(["review","conflict"].includes(x.payload?.kind)&&x.payload.evidence&&x.payload.evidenceHash===hash(JSON.stringify(x.payload.evidence))&&Array.isArray(x.payload.conflictingAssets),"journal record mismatch");
  previous=x.entryHash;entries.push(x);
 }
 return {entries,previous,total};
}
function withLock(d,fn){
 try{
  privateDir(d);const lock=join(d,".lock");mkdirSync(lock,{mode:0o700});sync(d);
  // A crash or uncertain fsync leaves a lock and/or partial entry; never
  // break the lock, truncate the file or retry automatically.
  try{const result=fn(load(d));rmdirSync(lock);sync(d);return result}catch{return blocked()}
 }catch{return blocked()}
}
function append(d,j,payload){
 const sequence=j.entries.length+1;need(sequence<=maxEvents,"journal full");
 const e={schemaVersion:1,sequence,previous:j.previous,payload,entryHash:hash(JSON.stringify([1,sequence,j.previous,payload]))};
 const bytes=Buffer.from(JSON.stringify(e)+"\n");need(bytes.length<=maxFile&&j.total+bytes.length<=maxJournal,"journal full");
 const fd=openSync(join(d,filename(sequence)),"wx",0o600);
 try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}
 sync(d);return e;
}
function projection(entries,asset){
 const matches=entries.filter(x=>x.payload.evidence.assetCommitment===asset||x.payload.conflictingAssets.includes(asset));
 const first=matches.find(x=>x.payload.kind==="review"&&x.payload.evidence.assetCommitment===asset);
 if(matches.some(x=>x.payload.kind==="conflict"))return Object.freeze({classification:"quarantined_conflict",assetCommitment:asset,entryHash:matches.at(-1).entryHash,...fundsSafetyFlags});
 if(!first)return Object.freeze({classification:"not_found",...fundsSafetyFlags});
 const {evidence,evidenceHash}=first.payload;
 return Object.freeze({classification:"persisted_review_only",assetCommitment:asset,evidenceHash,entryHash:first.entryHash,evidence,...fundsSafetyFlags});
}
export function readFundsRecoveryReview({directory,assetCommitment}={}){
 if(!hex(assetCommitment))return blocked();
 return withLock(directory,j=>projection(j.entries,assetCommitment));
}
// Whole evidence and every cross-kind hash claim are committed in ONE entry
// under the shared lock. Existing claims survive conflicts and restart.
export function persistFundsRecoveryReview({directory,config,pin,packets,now}={}){
 const verified=verifyFundsObservationPair({config,pin,packets,now});
 if(verified.classification!=="fixture_evidence_review_only")return blocked();
 const {evidence:e,evidenceHash}=verified;
 return withLock(directory,j=>{
  const same=j.entries.find(x=>x.payload.evidenceHash===evidenceHash);
  if(same)return projection(j.entries,e.assetCommitment);
  const hashes=new Set(e.claims.map(x=>x.hash)),observations=new Set(e.observers.map(x=>x.observationId)),packets=new Set(e.observers.map(x=>x.packetHash));
  const conflicts=j.entries.filter(x=>{
   const v=x.payload.evidence;
   return v.assetCommitment===e.assetCommitment||v.admission===e.admission||v.reviewId===e.reviewId||v.claims.some(c=>hashes.has(c.hash))||v.observers.some(o=>observations.has(o.observationId)||packets.has(o.packetHash));
  });
  const conflictingAssets=[...new Set(conflicts.flatMap(x=>[x.payload.evidence.assetCommitment,...x.payload.conflictingAssets]))].sort();
  append(directory,j,{kind:conflicts.length?"conflict":"review",evidenceHash,evidence:e,conflictingAssets});
  return projection(load(directory).entries,e.assetCommitment);
 });
}
