// Operator-only payment transport for one separate, prepared V2 Testnet intent.
// No public checkout; no automatic debits. Separate deploy/fund approvals.
import {Cell} from "@ton/core";
import {execFileSync} from "node:child_process";
import {existsSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync} from "node:fs";
import {dirname,join,isAbsolute} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {check,now,CODE,digest} from "./channel-testnet-auto-policy.mjs";
import {privateFile,reconstructV2PilotCandidate} from "./channel-testnet-pilot-payment.mjs";
import {readV2Order,V2_STATE} from "./channel-testnet-v2-policy.mjs";
import {assertNewV2Order} from "./channel-testnet-v2-payment.mjs";
import {checkPilotAccount} from "./channel-testnet-pilot-send.mjs";
const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x);
export function validateV2SendOrder(o){
 assertNewV2Order(o?.id);
 const i=o.intent;
 check(o.state==="pilot_locked"&&o.networkGlobalId===-3&&o.escrowVersion===2&&o.feeBps===0&&i?.state==="prepared"&&i.network_global_id===-3&&i.code_hash===o.reviewedCodeHash&&i.code_hash!==CODE,"Prepared V2 Testnet intent required");
 check(raw(o.buyerWallet)&&raw(o.sellerWallet)&&o.buyerWallet!==o.sellerWallet&&raw(i.vault)&&![o.buyerWallet,o.sellerWallet].includes(i.vault),"Invalid original parties");
 check(typeof o.priceNano==="string"&&/^[1-9][0-9]{0,9}$/.test(o.priceNano)&&BigInt(o.priceNano)<=1000000000n&&String(i.amount_nano)===(BigInt(o.priceNano)+200000000n).toString(),"V2 pilot amount mismatch");
 return o;
}
export function fundingRecord(o,c){
 validateV2SendOrder(o);
 check(c.escrowVersion===2&&c.networkGlobalId===-3&&c.orderId===o.id&&c.vault===o.intent.vault&&c.buyer===o.buyerWallet&&c.seller===o.sellerWallet&&c.codeHash===o.reviewedCodeHash&&c.dataHash===o.intent.data_hash&&c.bodyHash===o.intent.body_hash&&c.recipientCommitment===o.intent.recipient_commitment&&c.totalNano===String(o.intent.amount_nano)&&c.payUntil===Number(o.intent.pay_until),"Candidate differs from persisted intent");
 return {version:2,networkGlobalId:-3,orderId:c.orderId,chatId:o.chatId,recipientTelegramId:o.recipientTelegramId,buyerWallet:c.buyer,sellerWallet:c.seller,vault:c.vault,amountNano:c.totalNano,operatorDepositNano:"200000000",codeHash:c.codeHash,dataHash:c.dataHash,bodyHash:c.bodyHash,payUntil:c.payUntil};
}
export function validateFundingApproval(mode,record,a,time=now()){
 check(["deploy","fund"].includes(mode)&&a?.approved===true&&a.step===mode&&a.recordHash===digest(record)&&Number.isSafeInteger(a.expiresAt)&&a.expiresAt>time&&a.expiresAt<=record.payUntil,"Exact independent funding approval required");
 return true;
}
export function validateDeployLock(record,lock){
 check(lock?.submittedOrUnknown===true&&lock.step==="deploy"&&lock.recordHash===digest(record),"Deploy lock differs from approved intent");
}
function dir(path){const s=lstatSync(path);check(s.isDirectory()&&s.uid===0&&(s.mode&0o077)===0,"Private V2 order directory required");return path;}
function save(path,record){const f=openSync(path,"wx",0o600);try{writeFileSync(f,JSON.stringify(record));fsyncSync(f)}finally{closeSync(f)}const d=openSync(dirname(path),"r");try{fsyncSync(d)}finally{closeSync(d)}}
const load=path=>JSON.parse(privateFile(path,32768).toString("utf8"));
async function info(address){
 const url=new URL("https://testnet.toncenter.com/api/v2/getAddressInformation");url.searchParams.set("address",address);
 const key=process.env.TONCENTER_TESTNET_API_KEY,response=await fetch(url,{headers:{accept:"application/json",...(key?{"X-API-Key":key}:{})},redirect:"error",signal:AbortSignal.timeout(15000)});
 check(response.ok,"Testnet account query unavailable");
 const j=await response.json();check(j.ok===true&&j.result&&/^\d+$/.test(String(j.result.balance)),"Invalid account result");return j.result;
}
function invoke(acton,step,c){
 const env={};for(const k of ["PATH","HOME","USER","LOGNAME","LANG","LC_ALL","TERM","XDG_CONFIG_HOME","XDG_CACHE_HOME","CHANNEL_V2_TESTNET_BUYER_MNEMONIC","CHANNEL_V2_TESTNET_SELLER_MNEMONIC"])if(process.env[k])env[k]=process.env[k];
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 const dec=x=>BigInt("0x"+x).toString();
 Object.assign(env,{CHANNEL_V2_FUND_STEP:String(step),CHANNEL_V2_FUND_NETWORK:"-3",CHANNEL_V2_FUND_APPROVED:step===0?"false":"true",CHANNEL_V2_FUND_DATA:c.stateInit.data.toBoc().toString("base64"),CHANNEL_V2_FUND_VAULT:c.vault,CHANNEL_V2_FUND_ORDER:dec(c.orderId.replaceAll("-","")),CHANNEL_V2_FUND_EXPIRY:String(c.payUntil),CHANNEL_V2_FUND_PRICE:c.priceNano,CHANNEL_V2_FUND_BUYER:c.buyer,CHANNEL_V2_FUND_SELLER:c.seller,CHANNEL_V2_FUND_CODE_HASH:dec(c.codeHash),CHANNEL_V2_FUND_DATA_HASH:dec(c.dataHash),CHANNEL_V2_FUND_BODY_HASH:dec(c.bodyHash),CHANNEL_V2_FUND_RECIPIENT:dec(c.recipientCommitment)});
 let out;
 try{out=execFileSync(acton,["script","scripts/channel-testnet-v2-send.tolk","--net","testnet"],{cwd:ROOT,env,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:180000,maxBuffer:1048576})}
 catch{throw Error(step===0?"V2 wallet/build preflight failed; no send":"V2 submission uncertain; preserve lock; reconcile only")}
 check(out.includes(["CHANNEL_V2_FUND_PREFLIGHT: true","CHANNEL_V2_DEPLOY_SUBMITTED: true","CHANNEL_V2_FUNDING_OBSERVED: true"][step]),"Expected V2 result marker absent; stop");
}
async function main(){
 const [mode,id,flag,acton,...extra]=process.argv.slice(2);
 check(process.getuid()===0&&extra.length===0&&["inspect","deploy","fund"].includes(mode),"Local root V2 operator required");
 assertNewV2Order(id);
 check(flag===(mode==="inspect"?"--inspect-private-testnet-v2":"--approve-"+mode+"-testnet-v2-"+id),"Explicit per-step authorization required");
 check(isAbsolute(acton??"")&&lstatSync(acton).isFile(),"Absolute local Acton required");
 const profile=lstatSync(join(ROOT,"wallets.toml"));check(profile.isFile()&&profile.uid===0&&(profile.mode&0o077)===0,"Private root-owned wallet profile required");
 dir(V2_STATE);const folder=dir(join(V2_STATE,id));
 const o=validateV2SendOrder(readV2Order(id)),roots=Cell.fromBoc(privateFile(join(folder,"code.boc"),1048576)),key=privateFile(join(folder,"recipient-key.hex"),128).toString("utf8").trim();
 check(roots.length===1&&/^[a-f0-9]{64}$/.test(key),"Invalid V2 candidate inputs");
 const {candidate:c}=reconstructV2PilotCandidate(o,roots[0],Buffer.from(key,"hex")),record=fundingRecord(o,c),recordHash=digest(record);
 const deployLock=join(folder,"deploy-lock.json"),fundLock=join(folder,"fund-lock.json");
 invoke(acton,0,c);
 if(mode==="inspect"){console.log(JSON.stringify({...record,recordHash,deployLockExists:existsSync(deployLock),fundLockExists:existsSync(fundLock),mayBroadcast:false},null,2));return;}
 check(!existsSync(fundLock),"Funding attempted; reconcile only");
 const approvalPath=join(folder,mode+"-approval.json");
 validateFundingApproval(mode,record,load(approvalPath));
 if(mode==="deploy"){
  check(!existsSync(deployLock),"Deploy attempted; do not retry");
  checkPilotAccount("before",await info(c.vault),c);
  const a=await info(c.seller);check(a.state==="active"&&BigInt(a.balance)>=250000000n,"Seller Testnet balance insufficient");
  check(c.payUntil>now()+90,"V2 quote too near expiry");
 }else{
  validateDeployLock(record,load(deployLock));
  checkPilotAccount("deployed",await info(c.vault),c);
  const b=await info(c.buyer);check(b.state==="active"&&BigInt(b.balance)>=BigInt(c.totalNano)+50000000n,"Buyer Testnet balance insufficient");
  check(c.payUntil>now()+45,"V2 quote too near expiry");
 }
 const fresh=validateV2SendOrder(readV2Order(id));
 check(digest(fundingRecord(fresh,c))===recordHash,"Order changed before send");
 validateFundingApproval(mode,record,load(approvalPath));
 check(c.payUntil>now()+(mode==="deploy"?90:45),"Quote expired during preflight");
 save(mode==="deploy"?deployLock:fundLock,{recordHash,step:mode,submittedOrUnknown:true,lockedAt:now()});
 invoke(acton,mode==="deploy"?1:2,c);
 console.log(JSON.stringify({...record,recordHash,deploySubmitted:mode==="deploy",fundingObserved:mode==="fund",paymentAuthenticated:false,mayMarkPaid:false,mayBroadcast:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
