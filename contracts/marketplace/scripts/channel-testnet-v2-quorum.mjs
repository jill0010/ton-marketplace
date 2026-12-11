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
import {privateFile,reconstructV2PilotCandidate,verifyPilotPayment} from "./channel-testnet-pilot-payment.mjs";
import {validateV2Policy,signerV2Policy,publicV2Candidate,bindV2Payment,bindV2Context,readV2Order,readV2Review} from "./channel-testnet-v2-policy.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchCurrentTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
import {prepareV2ReviewedDecision} from "./channel-escrow-v2-receipts.mjs";
import {assembleChannelV2Decision} from "./channel-escrow-v2.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const MAX=70*1024*1024;
const check=(x,m)=>{if(!x)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000),hash=c=>c.hash().toString("hex");
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const emit=x=>process.stdout.write(JSON.stringify(x)+"\n");

async function readLinePayload(iterator){
 const item=await iterator.next();check(!item.done&&Buffer.byteLength(item.value)<=MAX,"Missing bounded coordinator payload");return JSON.parse(item.value);
}
async function signer(index,binary,config){
 const name="ton-v3-testnet-signer-"+index;
 check(userInfo().username===name,"Wrong signer account");
 const lines=createInterface({input:process.stdin,crlfDelay:Infinity}),it=lines[Symbol.asyncIterator]();
 const bundle=await readLinePayload(it),p=validateV2Policy(bundle.policy);
 check(digest(p)===digest(signerV2Policy(index)),"Signer policy differs from root approval");
 const candidate=publicV2Candidate(p,bundle.codeBoc,bundle.dataBoc);
 let decision;
 const report=await verifyPilotPayment({candidate,quoteCreatedAt:p.quoteCreatedAt,binary,config,admitted:bundle.original,historicalLocators:bundle.historicalLocators,rawProofSnapshot:bundle.rawProofSnapshot,acquireLive:async options=>{
  emit({ready:true,index,account:options.account,minMasterchainSeqno:options.minMasterchainSeqno});
  decision=await readLinePayload(it);
  const reader=createFixtureRawReader({snapshot:decision.rawProofSnapshot});
  return fetchCurrentTestnetVaultProof({...options,fetcher:reader.fetcher});
 }});
 lines.close();bindV2Payment(p,candidate,report,bundle.original);
 check(decision&&Number.isSafeInteger(decision.issuedAt)&&decision.issuedAt<=now()&&now()-decision.issuedAt<=120&&decision.expiresAt>now()+120,"V2 decision stale");
 validateV2Policy(p);bindV2Context(p,decision.context);
 bindV2Payment(p,candidate,report,decision.context.payment);
 const prepared=prepareV2ReviewedDecision(candidate,decision.context,decision.issuedAt,decision.expiresAt);
 check(prepared.statementHash===decision.statementHash&&decision.expiresAt<=p.approvalExpiresAt,"V2 statement differs");
 const seedPath="/etc/"+name+"/seed.hex",st=lstatSync(seedPath);
 check(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0,"Invalid signer seed permissions");
 const packet=signApprovedStatement(Cell.fromBoc(Buffer.from(prepared.statementBoc,"base64"))[0],prepared.statementHash,index,readFileSync(seedPath,"utf8").trim().toLowerCase());
 const s=candidate.stateInit.data.beginParse();s.loadRef();s.loadRef();
 const keys=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 check(packet.publicKey===keys.get(index).toString(16).padStart(64,"0"),"Wrong signer key");emit({packet});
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

export async function coordinateV2(p,codePath,keyPath,binary,config,captureHistorical){
 check(process.getuid()===0&&isAbsolute(binary)&&isAbsolute(config),"Local root and pinned Testnet paths required");
 validateV2Policy(p);check(readV2Review(p),"No reviewed V2 outcome");
 const o=readV2Order(p.orderId),code=Cell.fromBoc(privateFile(codePath,1048576))[0],key=privateFile(keyPath,128).toString("utf8").trim();
 check(/^[a-f0-9]{64}$/.test(key)&&o.intent?.state==="funded","Missing V2 intent or commitment key");
 const {candidate}=reconstructV2PilotCandidate(o,code,Buffer.from(key,"hex"));
 const codeBoc=code.toBoc().toString("base64"),dataBoc=candidate.stateInit.data.toBoc().toString("base64");
 publicV2Candidate(p,codeBoc,dataBoc);
 let historical;
 const initial=await verifyPilotPayment({candidate,quoteCreatedAt:p.quoteCreatedAt,binary,config,admitted:o.intent.evidence,captureHistorical,acquireLive:async(options,snapshot)=>{historical=snapshot;return fetchCurrentTestnetVaultProof(options)}});
 bindV2Payment(p,candidate,initial,o.intent.evidence);
 const bundle={...historical,policy:p,codeBoc,dataBoc,original:o.intent.evidence},workers=[];
 try{
  for(let i=0;i<3;i++)workers.push(worker(p,i,binary,config,bundle));
  const ready=await timeout(Promise.all(workers.map(w=>w.ready)),1200000),reader=createFixtureRawReader();
  await fetchCurrentTestnetVaultProof({account:p.vault,minMasterchainSeqno:Math.max(...ready.map(r=>r.minMasterchainSeqno)),fetcher:reader.fetcher});
  const context=readV2Review(p),issuedAt=now();
  check(context,"V2 review no longer available");
  const expiresAt=Math.min(issuedAt+900,p.approvalExpiresAt,p.outcome===3?context.review.expiresAt:issuedAt+900);
  const prepared=prepareV2ReviewedDecision(candidate,context,issuedAt,expiresAt);
  check(expiresAt>issuedAt+120,"V2 expires too soon");
  const payload=JSON.stringify({context,issuedAt,expiresAt,statementHash:prepared.statementHash,rawProofSnapshot:reader.exportSnapshot()});
  check(Buffer.byteLength(payload)<=MAX,"V2 proof too large");for(const w of workers)w.child.stdin.end(payload+"\n");
  const packets=await timeout(Promise.all(workers.map(w=>w.done)),120000);
  validateV2Policy(p);check(digest(readV2Review(p))===digest(context),"Review changed during independent signing");
  const signed=assembleChannelV2Decision(candidate,prepared.fields,prepared,packets,issuedAt);
  return {...signed,prepared,context,issuedAt,expiresAt,packets,codeBoc,dataBoc,order:{...o,state:"reserved",quoteCreatedAt:p.quoteCreatedAt,payUntil:p.payUntil}};
 }finally{for(const w of workers)if(w.child.exitCode===null&&w.child.signalCode===null&&w.child.pid){try{process.kill(-w.child.pid,"SIGTERM")}catch(e){if(e.code!=="ESRCH")throw e}}}
}
async function main(){
 const [mode,index,binary,config]=process.argv.slice(2);
 check(mode==="signer"&&/^[012]$/.test(index)&&isAbsolute(binary)&&isAbsolute(config),"Invalid V2 signer mode");
 console.log=(...x)=>console.error(...x);await signer(Number(index),binary,config);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
