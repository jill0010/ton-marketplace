// Separate observation timer, no signing/broadcast and no public endpoint.
import {pathToFileURL} from "node:url";
import {check} from "./channel-testnet-auto-policy.mjs";
import {privateFile} from "./channel-testnet-pilot-payment.mjs";
import {loadV2Policy,readV2Order,readV2Dispatch} from "./channel-testnet-v2-policy.mjs";
import {assertNewV2Order} from "./channel-testnet-v2-payment.mjs";
async function main(){
 check(process.getuid()===0&&process.argv.length===2,"Local observer only");
 const p=loadV2Policy(undefined,true);assertNewV2Order(p.orderId);
 const d=readV2Dispatch(p);
 if(d.closed===true){console.log(JSON.stringify({state:"terminal",mayBroadcast:false}));return;}
 const o=readV2Order(p.orderId);
 check(o.id===p.orderId&&o.intent?.state==="funded"&&o.intent.vault===p.vault&&o.intent.evidence?.evidenceHash===p.paymentEvidenceHash,"V2 observation binding mismatch");
 const token=privateFile("/etc/freegment-channel-v2-pilot/delivery.token",128).toString("utf8").trim();check(/^[a-f0-9]{64}$/.test(token),"Invalid observer credential");
 const r=await fetch("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-offchain-delivery",{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),headers:{"content-type":"application/json","x-v4-offchain-delivery-token":token},body:JSON.stringify({order_id:p.orderId})});
 check(r.ok,"V2 observation rejected");const result=await r.json();
 check(result.success===true&&result.maySign===false&&result.mayBroadcast===false,"Unexpected observer result");
 console.log(JSON.stringify({orderId:p.orderId,...result}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
