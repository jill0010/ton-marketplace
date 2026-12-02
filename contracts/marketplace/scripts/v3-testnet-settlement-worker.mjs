// Automatic assembly only; no wallet credentials or broadcast.
import {Cell,beginCell,Dictionary} from "@ton/core";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
const dir="/etc/ton-v3-testnet-settlement";
const cfg=JSON.parse(readFileSync(dir+"/worker.json","utf8"));
if(cfg.networkGlobalId!==-3||cfg.mode!=="assemble-only")throw Error("Testnet assembly only");
const token=process.env.V3_RELAY_ADMIN_TOKEN;
if(!token||token.length<32)throw Error("Missing relay admin token");
const keys=cfg.trustedKeys;
const out="/var/lib/ton-v3-testnet-settlement";
mkdirSync(out,{recursive:true,mode:0o700});
async function call(path,body){
 const r=await fetch("http://127.0.0.1:8787"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("Relay HTTP "+r.status);
 return r.json();
}
async function assemble(id){
 if(!/^[0-9a-f]{64}$/.test(id))throw Error("Invalid task ID");
 const a=await call("/assemble",{id});
 const s=inspectTestnetStatementBoc(a.statementBoc);
 if(s.schemaVersion!==2||s.statementHash!==id||a.statementHash!==id||s.marketplace!==cfg.marketplace||s.epoch!==cfg.epoch)throw Error("Settlement identity mismatch");
 const roots=Cell.fromBoc(Buffer.from(a.signatureBundleBoc,"base64"));
 if(roots.length!==1)throw Error("Invalid signature bundle");
 const slice=roots[0].beginParse();
 const dict=slice.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());slice.endParse();
 if(dict.size!==3)throw Error("3/3 required");
 const packets=[0,1,2].map(index=>{
  const c=dict.get(index);if(!c)throw Error("Missing signer");
  const p=c.beginParse(),signature=p.loadBuffer(64).toString("hex");p.endParse();
  return {index,signature,publicKey:keys[index],statementHash:id};
 });
 const bundle=aggregateQuorum(s.cell,keys,packets);
 const body=beginCell().storeUint(0x72730503,32).storeRef(s.cell).storeRef(bundle).endCell();
 const record={networkGlobalId:-3,statementHash:id,vault:s.vault,expiresAt:s.expiresAt,bodyBoc:body.toBoc().toString("base64"),quorumVerified:true,mayBroadcast:false};
 try{writeFileSync(out+"/"+id+".json",JSON.stringify(record),{flag:"wx",mode:0o600});console.log("Prepared testnet quorum "+id);}catch(e){if(e.code!=="EEXIST")throw e;}
}
for(;;){
 try{const {tasks}=await call("/ready");for(const t of tasks){try{await assemble(t.id);}catch(e){console.error("Assembly rejected:",e.message);}}}catch(e){console.error("Polling failed:",e.message);}
 await sleep(15000);
}
