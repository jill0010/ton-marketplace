// One funded real-channel Testnet order. Explicit per-order approval.
// No retries after durable submission lock; receipt mode is read-only.
import {Cell,Dictionary} from "@ton/core";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {existsSync,openSync,closeSync,fsyncSync,writeFileSync,lstatSync} from "node:fs";
import {dirname,isAbsolute,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {privateFile} from "./channel-testnet-pilot-payment.mjs";
import {reviewDelivery,readDelivery} from "./channel-testnet-pilot-delivery-review.mjs";
import {prepareChannelDecision} from "./channel-settlement-assembly.mjs";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
export const ID="3910f03d-511c-48f5-bfb4-ba430ab3c760",VAULT="0:6a8ce8060aaaab5ca06a260bf90a46fe2ed614b3d546c358445c7a7166beb7de",FUND_TX="8606780251945cfd87f5bc67c9dbfc8c342a7d5022057a818a03d5c64ab08589";
const ROOT=dirname(dirname(fileURLToPath(import.meta.url))),STATE="/var/lib/freegment-channel-testnet-pilot",LOCK=join(STATE,ID+".settlement.json");
const APPROVAL="--approve-single-real-testnet-settlement-"+ID;
const keys=["91583129736447748137358088811709055138823580345195037503481727538127505440433","86538561694385596698203718321630176019928528025319316782943817652228733931955","21426681939528249340441595822601297168026381293261918731440585434661929731111"].map(x=>BigInt(x).toString(16).padStart(64,"0"));
const check=(x,m)=>{if(!x)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000);
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function inspectSignedPilot(s,time=now(),historical=false){
 check(s?.orderId===ID&&s.vault===VAULT&&s.networkGlobalId===-3&&s.syntheticFixtureOnly===false&&s.quorumVerified===true&&s.mayBroadcast===false,"Wrong real pilot quorum");
 const f=s.fields,d=s.delivery;
 check(Number.isSafeInteger(s.issuedAt)&&s.issuedAt>1796916978&&f?.expiresAt===s.issuedAt+900,"Wrong decision interval");
 check(historical||s.issuedAt<=time+5&&f.expiresAt>time+120,"Decision expired or too near expiry");
 check(d?.orderId===ID&&d.vault===VAULT&&d.networkGlobalId===-3&&d.paymentEvidenceHash==="413085d993e99dc20e67c88dd7e576cdba5d1ac798989840c7cb04dac3e2e28b"&&d.paymentTransactionHash===FUND_TX&&d.chatId==="-1002138679921"&&d.recipientId==="6372154692"&&d.observation==="recipient_owner","Wrong recipient observation");
 const obs=Math.floor(Date.parse(d.observedAt)/1000);
 check(Number.isSafeInteger(obs)&&obs<=s.issuedAt+5&&obs>=s.issuedAt-120&&typeof d.revision==="string"&&d.revision.length===36,"Stale delivery evidence");
 check(f.orderId===ID&&f.networkGlobalId===-3&&f.vault===VAULT&&f.outcome===1&&f.costsNano==="0"&&f.evidenceHash===digest(d),"Wrong payout fields");
 const expected=prepareChannelDecision({orderId:ID,networkGlobalId:-3,vault:VAULT,reserveNano:"200000000"},f,s.issuedAt);
 check(s.statementHash===expected.statementHash,"Statement mismatch");
 check(typeof s.bodyBoc==="string"&&s.bodyBoc.length<65536,"Missing signed body");
 const roots=Cell.fromBoc(Buffer.from(s.bodyBoc,"base64"));check(roots.length===1,"Wrong signed body roots");
 const b=roots[0].beginParse();check(b.loadUint(32)===0x43480102,"Wrong opcode");
 const statement=b.loadRef(),bundle=b.loadRef();b.endParse();
 check(statement.toBoc().toString("base64")===expected.statementBoc,"Wrong statement");
 const bs=bundle.beginParse(),sigs=bs.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());bs.endParse();
 check(sigs.size===3,"Wrong quorum size");
 const packets=keys.map((publicKey,index)=>{check(sigs.has(index),"Missing signer");const x=sigs.get(index).beginParse(),signature=x.loadBuffer(64).toString("hex");x.endParse();return {index,publicKey,signature,statementHash:expected.statementHash}});
 check(aggregateQuorum(statement,keys,packets).hash().equals(bundle.hash()),"Invalid quorum");
 return {body:roots[0],statementHash:expected.statementHash,expiresAt:f.expiresAt,evidenceHash:f.evidenceHash};
}
function durableLock(record){
 const dir=lstatSync(STATE);check(dir.isDirectory()&&dir.uid===0&&(dir.mode&0o077)===0,"Unsafe settlement state directory");
 const fd=openSync(LOCK,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify(record));fsyncSync(fd)}finally{closeSync(fd)}
 const parent=openSync(STATE,"r");try{fsyncSync(parent)}finally{closeSync(parent)}
}
export function readSettlement(path){return JSON.parse(privateFile(path,1048576).toString("utf8"))}
export function readSettlementLock(){return JSON.parse(privateFile(LOCK,1048576).toString("utf8"))}
function main(){
 const [mode,approval,path,acton]=process.argv.slice(2);
 check(approval===APPROVAL&&["inspect","submit"].includes(mode),"Exact settlement authorization required");
 const s=readSettlement(path),v=inspectSignedPilot(s);
 if(mode==="inspect"){console.log(JSON.stringify({statementHash:v.statementHash,expiresAt:v.expiresAt,quorumVerified:true,settlementLockExists:existsSync(LOCK),mayBroadcast:false}));return;}
 check(process.getuid()===0&&isAbsolute(acton)&&lstatSync(acton).isFile()&&existsSync(join(ROOT,"wallets.toml")),"Local Testnet wallet configuration required");
 check(existsSync(join(STATE,ID+".deploy.json"))&&existsSync(join(STATE,ID+".fund.json"))&&!existsSync(LOCK),"Missing funding locks or settlement already attempted");
 reviewDelivery(readDelivery());
 check(v.expiresAt>now()+120,"Decision expires too soon");
 const record={orderId:ID,vault:VAULT,networkGlobalId:-3,statementHash:v.statementHash,expiresAt:v.expiresAt,bodyHash:v.body.hash().toString("hex"),submittedOrUnknown:true,lockedAt:now()};
 const env={};
 for(const k of ["PATH","HOME","USER","LOGNAME","LANG","LC_ALL","TERM","XDG_CONFIG_HOME","XDG_CACHE_HOME","V3_TESTNET_WALLET_MNEMONIC","TESTNET_SELLER_MNEMONIC","SELLER_MNEMONIC"])if(process.env[k])env[k]=process.env[k];
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 Object.assign(env,{CHANNEL_REAL_SETTLEMENT_APPROVED:"true",CHANNEL_REAL_NETWORK:"-3",CHANNEL_REAL_SETTLEMENT_BODY:s.bodyBoc,CHANNEL_REAL_SETTLEMENT_HASH:BigInt("0x"+v.statementHash).toString(),CHANNEL_REAL_SETTLEMENT_EXPIRY:String(v.expiresAt),CHANNEL_REAL_EVIDENCE_HASH:BigInt("0x"+v.evidenceHash).toString()});
 durableLock(record);
 try{
  const out=execFileSync(acton,["script","scripts/channel-testnet-pilot-settlement-submit.tolk","--net","testnet"],{cwd:ROOT,env,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:210000,maxBuffer:1048576});
  check(out.includes("CHANNEL_REAL_SETTLEMENT_DISPATCH_OBSERVED: true"),"Missing dispatch marker");
 }catch{throw Error("Settlement submission uncertain or rejected; permanent lock retained. Read-only reconciliation only. Never resend.")}
 console.log(JSON.stringify({...record,dispatchObserved:true,recipientReceiptsVerified:false,mayBroadcast:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main();
