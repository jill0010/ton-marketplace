// One synthetic Testnet fixture, one fixed settlement outcome. Never a real
// Telegram delivery authorization. Separate local processes; no network send.
import {Cell,Dictionary} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync} from "node:fs";
import {userInfo} from "node:os";
import {isAbsolute} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchCurrentTestnetVaultProof} from "./v3-testnet-live-proof-acquire.mjs";
import {reviewExistingFixtureState,reconstructFixture} from "./verify-existing-channel-testnet-fixture.mjs";
import {prepareChannelDecision,assembleChannelDecision} from "./channel-settlement-assembly.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const APPROVAL="--approve-synthetic-testnet-settlement-48514785071";
const archived=JSON.parse(readFileSync(new URL("../evidence/channel-testnet-48514785071-finality.json",import.meta.url),"utf8"));
const assert=(x,m)=>{if(!x)throw Error(m)};
const now=()=>Math.floor(Date.now()/1000);
const pins=["runId","networkGlobalId","vault","orderId","amountNano","buyerTransactionHash","vaultTransactionHash","messageHash","fundedAt","postStateHash","buyerMasterchainBlock","vaultMasterchainBlock"];
export function verifyArchivedFixture(){
 const {evidenceHash,...payload}=archived;
 assert(evidenceHash==="7a7149a3e2c5599193751b4c9c004f54c4d9f1d84a9d515595959aed6c33fbaf"&&createHash("sha256").update(JSON.stringify(payload)).digest("hex")===evidenceHash,"Archived evidence digest mismatch");
 return archived;
}
export function checkFreshFixture(report){
 const pin=verifyArchivedFixture();
 assert(report&&pins.every(k=>report[k]===pin[k]),"Different fixture payment");
 assert(report.authenticatedPayment===true&&report.unchangedFundedStateAtAuthenticatedHead===true&&report.syntheticFixtureOnly===true&&report.maySign===false&&report.mayBroadcast===false,"Missing independent funded-state review");
}
export function validateFixtureFields(fields,time=now()){
 const pin=verifyArchivedFixture();
 assert(fields?.networkGlobalId===-3&&fields.vault===pin.vault&&fields.orderId===pin.orderId&&fields.evidenceHash===pin.evidenceHash&&fields.outcome===1&&fields.costsNano==="0","Only fixed synthetic settlement with zero deductions");
 assert(Number.isSafeInteger(fields.expiresAt)&&fields.expiresAt>time+30&&fields.expiresAt<=time+900,"Decision window invalid");
}
function readJson(path,maxBytes=1024*1024){
 assert(isAbsolute(path),"Absolute bundle path required");
 const st=lstatSync(path);assert(st.isFile()&&st.size>0&&st.size<maxBytes,"Invalid bundle file");
 return JSON.parse(readFileSync(path,"utf8"));
}
function checkedBundle(bundle,candidate){
 validateFixtureFields(bundle?.fields);
 const prepared=prepareChannelDecision(candidate,bundle.fields);
 assert(prepared.statementHash===bundle.prepared?.statementHash&&prepared.statementBoc===bundle.prepared?.statementBoc,"Bundle statement mismatch");
 return prepared;
}
async function fresh(binary,config,historicalLocators,rawProofSnapshot){
 const checked=await reviewExistingFixtureState({binary,config,historicalLocators,rawProofSnapshot});
 assert(Math.abs(now()-checked.authenticatedHeadTime)<=600,"Authenticated proof snapshot expired");
 checkFreshFixture(checked.report);
 return checked;
}
function emit(value){process.stdout.write(JSON.stringify(value,null,2)+"\n")}
function signFixture(candidate,prepared,index){
 const name="ton-v3-testnet-signer-"+index;
 assert(userInfo().username===name,"Matching Testnet signer account required");
  const cell=Cell.fromBoc(Buffer.from(prepared.statementBoc,"base64"))[0];
  const seedPath="/etc/"+name+"/seed.hex",st=lstatSync(seedPath);
  assert(st.isFile()&&(st.mode&0o077)===0&&st.uid===process.getuid(),"Unexpected Testnet seed ownership or permissions");
  const seed=readFileSync(seedPath,"utf8").trim().toLowerCase();
  const packet=signApprovedStatement(cell,prepared.statementHash,index,seed);
  const data=candidate.stateInit.data.beginParse();data.loadRef();data.loadRef();
  const keys=data.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
  assert(packet.publicKey===keys.get(index).toString(16).padStart(64,"0"),"Testnet seed not bound to this fixture");
 return packet;
}
// Start the short-lived decision only when every signer has authenticated
// the historical transaction. No stale live head is reused from a previous run.
export function makeCoordinatedFields(candidate,time=now()){
 const fields={networkGlobalId:-3,vault:candidate.vault,orderId:candidate.orderId,evidenceHash:archived.evidenceHash,outcome:1,costsNano:"0",expiresAt:time+900};
 validateFixtureFields(fields,time);return fields;
}
async function readCoordinationInput(){
 const chunks=[];let size=0;
 for await(const chunk of process.stdin){
  size+=chunk.length;assert(size<=70*1024*1024,"Coordination payload too large");chunks.push(chunk);
 }
 return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function coordinatedSigner(index,binary,config,bundlePath){
 const name="ton-v3-testnet-signer-"+index;
 assert(userInfo().username===name,"Matching Testnet signer account required");
 const previous=readJson(bundlePath,70*1024*1024);
 assert(previous.historicalLocators&&previous.rawProofSnapshot,"Missing reusable historical evidence");
 let decision;
 const checked=await reviewExistingFixtureState({binary,config,historicalLocators:previous.historicalLocators,rawProofSnapshot:previous.rawProofSnapshot,
  acquireLive:async options=>{
   process.stdout.write(JSON.stringify({ready:true,index,minMasterchainSeqno:options.minMasterchainSeqno,account:options.account})+"\n");
   decision=await readCoordinationInput();
   assert(decision?.rawProofSnapshot,"Missing fresh live proof");
   const reader=createFixtureRawReader({snapshot:decision.rawProofSnapshot});
   return fetchCurrentTestnetVaultProof({...options,fetcher:reader.fetcher});
  }});
 checkFreshFixture(checked.report);
 assert(Math.abs(now()-checked.authenticatedHeadTime)<=600,"Authenticated proof expired");
 assert(decision,"No coordinated decision");
 const prepared=checkedBundle(decision,checked.candidate);
 process.stdout.write(JSON.stringify({packet:signFixture(checked.candidate,prepared,index)})+"\n");
}
function deadline(promise,ms,message){
 let timer;
 return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms)})]).finally(()=>clearTimeout(timer));
}
function startCoordinatedSigner(index,binary,config,bundlePath){
 const child=spawn("/usr/sbin/runuser",["-u","ton-v3-testnet-signer-"+index,"--",process.execPath,fileURLToPath(import.meta.url),"coordinated-sign",APPROVAL,String(index),binary,config,bundlePath],{stdio:["pipe","pipe","inherit"],detached:true});
 let resolveReady,rejectReady,resolveDone,rejectDone,ready=false,packet=null,failed=false;
 const readyPromise=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject});
 const done=new Promise((resolve,reject)=>{resolveDone=resolve;rejectDone=reject});
 // Attach handlers before any subprocess can fail.
 readyPromise.catch(()=>{});done.catch(()=>{});
 function fail(error){if(failed)return;failed=true;rejectReady(error);rejectDone(error);}
 child.on("error",fail);child.stdin.on("error",fail);
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
 lines.on("line",line=>{
  try{
   assert(line.length<=16384,"Unexpected signer output");
   const value=JSON.parse(line);
   if(!ready){
    assert(value.ready===true&&value.index===index&&value.account===archived.vault&&Number.isSafeInteger(value.minMasterchainSeqno),"Invalid signer readiness");
    ready=true;resolveReady(value);process.stderr.write("Signer "+index+": historical proof READY\n");
   }else{
    assert(!packet&&value.packet?.index===index,"Unexpected signer packet");
    packet=value.packet;
   }
  }catch(error){fail(error)}
 });
 child.on("close",(code,signal)=>{
  lines.close();
  if(code!==0||!ready||!packet)fail(Error("Signer "+index+" exited without valid packet: "+(signal??code)));
  else if(!failed){process.stderr.write("Signer "+index+": SUCCESS\n");resolveDone(packet)}
 });
 return {child,ready:readyPromise,done};
}
async function coordinate(binary,config,bundlePath){
 assert(process.getuid()===0,"Run the local coordinator as root");
 assert(isAbsolute(binary)&&isAbsolute(config),"Absolute pinned Testnet config required");
 const previous=readJson(bundlePath,70*1024*1024);
 assert(previous.historicalLocators&&previous.rawProofSnapshot,"Previous historical evidence missing");
 const roots=Cell.fromBoc(Buffer.from(previous.codeBoc,"base64"));
 assert(roots.length===1,"Unexpected code roots");
 const candidate=reconstructFixture(roots[0]);
 const workers=[];
 try{
  for(let i=0;i<3;i++)workers.push(startCoordinatedSigner(i,binary,config,bundlePath));
  const ready=await deadline(Promise.all(workers.map(w=>w.ready)),1200*1000,"Historical verification deadline exceeded");
  const minMasterchainSeqno=Math.max(...ready.map(r=>r.minMasterchainSeqno));
  const reader=createFixtureRawReader();
  const live=await fetchCurrentTestnetVaultProof({account:candidate.vault,minMasterchainSeqno,fetcher:reader.fetcher});
  const fields=makeCoordinatedFields(candidate),prepared=prepareChannelDecision(candidate,fields);
  const payload=JSON.stringify({fields,prepared,rawProofSnapshot:reader.exportSnapshot()});
  assert(Buffer.byteLength(payload)<=70*1024*1024,"Coordination payload too large");
  process.stderr.write("Fresh common head: "+live.masterchainBlock+"\n");
  for(const w of workers)w.child.stdin.end(payload);
  const packets=await deadline(Promise.all(workers.map(w=>w.done)),600*1000,"Live proof/signature deadline exceeded");
  const result=assembleChannelDecision(candidate,fields,prepared,packets);
  return {...result,networkGlobalId:-3,vault:candidate.vault,orderId:candidate.orderId,expiresAt:fields.expiresAt,sellerPayoutNano:"10000000",buyerReserveRefundNano:"200000000",syntheticFixtureOnly:true,mayBroadcast:false};
 }finally{
  for(const w of workers)if(w.child.exitCode===null&&w.child.signalCode===null&&w.child.pid){
   try{process.kill(-w.child.pid,"SIGTERM")}catch(error){if(error.code!=="ESRCH")throw error}
  }
 }
}
async function main(){
 const [mode,approval,...args]=process.argv.slice(2);
 assert(approval===APPROVAL,"Explicit single synthetic fixture approval required");
 if(mode==="coordinate"){
  assert(args.length===3,"coordinate requires binary/config/previous bundle");
  emit(await coordinate(...args));
 }else if(mode==="coordinated-sign"){
  assert(args.length===4&&/^[012]$/.test(args[0]),"coordinated-sign requires index/binary/config/previous bundle");
  await coordinatedSigner(Number(args[0]),...args.slice(1));
 }else if(mode==="prepare"){
  assert(args.length===2,"prepare requires binary/config");
  const {candidate,report,historicalLocators,rawProofSnapshot}=await fresh(...args);
  const fields={networkGlobalId:-3,vault:candidate.vault,orderId:candidate.orderId,evidenceHash:archived.evidenceHash,outcome:1,costsNano:"0",expiresAt:now()+900};
  validateFixtureFields(fields);
  emit({fields,prepared:prepareChannelDecision(candidate,fields),codeBoc:candidate.stateInit.code.toBoc().toString("base64"),reviewedHead:report.masterchainBlock,historicalLocators,rawProofSnapshot,syntheticFixtureOnly:true,mayBroadcast:false});
 }else if(mode==="sign"){
  assert(args.length===4&&/^[012]$/.test(args[0]),"sign requires index, binary, config, bundle");
  const [indexText,binary,config,bundlePath]=args,index=Number(indexText);
  const name="ton-v3-testnet-signer-"+index;
  assert(userInfo().username===name,"Run only under the matching Testnet signer service user");
  const bundle=readJson(bundlePath,70*1024*1024);
  validateFixtureFields(bundle.fields);
  assert(bundle.historicalLocators&&typeof bundle.historicalLocators==="object","Missing historical locators; prepare again");
  assert(bundle.rawProofSnapshot&&typeof bundle.rawProofSnapshot==="object","Missing raw proof snapshot; prepare again");
  const {candidate}=await fresh(binary,config,bundle.historicalLocators,bundle.rawProofSnapshot);
  const prepared=checkedBundle(bundle,candidate);
  emit(signFixture(candidate,prepared,index));
 }else if(mode==="assemble"){
  assert(args.length===4,"assemble requires bundle and 3 packets");
  const bundle=readJson(args[0],70*1024*1024),code=Cell.fromBoc(Buffer.from(bundle.codeBoc,"base64"));
  assert(code.length===1,"Unexpected code roots");
  const candidate=reconstructFixture(code[0]),prepared=checkedBundle(bundle,candidate);
  const result=assembleChannelDecision(candidate,bundle.fields,prepared,args.slice(1).map(path=>readJson(path)));
  emit({...result,networkGlobalId:-3,vault:candidate.vault,orderId:candidate.orderId,expiresAt:bundle.fields.expiresAt,sellerPayoutNano:"10000000",buyerReserveRefundNano:"200000000",syntheticFixtureOnly:true,mayBroadcast:false});
 }else throw Error("Unknown fixture settlement phase");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
