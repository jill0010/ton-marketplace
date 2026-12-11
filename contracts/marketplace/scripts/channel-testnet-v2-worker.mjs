// Explicit separately authorized V2 worker. Default service is NOT installed.
import {Cell,Address} from "@ton/core";
import {existsSync,lstatSync,mkdirSync,openSync,closeSync,writeFileSync,fsyncSync} from "node:fs";
import {join,dirname,isAbsolute} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {check,now,digest,query,KEYS,TREASURY} from "./channel-testnet-auto-policy.mjs";
import {privateFile,verifyPilotPayment,reconstructV2PilotCandidate} from "./channel-testnet-pilot-payment.mjs";
import {V2_STATE,LITE,CONFIG,loadV2Policy,validateV2Policy,publicV2Candidate,bindV2Context,readV2Order,readV2Review,readV2Dispatch,admitV2,jsonArg} from "./channel-testnet-v2-policy.mjs";
import {coordinateV2} from "./channel-testnet-v2-quorum.mjs";
import {prepareV2ReviewedDecision,inspectChannelV2Payout,verifyHistoricalChannelV2Resolution} from "./channel-escrow-v2-receipts.mjs";
import {assembleChannelV2Decision} from "./channel-escrow-v2.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchHistoricalTestnetBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {authenticateChannelTransaction} from "./channel-payment-proof.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
const ROOT=dirname(dirname(fileURLToPath(import.meta.url))),local={binary:LITE,config:CONFIG};
const raw=x=>Address.parse(x).toRawString(),hash=c=>c.hash().toString("hex");
function safeDir(path){const s=lstatSync(path);check(s.isDirectory()&&s.uid===0&&(s.mode&0o077)===0,"Private root V2 directory required");return path;}
function durable(path,bytes){
 const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,bytes);fsyncSync(fd)}finally{closeSync(fd)}
 const parent=openSync(dirname(path),"r");try{fsyncSync(parent)}finally{closeSync(parent)}
}
const save=(path,x)=>durable(path,JSON.stringify(x));
const load=(path,max=1048576)=>JSON.parse(privateFile(path,max).toString("utf8"));
function archive(dir,x){
 function locator(t,name){
  const m=/^\(-1,8000000000000000,(\d+)\):([a-f0-9]{64}):([a-f0-9]{64})$/i.exec(t.masterchainBlock);
  check(m,"Invalid archived anchor");
  const blockFile=join(dir,name+".boc");durable(blockFile,t.blockBytes);
  return {...t.locator,masterchainSeqno:Number(m[1]),masterchainRootHash:m[2].toLowerCase(),masterchainFileHash:m[3].toLowerCase(),blockFile};
 }
 const buyer=locator(x.buyer,"funding-buyer"),vaultTransaction=locator(x.vault,"funding-vault"),accountBocFile=join(dir,"funded-account.boc");
 durable(accountBocFile,x.accountBytes);
 save(join(dir,"payment-proof.json"),{networkGlobalId:-3,vault:vaultTransaction.account,buyer,vaultTransaction,accountBocFile});
}
function validateSigned(p,s,historical=false){
 validateV2Policy(p,now(),historical);bindV2Context(p,s.context);
 const c=publicV2Candidate(p,s.codeBoc,s.dataBoc),prepared=prepareV2ReviewedDecision(c,s.context,s.issuedAt,s.expiresAt),a=assembleChannelV2Decision(c,prepared.fields,prepared,s.packets,s.issuedAt);
 check(s.statementHash===a.statementHash&&s.bodyBoc===a.bodyBoc&&s.expiresAt<=p.approvalExpiresAt&&s.order?.id===p.orderId,"V2 signed evidence mismatch");
 check(historical||s.expiresAt>now()+120,"V2 decision expires too soon");
 return {c,prepared};
}
export function nextV2Action(dispatch,lock,review){
 if(dispatch?.closed===true)return "terminal";
 if(lock)return "reconcile";
 if(dispatch?.order_id)return "quarantine";
 return review?"review":"observe";
}
function sender(p,s,checkOnly){
 const acton=process.env.CHANNEL_V2_AUTO_ACTON;
 check(isAbsolute(acton??"")&&lstatSync(acton).isFile(),"Pinned V2 Acton path required");
 const profile=lstatSync(join(ROOT,"wallets.toml"));check(profile.isFile()&&profile.uid===0&&(profile.mode&0o077)===0,"Private sponsor wallet profile required");
 const env={};for(const k of ["PATH","HOME","USER","LOGNAME","LANG","LC_ALL","TERM","XDG_CONFIG_HOME","XDG_CACHE_HOME","CHANNEL_TESTNET_SPONSOR_MNEMONIC"])if(process.env[k])env[k]=process.env[k];
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 const f=s.prepared.fields,dec=x=>BigInt("0x"+x).toString();
 Object.assign(env,{CHANNEL_V2_AUTO_SETTLEMENT_APPROVED:"true",CHANNEL_V2_AUTO_NETWORK:"-3",CHANNEL_V2_AUTO_OUTCOME:String(p.outcome),CHANNEL_V2_AUTO_SETTLEMENT_BODY:s.bodyBoc,CHANNEL_V2_AUTO_SETTLEMENT_HASH:dec(s.statementHash),CHANNEL_V2_AUTO_SETTLEMENT_EXPIRY:String(s.expiresAt),CHANNEL_V2_AUTO_EVIDENCE_HASH:dec(f.evidenceHash),CHANNEL_V2_AUTO_VAULT:p.vault,CHANNEL_V2_AUTO_SELLER:p.sellerWallet,CHANNEL_V2_AUTO_BUYER:p.buyerWallet,CHANNEL_V2_AUTO_SPONSOR:p.sponsorWallet,CHANNEL_V2_AUTO_ORDER:dec(p.orderId.replaceAll("-","")),CHANNEL_V2_AUTO_FUNDED_AT:String(p.fundedAt),CHANNEL_V2_AUTO_PAY_UNTIL:String(p.payUntil),CHANNEL_V2_AUTO_PRICE:p.priceNano,CHANNEL_V2_AUTO_RECIPIENT:dec(p.recipientCommitment),CHANNEL_V2_AUTO_BUYER_PRINCIPAL:f.buyerPrincipalNano,CHANNEL_V2_AUTO_AGREEMENT_HASH:dec(f.agreementHash),CHANNEL_V2_AUTO_CHECK_ONLY:checkOnly?"true":"false"});
 return execFileSync(acton,["script","scripts/channel-testnet-v2-submit.tolk","--net","testnet"],{cwd:ROOT,env,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:210000,maxBuffer:1048576});
}
function hex(s){
 check(typeof s==="string","Missing locator hash");if(/^[a-f0-9]{64}$/i.test(s))return s.toLowerCase();
 const b=Buffer.from(s,"base64");check(b.length===32&&b.toString("base64")===s,"Invalid locator hash");return b.toString("hex");
}
async function acquireReceipts(p,s,dir,c,prepared){
 const {get}=createFixtureLocatorReader(),reader=createFixtureRawReader();
 async function lookup(w,shard,seq){
  check(Number.isSafeInteger(seq)&&seq>0,"Invalid block height");
  const j=await get("/api/v2/lookupBlock",{workchain:w,shard:BigInt.asIntN(64,BigInt("0x"+shard)).toString(),seqno:seq});
  check(j.ok===true&&j.result?.workchain===w&&j.result.seqno===seq,"Lookup mismatch");
  return parseLiteBlockId("("+w+","+shard+","+seq+"):"+hex(j.result.root_hash)+":"+hex(j.result.file_hash),w);
 }
 async function locator(t,address,name){
  check(raw(t.account)===address&&t.block_ref?.workchain===0&&/^[a-f0-9]{16}$/i.test(t.block_ref.shard)&&typeof t.lt==="string"&&/^[1-9][0-9]{0,19}$/.test(t.lt),"Invalid receipt locator");
  const mc=await lookup(-1,"8000000000000000",t.mc_block_seqno),shardBlock=await lookup(0,t.block_ref.shard,t.block_ref.seqno);
  const m=/^\(-1,8000000000000000,(\d+)\):([a-f0-9]{64}):([a-f0-9]{64})$/i.exec(mc);check(m,"Invalid masterchain locator");
  const blockFile=join(dir,name+"-"+randomUUID()+".boc");
  durable(blockFile,await fetchHistoricalTestnetBlock({blockId:shardBlock,fetcher:reader.fetcher}));
  return {account:address,lt:t.lt,hash:hex(t.hash),shardBlock,masterchainSeqno:Number(m[1]),masterchainRootHash:m[2].toLowerCase(),masterchainFileHash:m[3].toLowerCase(),blockFile};
 }
 const list=await get("/api/v3/transactions",{account:p.vault,start_utime:s.issuedAt,end_utime:s.expiresAt,limit:20});
 const rows=list.transactions?.filter(t=>raw(t.account)===p.vault&&t.in_msg?.source&&raw(t.in_msg.source)===p.sponsorWallet&&String(t.in_msg.value)===p.attachmentNano);
 check(rows?.length===1,"V2 dispatch absent or ambiguous; reconcile only");
 const dispatch=await locator(rows[0],p.vault,"dispatch"),tx=authenticateChannelTransaction(dispatch,p.vault,local);
 const receipts=[];
 for(const cell of messages(tx.transactionCell).outbound){
  const payout=inspectChannelV2Payout(cell,c,prepared.fields,s.statementHash);
  const r=await get("/api/v3/transactionsByMessage",{msg_hash:payout.messageHash,direction:"in",limit:10}),matches=r.transactions?.filter(t=>raw(t.account)===payout.destination);
  check(matches?.length===1,"V2 payout receipt absent or ambiguous");
  receipts.push({kind:payout.kind,...await locator(matches[0],payout.destination,"receipt-"+payout.kind)});
 }
 return {dispatch,receipts};
}
async function reconcile(p,dir,lock){
 const admission=readV2Dispatch(p);
 if(admission.closed===true)return {state:"terminal",mayBroadcast:false};
 check(admission.order_id===p.orderId&&admission.statement_hash===lock.statementHash&&lock.policyHash===digest(p)&&lock.submittedOrUnknown===true&&/^[a-f0-9-]{36}$/.test(lock.attempt),"V2 lock or DB binding missing; quarantine");
 const attempt=safeDir(join(dir,lock.attempt)),s=load(join(attempt,"signed.json")),v=validateSigned(p,s,true);
 check(s.statementHash===lock.statementHash&&admission.decision_evidence_hash===v.prepared.fields.evidenceHash&&admission.agreement_hash===v.prepared.fields.agreementHash&&Number(admission.issued_at)===s.issuedAt&&Number(admission.expires_at)===s.expiresAt&&digest(admission.context)===digest(s.context),"V2 admission differs");
 const receiptPath=join(attempt,"receipt-locators.json");
 const locators=existsSync(receiptPath)?load(receiptPath):await acquireReceipts(p,s,attempt,v.c,v.prepared);
 if(!existsSync(receiptPath))save(receiptPath,locators);
 const code=v.c.stateInit.code,key=privateFile(join(dir,"recipient-key.hex"),128).toString("utf8").trim();
 check(/^[a-f0-9]{64}$/.test(key),"Invalid V2 commitment key");
 const report=verifyHistoricalChannelV2Resolution({order:s.order,config:{code,reviewedCodeHash:p.codeHash,treasury:TREASURY,validatorKeys:KEYS,recipientBindingKey:Buffer.from(key,"hex")},paymentProof:load(join(attempt,"payment-proof.json")),context:s.context,issuedAt:s.issuedAt,expiresAt:s.expiresAt,packets:s.packets,...locators,local,sponsorWallet:p.sponsorWallet,attachmentNano:p.attachmentNano});
 const reportPath=join(attempt,"receipts.json");
 if(existsSync(reportPath))check(digest(load(reportPath))===digest(report),"Conflicting V2 receipt report");else save(reportPath,report);
 check(query("select public.v4_channel_v2_close_resolution('"+p.orderId+"'::uuid,"+jsonArg(report)+") as result;")==="t","V2 closure uncertain; reconcile only");
 return {state:["","settled","refunded","split_settled"][p.outcome],evidenceHash:report.evidenceHash,mayBroadcast:false};
}
async function run(p){
 safeDir(V2_STATE);const dir=safeDir(join(V2_STATE,p.orderId)),lockPath=join(dir,"dispatch-lock.json"),admission=readV2Dispatch(p);
 const action=nextV2Action(admission,existsSync(lockPath),false);
 if(action==="terminal")return {state:"terminal",mayBroadcast:false};
 if(action==="reconcile")return reconcile(p,dir,load(lockPath));
 check(action!=="quarantine","Database admission exists without local lock; never resend");
 validateV2Policy(p);
 if(!readV2Review(p))return {state:"awaiting_review",mayBroadcast:false};
 // This second explicit gate is absent from default service configuration.
 check(process.env.CHANNEL_V2_AUTO_RELEASE==="explicit-testnet-v2-only","V2 release disabled");
 const attempt=randomUUID(),folder=join(dir,attempt);mkdirSync(folder,{mode:0o700});
 const s=await coordinateV2(p,join(dir,"code.boc"),join(dir,"recipient-key.hex"),LITE,CONFIG,x=>archive(folder,x));
 const {prepared}=validateSigned(p,s);save(join(folder,"signed.json"),s);
 check(sender(p,s,true).includes("CHANNEL_V2_AUTO_PREFLIGHT: true"),"V2 sender preflight rejected");
 check(digest(readV2Review(p))===digest(s.context)&&s.expiresAt>now()+120,"V2 review changed");
 // Local lock precedes DB admission. Any uncertain response is quarantined.
 const lock={statementHash:s.statementHash,policyHash:digest(p),attempt,submittedOrUnknown:true};
 save(lockPath,lock);admitV2(p,s.context,prepared,s.issuedAt);
 try{check(sender(p,s,false).includes("CHANNEL_V2_AUTO_SETTLEMENT_DISPATCH_OBSERVED: true"),"V2 dispatch marker absent");}catch{throw Error("V2 dispatch uncertain; preserve lock and reconcile only");}
 return reconcile(p,dir,lock);
}
async function main(){
 check(process.getuid()===0&&process.argv.length===3&&process.argv[2]==="run","Explicit root V2 worker mode required");
 const emit=console.log.bind(console);console.log=(...x)=>console.error(...x);
 emit(JSON.stringify(await run(loadV2Policy(undefined,true))));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
