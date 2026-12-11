// One funded real-channel Testnet order. Explicit per-order approval.
// No retries after durable submission lock; receipt mode is read-only.
import {Cell,Dictionary} from "@ton/core";

import {execFileSync} from "node:child_process";
import {existsSync,openSync,closeSync,fsyncSync,writeFileSync,lstatSync} from "node:fs";
import {dirname,isAbsolute,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {privateFile} from "./channel-testnet-pilot-payment.mjs";
import {reviewDelivery,refundMode,validateRefundEvidence,readDelivery,bindOrder,validatePolicy,KEYS,STATE,digest,now,check,executionGate} from "./channel-testnet-auto-policy.mjs";
import {context} from "./channel-testnet-pilot-payment.mjs";
import {prepareChannelDecision} from "./channel-settlement-assembly.mjs";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
export function inspectSignedAuto(p,s,time=now(),historical=false){
 validatePolicy(p,time,{historical});
 check(s?.orderId===p.orderId&&s.vault===p.vault&&s.networkGlobalId===-3&&s.syntheticFixtureOnly===false&&s.quorumVerified===true&&s.mayBroadcast===false,"Wrong real pilot quorum");
 const f=s.fields,d=s.delivery;
 check(Number.isSafeInteger(s.issuedAt)&&s.issuedAt>=p.fundedAt&&f?.expiresAt===s.issuedAt+900,"Wrong decision interval");
 check(historical||s.issuedAt<=time+5&&f.expiresAt>time+120,"Decision expired or too near expiry");
 check(d?.orderId===p.orderId&&d.vault===p.vault&&d.networkGlobalId===-3&&d.paymentEvidenceHash===p.paymentEvidenceHash&&d.paymentTransactionHash===p.paymentTxHash&&d.chatId===p.chatId&&d.recipientId===p.recipientId&&d.observation===(refundMode(p)?"seller_owner":"recipient_owner"),"Wrong recipient observation");
 const obs=Math.floor(Date.parse(d.observedAt)/1000);
 check(Number.isSafeInteger(obs)&&obs<=s.issuedAt+5&&obs>=s.issuedAt-120&&obs>=p.fundedAt&&typeof d.revision==="string"&&d.revision.length===36,"Stale delivery evidence");
 if(refundMode(p))validateRefundEvidence(p,d,s.issuedAt);
 check(f.orderId===p.orderId&&f.networkGlobalId===-3&&f.vault===p.vault&&f.outcome===(refundMode(p)?2:1)&&f.costsNano==="0"&&f.evidenceHash===digest(d),"Wrong payout fields");
 const expected=prepareChannelDecision({orderId:p.orderId,networkGlobalId:-3,vault:p.vault,reserveNano:"200000000"},f,s.issuedAt);
 check(s.statementHash===expected.statementHash,"Statement mismatch");
 check(typeof s.bodyBoc==="string"&&s.bodyBoc.length<65536,"Missing signed body");
 const roots=Cell.fromBoc(Buffer.from(s.bodyBoc,"base64"));check(roots.length===1,"Wrong signed body roots");
 const b=roots[0].beginParse();check(b.loadUint(32)===0x43480102,"Wrong opcode");
 const statement=b.loadRef(),bundle=b.loadRef();b.endParse();
 check(statement.toBoc().toString("base64")===expected.statementBoc,"Wrong statement");
 const bs=bundle.beginParse(),sigs=bs.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());bs.endParse();
 check(sigs.size===3,"Wrong quorum size");
 const packets=KEYS.map((publicKey,index)=>{check(sigs.has(index),"Missing signer");const x=sigs.get(index).beginParse(),signature=x.loadBuffer(64).toString("hex");x.endParse();return {index,publicKey,signature,statementHash:expected.statementHash}});
 check(aggregateQuorum(statement,KEYS,packets).hash().equals(bundle.hash()),"Invalid quorum");
 return {body:roots[0],statementHash:expected.statementHash,expiresAt:f.expiresAt,evidenceHash:f.evidenceHash};
}
export function lockPath(p){return join(STATE,p.orderId+".settlement.json")}
export function readAutoLock(p){return JSON.parse(privateFile(lockPath(p),1048576).toString("utf8"))}
export function validateAutoLock(p,signed,lock){
 const v=inspectSignedAuto(p,signed,now(),true);
 check(lock?.orderId===p.orderId&&lock.vault===p.vault&&lock.networkGlobalId===-3&&lock.policyHash===digest(p)&&lock.statementHash===v.statementHash&&lock.expiresAt===v.expiresAt&&lock.bodyHash===v.body.hash().toString("hex")&&lock.submittedOrUnknown===true&&typeof lock.signedFile==="string"&&/^quorum-[a-f0-9-]{36}\.json$/.test(lock.signedFile),"Settlement lock mismatch");
 return v;
}
function durableLock(p,record){
 const dir=lstatSync(STATE);check(dir.isDirectory()&&dir.uid===0&&(dir.mode&0o077)===0,"Unsafe settlement state directory");
 const fd=openSync(lockPath(p),"wx",0o600);
 try{writeFileSync(fd,JSON.stringify(record));fsyncSync(fd)}finally{closeSync(fd)}
 const parent=openSync(STATE,"r");try{fsyncSync(parent)}finally{closeSync(parent)}
}
export function submitAuto(p,signed,signedFile,acton){
 validatePolicy(p);const v=inspectSignedAuto(p,signed);
 check(process.getuid()===0&&isAbsolute(acton)&&lstatSync(acton).isFile()&&!existsSync(lockPath(p))&&/^quorum-[a-f0-9-]{36}\.json$/.test(signedFile),"Local authorized single submission required");
 const profile=lstatSync(join(ROOT,"wallets.toml"));check(profile.isFile()&&profile.uid===0&&(profile.mode&0o077)===0,"Dedicated root-owned Testnet sponsor wallet profile required");
 const persisted=JSON.parse(privateFile(join(STATE,p.orderId,signedFile),1048576).toString("utf8"));
 check(digest(persisted)===digest(signed),"Signed evidence must be durable");
 const row=readDelivery(p.orderId);reviewDelivery(p,row);bindOrder(p,context(p.orderId),row);
 const env={};for(const k of ["PATH","HOME","USER","LOGNAME","LANG","LC_ALL","TERM","XDG_CONFIG_HOME","XDG_CACHE_HOME","CHANNEL_TESTNET_SPONSOR_MNEMONIC"])if(process.env[k])env[k]=process.env[k];
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 Object.assign(env,{CHANNEL_AUTO_SETTLEMENT_APPROVED:"true",CHANNEL_AUTO_NETWORK:"-3",CHANNEL_AUTO_OUTCOME:refundMode(p)?"2":"1",CHANNEL_AUTO_SETTLEMENT_BODY:signed.bodyBoc,CHANNEL_AUTO_SETTLEMENT_HASH:BigInt("0x"+v.statementHash).toString(),CHANNEL_AUTO_SETTLEMENT_EXPIRY:String(v.expiresAt),CHANNEL_AUTO_EVIDENCE_HASH:BigInt("0x"+v.evidenceHash).toString(),CHANNEL_AUTO_VAULT:p.vault,CHANNEL_AUTO_SELLER:p.sellerWallet,CHANNEL_AUTO_BUYER:p.buyerWallet,CHANNEL_AUTO_SPONSOR:p.sponsorWallet,CHANNEL_AUTO_ORDER:BigInt("0x"+p.orderId.replaceAll("-","")).toString(),CHANNEL_AUTO_FUNDED_AT:String(p.fundedAt),CHANNEL_AUTO_PAY_UNTIL:String(p.payUntil),CHANNEL_AUTO_PRICE:p.priceNano,CHANNEL_AUTO_RECIPIENT:BigInt("0x"+p.recipientCommitment).toString()});
 const execute=(checkOnly)=>execFileSync(acton,["script","scripts/channel-testnet-auto-submit.tolk","--net","testnet"],{cwd:ROOT,env:{...env,CHANNEL_AUTO_CHECK_ONLY:checkOnly?"true":"false"},encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:210000,maxBuffer:1048576});
 check(execute(true).includes("CHANNEL_AUTO_PREFLIGHT: true"),"Sponsor or funded contract preflight rejected");
 validatePolicy(p);reviewDelivery(p,readDelivery(p.orderId));check(v.expiresAt>now()+120,"Decision expires too soon");
 executionGate(p,v.statementHash);
 const record={orderId:p.orderId,vault:p.vault,networkGlobalId:-3,policyHash:digest(p),signedFile,statementHash:v.statementHash,expiresAt:v.expiresAt,bodyHash:v.body.hash().toString("hex"),submittedOrUnknown:true,lockedAt:now()};
 durableLock(p,record);
 try{check(execute(false).includes("CHANNEL_AUTO_SETTLEMENT_DISPATCH_OBSERVED: true"),"Missing dispatch marker")}
 catch{throw Error("Settlement outcome uncertain; preserve lock, reconcile only. Never resend.")}
 return {...record,dispatchObserved:true,recipientReceiptsVerified:false,mayBroadcast:false};
}
