// Exact funded real-channel pilot. Read-only review, no sign or broadcast.
import {Cell} from "@ton/core";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {context,privateFile,reconstructPilotCandidate,verifyPilotPayment,parsePilotCliResult} from "./channel-testnet-pilot-payment.mjs";
import {prepareChannelDecision} from "./channel-settlement-assembly.mjs";
const ID="3910f03d-511c-48f5-bfb4-ba430ab3c760",VAULT="0:6a8ce8060aaaab5ca06a260bf90a46fe2ed614b3d546c358445c7a7166beb7de",PAY="413085d993e99dc20e67c88dd7e576cdba5d1ac798989840c7cb04dac3e2e28b",TX="8606780251945cfd87f5bc67c9dbfc8c342a7d5022057a818a03d5c64ab08589";
const require=(ok,msg)=>{if(!ok)throw Error(msg)};
const now=()=>Math.floor(Date.now()/1000);
export function reviewDelivery(row,time=now()){
 require(row?.order_id===ID&&row.chat_id==="-1002138679921"&&row.network_global_id===-3&&row.vault===VAULT&&row.payment_tx_hash===TX&&row.payment_evidence_hash===PAY,"Different funded pilot");
 require(row.username==="freegment1"&&row.seller_id==="6259477590"&&row.recipient_id==="6372154692"&&row.recipient_username==="svipi"&&row.payment_state==="funded","Participant or payment mismatch");
 require(row.state==="delivery_review"&&row.observation==="recipient_owner","Bot has not confirmed recipient ownership");
 require(typeof row.revision==="string"&&/^[0-9a-f-]{36}$/.test(row.revision),"Missing delivery revision");
 const observed=Math.floor(Date.parse(row.observed_at)/1000);
 require(Number.isSafeInteger(observed)&&observed<=time+5&&observed>=time-120,"Bot observation stale");
 return {orderId:ID,networkGlobalId:-3,vault:VAULT,paymentEvidenceHash:PAY,paymentTransactionHash:TX,chatId:row.chat_id,recipientId:row.recipient_id,observation:"recipient_owner",observedAt:row.observed_at,revision:row.revision};
}
export function readDelivery(){
 const cli=process.env.CHANNEL_PILOT_SUPABASE_CLI;
 require(process.env.CHANNEL_PILOT_DB_TRANSPORT==="supabase-cli"&&isAbsolute(cli??""),"Local CLI authorization required");
 const sql="select jsonb_build_object('order_id',d.order_id,'chat_id',d.chat_id,'network_global_id',d.network_global_id,'vault',d.vault,'payment_tx_hash',d.payment_tx_hash,'payment_evidence_hash',d.payment_evidence_hash,'state',d.state,'observation',d.observation,'observed_at',d.observed_at,'revision',d.revision,'username',o.username,'seller_id',o.seller_telegram_id,'recipient_id',o.recipient_telegram_id,'recipient_username',o.recipient_username,'payment_state',i.state) as result from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id join public.v4_offchain_testnet_payment_intents i on i.order_id=d.order_id and i.vault=d.vault where d.order_id='"+ID+"'::uuid;";
 const out=execFileSync(cli,["db","query",sql,"--remote=qmvvlkierfiogituccbo","--agent=no","--output","json","--yes"],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:60000,maxBuffer:1048576});
 return JSON.parse(parsePilotCliResult(out));
}
export function bindPayment(report,original){
 require(original?.evidenceHash===PAY&&original.vaultTransactionHash===TX&&original.syntheticFixtureOnly===false,"Missing admitted payment");
 for(const k of ["orderId","networkGlobalId","vault","amountNano","buyerTransactionHash","vaultTransactionHash","messageHash","postStateHash","fundedAt","buyerMasterchainBlock","vaultMasterchainBlock"])require(report[k]===original[k],"Independent payment differs: "+k);
 require(report.paymentAuthenticated===true&&report.unchangedFundedState===true&&report.syntheticFixtureOnly===false,"Payment not independently authenticated");
}
async function main(){
 const [mode,id,codePath,keyPath,binary,config]=process.argv.slice(2);
 require(id===ID&&["status","review"].includes(mode),"Exact real Testnet pilot only");
 if(mode==="status"){const r=readDelivery();console.log(JSON.stringify({orderId:ID,state:r.state,observation:r.observation,observedAt:r.observed_at,maySign:false,mayBroadcast:false}));return;}
 reviewDelivery(readDelivery());
 const o=context(ID);
 require(o.intent?.state==="funded"&&o.intent.vault===VAULT,"Missing funded intent");
 const roots=Cell.fromBoc(privateFile(codePath,1048576)),key=privateFile(keyPath,128).toString("utf8").trim();
 require(roots.length===1&&/^[0-9a-f]{64}$/.test(key)&&isAbsolute(binary)&&isAbsolute(config),"Invalid private proof inputs");
 const {candidate,quoteCreatedAt}=reconstructPilotCandidate(o,roots[0],Buffer.from(key,"hex"));
 const report=await verifyPilotPayment({candidate,quoteCreatedAt,binary,config,admitted:o.intent.evidence});
 bindPayment(report,o.intent.evidence);
 const delivery=reviewDelivery(readDelivery());
 const evidence={delivery,chainReviewHash:report.evidenceHash};
 const evidenceHash=createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
 const fields={orderId:ID,networkGlobalId:-3,vault:VAULT,evidenceHash,outcome:1,costsNano:"0",expiresAt:now()+900};
 const prepared=prepareChannelDecision(candidate,fields);
 console.log(JSON.stringify({evidence,fields,prepared,quorumVerified:false,maySign:false,mayBroadcast:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
