// Single privately enrolled order. No Mainnet mode. Never retry a send.
// The profile checks are local operator wallet-control checks, NOT a public
// TON Connect authentication mechanism. Real channel transfer stays disabled.
import {Address,Cell} from "@ton/core";
import {context,privateFile,reconstructPilotCandidate} from "./channel-testnet-pilot-payment.mjs";
import {execFileSync} from "node:child_process";
import {existsSync,mkdirSync,openSync,writeFileSync,fsyncSync,closeSync,lstatSync} from "node:fs";
import {dirname,join,isAbsolute} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const LOCKROOT="/var/lib/freegment-channel-testnet-pilot";
const BUYER=Address.parse("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0").toRawString();
const SELLER=Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu").toRawString();
const COMPLETED_SECOND="c6748931-ec33-4cfc-b3f3-d7f402fe973b";
const SWAPPED="06058983-0d06-4c8a-ae44-3544d24748fd";
const COMPLETED="3910f03d-511c-48f5-bfb4-ba430ab3c760";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const check=(x,m)=>{if(!x)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000);
export function validatePilotSendOrder(order){
 check(UUID.test(order?.id??"")&&order.state==="pilot_locked"&&order.networkGlobalId===-3&&order.feeBps===0&&order.intent?.state==="prepared","Prepared private Testnet intent required");
 check(order.id!==COMPLETED&&order.id!==COMPLETED_SECOND&&order.id!=="00000000-0000-0000-0000-000b4bb4df2f","Completed or synthetic order prohibited");
 const swapped=order.id===SWAPPED;
 check(order.buyerWallet===(swapped?SELLER:BUYER)&&order.sellerWallet===(swapped?BUYER:SELLER),"Only approved Testnet wallet pair for this order");
 if(swapped)check(order.chatId==="-1006021261269"&&order.sellerTelegramId==="6372154692"&&order.buyerTelegramId==="6259477590"&&order.recipientTelegramId==="6259477590"&&order.priceNano==="10000000","Third refund pilot identity or amount mismatch");
 check(/^[1-9][0-9]{0,9}$/.test(order.priceNano)&&BigInt(order.priceNano)<=1000000000n,"Pilot price exceeds limit");
}
function bocHash(s){
 check(typeof s==="string"&&s.length>0&&s.length<2*1024*1024,"Missing account BOC");
 const roots=Cell.fromBoc(Buffer.from(s,"base64"));check(roots.length===1,"Invalid account BOC");return roots[0].hash().toString("hex");
}
export function checkPilotAccount(phase,account,candidate,time=now()){
 check(candidate.networkGlobalId===-3&&Number.isSafeInteger(time)&&candidate.payUntil>time+45,"Payment window too short");
 check(account&&/^\d+$/.test(String(account.balance)),"Invalid Testnet account");
 if(phase==="before"){
  check(account.state==="uninitialized"&&BigInt(account.balance)===0n&&!account.code&&!account.data,"Vault already exists; never redeploy");
 }else if(phase==="deployed"){
  check(account.state==="active"&&bocHash(account.code)===candidate.codeHash&&bocHash(account.data)===candidate.dataHash&&BigInt(account.balance)>=150000000n,"Deployment not observed with exact initial storage");
 }else throw Error("Invalid phase");
 return true;
}
async function info(address){
 const url=new URL("https://testnet.toncenter.com/api/v2/getAddressInformation");
 url.searchParams.set("address",address);
 const key=process.env.TONCENTER_TESTNET_API_KEY;
 const response=await fetch(url,{headers:{accept:"application/json",...(key?{"X-API-Key":key}:{})},redirect:"error",signal:AbortSignal.timeout(15000)});
 check(response.ok,"Testnet account query unavailable: "+response.status);
 const j=await response.json();check(j.ok===true&&j.result&&/^\d+$/.test(String(j.result.balance)),"Invalid account result");return j.result;
}
function acquireLock(path,record){
 const fd=openSync(path,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify({...record,submittedOrUnknown:true,lockedAt:now()}));fsyncSync(fd)}finally{closeSync(fd)}
 // Persist directory entry before any send.
 const dir=openSync(dirname(path),"r");try{fsyncSync(dir)}finally{closeSync(dir)}
}
function invoke(acton,step,c){
 // Keep DB credentials and HMAC key out of Acton child environment.
 const env={};
 for(const k of ["PATH","HOME","USER","LOGNAME","LANG","LC_ALL","TERM","XDG_CONFIG_HOME","XDG_CACHE_HOME","V3_TESTNET_WALLET_MNEMONIC","TESTNET_SELLER_MNEMONIC","TESTNET_TREASURY_MNEMONIC","SELLER_MNEMONIC","TREASURY_MNEMONIC"])if(process.env[k])env[k]=process.env[k];
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 Object.assign(env,{CHANNEL_PILOT_STEP:String(step),CHANNEL_PILOT_NETWORK:"-3",CHANNEL_PILOT_APPROVED:step===0?"false":"true",CHANNEL_PILOT_DATA:c.stateInit.data.toBoc().toString("base64"),CHANNEL_PILOT_VAULT:c.vault,CHANNEL_PILOT_ORDER:BigInt("0x"+c.orderId.replaceAll("-","")).toString(),CHANNEL_PILOT_EXPIRY:String(c.payUntil)});
 let output;
 try{output=execFileSync(acton,["script","scripts/channel-testnet-pilot-send.tolk","--net","testnet"],{cwd:ROOT,env,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:180000,maxBuffer:1024*1024})}catch{throw Error(step===0?"Testnet wallet profiles unavailable or mismatched; no send":"Testnet send uncertain; lock retained, read-only reconciliation only")}
 const expected=["CHANNEL_PILOT_WALLET_PROFILES_MATCHED: true","CHANNEL_PILOT_DEPLOY_SUBMITTED: true","CHANNEL_PILOT_FUNDING_OBSERVED: true"][step];
 check(output.includes(expected),"Expected result marker absent; stop");
}
async function main(){
 const [mode,id,approval,codePath,keyPath,acton]=process.argv.slice(2);
 check(["inspect","deploy","fund"].includes(mode)&&UUID.test(id??"")&&approval===(mode==="inspect"?"--inspect-private-testnet-pilot":"--approve-"+mode+"-testnet-channel-"+id),"Exact per-order, per-step approval required");
 check(isAbsolute(acton)&&lstatSync(acton).isFile()&&existsSync(join(ROOT,"wallets.toml")),"Configure isolated Testnet Acton project first");
 const order=context(id);validatePilotSendOrder(order);
 const roots=Cell.fromBoc(privateFile(codePath,1024*1024)),key=privateFile(keyPath,128).toString("utf8").trim();
 check(roots.length===1&&/^[0-9a-f]{64}$/.test(key),"Invalid private candidate input");
 const {candidate:c}=reconstructPilotCandidate(order,roots[0],Buffer.from(key,"hex"));
 const deployLock=join(LOCKROOT,id+".deploy.json"),fundLock=join(LOCKROOT,id+".fund.json");
 const record={orderId:id,networkGlobalId:-3,vault:c.vault,amountNano:c.totalNano,operatorDepositNano:"200000000",payUntil:c.payUntil,codeHash:c.codeHash,dataHash:c.dataHash};
 invoke(acton,0,c);
 if(mode==="inspect"){
  console.log(JSON.stringify({...record,walletProfilesMatched:true,deployLockExists:existsSync(deployLock),fundLockExists:existsSync(fundLock),mayBroadcast:false},null,2));return;
 }
 check(process.getuid()===0,"Local root operator required");
 mkdirSync(LOCKROOT,{recursive:true,mode:0o700});
 const dir=lstatSync(LOCKROOT);check(dir.isDirectory()&&dir.uid===0&&(dir.mode&0o077)===0,"Unsafe lock directory");
 check(!existsSync(fundLock),"Funding already attempted; never retry");
 if(mode==="deploy"){
  check(!existsSync(deployLock),"Deployment already attempted; never retry");
  checkPilotAccount("before",await info(c.vault),c);
  const a=await info(c.seller);check(a.state==="active"&&BigInt(a.balance)>=250000000n,"Seller operating balance insufficient");
  // Check again after all network reads; no lock is created on failed preflight.
  check(c.payUntil>now()+90,"Insufficient remaining time for deployment and payment");
  acquireLock(deployLock,record);invoke(acton,1,c);
  console.log(JSON.stringify({...record,deploySubmitted:true,paymentSubmitted:false,mayBroadcast:false},null,2));return;
 }
 check(existsSync(deployLock),"Deployment attempt not recorded");
 checkPilotAccount("deployed",await info(c.vault),c);
 const b=await info(c.buyer);check(b.state==="active"&&BigInt(b.balance)>=BigInt(c.totalNano)+50000000n,"Buyer Testnet balance insufficient");
 check(c.payUntil>now()+45,"Payment window too short");
 acquireLock(fundLock,record);invoke(acton,2,c);
 console.log(JSON.stringify({...record,fundingObserved:true,paymentAuthenticated:false,mayMarkPaid:false,mayBroadcast:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
