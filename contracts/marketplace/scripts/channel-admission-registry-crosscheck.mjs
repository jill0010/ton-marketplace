// Cross-language serialization check against the actual locally compiled code.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {Address,Cell} from "@ton/core";
import {deriveAdmissionIdentity} from "./channel-admission-registry.mjs";
const log=readFileSync(process.argv[2],"utf8");
function value(key){
 const rows=[...log.matchAll(new RegExp("^ADMISSION_FIXTURE_"+key+":\\s*(\\S+)","gm"))];
 assert.equal(rows.length,1,"Missing or ambiguous "+key);return rows[0][1];
}
const hex=s=>BigInt(s).toString(16).padStart(64,"0");
const codeHash=hex(value("CODE_HASH"));
const pending=[JSON.parse(readFileSync("build/ChannelAdmissionV1.json","utf8"))],matches=[];
while(pending.length){
 const v=pending.pop();
 if(v&&typeof v==="object"){pending.push(...Object.values(v));continue;}
 if(typeof v!=="string"||v.length<16||v.length>2*1024*1024)continue;
 try{
  const h=v.startsWith("0x")?v.slice(2):v;
  const cells=Cell.fromBoc(/^[0-9a-f]+$/i.test(h)&&h.length%2===0?Buffer.from(h,"hex"):Buffer.from(v,"base64"));
  if(cells.length===1&&!cells[0].isExotic&&cells[0].hash().toString("hex")===codeHash)matches.push(cells[0]);
 }catch{/* unrelated artifact field */}
}
assert.ok(matches.length,"Exact compiled code missing");
const result=deriveAdmissionIdentity("-1001234567890",{networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash,validators:["1","2","3"].map(x=>x.repeat(64))},matches[0],Buffer.alloc(32,7));
assert.equal(result.assetCommitment,"07295502748cbdd4ff0747a5de1b4a434ef5f3b0a4e77a8590f62cf60e3f20d6");
assert.equal(result.dataHash,hex(value("DATA_HASH")));
assert.equal(result.address,Address.parse(value("ADDRESS")).toRawString());
assert.equal(result.mayBroadcast,false);
console.log("P3.1 Acton/Node compiled code, StateInit data hash and address match; offline only");
