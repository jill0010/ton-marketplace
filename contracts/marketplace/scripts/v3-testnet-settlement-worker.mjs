// S08 F03 testnet-only quorum assembler.
// Assembly is safe to automate; broadcasting requires separate authenticated
// account state, authorized testnet wallet and idempotent submission service.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {processTestnetSettlementInbox} from "./v3-testnet-settlement-task-inbox.mjs";
import {setTimeout as sleep} from "node:timers/promises";
import {assembleValidatedTestnetSettlement} from "./v3-testnet-settlement-assembly.mjs";

const dir="/etc/ton-v3-testnet-settlement";
const cfg=JSON.parse(readFileSync(dir+"/worker.json","utf8"));
if(cfg.networkGlobalId!==-3||cfg.mode!=="assemble-only")
 throw Error("Testnet-only assembly mode required");
const token=process.env.V3_RELAY_ADMIN_TOKEN;
if(!token||token.length<32)throw Error("Missing relay admin token");
const out="/var/lib/ton-v3-testnet-settlement";
const producerPolicyPath="/etc/ton-v3-testnet-settlement/producer.json";
const producerInbox=out+"/inbox";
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
async function assemble(id){
 if(!/^[0-9a-f]{64}$/.test(id))throw Error("Invalid task ID");
 const record=assembleValidatedTestnetSettlement(await call("/assemble",{id}),cfg);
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
