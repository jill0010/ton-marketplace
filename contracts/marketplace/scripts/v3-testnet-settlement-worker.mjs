import {orderLockPath,hasOrderLock} from "./v3-testnet-order-identity.mjs";
// S08 F03 testnet-only quorum assembler.
// Assembly is safe to automate; broadcasting requires separate authenticated
// account state, authorized testnet wallet and idempotent submission service.
import {readFileSync,writeFileSync,mkdirSync,existsSync,openSync,closeSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {resolve,dirname,isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {Cell} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {verifyNativeVaultContinuity} from "./v3-testnet-native-vault-continuity.mjs";
import {processTestnetSettlementInbox} from "./v3-testnet-settlement-task-inbox.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import {assembleValidatedTestnetSettlement} from "./v3-testnet-settlement-assembly.mjs";
import {assertTestnetVaultCodeMatchesTestedBuild} from "./v3-testnet-vault-code-parity.mjs";

const dir="/etc/ton-v3-testnet-settlement";
const cfg=JSON.parse(readFileSync(dir+"/worker.json","utf8"));
if(cfg.networkGlobalId!==-3||!["assemble-only","testnet-submit"].includes(cfg.mode))
 throw Error("Testnet-only assembly mode required");
const token=process.env.V3_RELAY_ADMIN_TOKEN;
if(!token||token.length<32)throw Error("Missing relay admin token");
const out="/var/lib/ton-v3-testnet-settlement";
const producerPolicyPath="/etc/ton-v3-testnet-settlement/producer.json";
const producerInbox=out+"/inbox";
const contractRoot=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const SUBMIT_BODY_SCRIPT="scripts/s08-f03-submit-settlement-testnet.tolk";
if(cfg.mode==="testnet-submit"&&(
  typeof cfg.actonBinary!=="string"||!isAbsolute(cfg.actonBinary)||
  !/^0:[0-9a-f]{64}$/.test(cfg.authorizedSender??"")||
  !/^0:[0-9a-f]{64}$/.test(cfg.owner??"")||
  (cfg.authorizedSender!==cfg.marketplace&&cfg.authorizedSender!==cfg.owner)))
 throw Error("Operator-pinned testnet Acton wallet authorization required");
mkdirSync(out,{recursive:true,mode:0o700});
async function call(path,body){
 const res=await fetch("http://127.0.0.1:8787"+path,{
  method:body?"POST":"GET",
  headers:{authorization:"Bearer "+token,"content-type":"application/json"},
  body:body?JSON.stringify(body):undefined,
  redirect:"error",signal:AbortSignal.timeout(10000)
 });
 if(!res.ok)throw Error("Relay HTTP "+res.status);
 return res.json();
}
async function submitOnce(record){
 if(cfg.mode!=="testnet-submit")return;
 const statement=Cell.fromBoc(Buffer.from(record.bodyBoc,"base64"))[0].beginParse();
 if(statement.loadUint(32)!==0x72730503)throw Error("Invalid settlement opcode");
 const statementBoc=statement.loadRef().toBoc().toString("base64");
 statement.loadRef();statement.endParse();
 const s=inspectTestnetStatementBoc(statementBoc);
 if(s.networkGlobalId!==-3||s.statementHash!==record.statementHash||
    s.vault!==record.vault||s.marketplace!==cfg.marketplace||
    s.epoch!==cfg.epoch||s.orderId!==record.orderId)
  throw Error("Submission identity mismatch");
 // A validated signature BOC is not safe to send to a different deployed
 // contract bytecode. Compare immutable live code against the source tested by CI.
 await assertTestnetVaultCodeMatchesTestedBuild(s.vault);
 const orderLock=orderLockPath(out,s);
 if(hasOrderLock(out,s)){
  console.log("TESTNET order already submitted or reconciliation required "+s.orderId);
  return;
 }
 // Trust only locally recomputed historical state, c5 and native current
 // account proof. A relay boolean, cached JSON, or RPC get method cannot
 // turn a historical refund into permission to spend.
 const bundle=JSON.parse(readFileSync(dir+"/orders/"+s.orderId+".json","utf8"));
 if(!bundle.vaultProof||!bundle.policy||!bundle.evidence||!bundle.localProof)
  throw Error("Missing operator-controlled testnet proof bundle");
 const approval=verifyLocalAutomaticReview({
  statementBoc,policy:bundle.policy,signerIndex:bundle.policy.signerIndex,
  evidence:bundle.evidence,localProof:bundle.localProof
 });
 if(approval.cryptographicEvidenceVerified!==true||
    approval.policyIdentityMatched!==true||approval.maySign!==false)
  throw Error("Independent testnet settlement evidence failed");
 const proof=verifyNativeVaultContinuity({
  statementBoc,policy:bundle.vaultProof.policy,
  expectedCodeHash:bundle.vaultProof.expectedCodeHash,
  proof:bundle.vaultProof.proof,local:bundle.vaultProof.local
 });
 if(proof.statementHash!==s.statementHash||proof.vault!==s.vault||
    proof.authenticatedCurrentShardAccount!==true||
    proof.latestMasterchainProofVerified!==true||
    proof.unchangedThroughAuthenticatedHead!==true||
    proof.latestVaultStateVerified!==true||proof.maySign!==false||
    cfg.owner!==bundle.vaultProof.policy.owner)
  throw Error("Live authenticated Vault settlement eligibility failed");
 if(!existsSync(cfg.actonBinary))throw Error("Pinned Acton executable missing");
 const lock=out+"/"+s.statementHash+".submitting";
 if(existsSync(lock)){
  // Persist the lock across crashes or timeout. Never blindly retry a
  // transaction that may already have reached the chain.
  console.log("Settlement already submitted or reconciliation required "+s.statementHash);
  return;
 }
 // Claim a persistent per-order lock before invoking a wallet. A refreshed
 // expiry changes the statement hash but must NEVER allow a second send.
 if(BigInt(s.expiresAt)<=BigInt(Math.floor(Date.now()/1000))+120n) throw Error("Settlement validity insufficient before submission; wait for refreshed candidate");
 const fd=openSync(orderLock,"wx",0o600);
 const lockRecord=JSON.stringify({statementHash:s.statementHash,orderId:s.orderId,marketplace:s.marketplace,vault:s.vault,networkGlobalId:-3,createdAt:Date.now()});
 try{writeFileSync(fd,lockRecord);}
 finally{closeSync(fd);}
 writeFileSync(lock,lockRecord,{flag:"wx",mode:0o600});
 let output;
 try { output=execFileSync(cfg.actonBinary,[
  "script",SUBMIT_BODY_SCRIPT,"--net","testnet"
 ],{cwd:contractRoot,encoding:"utf8",timeout:210000,maxBuffer:1024*1024,
  stdio:["ignore","pipe","pipe"],
  env:{...process.env,
   V3_F03_TESTNET_SETTLEMENT_BROADCAST_APPROVED:"true",
   V3_F03_NETWORK_GLOBAL_ID:"-3",
   V3_F03_SETTLEMENT_BODY_BOC:record.bodyBoc,
   V3_F03_STATEMENT_HASH:BigInt("0x"+s.statementHash).toString(),
   V3_F03_MARKETPLACE_ADDRESS:s.marketplace,
   V3_F03_VAULT_ADDRESS:s.vault,
   V3_F03_ORDER_ID:s.orderId,
   V3_F03_AUTHORIZED_SENDER:cfg.authorizedSender}
 }); } catch(error) {
  const diagnostic=String(error.stderr??"")+"\n"+String(error.stdout??"");
  const categories=["Permission denied","Statement outside","Insufficient","insufficient","throw 821","throw 869","throw 870","throw 871","Error:","timeout","wallet","standard library","compile"];
  console.error("Acton submission failed; lock retained; exit="+String(error.status??"unknown")+"; diagnostic categories="+categories.filter(x=>diagnostic.includes(x)).join(",")+"; signal="+String(error.signal??"none"));
  throw Error("Acton submission failed; chain reconciliation required");
 }
 if(!output.includes("F03_TESTNET_SETTLEMENT_FINALIZED"))
  throw Error("Acton returned without confirmed TESTNET Vault finalization");
 writeFileSync(out+"/"+s.statementHash+".submitted.json",JSON.stringify({
  statementHash:s.statementHash,networkGlobalId:-3,confirmedAt:Date.now()
 }),{flag:"wx",mode:0o600});
 console.log("Confirmed TESTNET settlement "+s.statementHash);
}
async function assemble(id){
 if(!/^[0-9a-f]{64}$/.test(id))throw Error("Invalid task ID");
 const record=assembleValidatedTestnetSettlement(await call("/assemble",{id}),{...cfg,mode:"assemble-only"});
 if(record.statementHash!==id)throw Error("Relay task identity mismatch");
 try{
  writeFileSync(out+"/"+id+".json",JSON.stringify(record),{flag:"wx",mode:0o600});
  console.log("Testnet quorum verified and prepared "+id);
 }catch(e){
  if(e.code!=="EEXIST")throw e;
  const existing=JSON.parse(readFileSync(out+"/"+id+".json","utf8"));
  if(existing.statementHash!==record.statementHash||
     existing.bodyBoc!==record.bodyBoc||
     existing.vault!==record.vault||
     existing.marketplace!==record.marketplace)
    throw Error("Existing settlement assembly conflicts with verified 3/3 quorum");
 }
 await submitOnce(record);
}
for(;;){
 try{
  // One resident worker handles both unsigned candidate production and
  // already quorum-signed settlement assembly. No new systemd service needed.
  // The optional producer policy is local operator-owned; never derive
  // Vault, beneficiary, or transaction commitments from relay responses.
  if(existsSync(producerPolicyPath)){
   try{
    const producerPolicy=JSON.parse(readFileSync(producerPolicyPath,"utf8"));
    const results=await processTestnetSettlementInbox({
     inbox:producerInbox,policy:producerPolicy,token
    });
    for(const result of results){
     if(!result.queued)console.error("Candidate rejected",result.orderId,result.error);
     else if(!result.duplicate)console.log("Unsigned testnet candidate queued",result.orderId);
    }
   }catch(error){
    // A failed producer must not stop assembly of already verified 3/3 tasks.
    console.error("Candidate producer failed; continuing quorum assembly:",error.message);
   }
  }
  const {tasks}=await call("/ready");
  if(!Array.isArray(tasks))throw Error("Unexpected ready task list");
  for(const t of tasks){
   try{await assemble(t.id);}catch(e){console.error("Assembly rejected:",e.message);}
  }
 }catch(e){console.error("Assembly poll failed:",e.message);}
 await sleep(15000);
}
