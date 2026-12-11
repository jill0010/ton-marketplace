// Operator-enrolled, funded private Testnet orders only. This file contains
// no credentials. A root-owned explicit per-order approval is required to send.
import {Address,Cell,Dictionary,contractAddress} from "@ton/core";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {isAbsolute} from "node:path";
import {lstatSync} from "node:fs";
import {context,privateFile,parsePilotCliResult} from "./channel-testnet-pilot-payment.mjs";
import {channelFundingBody} from "./channel-escrow-funding.mjs";
export const OLD="3910f03d-511c-48f5-bfb4-ba430ab3c760",CODE="bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e";
export const KEYS=["91583129736447748137358088811709055138823580345195037503481727538127505440433","86538561694385596698203718321630176019928528025319316782943817652228733931955","21426681939528249340441595822601297168026381293261918731440585434661929731111"].map(x=>BigInt(x).toString(16).padStart(64,"0"));
export const TREASURY=Address.parse("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0").toRawString();
export const STATE="/var/lib/freegment-channel-testnet-pilot";
export const check=(x,m)=>{if(!x)throw Error(m)};
export const now=()=>Math.floor(Date.now()/1000),digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&!/^0+$/.test(x.replaceAll("-",""));
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const raw=x=>typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x);
const tg=x=>typeof x==="string"&&/^[1-9][0-9]{0,19}$/.test(x);
const name=x=>typeof x==="string"&&/^[a-z0-9_]{1,32}$/.test(x);
const hash=c=>c.hash().toString("hex");
export const refundMode=p=>p?.resolution==="refund";
export function validatePolicy(p,time=now(),{historical=false,draft=false}={}){
 check(p?.version===1&&p.networkGlobalId===-3&&uuid(p.orderId)&&p.orderId!==OLD&&p.orderId!=="00000000-0000-0000-0000-000b4bb4df2f","Only new private Testnet order");
 check(p.resolution===undefined||p.resolution==="refund","Unsupported resolution authorization");
 check(raw(p.vault)&&p.vault!=="0:1a9a05edf72cff648fc0ff863d5bed7823d6c9bd1a476ebe1c851e35c7044ef2"&&raw(p.buyerWallet)&&raw(p.sellerWallet)&&raw(p.sponsorWallet)&&p.buyerWallet!==p.sellerWallet&&![p.buyerWallet,p.sellerWallet,p.sponsorWallet,TREASURY].includes(p.vault),"Invalid wallets");
 check(p.codeHash===CODE&&[p.dataHash,p.bodyHash,p.recipientCommitment,p.paymentTxHash,p.paymentEvidenceHash].every(hex)&&p.bodyHash===hash(channelFundingBody(p.orderId)),"Wrong pinned escrow evidence");
 check(tg(p.buyerId)&&tg(p.sellerId)&&tg(p.recipientId)&&p.buyerId!==p.sellerId&&p.recipientId!==p.sellerId&&typeof p.chatId==="string"&&/^-[1-9][0-9]{0,19}$/.test(p.chatId)&&name(p.username)&&name(p.recipientUsername),"Invalid Telegram binding");
 check(typeof p.priceNano==="string"&&/^[1-9][0-9]{0,9}$/.test(p.priceNano)&&BigInt(p.priceNano)<=1000000000n&&p.reserveNano==="200000000"&&p.feeBps===0&&p.attachmentNano==="120000000","Invalid bounded Testnet amounts");
 check([p.quoteCreatedAt,p.payUntil,p.fundedAt,p.approvalExpiresAt].every(Number.isSafeInteger)&&p.quoteCreatedAt>0&&p.payUntil>p.quoteCreatedAt&&p.payUntil<=p.quoteCreatedAt+300&&p.fundedAt>=p.quoteCreatedAt&&p.fundedAt<=p.payUntil,"Invalid funding interval");
 check(draft?p.approved===false:p.approved===true,"Explicit order approval missing");
 check(historical||p.approvalExpiresAt>time+120&&p.approvalExpiresAt<=time+7*86400,"Expired or excessive approval");
 return p;
}
export function query(sql){
 const cli=process.env.CHANNEL_PILOT_SUPABASE_CLI;
 check(process.env.CHANNEL_PILOT_DB_TRANSPORT==="supabase-cli"&&isAbsolute(cli??"")&&lstatSync(cli).isFile(),"Pinned local CLI required");
 return parsePilotCliResult(execFileSync(cli,["db","query",sql,"--remote=qmvvlkierfiogituccbo","--agent=no","--output","json","--yes"],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:60000,maxBuffer:1048576}));
}
export function readDelivery(id){
 check(uuid(id),"Invalid order ID");
 return JSON.parse(query("select jsonb_build_object('order_id',d.order_id,'chat_id',d.chat_id,'network_global_id',d.network_global_id,'vault',d.vault,'payment_tx_hash',d.payment_tx_hash,'payment_evidence_hash',d.payment_evidence_hash,'state',d.state,'observation',d.observation,'observed_at',d.observed_at,'revision',d.revision,'username',o.username,'seller_id',o.seller_telegram_id,'buyer_id',o.buyer_telegram_id,'recipient_id',o.recipient_telegram_id,'recipient_username',o.recipient_username,'payment_state',i.state,'order_state',o.state,'funded_at',d.funded_at,'cancellation_requested_at',d.cancellation_requested_at,'cancellation_notice_at',d.cancellation_notice_at,'recipient_seen_at',d.recipient_seen_at,'cancel_notice_sent_at',(select n.sent_at from public.v4_offchain_delivery_notices n where n.order_id=d.order_id and n.kind='cancel')) as result from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id join public.v4_offchain_testnet_payment_intents i on i.order_id=d.order_id and i.vault=d.vault join public.v4_offchain_testnet_pilot p on p.order_id=d.order_id and p.chat_id=d.chat_id where d.order_id='"+id+"'::uuid;"));
}
function bindRow(p,row){
 check(row?.order_id===p.orderId&&row.chat_id===p.chatId&&row.network_global_id===-3&&row.vault===p.vault&&row.payment_tx_hash===p.paymentTxHash&&row.payment_evidence_hash===p.paymentEvidenceHash&&row.username===p.username&&row.seller_id===p.sellerId&&row.buyer_id===p.buyerId&&row.recipient_id===p.recipientId&&row.recipient_username===p.recipientUsername&&row.payment_state==="funded","Delivery identity mismatch");
}
export function reviewDelivery(p,row,time=now()){
 bindRow(p,row);
 if(refundMode(p)){
  check(row.order_state==="pilot_locked"&&row.state==="refund_review"&&row.observation==="seller_owner"&&row.recipient_seen_at===null&&uuid(row.revision),"Refund ownership not confirmed");
  const evidence={orderId:p.orderId,networkGlobalId:-3,vault:p.vault,paymentEvidenceHash:p.paymentEvidenceHash,paymentTransactionHash:p.paymentTxHash,chatId:p.chatId,recipientId:p.recipientId,observation:"seller_owner",observedAt:row.observed_at,revision:row.revision,fundedAt:row.funded_at,cancellationRequestedAt:row.cancellation_requested_at,cancellationNoticeAt:row.cancellation_notice_at,cancelNoticeSentAt:row.cancel_notice_sent_at,recipientSeenAt:row.recipient_seen_at};
  validateRefundEvidence(p,evidence,time);return evidence;
 }
 check(row.order_state==="pilot_locked"&&row.state==="delivery_review"&&row.observation==="recipient_owner"&&uuid(row.revision),"Recipient ownership not confirmed");
 const observed=Math.floor(Date.parse(row.observed_at)/1000);
 check(Number.isSafeInteger(observed)&&observed<=time+5&&observed>=time-120&&observed>=p.fundedAt,"Stale ownership evidence");
 return {orderId:p.orderId,networkGlobalId:-3,vault:p.vault,paymentEvidenceHash:p.paymentEvidenceHash,paymentTransactionHash:p.paymentTxHash,chatId:p.chatId,recipientId:p.recipientId,observation:"recipient_owner",observedAt:row.observed_at,revision:row.revision};
}
export function validateRefundEvidence(p,d,time){
 check(refundMode(p)&&d?.observation==="seller_owner"&&d.recipientSeenAt===null,"Refund-specific approval and ownership required");
 const [funded,request,notice,sent,observed]=[d.fundedAt,d.cancellationRequestedAt,d.cancellationNoticeAt,d.cancelNoticeSentAt,d.observedAt].map(x=>typeof x==="string"?Date.parse(x)/1000:NaN);
 check([funded,request,notice,sent,observed,time].every(Number.isFinite)&&funded===p.fundedAt&&request>=funded+86400&&sent>=request&&notice>=sent&&observed>=notice+3600&&observed>=funded+90000&&observed>=time-120&&observed<=time+5&&time>=funded+90000,"Refund timing or seller notice not verified");
 return d;
}
export function draftPolicy(o,row,sponsorWallet,approvalExpiresAt,time=now()){
 const i=o?.intent,e=i?.evidence;
 check(o?.state==="pilot_locked"&&o.networkGlobalId===-3&&i?.state==="funded"&&i.network_global_id===-3&&e?.paymentAuthenticated===true&&e.unchangedFundedState===true&&e.syntheticFixtureOnly===false&&e.orderId===o.id&&e.vault===i.vault&&e.amountNano===i.amount_nano.toString()&&e.networkGlobalId===-3,"Missing admitted payment");
 const p={version:1,networkGlobalId:-3,orderId:o.id,vault:i.vault,codeHash:i.code_hash,dataHash:i.data_hash,bodyHash:i.body_hash,recipientCommitment:i.recipient_commitment,paymentTxHash:e.vaultTransactionHash,paymentEvidenceHash:e.evidenceHash,quoteCreatedAt:Number(i.quote_created_at),payUntil:Number(i.pay_until),fundedAt:e.fundedAt,chatId:o.chatId,username:row.username,sellerId:o.sellerTelegramId,buyerId:o.buyerTelegramId,recipientId:o.recipientTelegramId,recipientUsername:row.recipient_username,buyerWallet:o.buyerWallet,sellerWallet:o.sellerWallet,sponsorWallet,priceNano:o.priceNano,reserveNano:"200000000",feeBps:o.feeBps,attachmentNano:"120000000",approvalExpiresAt,approved:false};
 validatePolicy(p,time,{draft:true});bindRow(p,row);check(row.order_state==="pilot_locked"&&String(i.amount_nano)===(BigInt(p.priceNano)+200000000n).toString(),"Payment amount mismatch");return p;
}
export function bindOrder(p,o,row,time=now()){
 validatePolicy(p,time);const draft=draftPolicy(o,row,p.sponsorWallet,p.approvalExpiresAt,time);
 check(Object.keys(draft).every(k=>k==="approved"||draft[k]===p[k]),"Approved order terms changed");return o;
}
export function loadPolicy(path,{historical=false}={}){
 check(process.getuid()===0,"Root policy reader required");
 return validatePolicy(JSON.parse(privateFile(path,32768).toString("utf8")),now(),{historical});
}
export function publicCandidate(p,codeBoc,dataBoc){
 const cs=Cell.fromBoc(Buffer.from(codeBoc,"base64")),ds=Cell.fromBoc(Buffer.from(dataBoc,"base64"));
 check(cs.length===1&&ds.length===1,"Expected one code and data root");
 const [code]=cs,[data]=ds;
 check(hash(code)===p.codeHash&&hash(data)===p.dataHash&&contractAddress(0,{code,data}).toRawString()===p.vault,"Wrong StateInit");
 const s=data.beginParse(),parties=s.loadRef().beginParse(),terms=s.loadRef().beginParse();
 check(parties.loadAddress().toRawString()===p.buyerWallet&&parties.loadAddress().toRawString()===p.sellerWallet&&parties.loadAddress().toRawString()===TREASURY,"Wrong escrow parties");parties.endParse();
 check(terms.loadUintBig(128)===BigInt("0x"+p.orderId.replaceAll("-",""))&&terms.loadBuffer(32).toString("hex")===p.recipientCommitment&&terms.loadCoins()===BigInt(p.priceNano)&&terms.loadCoins()===200000000n&&terms.loadUint(16)===0&&terms.loadUintBig(64)===BigInt(p.payUntil)&&terms.loadInt(32)===-3,"Wrong escrow terms");terms.endParse();
 const keys=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 check(keys.size===3&&KEYS.every((k,i)=>keys.has(i)&&keys.get(i).toString(16).padStart(64,"0")===k)&&s.loadUint(8)===0&&s.loadUintBig(64)===0n&&s.loadUintBig(256)===0n,"Wrong initial state or keys");s.endParse();
 return {orderId:p.orderId,networkGlobalId:-3,vault:p.vault,buyer:p.buyerWallet,seller:p.sellerWallet,priceNano:p.priceNano,reserveNano:p.reserveNano,totalNano:(BigInt(p.priceNano)+200000000n).toString(),payUntil:p.payUntil,codeHash:p.codeHash,dataHash:p.dataHash,bodyHash:p.bodyHash,stateInit:{code,data},mayBroadcast:false};
}
export function bindPayment(p,report,original){
 check(original?.evidenceHash===p.paymentEvidenceHash&&original.vaultTransactionHash===p.paymentTxHash&&original.fundedAt===p.fundedAt&&original.syntheticFixtureOnly===false,"Missing admitted payment");
 for(const k of ["orderId","networkGlobalId","vault","amountNano","buyerTransactionHash","vaultTransactionHash","messageHash","postStateHash","fundedAt","buyerMasterchainBlock","vaultMasterchainBlock"])check(report[k]===original[k],"Independent payment differs: "+k);
 check(report.orderId===p.orderId&&report.vault===p.vault&&report.networkGlobalId===-3&&report.amountNano===(BigInt(p.priceNano)+200000000n).toString()&&report.paymentAuthenticated===true&&report.unchangedFundedState===true&&report.syntheticFixtureOnly===false,"Payment proof not authenticated");
}

// Admission never replaces the existing per-order authorization, fresh
// evidence checks, three signatures or durable local no-resend lock.
export function executionGate(p,statementHash=null,runQuery=query){
 check(uuid(p?.orderId)&&p.networkGlobalId===-3,"Invalid execution gate scope");
 const outcome=refundMode(p)?"refund":"settlement";
 check(statementHash===null||typeof statementHash==="string"&&/^[a-f0-9]{64}$/.test(statementHash),"Invalid admission hash");
 const fn=statementHash===null?"v4_channel_execution_clear":"v4_channel_admit_dispatch";
 const sql="select public."+fn+"('"+p.orderId+"'::uuid,'"+outcome+"'"+(statementHash===null?"":",'"+statementHash+"'")+") as result;";
 check(runQuery(sql)==="t",statementHash===null?"Execution held or unavailable":"Dispatch admission denied; never retry uncertain admission");
}
