// S09 production quorum consumer. No wallet access or broadcast.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {assembleValidatedMainnetSettlement} from "./v3-testnet-settlement-assembly.mjs";
const env=process.env;
if(env.V3_MAINNET_ASSEMBLY_ENABLED!=="true")throw Error("Mainnet assembly disabled");
const configPath=env.V3_MAINNET_ASSEMBLY_CONFIG;
const out=env.V3_MAINNET_ASSEMBLY_DIR;
const token=env.V3_MAINNET_RELAY_ADMIN_TOKEN;
if(!configPath||!out||!isAbsolute(configPath)||!isAbsolute(out)||/testnet/i.test(configPath+" "+out)||!token||token.length<32)throw Error("Isolated mainnet configuration required");
const cfg=JSON.parse(readFileSync(configPath,"utf8"));
if(cfg.networkGlobalId!==-239||cfg.mode!=="assemble-only")throw Error("Mainnet assembly-only configuration required");
mkdirSync(out,{recursive:true,mode:0o700});
async function call(path,body){
 const r=await fetch("http://127.0.0.1:8788"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("Relay HTTP "+r.status);
 return r.json();
}
do{
 try{
  const {tasks}=await call("/ready");
  if(!Array.isArray(tasks))throw Error("Invalid ready list");
  for(const task of tasks){
   try{
    const id=task.id;
    if(typeof id!=="string"||!/^[0-9a-f]{64}$/.test(id))throw Error("Invalid task ID");
    const record=assembleValidatedMainnetSettlement(await call("/assemble",{id}),cfg);
    if(record.statementHash!==id||record.networkGlobalId!==-239||record.mayBroadcast!==false)throw Error("Invalid assembly identity");
    const path=join(out,id+".json");
    try{writeFileSync(path,JSON.stringify(record),{flag:"wx",mode:0o600});console.log("Mainnet quorum prepared "+id);}
    catch(e){if(e.code!=="EEXIST")throw e;const old=JSON.parse(readFileSync(path,"utf8"));if(old.bodyBoc!==record.bodyBoc||old.statementHash!==id||old.networkGlobalId!==-239||old.mayBroadcast!==false)throw Error("Conflicting assembly");}
   }catch(e){console.error("Mainnet assembly rejected:",e.message);}
  }
 }catch(e){console.error("Mainnet relay polling failed:",e.message);if(process.argv.includes("--once"))process.exitCode=1;}
 if(process.argv.includes("--once"))break;
 await sleep(15000);
}while(true);
