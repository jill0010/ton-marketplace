import {hasOrderLock} from "./v3-testnet-order-identity.mjs";
// Poll a local evidence-ready TESTNET candidate inbox and enqueue for 3/3 review.
// This does NOT discover on-chain orders, grant signing authority or broadcast.
// Trusted per-order pins live in a separate operator-controlled policy file.
import {readFileSync,readdirSync,lstatSync,existsSync,writeFileSync,renameSync,unlinkSync,chownSync,statSync} from "node:fs";
import {prepareTestnetReviewTask} from "./v3-testnet-settlement-task-generator.mjs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {generateReviewTask} from "./v3-testnet-settlement-task-generator.mjs";

const DEFAULT_INBOX="/var/lib/ton-v3-testnet-settlement/inbox";
const DEFAULT_POLICY="/etc/ton-v3-testnet-settlement/producer.json";
const ORDER_FILE=/^([1-9][0-9]{0,19})\.json$/;

export async function processTestnetSettlementInbox({inbox=DEFAULT_INBOX,policy,token,
    enqueue=generateReviewTask,now=Math.floor(Date.now()/1000)}={}) {
  if(policy?.networkGlobalId!==-3||policy?.mode!=="review-task-producer"||
     !policy.orders||typeof policy.orders!=="object"||Array.isArray(policy.orders))
    throw Error("Pinned TESTNET review-task-producer policy required");
  if(typeof token!=="string"||token.length<32)throw Error("Relay admin token required");
  const results=[];
  const entries=readdirSync(inbox,{withFileTypes:true})
    .filter(e=>e.isFile()&&ORDER_FILE.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if(entries.length>1000)throw Error("Candidate inbox exceeds safe scan limit");
  for(const entry of entries){
    const id=ORDER_FILE.exec(entry.name)[1];
    try{
      const path=resolve(inbox,entry.name);
      const info=lstatSync(path);
      if(!info.isFile()||info.isSymbolicLink()||info.size<2||info.size>65536||
         (info.mode&0o022)!==0)
        throw Error("Unsafe candidate file");
      if(!Object.hasOwn(policy.orders,id))throw Error("Order is not locally pinned");
      // Any testnet submission attempt, including an uncertain chain result,
      // permanently pauses this ORDER, not only a particular statement hash.
      if(hasOrderLock("/var/lib/ton-v3-testnet-settlement",policy.orders[id])){
        results.push({orderId:id,queued:true,duplicate:true,terminal:true});
        continue;
      }
      const candidate=JSON.parse(readFileSync(path,"utf8"));
      if(candidate?.kind!=="testnet-settlement-candidate/v1"||
         !candidate.fields||String(candidate.fields.orderId)!==id)
        throw Error("Candidate order identity mismatch");
      const expiry=Number(candidate.fields.expiresAt);
      if(!Number.isSafeInteger(expiry)||expiry<1)
        throw Error("Candidate missing finite settlement expiry");
      let fields=candidate.fields;
      if(expiry<=now+120){
        // Reissue ONLY the expiry. Every immutable identity and transaction
        // commitment is rechecked against the operator's pinned order.
        fields={...fields,expiresAt:now+600};
        prepareTestnetReviewTask({fields,expected:policy.orders[id],now});
        const tmp=path+".refresh-"+process.pid;
        writeFileSync(tmp,JSON.stringify({...candidate,fields})+"\n",{flag:"wx",mode:0o600});
        renameSync(tmp,path);
      }
      const result=await enqueue({fields,expected:policy.orders[id],token,now});
      if(result.id===undefined||result.orderId!==id||result.maySign!==false||result.mayBroadcast!==false)
        throw Error("Unexpected unsigned task result");
      results.push({orderId:id,queued:true,duplicate:result.duplicate===true});
    }catch(error){
      results.push({orderId:id,queued:false,error:error.message});
    }
  }
  return results;
}

// Import only an existing TESTNET 3/3 unsigned candidate from a pinned Actions
// artifact into the existing producer inbox. This never creates a signer proof,
// imports credentials, starts services or authorizes a broadcast.
export function importTestnetReviewCandidate({source,policy,
    inbox=DEFAULT_INBOX,now=Math.floor(Date.now()/1000)}={}) {
 if(!Number.isSafeInteger(now)||now<1||typeof source!=="string")throw Error("Invalid candidate import request");
 const full=resolve(source),st=lstatSync(full);
 if(!st.isFile()||st.isSymbolicLink()||st.size<2||st.size>65536||(st.mode&0o022)!==0)
  throw Error("Unsafe unsigned candidate source file");
 if(policy?.networkGlobalId!==-3||policy?.mode!=="review-task-producer"||
    !policy.orders||typeof policy.orders!=="object"||Array.isArray(policy.orders))
  throw Error("Operator-pinned TESTNET producer policy required");
 const candidate=JSON.parse(readFileSync(full,"utf8"));
 const fields=candidate?.fields,id=String(fields?.orderId??"");
 if(candidate?.kind!=="testnet-settlement-candidate/v1"||
    !ORDER_FILE.test(id+".json")||!Object.hasOwn(policy.orders,id))
  throw Error("Current order not pinned in local producer policy");
 const expected=policy.orders[id];
 const expiry=Number(fields.expiresAt);
 if(!Number.isSafeInteger(expiry)||expiry<1)throw Error("Candidate expiry missing");
 const fresh=expiry<=now+120?{...fields,expiresAt:now+600}:fields;
 const checked=prepareTestnetReviewTask({fields:fresh,expected,now});
 if(checked.orderId!==id||checked.networkGlobalId!==-3||
    checked.maySign!==false||checked.mayBroadcast!==false)
  throw Error("Unverified TESTNET import identity");
 // A previous submission attempt blocks even an updated statement hash.
 if(hasOrderLock("/var/lib/ton-v3-testnet-settlement",expected))
  throw Error("Order already submitted or requires reconciliation");
 const dir=lstatSync(inbox);
 if(!dir.isDirectory()||dir.isSymbolicLink()||(dir.mode&0o022)!==0)
  throw Error("Unsafe settlement inbox directory");
 const dest=resolve(inbox,id+".json");
 if(existsSync(dest)){
  const prev=lstatSync(dest);
  if(!prev.isFile()||prev.isSymbolicLink()||(prev.mode&0o022)!==0)throw Error("Unsafe existing candidate");
  const prior=JSON.parse(readFileSync(dest,"utf8"));
  const stripExpiry=v=>{const c={...v};delete c.expiresAt;return c;};
  if(prior.kind!=="testnet-settlement-candidate/v1"||
     JSON.stringify(stripExpiry(prior.fields))!==JSON.stringify(stripExpiry(fresh)))
   throw Error("Refusing to replace conflicting existing order candidate");
  // Reissue an expired candidate for the SAME cryptographically pinned instance.
  // The old implementation returned duplicate without updating disk, causing
  // the live producer to keep reading an expired statement indefinitely.
  if(Number(prior.fields.expiresAt)<=now+120){
   const temp=dest+".refresh-import-"+process.pid;
   try{
    writeFileSync(temp,JSON.stringify({kind:"testnet-settlement-candidate/v1",fields:fresh})+"\n",{flag:"wx",mode:0o600});
    if(process.getuid?.()===0)chownSync(temp,dir.uid,dir.gid);
    renameSync(temp,dest);
   }catch(error){try{unlinkSync(temp);}catch{}throw error;}
   return {orderId:id,imported:true,duplicate:false,refreshed:true,
    networkGlobalId:-3,statementHash:checked.statementHash,maySign:false,mayBroadcast:false};
  }
  return {orderId:id,imported:false,duplicate:true,networkGlobalId:-3,
    statementHash:checked.statementHash,maySign:false,mayBroadcast:false};
 }
 const temp=dest+".import-"+process.pid;
 const contents=JSON.stringify({kind:"testnet-settlement-candidate/v1",fields:fresh})+"\n";
 try{
  writeFileSync(temp,contents,{flag:"wx",mode:0o600});
  // When invoked by root, transfer file ownership to the service account
  // owning the private inbox. Do not widen filesystem permissions.
  if(process.getuid?.()===0)chownSync(temp,dir.uid,dir.gid);
  renameSync(temp,dest);
 }catch(e){try{unlinkSync(temp);}catch{}throw e;}
 return {orderId:id,imported:true,duplicate:false,networkGlobalId:-3,
   statementHash:checked.statementHash,maySign:false,mayBroadcast:false};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const token=process.env.V3_RELAY_ADMIN_TOKEN;
  const mode=process.argv[2];
  if(mode==="--import"){
    if(process.argv.length!==4)throw Error("Usage: --import <unsigned-candidate.json>");
    const policy=JSON.parse(readFileSync(DEFAULT_POLICY,"utf8"));
    const result=importTestnetReviewCandidate({source:process.argv[3],policy});
    console.log(JSON.stringify(result));
    process.exit(0);
  }
  if(mode!=="--once"&&mode!=="--poll")throw Error("Expected --once, --poll or --import <file>");
  do {
    try {
      const policy=JSON.parse(readFileSync(DEFAULT_POLICY,"utf8"));
      const results=await processTestnetSettlementInbox({policy,token});
      for(const r of results)console.log(JSON.stringify(r));
      if(results.some(r=>!r.queued))process.exitCode=1;
    }catch(error){console.error("Testnet inbox scan failed:",error.message);process.exitCode=1;}
    if(mode==="--once")break;
    await sleep(15000);
  }while(true);
}
