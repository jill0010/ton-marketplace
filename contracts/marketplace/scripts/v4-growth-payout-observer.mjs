// Independent read-only chain observer. Never loads signing material or sends TON.
import {beginCell,loadMessage} from "@ton/core";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {createMainnetFinalityTraceReader} from "./v3-mainnet-payment-proof-acquire.mjs";
import {pathToFileURL} from "node:url";
const RAW=/^0:[0-9a-f]{64}$/,HASH=/^[0-9a-f]{64}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=c=>c.hash().toString("hex");
function intent(o){
 if(!UUID.test(o?.id??"")||!RAW.test(o.source_wallet??"")||!RAW.test(o.recipient_wallet??"")||o.source_wallet===o.recipient_wallet||o.network_global_id!==-239||
 typeof o.amount_nano!=="string"||!/^[1-9][0-9]{0,18}$/.test(o.amount_nano)||BigInt(o.amount_nano)>9223372036854775807n||o.memo!=="v4-growth-payout:"+o.id)throw Error("Invalid payout intent");
 const start=Math.floor(Date.parse(o.prepared_at)/1000);
 if(!Number.isSafeInteger(start)||start<=0)throw Error("Invalid payout time");
 return {start,amount:BigInt(o.amount_nano),body:hash(beginCell().storeUint(0,32).storeStringTail(o.memo).endCell())};
}
export function growthPayoutMessageMatches(cell,o){
 try{const d=intent(o),m=loadMessage(cell.beginParse());return m.info.type==="internal"&&m.info.bounced===false&&m.info.src.toRawString()===o.source_wallet&&m.info.dest.toRawString()===o.recipient_wallet&&m.info.value.coins===d.amount&&hash(m.body)===d.body;}catch{return false}
}
function successful(t,action){
 const p=t.transaction.description;
 return p?.type==="generic"&&p.aborted===false&&!p.bouncePhase&&p.computePhase?.type==="vm"&&p.computePhase.success===true&&(p.actionPhase?p.actionPhase.success===true&&p.actionPhase.resultCode===0:!action);
}
export async function verifyGrowthPayout({order:o,transactionHash,binary,config,fetcher=fetch}){
 const d=intent(o);if(!HASH.test(transactionHash??""))throw Error("Invalid recipient locator");
 const reader=createMainnetFinalityTraceReader({binary,config,fetcher});
 const received=await reader.byHash(o.recipient_wallet,transactionHash),inbound=messages(received.transactionCell).inbound;
 if(!successful(received,false)||!inbound||!growthPayoutMessageMatches(inbound,o))throw Error("Wrong authenticated payout receipt");
 const mh=hash(inbound),source=await reader.byMessage(o.source_wallet,mh,"out");
 if(!successful(source,true)||source.transactionHash===received.transactionHash||messages(source.transactionCell).outbound.filter(c=>hash(c)===mh&&growthPayoutMessageMatches(c,o)).length!==1)throw Error("Wrong authenticated treasury receipt");
 const paid=received.transaction.now,sent=source.transaction.now;
 if(!Number.isSafeInteger(paid)||!Number.isSafeInteger(sent)||sent<d.start||paid<sent||paid>Math.floor(Date.now()/1000)||received.masterchainSeqno<source.masterchainSeqno)throw Error("Payout outside intent window");
 return {p_id:o.id,p_source:o.source_wallet,p_recipient:o.recipient_wallet,p_amount:o.amount_nano,p_source_tx:source.transactionHash,p_recipient_tx:received.transactionHash,p_message:mh,p_source_mc:source.masterchainSeqno,p_recipient_mc:received.masterchainSeqno,p_received_at:paid};
}
export async function runGrowthPayoutVerify({env=process.env,id,transactionHash,fetcher=fetch,verify=verifyGrowthPayout}={}){
 if(env.V4_GROWTH_PAYOUT_VERIFY_ENABLED!=="true"||!UUID.test(id??"")||!HASH.test(transactionHash??""))throw Error("Payout verifier not enabled or invalid locator");
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,token=env.V4_GROWTH_PAYOUT_PROOF_TOKEN;
 const source=env.V4_GROWTH_PAYOUT_SOURCE,binary=env.V4_GROWTH_LITE_BINARY,config=env.V4_GROWTH_LITE_CONFIG;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key||typeof token!=="string"||token.length<48||token.length>256||!RAW.test(source??"")||!binary||!config)throw Error("Missing verifier configuration");
 async function rpc(name,body){
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({...body,p_token:token}),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("Payout RPC failed");return r.json();
 }
 const o=await rpc("v4_growth_payout_intent",{p_id:id});intent(o);
 if(o.id!==id||o.source_wallet!==source||typeof o.verified!=="boolean")throw Error("Payout intent binding mismatch");
 if(o.verified){if(o.recipient_tx_hash!==transactionHash)throw Error("Payout already verified with another receipt");return {verified:true,alreadyVerified:true,maySign:false,mayBroadcast:false};}
 const proof=await verify({order:o,transactionHash,binary,config,fetcher});
 if(proof.p_id!==id||proof.p_source!==source||proof.p_recipient!==o.recipient_wallet||proof.p_amount!==o.amount_nano||proof.p_recipient_tx!==transactionHash)throw Error("Payout proof binding mismatch");
 if(await rpc("v4_growth_payout_finalize",proof)!==true)throw Error("Payout finalization not confirmed");
 return {verified:true,alreadyVerified:false,maySign:false,mayBroadcast:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runGrowthPayoutVerify({id:process.argv[2],transactionHash:process.argv[3]})))}catch{console.error("Growth payout not verified; keep locked and do not resend");process.exitCode=1}
}
