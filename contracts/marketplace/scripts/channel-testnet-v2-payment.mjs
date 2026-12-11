// Local owner-only V2 payment preparation and native admission. No wallet
// signing, deploy, send, or public customer checkout. Review and authorize
// real testnet funding separately; the quote is never a payment permission.
import {Cell,beginCell,storeStateInit,Address} from "@ton/core";
import {join} from "node:path";
import {lstatSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {check,now,uuid,query,CODE,OLD} from "./channel-testnet-auto-policy.mjs";
import {privateFile,reconstructV2PilotCandidate,verifyPilotPayment} from "./channel-testnet-pilot-payment.mjs";
import {V2_STATE,LITE,CONFIG,readV2Order,jsonArg,validateV2Policy} from "./channel-testnet-v2-policy.mjs";
export function assertNewV2Order(id){
 check(uuid(id)&&![OLD,"c6748931-ec33-4cfc-b3f3-d7f402fe973b","06058983-0d06-4c8a-ae44-3544d24748fd","00000000-0000-0000-0000-000b4bb4df2f"].includes(id),"New separate V2 pilot required");
}
function localDir(id){
 assertNewV2Order(id);
 for(const p of [V2_STATE,join(V2_STATE,id)]){const s=lstatSync(p);check(s.isDirectory()&&s.uid===0&&(s.mode&0o077)===0,"Private root-owned V2 directory required");}
 return join(V2_STATE,id);
}
function inputs(id){
 const dir=localDir(id),roots=Cell.fromBoc(privateFile(join(dir,"code.boc"),1048576)),key=privateFile(join(dir,"recipient-key.hex"),128).toString("utf8").trim();
 check(roots.length===1&&/^[a-f0-9]{64}$/.test(key),"Invalid private inputs");
 return {code:roots[0],key:Buffer.from(key,"hex")};
}
export function preparedV2Intent(o,code,key,time=now()){
 assertNewV2Order(o.id);
 const {candidate:c,quoteCreatedAt,payUntil}=reconstructV2PilotCandidate(o,code,key,time);
 return {candidate:c,intent:{orderId:o.id,networkGlobalId:-3,escrowVersion:2,vault:c.vault,codeHash:c.codeHash,dataHash:c.dataHash,bodyHash:c.bodyHash,recipientCommitment:c.recipientCommitment,quoteCreatedAt,payUntil,amountNano:c.totalNano}};
}
export function draftV2Policy(o,sponsor,outcome,expires,time=now()){
 assertNewV2Order(o.id);
 const i=o.intent,e=i?.evidence;
 check(o.escrowVersion===2&&o.state==="pilot_locked"&&o.networkGlobalId===-3&&i?.state==="funded"&&e?.escrowVersion===2&&e.paymentAuthenticated===true&&e.unchangedFundedState===true&&e.syntheticFixtureOnly===false&&e.mayBroadcast===false&&e.orderId===o.id&&e.vault===i.vault&&e.codeHash===i.code_hash&&e.dataHash===i.data_hash&&e.bodyHash===i.body_hash&&e.amountNano===String(i.amount_nano)&&e.amountNano===(BigInt(o.priceNano)+200000000n).toString(),"Funded V2 order required");
 const p={version:2,approved:false,networkGlobalId:-3,orderId:o.id,outcome,vault:i.vault,buyerWallet:o.buyerWallet,sellerWallet:o.sellerWallet,sponsorWallet:Address.parse(sponsor).toRawString(),codeHash:i.code_hash,dataHash:i.data_hash,bodyHash:i.body_hash,recipientCommitment:i.recipient_commitment,paymentTxHash:e.vaultTransactionHash,paymentEvidenceHash:e.evidenceHash,quoteCreatedAt:Number(i.quote_created_at),payUntil:Number(i.pay_until),fundedAt:e.fundedAt,approvalExpiresAt:expires,priceNano:o.priceNano,reserveNano:"200000000",feeBps:o.feeBps,attachmentNano:"120000000"};
 validateV2Policy({...p,approved:true},time);
 return p;
}
async function main(){
 const [mode,flag,id,...args]=process.argv.slice(2);
 check(process.getuid()===0&&flag==="--private-testnet-v2-only","Explicit local V2 operator mode required");assertNewV2Order(id);
 const emit=x=>process.stdout.write(JSON.stringify(x,null,2)+"\n");console.log=(...x)=>console.error(...x);
 if(mode==="enroll"){
  check(args.length===1&&/^[a-f0-9]{64}$/.test(args[0])&&args[0]!==CODE,"Independently reviewed V2 build hash required");
  const {code}=inputs(id);check(code.hash().toString("hex")===args[0],"Local code differs from reviewed hash");
  check(query("select public.v4_channel_v2_enroll('"+id+"'::uuid,'"+args[0]+"') as result;")==="t","Enrollment failed");
  emit({orderId:id,escrowVersion:2,enrolled:true,mayBroadcast:false});return;
 }
 const o=readV2Order(id);check(o.id===id&&o.escrowVersion===2,"No enrolled V2 order");
 if(mode==="status"){check(args.length===0,"Unexpected args");emit({orderId:id,escrowVersion:2,intentState:o.intent?.state??null,mayBroadcast:false});return;}
 if(mode==="draft"){check(args.length===3,"Sponsor, outcome and expiry required");emit(draftV2Policy(o,args[0],Number(args[1]),Number(args[2])));return;}
 check(args.length===0&&["prepare","verify","admit"].includes(mode),"Unknown V2 mode");
 const {code,key}=inputs(id),{candidate,intent}=preparedV2Intent(o,code,key);
 if(mode==="prepare"){
  check(!o.intent||o.intent.state==="prepared","Already funded");
  check(intent.payUntil>now()+120,"Expired quote: quarantine; do not replace vault");
  check(query("select public.v4_channel_v2_prepare_payment('"+id+"'::uuid,"+jsonArg(intent)+") as result;")==="t","V2 intent not saved");
  emit({...intent,buyerWallet:candidate.buyer,sellerWallet:candidate.seller,stateInitBoc:beginCell().store(storeStateInit(candidate.stateInit)).endCell().toBoc().toString("base64"),fundingBodyBoc:candidate.body.toBoc().toString("base64"),separateStorageFundingRequired:true,paymentEnabled:false,mayBroadcast:false});return;
 }
 check(o.intent,"Missing durable V2 quote");
 if(o.intent.state==="funded"){emit({orderId:id,alreadyAdmitted:true,mayBroadcast:false});return;}
 const report=await verifyPilotPayment({candidate,quoteCreatedAt:intent.quoteCreatedAt,binary:LITE,config:CONFIG});
 if(mode==="admit")check(query("select public.v4_channel_v2_admit_payment('"+id+"'::uuid,"+jsonArg(report)+") as result;")==="t","Admission uncertain; inspect DB, do not resend");
 emit({...report,admitted:mode==="admit",mayBroadcast:false});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
