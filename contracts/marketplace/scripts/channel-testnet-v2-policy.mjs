// A separate root-approved Testnet V2 order; no reuse of V1 approval.
import {lstatSync,readFileSync} from "node:fs";
import {Cell} from "@ton/core";
import {CODE,OLD,uuid,now,check,query,publicCandidate} from "./channel-testnet-auto-policy.mjs";
import {channelV2FundingBody} from "./channel-escrow-v2.mjs";
import {privateFile} from "./channel-testnet-pilot-payment.mjs";
export const V2_STATE="/var/lib/freegment-channel-v2-pilot";
export const V2_POLICY="/etc/freegment-channel-v2-pilot/auto-policy.json";
export const LITE="/opt/ton-lite-client/lite-client",CONFIG="/opt/ton-lite-client/testnet-global.config.json";
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const hash=c=>c.hash().toString("hex");
export function validateV2Policy(p,time=now(),historical=false){
 check(p?.version===2&&p.approved===true&&p.networkGlobalId===-3&&uuid(p.orderId)&&![OLD,"c6748931-ec33-4cfc-b3f3-d7f402fe973b","06058983-0d06-4c8a-ae44-3544d24748fd","00000000-0000-0000-0000-000b4bb4df2f"].includes(p.orderId),"Separate new V2 Testnet approval required");
 check([1,2,3].includes(p.outcome)&&[p.vault,p.buyerWallet,p.sellerWallet,p.sponsorWallet].every(raw)&&p.buyerWallet!==p.sellerWallet&&![p.buyerWallet,p.sellerWallet,p.sponsorWallet].includes(p.vault),"Invalid V2 parties");
 check([p.codeHash,p.dataHash,p.bodyHash,p.recipientCommitment,p.paymentTxHash,p.paymentEvidenceHash].every(hex)&&p.codeHash!==CODE&&p.bodyHash===hash(channelV2FundingBody(p.orderId)),"Wrong V2 code or funding ABI");
 check(typeof p.priceNano==="string"&&/^[1-9][0-9]{0,9}$/.test(p.priceNano)&&BigInt(p.priceNano)<=1000000000n&&p.reserveNano==="200000000"&&p.feeBps===0&&p.attachmentNano==="120000000","Invalid bounded V2 amounts");
 check([p.quoteCreatedAt,p.payUntil,p.fundedAt,p.approvalExpiresAt].every(Number.isSafeInteger)&&p.quoteCreatedAt>0&&p.payUntil>p.quoteCreatedAt&&p.payUntil<=p.quoteCreatedAt+300&&p.fundedAt>=p.quoteCreatedAt&&p.fundedAt<=p.payUntil,"Invalid V2 funding time");
 check(historical||p.approvalExpiresAt>time+120&&p.approvalExpiresAt<=time+7*86400,"Expired or excessive V2 approval");
 return p;
}
export function loadV2Policy(path=V2_POLICY,historical=false){
 check(process.getuid()===0,"Root policy reader required");
 return validateV2Policy(JSON.parse(privateFile(path,32768).toString("utf8")),now(),historical);
}
export function signerV2Policy(index){
 const path="/etc/ton-v3-testnet-signer-"+index+"/channel-v2-policy.json",st=lstatSync(path);
 check(st.isFile()&&st.uid===0&&(st.mode&0o022)===0&&st.size>0&&st.size<=32768,"Root-owned signer V2 policy required");
 return validateV2Policy(JSON.parse(readFileSync(path,"utf8")));
}
export function publicV2Candidate(p,codeBoc,dataBoc){
 const c=publicCandidate(p,codeBoc,dataBoc);
 return {...c,escrowVersion:2,feeBps:0,recipientCommitment:p.recipientCommitment,body:channelV2FundingBody(p.orderId)};
}
export function bindV2Payment(p,c,report,original){
 check(report?.escrowVersion===2&&report.paymentAuthenticated===true&&report.unchangedFundedState===true&&report.syntheticFixtureOnly===false&&original?.escrowVersion===2&&original.paymentAuthenticated===true&&original.unchangedFundedState===true&&original.syntheticFixtureOnly===false&&original.evidenceHash===p.paymentEvidenceHash&&original.vaultTransactionHash===p.paymentTxHash&&original.fundedAt===p.fundedAt,"V2 independent proof required");
 for(const k of ["orderId","networkGlobalId","vault","amountNano","buyerTransactionHash","vaultTransactionHash","messageHash","postStateHash","fundedAt","buyerMasterchainBlock","vaultMasterchainBlock","codeHash","dataHash","bodyHash"])check(report[k]!==undefined&&report[k]===original[k],"V2 payment differs: "+k);
 check(report.orderId===p.orderId&&report.vault===p.vault&&report.networkGlobalId===-3&&report.codeHash===p.codeHash&&report.dataHash===p.dataHash&&report.bodyHash===p.bodyHash&&report.amountNano===c.totalNano,"V2 candidate mismatch");
}
export function bindV2Context(p,ctx){
 check(ctx?.outcome===p.outcome&&ctx.payment?.evidenceHash===p.paymentEvidenceHash&&ctx.payment?.vaultTransactionHash===p.paymentTxHash&&ctx.payment?.fundedAt===p.fundedAt&&ctx.payment?.orderId===p.orderId&&ctx.payment?.vault===p.vault&&ctx.payment?.codeHash===p.codeHash&&ctx.payment?.dataHash===p.dataHash&&ctx.payment?.bodyHash===p.bodyHash,"Reviewed context differs from approval");
 return ctx;
}
export const jsonArg=x=>"convert_from(decode('"+Buffer.from(JSON.stringify(x)).toString("base64")+"','base64'),'UTF8')::jsonb";
export function readV2Order(id){
 check(uuid(id),"Invalid V2 UUID");
 return JSON.parse(query("select coalesce(public.v4_channel_v2_payment_context('"+id+"'::uuid),'{}'::jsonb) as result;"));
}
export function readV2Review(p){
 check(uuid(p.orderId)&&[1,2,3].includes(p.outcome),"Invalid V2 review scope");
 const c=JSON.parse(query("select coalesce(public.v4_channel_v2_resolution_context('"+p.orderId+"'::uuid,"+p.outcome+"),'{}'::jsonb) as result;"));
 return Object.keys(c).length?bindV2Context(p,c):null;
}
export function readV2Dispatch(p){
 check(uuid(p.orderId),"Invalid V2 UUID");
 return JSON.parse(query("select coalesce((select to_jsonb(a)||jsonb_build_object('closed',exists(select 1 from v4_channel_admin_private.v2_receipts r where r.order_id=a.order_id)) from v4_channel_admin_private.v2_dispatch a where a.order_id='"+p.orderId+"'::uuid),'{}'::jsonb) as result;"));
}
export function admitV2(p,ctx,prepared,issuedAt,runQuery=query){
 validateV2Policy(p);bindV2Context(p,ctx);
 const f=prepared?.fields;
 check(f?.outcome===p.outcome&&[prepared.statementHash,f.evidenceHash].every(hex)&&typeof f.agreementHash==="string"&&/^[a-f0-9]{64}$/.test(f.agreementHash)&&Number.isSafeInteger(issuedAt)&&Number.isSafeInteger(f.expiresAt)&&f.expiresAt>now()+120,"Invalid reviewed dispatch");
 check(runQuery("select public.v4_channel_v2_admit_reviewed_dispatch('"+p.orderId+"'::uuid,"+jsonArg(ctx)+",'"+prepared.statementHash+"','"+f.evidenceHash+"','"+f.agreementHash+"',"+issuedAt+","+f.expiresAt+") as result;")==="t","V2 admission denied or uncertain; never resend");
}
