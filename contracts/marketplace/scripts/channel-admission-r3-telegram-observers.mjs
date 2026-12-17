// R3 E: two independently signed read-only fixture observations.
// No bot token, live API client, ownership mutation or transaction authority.
import {createHash,createPublicKey,verify} from "node:crypto";
import {r3Flags} from "./channel-admission-r3-signer-boundary.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&!/^0+$/.test(x.replaceAll("-",""));
const id=x=>typeof x==="string"&&/^[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const chatId=x=>typeof x==="string"&&/^-[1-9][0-9]{0,15}$/.test(x)&&Number.isSafeInteger(Number(x));
const event=x=>typeof x==="string"&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const status=new Set(["creator","administrator","member","restricted","left","kicked"]);
const pkeys=["fixtureOnly","networkGlobalId","observers","allowedTestChats","lifecycleHead","keyVersion"];
export const telegramFlags=Object.freeze({...r3Flags,independentLiveOwnershipVerified:false,independentTelegramObserversVerified:false,mayTransferOwnership:false,maySettle:false,mayReopen:false,productionTransportVerified:false});
export function inspectTelegramPolicy(p){
 exact(p,pkeys);
 need(p.fixtureOnly===true&&p.networkGlobalId===-3&&hex(p.lifecycleHead)&&Number.isInteger(p.keyVersion)&&p.keyVersion>=1&&p.keyVersion<=32,"fixture policy");
 need(Array.isArray(p.allowedTestChats)&&p.allowedTestChats.length>=1&&p.allowedTestChats.length<=32&&p.allowedTestChats.every(chatId)&&new Set(p.allowedTestChats).size===p.allowedTestChats.length,"test-chat allowlist");
 need(Array.isArray(p.observers)&&p.observers.length===2,"two sources");
 const observers=[...p.observers].sort((a,b)=>a.index-b.index);
 for(let i=0;i<2;i++){const o=observers[i];exact(o,["index","sourceId","botId","publicKey"]);need(o.index===i&&typeof o.sourceId==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(o.sourceId)&&id(o.botId)&&hex(o.publicKey),"observer identity")}
 for(const k of ["sourceId","botId","publicKey"])need(observers[0][k]!==observers[1][k],"observer overlap");
 return {observers,policyHash:hash(["freegment:r3:telegram-fixture-policy:v1",-3,p.lifecycleHead,p.keyVersion,[...p.allowedTestChats].sort(),observers.map(o=>[o.index,o.sourceId,o.botId,o.publicKey])])};
}
const rkeys=["fixtureOnly","networkGlobalId","candidateId","attemptId","reviewId","previousEventId","chainEventId","archiveHash","chatId","chatType","username","sellerId","recipientId","policyHash","nonce","issuedAt","expiresAt"];
export function inspectTelegramRequest(policy,r,now){
 const p=inspectTelegramPolicy(policy);exact(r,rkeys);
 need(r.fixtureOnly===true&&r.networkGlobalId===-3&&[r.candidateId,r.attemptId,r.reviewId].every(uuid)&&new Set([r.candidateId,r.attemptId,r.reviewId]).size===3&&event(r.previousEventId)&&event(r.chainEventId)&&hex(r.archiveHash)&&p.policyHash===r.policyHash&&hex(r.nonce),"request identity");
 need(chatId(r.chatId)&&policy.allowedTestChats.includes(r.chatId)&&["channel","supergroup"].includes(r.chatType)&&typeof r.username==="string"&&/^[a-z0-9_]{1,32}$/.test(r.username)&&id(r.sellerId)&&id(r.recipientId)&&r.sellerId!==r.recipientId&&p.observers.every(o=>o.botId!==r.sellerId&&o.botId!==r.recipientId),"chat or party identity");
 need(Number.isSafeInteger(now)&&Number.isSafeInteger(r.issuedAt)&&Number.isSafeInteger(r.expiresAt)&&r.issuedAt>0&&r.issuedAt<=now&&now<r.expiresAt&&r.expiresAt-r.issuedAt<=60,"request freshness");
 return hash(["freegment:r3:telegram-fixture-request:v1",...rkeys.map(k=>r[k])]);
}
function exactId(x,expected){need((typeof x==="number"&&Number.isSafeInteger(x)||typeof x==="string")&&String(x)===expected,"Telegram ID changed")}
function member(m,expected,isBot){
 need(m&&m.user&&m.user.is_bot===isBot&&status.has(m.status),"member identity");exactId(m.user.id,expected);
 need(m.status!=="restricted"||typeof m.is_member==="boolean","restricted membership flag");
 return {status:m.status,isMember:["creator","administrator","member"].includes(m.status)||m.status==="restricted"&&m.is_member};
}
function chat(c,r){need(c&&c.type===r.chatType&&typeof c.username==="string"&&c.username.toLowerCase()===r.username,"chat alias/type changed");exactId(c.id,r.chatId)}
function memberRecord(m){exact(m,["status","isMember"]);need(status.has(m.status)&&typeof m.isMember==="boolean"&&(m.status==="restricted"||m.isMember===["creator","administrator","member"].includes(m.status)),"member record");return [m.status,m.isMember]}
function outcome(s,r){return s.status==="creator"&&r.status!=="creator"?"seller_owner":r.status==="creator"&&s.status!=="creator"?"recipient_owner":"unknown_owner"}
// Injected transport only receives three hardcoded read methods for pinned IDs.
// Check twice to detect visible changes during sampling; not an atomic API snapshot.
export async function collectR3TelegramObservation({policy,request,index,observationId,read,clock=()=>Math.floor(Date.now()/1000)}={}){
 const p=inspectTelegramPolicy(policy),o=p.observers[index],start=clock(),requestHash=inspectTelegramRequest(policy,request,start);
 need(o&&uuid(observationId)&&typeof read==="function"&&![request.candidateId,request.attemptId,request.reviewId].includes(observationId),"observer request");
 async function sample(reverse){
  const me=await read("getMe",{});need(me?.is_bot===true,"wrong bot");exactId(me.id,o.botId);
  for(const target of [request.chatId,"@"+request.username])chat(await read("getChat",{chat_id:target}),request);
  const get=async (i,bot)=>member(await read("getChatMember",{chat_id:request.chatId,user_id:i}),i,bot);
  need((await get(o.botId,true)).status==="administrator","observer not administrator");
  let seller,recipient;
  if(reverse){recipient=await get(request.recipientId,false);seller=await get(request.sellerId,false)}
  else{seller=await get(request.sellerId,false);recipient=await get(request.recipientId,false)}
  return {seller,recipient};
 }
 const a=await sample(false),b=await sample(true),observedAt=clock();
 need(JSON.stringify(a)===JSON.stringify(b),"membership changed during read");
 need(Number.isSafeInteger(observedAt)&&observedAt>=start&&observedAt-start<=15,"read window");
 inspectTelegramRequest(policy,request,observedAt);
 return {fixtureOnly:true,networkGlobalId:-3,index,sourceId:o.sourceId,botId:o.botId,requestHash,observationId,startedAt:start,observedAt,seller:a.seller,recipient:a.recipient,outcome:outcome(a.seller,a.recipient)};
}
const okeys=["fixtureOnly","networkGlobalId","index","sourceId","botId","requestHash","observationId","startedAt","observedAt","seller","recipient","outcome"];
export function telegramObservationBytes({policy,request,observation:o,now}){
 const p=inspectTelegramPolicy(policy),r=inspectTelegramRequest(policy,request,now);exact(o,okeys);
 const v=p.observers[o.index];
 need(v&&o.fixtureOnly===true&&o.networkGlobalId===-3&&o.sourceId===v.sourceId&&o.botId===v.botId&&o.requestHash===r&&uuid(o.observationId)&&![request.candidateId,request.attemptId,request.reviewId].includes(o.observationId),"observation identity");
 need(Number.isSafeInteger(o.startedAt)&&Number.isSafeInteger(o.observedAt)&&o.startedAt>=request.issuedAt&&o.observedAt>=o.startedAt&&o.observedAt-o.startedAt<=15&&o.observedAt<=now&&now-o.observedAt<=30,"observation freshness");
 const s=memberRecord(o.seller),t=memberRecord(o.recipient);need(o.outcome===outcome(o.seller,o.recipient),"owner outcome");
 return Buffer.from(JSON.stringify(["freegment:r3:NON_EXECUTABLE:telegram-observation:v1",-3,p.policyHash,r,o.index,o.sourceId,o.botId,o.observationId,o.startedAt,o.observedAt,s,t,o.outcome]));
}
export function verifyR3TelegramPair({policy,request,packets,now}={}){
 const p=inspectTelegramPolicy(policy),requestHash=inspectTelegramRequest(policy,request,now);
 need(Array.isArray(packets)&&packets.length===2,"two signed observations");
 const ordered=[...packets].sort((a,b)=>a.observation.index-b.observation.index);
 const records=ordered.map((packet,i)=>{
  exact(packet,["observation","signature"]);const o=packet.observation;
  need(o.index===i&&typeof packet.signature==="string"&&/^[a-f0-9]{128}$/.test(packet.signature),"packet index/signature");
  const bytes=telegramObservationBytes({policy,request,observation:o,now}),key=createPublicKey({key:Buffer.from("302a300506032b6570032100"+p.observers[i].publicKey,"hex"),format:"der",type:"spki"});
  need(verify(null,bytes,key,Buffer.from(packet.signature,"hex")),"observer signature");
  return {observationId:o.observationId,packetHash:hash([bytes.toString("hex"),packet.signature]),observedAt:o.observedAt,outcome:o.outcome,seller:memberRecord(o.seller),recipient:memberRecord(o.recipient)};
 });
 need(records[0].observationId!==records[1].observationId&&Math.abs(records[0].observedAt-records[1].observedAt)<=15,"observation collision/skew");
 const agree=JSON.stringify([records[0].seller,records[0].recipient])===JSON.stringify([records[1].seller,records[1].recipient]);
 const observedOutcome=agree?records[0].outcome:"unknown_owner";
 const evidenceHash=hash(["freegment:r3:telegram-pair:v1",p.policyHash,requestHash,records]);
 return Object.freeze({classification:observedOutcome==="unknown_owner"?"telegram_conflict_review_only":"telegram_fixture_pair_review_only",requestHash,evidenceHash,observedOutcome,records,decision:"NO_GO",...telegramFlags});
}
