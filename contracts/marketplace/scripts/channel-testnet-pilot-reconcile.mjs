// Already-settled real Testnet pilot: unattended receipt reconciliation only.
// The consumed authorization must never be reused, even if a local lock disappears.
// Future orders require a separately reviewed, order-scoped signer/sender release.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {parsePilotCliResult,privateFile} from "./channel-testnet-pilot-payment.mjs";
import {ID,VAULT,inspectSignedPilot,readSettlementLock} from "./channel-testnet-pilot-settlement-submit.mjs";
const BASE="/var/lib/freegment-channel-testnet-pilot/"+ID;
const EXPECTED="fcdaefe4ac22792c30745921517f4e9df75d85282b34a7b55c98f249acde18f6";
const check=(x,m)=>{if(!x)throw Error(m)};
export function validateReceipt(report,signed,lock){
 const {evidenceHash,...payload}=report??{};
 check(evidenceHash===EXPECTED&&createHash("sha256").update(JSON.stringify(payload)).digest("hex")===EXPECTED,"Receipt digest differs from accepted pilot");
 check(report.orderId===ID&&report.vault===VAULT&&report.networkGlobalId===-3&&report.dispatchAuthenticated===true&&report.recipientReceiptsVerified===true&&report.syntheticFixtureOnly===false,"Wrong pilot receipt");
 check(lock?.orderId===ID&&lock.vault===VAULT&&lock.networkGlobalId===-3&&lock.submittedOrUnknown===true&&lock.statementHash===report.statementHash&&signed.statementHash===report.statementHash,"Receipt not bound to existing submission");
 return report;
}
function query(sql){
 const cli=process.env.CHANNEL_PILOT_SUPABASE_CLI;
 check(process.env.CHANNEL_PILOT_DB_TRANSPORT==="supabase-cli"&&isAbsolute(cli??"")&&lstatSync(cli).isFile(),"Pinned local CLI required");
 const out=execFileSync(cli,["db","query",sql,"--remote=qmvvlkierfiogituccbo","--agent=no","--output","json","--yes"],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:60000,maxBuffer:1048576});
 return parsePilotCliResult(out);
}
async function main(){
 check(process.getuid()===0,"Local root worker required");
 const lock=readSettlementLock();
 const signed=JSON.parse(privateFile(BASE+"/settlement-quorum-v3.json",1048576).toString("utf8"));
 const verified=inspectSignedPilot(signed,Math.floor(Date.now()/1000),true);
 check(lock.bodyHash===verified.body.hash().toString("hex")&&lock.expiresAt===verified.expiresAt,"Submission lock/body mismatch");
 const report=validateReceipt(JSON.parse(privateFile(BASE+"/settlement-receipts.json",1048576).toString("utf8")),signed,lock);
 const data=Buffer.from(JSON.stringify(report)).toString("base64");
 check(query("select public.v4_offchain_close_testnet_delivery('"+ID+"'::uuid,convert_from(decode('"+data+"','base64'),'UTF8')::jsonb) as result;")==="t","Closure rejected");
 console.log(JSON.stringify({orderId:ID,networkGlobalId:-3,state:"settled",receiptEvidenceHash:report.evidenceHash,submissionLockPreserved:true,maySign:false,mayBroadcast:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
