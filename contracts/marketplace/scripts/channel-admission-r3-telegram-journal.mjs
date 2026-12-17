// Local single-host, append-only fixture observation journal. No real
// delivery, no automatic release; conflicts stick across related identities.
import {createHash} from "node:crypto";
import {lstatSync,fstatSync,mkdirSync,rmdirSync,readdirSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectTelegramPolicy,verifyR3TelegramPair,telegramFlags} from "./channel-admission-r3-telegram-observers.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const result=(classification,extra={})=>Object.freeze({classification,...extra,decision:"NO_GO",...telegramFlags});
const blocked=()=>result("telegram_journal_blocked"),name=n=>String(n).padStart(8,"0")+".json";
function sync(p){const f=openSync(p,"r");try{fsyncSync(f)}finally{closeSync(f)}}
function read(p){const f=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(f);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=65536,"unsafe entry");const b=readFileSync(f);need(b.length===s.size&&fstatSync(f).size===s.size,"entry changed");return b}finally{closeSync(f)}}
function load(d,policy){
 const p=inspectTelegramPolicy(policy),names=readdirSync(d).filter(n=>n!==".lock").sort();need(names.length<=1024&&names.every((n,i)=>n===name(i+1)),"journal sequence");
 let head="0".repeat(64),lastAt=0,total=0;const rows=[];
 for(const n of names){
  const b=read(join(d,n));total+=b.length;need(total<=32*1024*1024,"journal bound");
  const e=JSON.parse(b.toString("utf8"));need(Object.keys(e).sort().join(",")==="entryHash,payload,previous,sequence"&&e.sequence===rows.length+1&&e.previous===head&&e.entryHash===hash([e.sequence,e.previous,e.payload]),"journal digest");
  const x=e.payload;need(Object.keys(x).sort().join(",")==="at,packets,policyHash,request"&&x.policyHash===p.policyHash&&Number.isSafeInteger(x.at)&&x.at>=lastAt,"journal policy/time");
  const v=verifyR3TelegramPair({policy,request:x.request,packets:x.packets,now:x.at});rows.push({entryHash:e.entryHash,...x,v});head=e.entryHash;lastAt=x.at;
 }
 return {rows,head,lastAt,total,policyHash:p.policyHash};
}
function locked(d,policy,fn){
 try{need(typeof d==="string"&&isAbsolute(d),"absolute directory");const s=lstatSync(d);need(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&(s.mode&0o077)===0,"private directory");
  const lock=join(d,".lock");mkdirSync(lock,{mode:0o700});sync(d);
  try{const r=fn(load(d,policy));rmdirSync(lock);sync(d);return r}catch{return blocked()}
 }catch{return blocked()}
}
function claims(r){return new Set([r.request.candidateId,r.request.attemptId,r.request.reviewId,r.request.chatId,r.request.nonce,...r.v.records.flatMap(x=>[x.observationId,x.packetHash])])}
function overlap(a,b){const s=claims(a);return [...claims(b)].some(x=>s.has(x))}
function project(rows,requestHash){
 const match=rows.filter(x=>x.v.requestHash===requestHash);if(!match.length)return result("not_found");
 const related=new Set(match);let changed=true;
 while(changed){changed=false;for(const r of rows)if(!related.has(r)&&[...related].some(x=>overlap(x,r))){related.add(r);changed=true}}
 const a=match[0],conflict=related.size>1||a.v.observedOutcome==="unknown_owner";
 return result(conflict?"quarantined_telegram_conflict":"persisted_telegram_fixture_review_only",{requestHash,evidenceHash:a.v.evidenceHash,observedOutcome:conflict?"unknown_owner":a.v.observedOutcome,entryHash:a.entryHash,relatedEntries:related.size});
}
export function persistR3TelegramReview({directory,policy,request,packets,now}={}){
 let v;try{v=verifyR3TelegramPair({policy,request,packets,now})}catch{return result("invalid_telegram_evidence")}
 return locked(directory,policy,j=>{
  if(now<j.lastAt)return result("telegram_clock_rollback");
  if(j.rows.some(r=>r.v.evidenceHash===v.evidenceHash))return project(j.rows,v.requestHash);
  const payload={at:now,policyHash:j.policyHash,request,packets:[...packets].sort((a,b)=>a.observation.index-b.observation.index)},sequence=j.rows.length+1,entryHash=hash([sequence,j.head,payload]);
  const b=Buffer.from(JSON.stringify({sequence,previous:j.head,payload,entryHash})+"\n");need(sequence<=1024&&b.length<=65536&&j.total+b.length<=32*1024*1024,"journal full");
  const fd=openSync(join(directory,name(sequence)),"wx",0o600);try{writeFileSync(fd,b);fsyncSync(fd)}finally{closeSync(fd)}sync(directory);
  return project([...j.rows,{entryHash,...payload,v}],v.requestHash);
 });
}
export function readR3TelegramReview({directory,policy,requestHash}={}){
 if(!hex(requestHash))return blocked();
 return locked(directory,policy,j=>project(j.rows,requestHash));
}

// Read a verified journal projection with the exact current head. The
// supplied pin is out-of-band fixture trust, not external immutable storage.
export function inspectR3TelegramSnapshot({directory,policy,requestHash}={}){
 if(!hex(requestHash))return blocked();
 return locked(directory,policy,j=>result("telegram_snapshot_review_only",{journalHead:j.head,sequence:j.rows.length,projection:project(j.rows,requestHash)}));
}
