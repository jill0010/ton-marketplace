import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";

// Exercise the real, dependency-free Deno/TS finality boundary in Node's
// offline safety gate. This does NOT manufacture or authenticate TON proofs.
const path=new URL("../supabase/functions/_shared/marketplace-v3-mainnet-finality-gate.ts",import.meta.url);
const source=readFileSync(path,"utf8");
const compiled=ts.transpileModule(source,{
 compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022},
 reportDiagnostics:true
});
assert.equal(compiled.diagnostics?.filter(x=>x.category===ts.DiagnosticCategory.Error).length??0,0);
const {inspectV3MainnetFinalityReceiptSet:inspect}=await import(
 "data:text/javascript;base64,"+Buffer.from(compiled.outputText).toString("base64")
);

const identity={
 marketplace:"0:"+"11".repeat(32),
 buyer:"0:"+"22".repeat(32),
 seller:"0:"+"33".repeat(32),
 platformTreasury:"0:"+"44".repeat(32),
 nftItem:"0:"+"55".repeat(32),
 orderId:"1"
};
const receipt=(kind,index,account)=>({
 kind,networkGlobalId:-239,marketplace:identity.marketplace,
 orderId:identity.orderId,account,
 transactionHash:index.toString(16).padStart(64,"0"),
 transactionLt:String(index),masterchainSeqno:1234567,
 exactTransactionIncluded:true,masterchainProofVerified:true,
 recipientFinalized:true
});
const complete=[
 receipt("payment_inbound",1,identity.marketplace),
 receipt("nft_delivery",2,identity.nftItem),
 receipt("reserve_refund_receipt",3,identity.buyer),
 receipt("seller_payout",4,identity.seller),
 receipt("platform_payout",5,identity.platformTreasury)
];
const check=(receipts,patch={})=>inspect({...identity,...patch,receipts});

test("S09 finality boundary recognizes all independently attributed buyer phases",()=>{
 const result=check(complete);
 assert.deepEqual({
  complete:result.complete,payment:result.payment,nft:result.nftDelivery,
  refund:result.reserve,settlement:result.settlement,
  maySign:result.maySign,mayBroadcast:result.mayBroadcast
 },{complete:true,payment:true,nft:true,refund:true,settlement:true,
    maySign:false,mayBroadcast:false});
});
test("S09 accounting reserve attestation never substitutes for a buyer refund",()=>{
 const onlyAccounting=[...complete.filter(x=>x.kind!=="reserve_refund_receipt"),
  receipt("reserve_attestation",6,identity.marketplace)];
 const result=check(onlyAccounting);
 assert.equal(result.reserve,false);
 assert.equal(result.complete,false);
});
test("S09 incomplete delivery, either payout, or payment cannot complete",()=>{
 for(const kind of ["payment_inbound","nft_delivery","seller_payout","platform_payout"]){
  const result=check(complete.filter(x=>x.kind!==kind));
  assert.equal(result.complete,false,kind);
 }
});
test("S09 finality boundary rejects wrong buyer, seller, treasury, NFT and Marketplace recipient",()=>{
 const invalid=[
  ["reserve_refund_receipt",identity.seller],
  ["seller_payout",identity.buyer],
  ["platform_payout",identity.seller],
  ["nft_delivery",identity.buyer],
  ["payment_inbound",identity.buyer]
 ];
 for(const [kind,account] of invalid)
  assert.throws(()=>check(complete.map(x=>x.kind===kind?{...x,account}:x)),/bind/);
});
test("S09 finality boundary rejects identity conflicts and unverified receipts",()=>{
 for(const patch of [
  {networkGlobalId:-3},{orderId:"2"},{masterchainProofVerified:false},
  {exactTransactionIncluded:false},{recipientFinalized:false},
  {transactionLt:"0"},{masterchainSeqno:0},{transactionHash:"bad"}
 ]){
  assert.throws(()=>check(complete.map((x,i)=>i===0?{...x,...patch}:x)),
   /Unverified Mainnet receipt/);
 }
 assert.throws(()=>check(complete,{orderId:"18446744073709551616"}),/Invalid Mainnet finality order identity/);
 assert.throws(()=>check([...complete,complete[0]]),/Duplicated Mainnet finality/);
 assert.throws(()=>check([...complete,receipt("reserve_attestation",3,identity.buyer)]),
  /Duplicated Mainnet finality/);
});
test("S09 finality boundary is structural only, never a signing or database mutation authority",()=>{
 assert.match(source,/caller[\s\S]*authenticate the underlying Lite Client proof bytes independently/i);
 assert.doesNotMatch(source,/\.from\(|\.update\(|\.insert\(|\.rpc\(|Deno\.serve\(|sendTransaction/);
 assert.match(source,/maySign:false,mayBroadcast:false/);
});
