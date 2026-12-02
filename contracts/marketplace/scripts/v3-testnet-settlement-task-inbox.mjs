// Poll a local evidence-ready TESTNET candidate inbox and enqueue for 3/3 review.
// This does NOT discover on-chain orders, grant signing authority or broadcast.
// Trusted per-order pins live in a separate operator-controlled policy file.
import {readFileSync,readdirSync,lstatSync} from "node:fs";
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
      const candidate=JSON.parse(readFileSync(path,"utf8"));
      if(candidate?.kind!=="testnet-settlement-candidate/v1"||
         !candidate.fields||String(candidate.fields.orderId)!==id)
        throw Error("Candidate order identity mismatch");
      const result=await enqueue({fields:candidate.fields,expected:policy.orders[id],token,now});
      if(result.id===undefined||result.orderId!==id||result.maySign!==false||result.mayBroadcast!==false)
        throw Error("Unexpected unsigned task result");
      results.push({orderId:id,queued:true,duplicate:result.duplicate===true});
    }catch(error){
      results.push({orderId:id,queued:false,error:error.message});
    }
  }
  return results;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const token=process.env.V3_RELAY_ADMIN_TOKEN;
  const mode=process.argv[2];
  if(mode!=="--once"&&mode!=="--poll")throw Error("Expected --once or --poll");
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
