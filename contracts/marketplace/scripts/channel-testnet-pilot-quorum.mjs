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
import {reviewDelivery,readDelivery,bindPayment} from "./channel-testnet-pilot-delivery-review.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchCurrentTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
import {prepareChannelDecision,assembleChannelDecision} from "./channel-settlement-assembly.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const ID="3910f03d-511c-48f5-bfb4-ba430ab3c760",VAULT="0:6a8ce8060aaaab5ca06a260bf90a46fe2ed614b3d546c358445c7a7166beb7de",CODE="bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e",DATA="da9c35789070d576103d8fe19fced809e053774d84c304eb345e6182ff0004a0",BODY="5ab37eb17bee7ca89f87a8fe823d6d348c71455f4f71a2104689e09be58c9d8d";
const APPROVAL="--approve-real-testnet-quorum-"+ID,MAX=70*1024*1024;
const check=(x,m)=>{if(!x)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000),hash=c=>c.hash().toString("hex");
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const emit=x=>process.stdout.write(JSON.stringify(x)+"\n");
export function makePilotFields(row,time=now()){
 const delivery=reviewDelivery(row,time);
 return {orderId:ID,networkGlobalId:-3,vault:VAULT,evidenceHash:digest(delivery),outcome:1,costsNano:"0",expiresAt:time+900};
}
export function validatePilotFields(row,fields,time=now()){
 const expected=makePilotFields(row,time);
 check(fields&&Object.keys(expected).every(k=>k==="expiresAt"||expected[k]===fields[k]),"Decision differs from delivery");
 check(Number.isSafeInteger(fields.expiresAt)&&fields.expiresAt>time+30&&fields.expiresAt<=time+900,"Decision window invalid");
}
export function publicCandidate(codeBoc,dataBoc){
 const [code]=Cell.fromBoc(Buffer.from(codeBoc,"base64")),[data]=Cell.fromBoc(Buffer.from(dataBoc,"base64"));
 check(hash(code)===CODE&&hash(data)===DATA,"Wrong pinned StateInit");
 const stateInit={code,data};
 check(contractAddress(0,stateInit).toRawString()===VAULT,"Wrong vault");
 const buyer=Address.parse("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0").toRawString(),seller=Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu").toRawString();
 return {orderId:ID,networkGlobalId:-3,vault:VAULT,buyer,seller,priceNano:"10000000",reserveNano:"200000000",totalNano:"210000000",payUntil:1796917240,codeHash:CODE,dataHash:DATA,bodyHash:BODY,stateInit,mayBroadcast:false};
}
async function readLinePayload(iterator){
 const item=await iterator.next();check(!item.done&&Buffer.byteLength(item.value)<=MAX,"Missing bounded coordinator payload");return JSON.parse(item.value);
}
async function signer(index,binary,config){
 const name="ton-v3-testnet-signer-"+index;
 check(userInfo().username===name,"Wrong signer account");
 const lines=createInterface({input:process.stdin,crlfDelay:Infinity}),it=lines[Symbol.asyncIterator]();
 const bundle=await readLinePayload(it),candidate=publicCandidate(bundle.codeBoc,bundle.dataBoc);
 let decision;
 const report=await verifyPilotPayment({candidate,quoteCreatedAt:1796916940,binary,config,admitted:bundle.original,historicalLocators:bundle.historicalLocators,rawProofSnapshot:bundle.rawProofSnapshot,acquireLive:async options=>{
  emit({ready:true,index,account:options.account,minMasterchainSeqno:options.minMasterchainSeqno});
  decision=await readLinePayload(it);
  const reader=createFixtureRawReader({snapshot:decision.rawProofSnapshot});
  return fetchCurrentTestnetVaultProof({...options,fetcher:reader.fetcher});
 }});
 lines.close();
 bindPayment(report,bundle.original);
 // Freshness at issuance, and bounded age at sign time. Parent must recheck
 // recipient ownership immediately before any separate submission.
 check(decision&&Number.isSafeInteger(decision.issuedAt)&&decision.issuedAt<=now()+5&&now()-decision.issuedAt<=600,"Expired delivery decision");
 validatePilotFields(decision.row,decision.fields,decision.issuedAt);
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
function worker(index,binary,config,bundle){
 const child=spawn("/usr/sbin/runuser",["-u","ton-v3-testnet-signer-"+index,"--",process.execPath,fileURLToPath(import.meta.url),"signer",APPROVAL,String(index),binary,config],{stdio:["pipe","pipe","inherit"],detached:true,env:{PATH:process.env.PATH??"/usr/bin:/bin",LANG:"C.UTF-8"}});
 let ready,done,failReady,failDone,packet,seen=false;
 const r=new Promise((a,b)=>{ready=a;failReady=b}),d=new Promise((a,b)=>{done=a;failDone=b});
 r.catch(()=>{});d.catch(()=>{});
 const fail=e=>{failReady(e);failDone(e)};
 child.on("error",fail);child.stdin.on("error",fail);
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
 lines.on("line",line=>{try{check(line.length<16384,"Unexpected signer output");const x=JSON.parse(line);if(!seen){check(x.ready===true&&x.index===index&&x.account===VAULT&&Number.isSafeInteger(x.minMasterchainSeqno),"Invalid readiness");seen=true;ready(x);process.stderr.write("Signer "+index+" READY\n")}else{check(!packet&&x.packet?.index===index,"Wrong packet");packet=x.packet}}catch(e){fail(e)}});
 child.on("close",(code)=>{lines.close();if(code!==0||!packet)fail(Error("Signer "+index+" failed"));else done(packet)});
 const payload=JSON.stringify(bundle);check(Buffer.byteLength(payload)<=MAX,"Historical payload too large");child.stdin.write(payload+"\n");
 return {child,ready:r,done:d};
}
async function coordinate(codePath,keyPath,binary,config){
 check(process.getuid()===0&&isAbsolute(binary)&&isAbsolute(config),"Local root operator and pinned paths required");
 reviewDelivery(readDelivery());
 const o=context(ID);check(o.intent?.state==="funded","Missing admitted intent");
 const code=Cell.fromBoc(privateFile(codePath,1048576))[0],key=privateFile(keyPath,128).toString("utf8").trim();
 const {candidate}=reconstructPilotCandidate(o,code,Buffer.from(key,"hex"));
 const codeBoc=code.toBoc().toString("base64"),dataBoc=candidate.stateInit.data.toBoc().toString("base64");
 publicCandidate(codeBoc,dataBoc);
 let historical;
 const initial=await verifyPilotPayment({candidate,quoteCreatedAt:1796916940,binary,config,admitted:o.intent.evidence,acquireLive:async(options,snapshot)=>{historical=snapshot;return fetchCurrentTestnetVaultProof(options)}});
 bindPayment(initial,o.intent.evidence);
 const bundle={...historical,codeBoc,dataBoc,original:o.intent.evidence};
 const workers=[];
 try{
  for(let i=0;i<3;i++)workers.push(worker(i,binary,config,bundle));
  const ready=await timeout(Promise.all(workers.map(w=>w.ready)),1200000);
  const reader=createFixtureRawReader();
  await fetchCurrentTestnetVaultProof({account:VAULT,minMasterchainSeqno:Math.max(...ready.map(r=>r.minMasterchainSeqno)),fetcher:reader.fetcher});
  const row=readDelivery(),issuedAt=now(),fields=makePilotFields(row,issuedAt),prepared=prepareChannelDecision(candidate,fields);
  const payload=JSON.stringify({row,issuedAt,fields,rawProofSnapshot:reader.exportSnapshot()});
  check(Buffer.byteLength(payload)<=MAX,"Live payload too large");
  for(const w of workers)w.child.stdin.end(payload+"\n");
  const packets=await timeout(Promise.all(workers.map(w=>w.done)),600000);
  reviewDelivery(readDelivery());
  const result=assembleChannelDecision(candidate,fields,prepared,packets);
  return {...result,fields,delivery:reviewDelivery(row,issuedAt),issuedAt,networkGlobalId:-3,orderId:ID,vault:VAULT,syntheticFixtureOnly:false,mayBroadcast:false};
 }finally{for(const w of workers)if(w.child.exitCode===null&&w.child.signalCode===null&&w.child.pid){try{process.kill(-w.child.pid,"SIGTERM")}catch(e){if(e.code!=="ESRCH")throw e}}}
}
async function main(){
 const [mode,approval,...args]=process.argv.slice(2);check(approval===APPROVAL,"Explicit exact pilot quorum approval required");
 // Native verifier diagnostics must never corrupt the JSON IPC.
 console.log=(...x)=>console.error(...x);
 if(mode==="coordinate"&&args.length===4)emit(await coordinate(...args));
 else if(mode==="signer"&&args.length===3&&/^[012]$/.test(args[0]))await signer(Number(args[0]),...args.slice(1));
 else throw Error("Invalid mode");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
