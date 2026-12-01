// One-shot Windows 10/11 or Debian 12 testnet signer agent.
// Signing is deliberately gated by a LOCAL, independently reviewed approval file.
// Neither the relay's digest nor its receipt data is independent finality evidence.
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {Cell} from "@ton/core";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const [indexArg,serverUrl,privateSeedPath,approvalPath]=process.argv.slice(2);
const index=Number(indexArg);
if(!/^[012]$/.test(indexArg??"")||!serverUrl||!privateSeedPath||!approvalPath) {
  throw Error("Usage: node v3-testnet-signer-client.mjs <0|1|2> <https-relay-url> <private-seed-file> <independently-reviewed-approval-json>");
}
const base=new URL(serverUrl);
if(base.protocol!=="https:"&&!(base.protocol==="http:"&&["localhost","127.0.0.1"].includes(base.hostname))) throw Error("HTTPS required for remote relay");
const token=process.env.V3_SIGNER_RELAY_TOKEN;
if(!token||token.length<32) throw Error("Signer-specific relay token required");
const headers={authorization:"Bearer "+token,"content-type":"application/json"};
async function call(path,method="GET",body) {
  const response=await fetch(new URL(path,base),{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000),redirect:"error"});
  const json=await response.json();
  if(!response.ok) throw Error(json.error??"relay request failed");
  return json;
}
const approval=JSON.parse(readFileSync(resolve(approvalPath),"utf8"));
if(approval.signerIndex!==index||approval.networkGlobalId!==-3||approval.independentlyVerified!==true||! /^[0-9a-f]{64}$/.test(approval.statementHash??"")||typeof approval.evidenceReference!=="string"||approval.evidenceReference.length<8) {
  throw Error("Missing local independent evidence approval");
}
const seed=readFileSync(resolve(privateSeedPath),"utf8").trim();
if(! /^[0-9a-f]{64}$/.test(seed)) throw Error("Invalid private seed file");
const tasks=(await call("/tasks")).tasks;
const target=tasks.find(t=>t.statementHash===approval.statementHash);
if(!target) throw Error("No matching open task for locally approved statement");
const cells=Cell.fromBoc(Buffer.from(target.statementBoc,"base64"));
if(cells.length!==1||cells[0].hash().toString("hex")!==approval.statementHash) throw Error("Invalid statement BOC/hash");
const root=cells[0].beginParse();
if(root.loadUint(32)!==0x56523301||root.loadUint(16)!==1||root.loadInt(32)!==-3) throw Error("Wrong statement domain/network");
const packet=signApprovedStatement(cells[0],approval.statementHash,index,seed);
const result=await call("/packets","POST",{id:approval.statementHash,packet});
console.log(JSON.stringify({networkGlobalId:-3,index,statementHash:approval.statementHash,collected:result.collected,accepted:result.accepted}));
