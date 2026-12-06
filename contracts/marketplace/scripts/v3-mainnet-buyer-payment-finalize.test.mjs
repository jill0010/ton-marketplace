import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {finalizeMainnetVerifiedBuyerPayment} from "./v3-mainnet-buyer-payment-finalize.mjs";
const HOST="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v3-mainnet-payment-finality";
const order={id:"11111111-2222-4333-8444-555555555555",networkGlobalId:-239,marketplace:"0:"+"11".repeat(32),
 buyer:"0:"+"22".repeat(32),orderId:"1",productId:"2",queryId:"3",
 priceNano:"10000000",reserveNano:"200000000",paymentState:"observed",
 paymentTxHash:"33".repeat(32),inboundMessageHash:"44".repeat(32)};
const dummyProof={account:order.marketplace,transactionHash:order.paymentTxHash,
 transactionLt:"100",masterchainProofVerified:true,exactTransactionIncluded:true};
function tokenFile(){
 const dir=mkdtempSync(join(tmpdir(),"s09-payment-finality-"));
 const path=join(dir,"service.txt");
 writeFileSync(path,"x".repeat(128)+"\n",{mode:0o600});
 return {path,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
test("S09 payment finality refuses unpinned endpoint and untrusted indexed order",async()=>{
 const {path,cleanup}=tokenFile();let writes=0;
 const base={indexedOrder:order,buyerProof:dummyProof,marketplaceProof:dummyProof,
  scopedTokenFile:path,endpoint:HOST,
  getCurrentIndexedOrder:async()=>order,
  fetcher:async()=>{writes++;throw Error("No production data API access");}};
 try{
  for(const endpoint of [HOST.replace("https:","http:"),HOST.replace("qmvvlkierfiogituccbo","other"),
   HOST+"?x=1",HOST.replace("v3-mainnet-payment-finality","other")]){
   await assert.rejects(finalizeMainnetVerifiedBuyerPayment({...base,endpoint}),/Unpinned/);
  }
  await assert.rejects(finalizeMainnetVerifiedBuyerPayment({...base,
   indexedOrder:{...order,reserveNano:"1"}}),/Untrusted/);
  await assert.rejects(finalizeMainnetVerifiedBuyerPayment({...base,
   getCurrentIndexedOrder:async()=>({...order,buyer:"0:"+"55".repeat(32)})}),/identity changed/);
  assert.equal(writes,0);
 }finally{cleanup();}
});
test("S09 payment finality refuses bare operator booleans before ANY database write",async()=>{
 const {path,cleanup}=tokenFile();let writes=0;
 try{
  await assert.rejects(finalizeMainnetVerifiedBuyerPayment({
   indexedOrder:order,buyerProof:dummyProof,
   marketplaceProof:dummyProof,scopedTokenFile:path,endpoint:HOST,
   getCurrentIndexedOrder:async()=>order,
   fetcher:async()=>{writes++;throw Error("No write allowed");}
  }),/Mainnet payment proof|Mainnet transaction BOC|transaction account\/hash\/LT/);
  assert.equal(writes,0);
 }finally{cleanup();}
});
test("S09 payment finality requires private 0600 scoped operator credential file",async()=>{
 const {path,cleanup}=tokenFile();try{
  const fs=await import("node:fs");fs.chmodSync(path,0o644);
  await assert.rejects(finalizeMainnetVerifiedBuyerPayment({
   indexedOrder:order,buyerProof:dummyProof,marketplaceProof:dummyProof,
   scopedTokenFile:path,endpoint:HOST,
   getCurrentIndexedOrder:async()=>order
  }),/private regular file/);
 }finally{cleanup();}
});

test("S09 payment finalization migration binds wallet root and recipient receipt atomically",async()=>{
 const {readFileSync}=await import("node:fs");
 const sql=readFileSync(new URL("../../../supabase/migrations/20261206203000_s09_payment_finality_promotion.sql",import.meta.url),"utf8");
 assert.match(sql,/CREATE TABLE IF NOT EXISTS public\.marketplace_v3_mainnet_payment_proof_bindings/);
 assert.match(sql,/p_buyer_tx_hash text/);
 assert.match(sql,/p_buyer_tx_lt text/);
 assert.match(sql,/INSERT INTO public\.marketplace_v3_mainnet_payment_proof_bindings/);
 assert.match(sql,/ON CONFLICT \(order_id\) DO NOTHING/);
 assert.match(sql,/buyer_proof_hash IS DISTINCT FROM p_buyer_tx_hash/);
 assert.match(sql,/indexed_amount IS DISTINCT FROM order_price \+ order_reserve/);
 assert.match(sql,/FOR UPDATE/);
 assert.match(sql,/WHERE id=row_id AND payment_state='observed'/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.mainnet_s09_finalize_verified_payment/);
 assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.mainnet_s09_finalize_verified_payment/);
 assert.match(sql,/TO service_role/);
 assert.doesNotMatch(sql,/SET (nft_delivery_state|reserve_state|settlement_state)\s*=/);
});
