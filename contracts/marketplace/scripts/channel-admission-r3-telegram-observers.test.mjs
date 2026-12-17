import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {fork} from "node:child_process";
import {once} from "node:events";
import {fileURLToPath} from "node:url";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {inspectTelegramPolicy,inspectTelegramRequest,collectR3TelegramObservation,telegramObservationBytes,verifyR3TelegramPair} from "./channel-admission-r3-telegram-observers.mjs";
import {persistR3TelegramReview,readR3TelegramReview} from "./channel-admission-r3-telegram-journal.mjs";
const uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0"),h=n=>n.toString(16).padStart(64,"0"),clock=()=>Math.floor(Date.now()/1000),key=()=>generateKeyPairSync("ed25519"),pub=k=>k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex");
const keys=[key(),key()],observers=keys.map((k,i)=>({index:i,sourceId:"observer_"+i,botId:String(201+i),publicKey:pub(k)}));
const policy={fixtureOnly:true,networkGlobalId:-3,observers,allowedTestChats:["-100123","-100124"],lifecycleHead:h(80),keyVersion:4},now=1700000000;
function request(p=policy,n=1,at=now){return {fixtureOnly:true,networkGlobalId:-3,candidateId:uid(10*n),attemptId:uid(10*n+1),reviewId:uid(10*n+2),previousEventId:String(n*2),chainEventId:String(n*2+1),archiveHash:h(50+n),chatId:n===1?"-100123":"-100124",chatType:"channel",username:n===1?"fixture_chat":"fixture_other",sellerId:"101",recipientId:"102",policyHash:inspectTelegramPolicy(p).policyHash,nonce:h(100+n),issuedAt:at,expiresAt:at+60}}
function reads(r,o,{seller="member",recipient="creator"}={}){
 const rows=[],add=(method,args,result)=>rows.push({method,args,result}),chat={id:Number(r.chatId),type:r.chatType,username:r.username};
 for(const reverse of [false,true]){
  add("getMe",{},{id:Number(o.botId),is_bot:true});for(const c of [r.chatId,"@"+r.username])add("getChat",{chat_id:c},chat);
  for(const [i,s,b] of [[o.botId,"administrator",true],...(reverse?[[r.recipientId,recipient,false],[r.sellerId,seller,false]]:[[r.sellerId,seller,false],[r.recipientId,recipient,false]])])add("getChatMember",{chat_id:r.chatId,user_id:i},{user:{id:Number(i),is_bot:b},status:s,...(s==="restricted"?{is_member:false}:{})});
 }
 return rows;
}
async function packet(r,i,opts={},observationId=uid(200+i)){
 const rows=reads(r,policy.observers[i],opts);let offset=0;
 const observation=await collectR3TelegramObservation({policy,request:r,index:i,observationId,clock:()=>now,read:async(method,args)=>{const x=rows[offset++];assert.equal(x.method,method);assert.deepEqual(x.args,args);return x.result}});
 return {observation,signature:sign(null,telegramObservationBytes({policy,request:r,observation,now}),keys[i].privateKey).toString("hex")};
}
const deny=r=>{assert.equal(r.decision,"NO_GO");for(const k of ["maySign","mayBroadcast","paymentConfirmed","realOrderCreated","mayNotifyDelivery","refundAuthorized","realPaymentEnabled","realTradeEnabled","productionVerified","independentLiveOwnershipVerified","independentTelegramObserversVerified","mayTransferOwnership","maySettle","mayReopen"])assert.equal(r[k],false,k)};
test("two read-only observer subprocesses pin distinct bots and keys, exact chat and two stable member samples",{timeout:30000},async()=>{
 const d=mkdtempSync(join(tmpdir(),"r3-tg-")),children=[],roots=[];
 const next=async c=>{const [m]=await once(c,"message",{signal:AbortSignal.timeout(10000)});return m};
 const send=async(c,m)=>{const p=next(c);c.send(m);return p};
 const write=(p,v)=>writeFileSync(p,JSON.stringify(v),{mode:0o600});
 try{
  for(let i=0;i<2;i++){const root=join(d,"bot-"+i);mkdirSync(root,{mode:0o700});roots.push(root);children.push(fork(fileURLToPath(new URL("./channel-admission-r3-telegram-worker.mjs",import.meta.url)),[root,String(i),observers[i].sourceId,observers[i].botId],{env:{},execArgv:[],stdio:["ignore","ignore","ignore","ipc"]}))}
  const ready=await Promise.all(children.map(next));assert.ok(ready.every(x=>x.kind==="ready"));
  const p={...policy,observers:ready.map(x=>x.identity)},r=request(p,1,clock()),requestHash=inspectTelegramRequest(p,r,clock());
  roots.forEach((root,i)=>{write(join(root,"policy.json"),p);write(join(root,"request.json"),r);write(join(root,"reads.json"),reads(r,p.observers[i]))});
  assert.equal((await send(children[0],{op:"mutate",requestHash})).kind,"quarantined");
  assert.equal((await send(children[0],{op:"observe",requestHash,observation:{}})).kind,"quarantined");
  const invalid=reads(r,p.observers[0]);invalid[0].result.id=999;write(join(roots[0],"reads.json"),invalid);
  assert.equal((await send(children[0],{op:"observe",requestHash})).kind,"quarantined");
  write(join(roots[0],"reads.json"),reads(r,p.observers[0]));
  const replies=await Promise.all(children.map(c=>send(c,{op:"observe",requestHash})));assert.ok(replies.every(x=>x.kind==="observation"),JSON.stringify(replies));
  const packets=replies.map(x=>x.packet),v=verifyR3TelegramPair({policy:p,request:r,packets,now:clock()});assert.equal(v.observedOutcome,"recipient_owner");deny(v);
  assert.throws(()=>verifyR3TelegramPair({policy:p,request:r,packets:[packets[0],packets[0]],now:clock()}));
  console.log("R3 Telegram two observer processes: exact Bot and chat identity, dual signed stable samples, no mutations");
 }finally{await Promise.all(children.map(async c=>{if(c.exitCode!==null||c.signalCode!==null)return;const p=once(c,"exit");c.kill();await p}));rmSync(d,{recursive:true,force:true})}
});
test("owner replacement, conflicting member status, bot role, alias, expiry and signature fail closed",async()=>{
 const r=request(),packets=await Promise.all([packet(r,0),packet(r,1)]);
 const args={policy,request:r,packets,now};assert.equal(verifyR3TelegramPair(args).observedOutcome,"recipient_owner");
 for(const patch of [{request:{...r,recipientId:"999"}},{request:{...r,archiveHash:h(99)}},{policy:{...policy,lifecycleHead:h(99)}},{now:now+60},{packets:[packets[0],{...packets[1],signature:"0".repeat(128)}]},{packets:[packets[0],{...packets[1],observation:{...packets[1].observation,outcome:"seller_owner"}}]}])assert.throws(()=>verifyR3TelegramPair({...args,...patch}));
 assert.throws(()=>inspectTelegramPolicy({...policy,observers:[observers[0],{...observers[1],botId:observers[0].botId}]}));
 for(const opts of [{seller:"creator",recipient:"member"},{seller:"administrator",recipient:"creator"},{seller:"creator",recipient:"creator"},{seller:"left",recipient:"member"}]){
  const v=verifyR3TelegramPair({...args,packets:[packets[0],await packet(r,1,opts)]});assert.equal(v.observedOutcome,"unknown_owner");deny(v);
 }
 for(const edit of [rows=>rows[2].result.id=-100999,rows=>rows[3].result.status="member",rows=>rows[4].result.user.is_bot=true,rows=>rows[10].result.status="member"]){
  const rows=reads(r,observers[0]);edit(rows);let i=0;
  await assert.rejects(collectR3TelegramObservation({policy,request:r,index:0,observationId:uid(333),clock:()=>now,read:async()=>rows[i++].result}));
 }
});
test("durable exact retry, contradictory ownership and cross-candidate observation reuse quarantine all related records",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"r3-tg-journal-")),r=request();
 try{
  const packets=await Promise.all([packet(r,0),packet(r,1)]),args={directory,policy,request:r,packets,now};
  const a=persistR3TelegramReview(args);assert.equal(a.classification,"persisted_telegram_fixture_review_only");deny(a);
  assert.equal(persistR3TelegramReview({...args,packets:[...packets].reverse()}).entryHash,a.entryHash);assert.equal(readdirSync(directory).length,1);
  const other=request(policy,2),q=await Promise.all([packet(other,0,{},packets[0].observation.observationId),packet(other,1,{},uid(444))]);
  const b=persistR3TelegramReview({...args,request:other,packets:q});assert.equal(b.classification,"quarantined_telegram_conflict");deny(b);
  const old=readR3TelegramReview({directory,policy,requestHash:a.requestHash});assert.equal(old.classification,"quarantined_telegram_conflict");assert.equal(old.observedOutcome,"unknown_owner");
  const conflict=await packet(r,1,{seller:"creator",recipient:"member"},uid(555));
  assert.equal(persistR3TelegramReview({...args,packets:[packets[0],conflict]}).classification,"quarantined_telegram_conflict");
  assert.equal(readR3TelegramReview({directory,policy,requestHash:a.requestHash}).relatedEntries,3);
  writeFileSync(join(directory,"00000002.json"),"{}");assert.equal(readR3TelegramReview({directory,policy,requestHash:a.requestHash}).classification,"telegram_journal_blocked");
  console.log("R3 Telegram journal: duplicate retry, cross-candidate replay and ownership conflict sticky quarantine");
 }finally{rmSync(directory,{recursive:true,force:true})}
});
