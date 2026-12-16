import test from "node:test";
import assert from "node:assert/strict";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {beginCell,Dictionary} from "@ton/core";
import {deriveAdmissionIdentity} from "./channel-admission-registry.mjs";
import {admissionTermsCell,prepareAdmissionPaymentReview as prepare,assembleAdmissionPaymentReview as assemble} from "./channel-admission-payment-review.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const seeds=["1","2","3"].map(x=>x.repeat(64));
const validators=seeds.map(s=>createPublicKey(createPrivateKey({key:Buffer.from("302e020100300506032b657004220420"+s,"hex"),type:"pkcs8",format:"der"})).export({type:"spki",format:"der"}).subarray(-32).toString("hex"));
const now=1700000000,iso=n=>new Date(n*1000).toISOString(),raw=x=>"0:"+x.repeat(64),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
function fixture(){
 const code=beginCell().storeUint(17,8).endCell(),namespaceKey=Buffer.alloc(32,7),recipientKey=Buffer.alloc(32,8),policy={networkGlobalId:-3,mayDeploy:false,mayBroadcast:false,codeHash:code.hash().toString("hex"),validators};
 const candidate=deriveAdmissionIdentity("-1001234567890",policy,code,namespaceKey);
 const snapshot={registry_network:-3,payment_enabled:false,may_broadcast:false,intent_id:uid(1),purchase_epoch:uid(2),policy_revision:uid(3),buyer_session:uid(4),recipient_session:uid(4),buyer_id:"111",seller_id:"222",recipient_id:"111",recipient_username:"buyer",buyer_wallet:raw("a"),seller_wallet:raw("b"),chat_id:candidate.chatId,admission_address:candidate.address,asset_commitment:candidate.assetCommitment,code_hash:candidate.codeHash,data_hash:candidate.dataHash,price_nano:"20000000000",reserve_nano:"200000000",fee_bps:0,expires_at:iso(now+600),buyer_wallet_expires_at:iso(now+600),recipient_verified_at:iso(now-20)};
 const review={id:uid(5),consumedAt:null,paymentEnabled:false,maySign:false,mayBroadcast:false,snapshot,observedAt:iso(now-2),createdAt:iso(now-1),expiresAt:iso(now+20)};
 const t={networkGlobalId:-3,listed:true,admission:candidate.address,assetCommitment:candidate.assetCommitment,epoch:"7",seller:snapshot.seller_wallet,priceNano:snapshot.price_nano,reserveNano:snapshot.reserve_nano,feeBps:0};
 const chain={...t,codeHash:candidate.codeHash,acceptedPrincipalNano:"0",termsHash:admissionTermsCell(t).hash().toString("hex")};
 return {review,registryRecords:[candidate],policy,code,namespaceKey,recipientKey,chain,now};
}
function packets(p){return seeds.map((s,i)=>signApprovedStatement(p.quote,p.report.quoteHash,i,s))}
test("canonical exact amount and 3/3 quorum produce only offline body",()=>{
 const f=fixture(),p=prepare(f),r=assemble(f,p,packets(p)),b=r.body.beginParse();
 assert.equal(b.loadUint(32),0x43410102);assert.equal(b.loadRef().hash().toString("hex"),p.report.quoteHash);
 const sigs=b.loadRef().beginParse().loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());b.endParse();
 assert.equal(sigs.size,3);assert.equal(r.report.amountNano,"20200000000");assert.equal(r.report.maySign,false);assert.equal(r.report.mayBroadcast,false);assert.equal(r.report.paymentEnabled,false);assert.equal(r.report.independentEvidenceVerified,false);
});
test("missing duplicate swapped or tampered signatures fail closed",()=>{
 const f=fixture(),p=prepare(f),q=packets(p);
 for(const bad of [q.slice(0,2),[q[0],q[0],q[2]],[{...q[0],signature:"0".repeat(128)},q[1],q[2]],[{...q[0],publicKey:q[1].publicKey},q[1],q[2]]])assert.throws(()=>assemble(f,p,bad));
});
test("stale review, consumed review, changed registry, chain terms or network rejected",()=>{
 const f=fixture();
 for(const bad of [{...f,now:now+20},{...f,review:{...f.review,consumedAt:iso(now)}},{...f,registryRecords:[]},{...f,chain:{...f.chain,epoch:"8"}},{...f,chain:{...f.chain,acceptedPrincipalNano:"1"}},{...f,chain:{...f.chain,networkGlobalId:-239}},{...f,policy:{...f.policy,validators:[...validators].reverse()}},{...f,review:{...f.review,snapshot:{...f.review.snapshot,price_nano:"21000000000"}}}])assert.throws(()=>prepare(bad));
});
test("recipient, buyer, review ID and deadline changes invalidate old signatures",()=>{
 const f=fixture(),p=prepare(f),q=packets(p);
 for(const patch of [{recipient_id:"333"},{buyer_wallet:raw("c")}]){const g={...f,review:{...f.review,snapshot:{...f.review.snapshot,...patch}}};assert.notEqual(prepare(g).report.quoteHash,p.report.quoteHash);assert.throws(()=>assemble(g,p,q));}
 for(const patch of [{id:uid(6)},{expiresAt:iso(now+19)}]){const g={...f,review:{...f.review,...patch}};assert.notEqual(prepare(g).report.quoteHash,p.report.quoteHash);assert.throws(()=>assemble(g,p,q));}
});
