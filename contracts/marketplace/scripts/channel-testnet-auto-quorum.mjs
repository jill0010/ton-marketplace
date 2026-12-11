// Private real Testnet pilot; coordinate three isolated signer processes.
// Native chain proof is independently verified by each. Telegram observation
// is a shared trusted server-side snapshot, NOT an independent Telegram proof.
import {Address,Cell,Dictionary,contractAddress,loadStateInit} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync} from "node:fs";
import {userInfo} from "node:os";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {pathToFileURL,fileURLToPath} from "node:url";
import {isAbsolute} from "node:path";
import {context,privateFile,reconstructPilotCandidate,verifyPilotPayment} from "./channel-testnet-pilot-payment.mjs";
import {reviewDelivery,refundMode,readDelivery,bindPayment,publicCandidate,validatePolicy,bindOrder,executionGate} from "./channel-testnet-auto-policy.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchCurrentTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
import {prepareChannelDecision,assembleChannelDecision} from "./channel-settlement-assembly.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const MAX=70*1024*1024;
const check=(x,m)=>{if(!x)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000),hash=c=>c.hash().toString("hex");
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const emit=x=>process.stdout.write(JSON.stringify(x)+"\n");
export function makeAutoFields(p,row,time=now()){
 const delivery=reviewDelivery(p,row,time);
 return {orderId:p.orderId,networkGlobalId:-3,vault:p.vault,evidenceHash:digest(delivery),outcome:refundMode(p)?2:1,costsNano:"0",expiresAt:time+900};
}
export function validateAutoFields(p,row,fields,time=now()){
 const expected=makeAutoFields(p,row,time);
 check(fields&&Object.keys(expected).every(k=>k==="expiresAt"||expected[k]===fields[k]),"Decision differs from delivery");
 check(Number.isSafeInteger(fields.expiresAt)&&fields.expiresAt>time+30&&fields.expiresAt<=time+900,"Decision window invalid");
}
async function readLinePayload(iterator){
 const item=await iterator.next();check(!item.done&&Buffer.byteLength(item.value)<=MAX,"Missing bounded coordinator payload");return JSON.parse(item.value);
}
async function signer(index,binary,config){
 const name="ton-v3-testnet-signer-"+index;
 check(userInfo().username===name,"Wrong signer account");
 const lines=createInterface({input:process.stdin,crlfDelay:Infinity}),it=lines[Symbol.asyncIterator]();
 const bundle=await readLinePayload(it),p=validatePolicy(bundle.policy),candidate=publicCandidate(p,bundle.codeBoc,bundle.dataBoc);
 let decision;
 const report=await verifyPilotPayment({candidate,quoteCreatedAt:p.quoteCreatedAt,binary,config,admitted:bundle.original,historicalLocators:bundle.historicalLocators,rawProofSnapshot:bundle.rawProofSnapshot,acquireLive:async options=>{
  emit({ready:true,index,account:options.account,minMasterchainSeqno:options.minMasterchainSeqno});
  decision=await readLinePayload(it);
  const reader=createFixtureRawReader({snapshot:decision.rawProofSnapshot});
  return fetchCurrentTestnetVaultProof({...options,fetcher:reader.fetcher});
 }});
 lines.close();
 bindPayment(p,report,bundle.original);
 // Freshness at issuance, and bounded age at sign time. Parent must recheck
 // recipient ownership immediately before any separate submission.
 check(decision&&Number.isSafeInteger(decision.issuedAt)&&decision.issuedAt<=now()+5&&now()-decision.issuedAt<=600,"Expired delivery decision");
 validatePolicy(p);validateAutoFields(p,decision.row,decision.fields,decision.issuedAt);
 check(decision.fields.expiresAt>now()+120,"Decision expires too soon");
 const prepared=prepareChannelDecision(candidate,decision.fields);
 const seedPath="/etc/"+name+"/seed.hex",st=lstatSync(seedPath);
 check(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0,"Invalid signer seed permissions");
 const packet=signApprovedStatement(Cell.fromBoc(Buffer.from(prepared.statementBoc,"base64"))[0],prepared.statementHash,index,readFileSync(seedPath,"utf8").trim().toLowerCase());
 const s=candidate.stateInit.data.beginParse();s.loadRef();s.loadRef();
 const keys=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 check(packet.publicKey===keys.get(index).toString(16).padStart(64,"0"),"Wrong signer key");
 emit({packet});
}
function timeout(p,ms){let t;return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error("Coordinator deadline exceeded")),ms)})]).finally(()=>clearTimeout(t))}
function worker(p,index,binary,config,bundle){
 const child=spawn("/usr/sbin/runuser",["-u","ton-v3-testnet-signer-"+index,"--",process.execPath,fileURLToPath(import.meta.url),"signer",String(index),binary,config],{stdio:["pipe","pipe","inherit"],detached:true,env:{PATH:process.env.PATH??"/usr/bin:/bin",LANG:"C.UTF-8",CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN:"1"}});
 let ready,done,failReady,failDone,packet,seen=false;
 const r=new Promise((a,b)=>{ready=a;failReady=b}),d=new Promise((a,b)=>{done=a;failDone=b});
 r.catch(()=>{});d.catch(()=>{});
 const fail=e=>{failReady(e);failDone(e)};
 child.on("error",fail);child.stdin.on("error",fail);
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
 lines.on("line",line=>{try{check(line.length<16384,"Unexpected signer output");const x=JSON.parse(line);if(!seen){check(x.ready===true&&x.index===index&&x.account===p.vault&&Number.isSafeInteger(x.minMasterchainSeqno),"Invalid readiness");seen=true;ready(x);process.stderr.write("Signer "+index+" READY\n")}else{check(!packet&&x.packet?.index===index,"Wrong packet");packet=x.packet}}catch(e){fail(e)}});
 child.on("close",(code)=>{lines.close();if(code!==0||!packet)fail(Error("Signer "+index+" failed"));else done(packet)});
 const payload=JSON.stringify(bundle);check(Buffer.byteLength(payload)<=MAX,"Historical payload too large");child.stdin.write(payload+"\n");
 return {child,ready:r,done:d};
}
export async function coordinateAuto(p,codePath,keyPath,binary,config){
 check(process.getuid()===0&&isAbsolute(binary)&&isAbsolute(config),"Local root operator and pinned paths required");
 validatePolicy(p);const row0=readDelivery(p.orderId);reviewDelivery(p,row0);
 const o=bindOrder(p,context(p.orderId),row0);
 const code=Cell.fromBoc(privateFile(codePath,1048576))[0],key=privateFile(keyPath,128).toString("utf8").trim();
 const {candidate}=reconstructPilotCandidate(o,code,Buffer.from(key,"hex"));
 const codeBoc=code.toBoc().toString("base64"),dataBoc=candidate.stateInit.data.toBoc().toString("base64");
 publicCandidate(p,codeBoc,dataBoc);
 let historical;
 const initial=await verifyPilotPayment({candidate,quoteCreatedAt:p.quoteCreatedAt,binary,config,admitted:o.intent.evidence,acquireLive:async(options,snapshot)=>{historical=snapshot;return fetchCurrentTestnetVaultProof(options)}});
 bindPayment(p,initial,o.intent.evidence);
 const bundle={...historical,policy:p,codeBoc,dataBoc,original:o.intent.evidence};
 const workers=[];
 try{
  for(let i=0;i<3;i++)workers.push(worker(p,i,binary,config,bundle));
  const ready=await timeout(Promise.all(workers.map(w=>w.ready)),1200000);
  const reader=createFixtureRawReader();
  await fetchCurrentTestnetVaultProof({account:p.vault,minMasterchainSeqno:Math.max(...ready.map(r=>r.minMasterchainSeqno)),fetcher:reader.fetcher});
  const row=readDelivery(p.orderId),issuedAt=now(),fields=makeAutoFields(p,row,issuedAt),prepared=prepareChannelDecision(candidate,fields);
  executionGate(p);
 const payload=JSON.stringify({row,issuedAt,fields,rawProofSnapshot:reader.exportSnapshot()});
  check(Buffer.byteLength(payload)<=MAX,"Live payload too large");
  for(const w of workers)w.child.stdin.end(payload+"\n");
  const packets=await timeout(Promise.all(workers.map(w=>w.done)),600000);
  validatePolicy(p);reviewDelivery(p,readDelivery(p.orderId));
  const result=assembleChannelDecision(candidate,fields,prepared,packets);
  return {...result,fields,delivery:reviewDelivery(p,row,issuedAt),issuedAt,networkGlobalId:-3,orderId:p.orderId,vault:p.vault,syntheticFixtureOnly:false,mayBroadcast:false};
 }finally{for(const w of workers)if(w.child.exitCode===null&&w.child.signalCode===null&&w.child.pid){try{process.kill(-w.child.pid,"SIGTERM")}catch(e){if(e.code!=="ESRCH")throw e}}}
}
async function main(){
 const [mode,index,binary,config]=process.argv.slice(2);check(mode==="signer"&&/^[012]$/.test(index)&&isAbsolute(binary)&&isAbsolute(config),"Invalid signer mode");
 console.log=(...x)=>console.error(...x);await signer(Number(index),binary,config);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
