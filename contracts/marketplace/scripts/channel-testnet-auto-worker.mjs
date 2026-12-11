// Single explicitly approved NEW private Testnet order per service instance.
// No implicit approval, new order payment, mainnet or repeat dispatch.
import {existsSync,lstatSync,openSync,closeSync,writeFileSync,fsyncSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {join,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {Address} from "@ton/core";
import {context,privateFile} from "./channel-testnet-pilot-payment.mjs";
import {STATE,check,now,uuid,digest,query,readDelivery,reviewDelivery,refundMode,validatePolicy,loadPolicy,draftPolicy,bindOrder,executionGate} from "./channel-testnet-auto-policy.mjs";
import {coordinateAuto} from "./channel-testnet-auto-quorum.mjs";
import {submitAuto,lockPath,readAutoLock,validateAutoLock} from "./channel-testnet-auto-submit.mjs";
import {verifyAutoReceipts} from "./channel-testnet-auto-receipts.mjs";
const POLICY="/etc/freegment-channel-testnet-pilot/auto-policy.json";
const TOKEN="/etc/freegment-channel-testnet-pilot/delivery.token";
const LITE="/opt/ton-lite-client/lite-client",CONFIG="/opt/ton-lite-client/testnet-global.config.json";
function persist(path,data){
 const fd=openSync(path,"wx",0o600);try{writeFileSync(fd,JSON.stringify(data,null,2)+"\n");fsyncSync(fd)}finally{closeSync(fd)}
 const parent=openSync(path.slice(0,path.lastIndexOf("/")),"r");try{fsyncSync(parent)}finally{closeSync(parent)}
}
function privateDir(p){const dir=join(STATE,p.orderId),st=lstatSync(dir);check(st.isDirectory()&&st.uid===0&&(st.mode&0o077)===0,"Private order evidence directory required");return dir;}
export function nextAction(row,lock,p){
 if(["settled","refunded"].includes(row?.state)&&row.order_state===row.state)return "terminal";
 if(lock)return "reconcile";
 if(row?.state===(refundMode(p)?"refund_review":"delivery_review")&&row.observation===(refundMode(p)?"seller_owner":"recipient_owner")&&row.order_state==="pilot_locked")return "review";
 return "observe";
}
async function observe(p){
 const token=privateFile(TOKEN,128).toString("utf8").trim();check(/^[0-9a-f]{64}$/.test(token),"Invalid observer token");
 const r=await fetch("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-offchain-delivery",{method:"POST",redirect:"error",signal:AbortSignal.timeout(45000),headers:{"content-type":"application/json","x-v4-offchain-delivery-token":token},body:JSON.stringify({order_id:p.orderId})});
 check(r.ok,"Observer rejected request");const body=await r.json();check(body.success===true&&body.maySign===false&&body.mayBroadcast===false,"Unexpected observer response");return {orderId:p.orderId,...body};
}
async function reconcile(p,dir){
 const lock=readAutoLock(p);
 check(typeof lock.signedFile==="string"&&/^quorum-[a-f0-9-]{36}\.json$/.test(lock.signedFile),"Invalid locked evidence path");
 const signed=JSON.parse(privateFile(join(dir,lock.signedFile),1048576).toString("utf8"));
 validateAutoLock(p,signed,lock);
 const path=join(dir,"receipts-"+lock.statementHash+".json");
 // Reauthenticate rather than trusting a mutable local report. Existing saved
 // reports may differ in later observations; exact historical receipts must agree.
 const report=await verifyAutoReceipts(p,signed,lock,LITE,CONFIG);
 const {evidenceHash,...payload}=report;
 check(evidenceHash===digest(payload)&&report.dispatchAuthenticated===true&&report.recipientReceiptsVerified===true,"Native receipt result rejected");
 if(existsSync(path)){
  const old=JSON.parse(privateFile(path,1048576).toString("utf8"));check(old.evidenceHash===evidenceHash&&digest(old)===digest(report),"Conflicting local receipt evidence");
 }else persist(path,report);
 const encoded=Buffer.from(JSON.stringify(report)).toString("base64");
 check(query("select public."+(refundMode(p)?"v4_offchain_close_testnet_refund":"v4_offchain_close_testnet_delivery")+"('"+p.orderId+"'::uuid,convert_from(decode('"+encoded+"','base64'),'UTF8')::jsonb) as result;")==="t","Closure rejected; quarantine and reconcile only");
 return {orderId:p.orderId,state:refundMode(p)?"refunded":"settled",receiptEvidenceHash:evidenceHash,submissionLockPreserved:true,maySign:false,mayBroadcast:false};
}
async function run(p){
 const dir=privateDir(p),row=readDelivery(p.orderId),action=nextAction(row,existsSync(lockPath(p)),p);
 if(action==="terminal")return {orderId:p.orderId,state:row.state,maySign:false,mayBroadcast:false};
 if(action==="reconcile")return reconcile(p,dir);
 if(action==="observe")return {orderId:p.orderId,state:row.state,maySign:false,mayBroadcast:false};
 validatePolicy(p);reviewDelivery(p,row);bindOrder(p,context(p.orderId),row);executionGate(p);
 const acton=process.env.CHANNEL_AUTO_ACTON;
 check(isAbsolute(acton??"")&&lstatSync(acton).isFile(),"Pinned Testnet Acton required");
 const signed=await coordinateAuto(p,join(dir,"code.boc"),join(dir,"recipient-key.hex"),LITE,CONFIG);
 const file="quorum-"+randomUUID()+".json";persist(join(dir,file),signed);
 const result=submitAuto(p,signed,file,acton);
 process.stderr.write(JSON.stringify(result)+"\n");
 return reconcile(p,dir);
}
async function main(){
 check(process.getuid()===0,"Local operator required");
 const [mode,...args]=process.argv.slice(2);
 const emit=console.log.bind(console);console.log=(...x)=>console.error(...x);
 if(["draft","draft-refund"].includes(mode)&&args.length===3){
  const [id,wallet,expires]=args;check(uuid(id),"Invalid order ID");
  const address=Address.parse(wallet).toRawString();const p=draftPolicy(context(id),readDelivery(id),address,Number(expires));if(mode==="draft-refund"){p.resolution="refund";validatePolicy(p,now(),{draft:true});}emit(JSON.stringify(p,null,2));return;
 }
 check(args.length===0&&["observe","run"].includes(mode),"Invalid private Testnet worker mode");
 const p=loadPolicy(POLICY,{historical:true});
 emit(JSON.stringify(mode==="observe"?await observe(p):await run(p)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
