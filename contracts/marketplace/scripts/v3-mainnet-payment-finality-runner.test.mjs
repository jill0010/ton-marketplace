import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {readFileSync} from "node:fs";
import {runMainnetPaymentFinalityOnce} from "./v3-mainnet-payment-finality-runner.mjs";
import {mainnetObserverFinalityEnabled} from "./v3-mainnet-order-reconciliation-worker.mjs";
import {V4_MARKETPLACE} from "./v4-mainnet-runtime.mjs";
const id="11111111-2222-4333-8444-555555555555";
const raw=s=>"0:"+s.repeat(64);
const buyer=raw("2"),marketplace=raw("1");
const tx="a".repeat(64),msg="b".repeat(64);
const row={id,network_global_id:-239,marketplace_raw:marketplace,
 chain_order_id:"1",chain_product_id:"2",payment_query_id:"3",
 buyer_wallet_raw:buyer,price_nano:"10000000",
 reserve_nano:"200000000",payment_state:"observed",payment_tx_hash:tx};
const receipt={account_raw:marketplace,tx_hash:tx,message_hash:msg,
 lt:"123",query_id:"3",amount_nano:"210000000",
 tx_success:true,recipient_finalized:false};
function setup(){
 const dir=mkdtempSync(join(tmpdir(),"s09-finality-runner-"));
 const proofDirectory=join(dir,"proof");
 const fs=requireFs();
 fs.mkdirSync(proofDirectory,{mode:0o700});
 const scopedTokenFile=join(dir,"key");
 writeFileSync(scopedTokenFile,"a".repeat(128)+"\n",{mode:0o600});
 const binary=join(dir,"fake-lite-client"),config=join(dir,"fake-global-config.json");
 writeFileSync(binary,"NOT AN OFFICIAL MAINNET LITE CLIENT",{mode:0o700});
 writeFileSync(config,"{}",{mode:0o600});
 return {dir,proofDirectory,scopedTokenFile,binary,config,
  cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
function requireFs(){return requireShim;}
import * as requireShim from "node:fs";
function opts(files,fetcher){
 return {scopedTokenFile:files.scopedTokenFile,
  proofDirectory:files.proofDirectory,
  binary:files.binary,config:files.config,fetcher,
  proofAcquirer:async()=>null};
}
function mockFetcher({rows=[row],receipts=[receipt],onPost}={}){
 return async(url,options)=>{
  assert.equal(options.method,"POST");
  assert.equal(new URL(url).href,"https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v3-mainnet-payment-finality");
  assert.equal(typeof options.headers["x-v3-payment-finality-token"],"string");
  assert.equal(options.headers.authorization,undefined);
  assert.equal(options.headers.apikey,undefined);
  const request=JSON.parse(options.body);
  if(request.action==="finalize"){onPost?.();throw Error("No real writes in CI");}
  if(request.action==="list")
   return {ok:true,json:async()=>({success:true,networkGlobalId:-239,maySign:false,mayBroadcast:false,orders:rows})};
  assert.equal(request.action,"get");
  return {ok:true,json:async()=>({success:true,networkGlobalId:-239,maySign:false,mayBroadcast:false,orders:rows,receipt:receipts.length===1?receipts[0]:null})};
 };
}
test("S09 missing independently staged proof never writes payment finality",async()=>{
 const files=setup();let writes=0;
 try{
  const out=await runMainnetPaymentFinalityOnce(opts(files,mockFetcher({
   onPost:()=>{writes++;}
  })));
  assert.deepEqual(out,{networkGlobalId:-239,scanned:1,
   paymentFinalized:0,missingProof:1,maySign:false,mayBroadcast:false});
  assert.equal(writes,0);
 }finally{files.cleanup();}
});
test("S09 bad receipt query/amount/identity and network cannot promote payment",async()=>{
 const files=setup();let writes=0;
 try{
  for(const receipts of [
   [{...receipt,query_id:"4"}],[{...receipt,amount_nano:"209999999"}],
   [{...receipt,account_raw:buyer}],[],
   [receipt,receipt]
  ]){
   await assert.rejects(runMainnetPaymentFinalityOnce(opts(files,mockFetcher({
    receipts,onPost:()=>{writes++;}
   }))),/receipt|amount|query|identity|gateway/i);
  }
  await assert.rejects(runMainnetPaymentFinalityOnce(opts(files,mockFetcher({
   rows:[{...row,network_global_id:-3}],onPost:()=>{writes++;}
  }))),/identity/i);
  assert.equal(writes,0);
 }finally{files.cleanup();}
});
test("S09 a staged fake proof flag cannot bypass pinned native Mainnet Lite validation",async()=>{
 const files=setup();let writes=0;
 try{
  const proof=(account,transactionHash)=>({
   account,transactionHash,transactionLt:"123",
   masterchainBlock:"(-1,8000000000000000,46894135):"+"A".repeat(64)+":"+"B".repeat(64),
   shardBlock:"(0,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),
   masterchainBoc:Buffer.alloc(64).toString("base64"),
   shardBoc:Buffer.alloc(64).toString("base64"),
   masterchainProofVerified:true,exactTransactionIncluded:true
  });
  writeFileSync(join(files.proofDirectory,id+".json"),JSON.stringify({
   schemaVersion:1,networkGlobalId:-239,orderId:"1",
   marketplace,buyer,paymentTxHash:tx,inboundMessageHash:msg,
   buyerProof:proof(buyer,"c".repeat(64)),
   marketplaceProof:proof(marketplace,tx)
  }),{mode:0o600});
  await assert.rejects(runMainnetPaymentFinalityOnce(opts(files,mockFetcher({
   onPost:()=>{writes++;}
  }))),/Untrusted Mainnet Lite Client executable|Pinned Linux/i);
  assert.equal(writes,0);
 }finally{files.cleanup();}
});
test("S09 existing VPS observer only invokes finality on explicit opt-in",()=>{
 const code=readFileSync(new URL("./v3-mainnet-order-reconciliation-worker.mjs",import.meta.url),"utf8");
 assert.match(code,/if \(mainnetObserverFinalityEnabled\(chainVersion,process\.env\)\)/);
 for(const version of ["v3-mainnet","v4-mainnet"]){
  const own=version==="v3-mainnet"?"V3_MAINNET_PAYMENT_FINALITY_ENABLED":"V4_MAINNET_PAYMENT_FINALITY_ENABLED";
  const other=version==="v3-mainnet"?"V4_MAINNET_PAYMENT_FINALITY_ENABLED":"V3_MAINNET_PAYMENT_FINALITY_ENABLED";
  assert.equal(mainnetObserverFinalityEnabled(version,{}),false);
  assert.equal(mainnetObserverFinalityEnabled(version,{[other]:"true"}),false);
  assert.equal(mainnetObserverFinalityEnabled(version,{[own]:"false",[other]:"true"}),false);
  assert.equal(mainnetObserverFinalityEnabled(version,{[own]:"true"}),true);
 }
 assert.throws(()=>mainnetObserverFinalityEnabled("v4-testnet",{}),/Invalid Mainnet observer version/);
 assert.match(code,/await runMainnetPaymentFinalityOnce/);
 assert.match(code,/V3_MAINNET_PAYMENT_FINALITY_TOKEN_FILE/);
 assert.match(code,/V3_MAINNET_PAYMENT_FINALITY_PROOF_DIRECTORY/);
});

test("S09 missing proof triggers automatic acquisition without file staging",async()=>{
 const files=setup();let calls=0;
 try{
  const result=await runMainnetPaymentFinalityOnce({
   ...opts(files,mockFetcher()),proofAcquirer:async({order})=>{
    calls++;assert.equal(order.paymentTxHash,tx);return null;
   }
  });
  assert.equal(calls,1);
  assert.equal(result.missingProof,1);
  assert.equal(result.paymentFinalized,0);
 }finally{files.cleanup();}
});

test("S09 live polling does not require a manually staged proof directory",async()=>{
 const files=setup();
 try{
  const options=opts(files,mockFetcher());
  delete options.proofDirectory;
  let acquisitions=0;
  const result=await runMainnetPaymentFinalityOnce({
   ...options,proofAcquirer:async()=>{acquisitions++;return null;}
  });
  assert.equal(acquisitions,1);
  assert.equal(result.paymentFinalized,0);
  assert.equal(result.missingProof,1);
 }finally{files.cleanup();}
});


import {runMainnetCompletedOrderFinalityOnce} from "./v3-mainnet-payment-finality-runner.mjs";
import {inspectMainnetPayoutBody,verifyCompletedPayoutAmounts} from "./v3-mainnet-completed-order-finality.mjs";
import {beginCell} from "@ton/core";

test("S09 completed-order payout receipt binds exact order, opcode and integer amount",()=>{
 const body=beginCell().storeUint(0x71b00101,32).storeUint(1n,64)
  .storeUint(2n,64).storeUint(3n,64).endCell();
 const input={opcode:0x71b00101,orderId:"1",amount:"9700000",value:9700000n};
 assert.deepEqual(inspectMainnetPayoutBody(body,input),{operation:"2",query:"3"});
 assert.throws(()=>inspectMainnetPayoutBody(body,{...input,orderId:"2"}),/order mismatch/);
 assert.throws(()=>inspectMainnetPayoutBody(body,{...input,value:9699999n}),/amount mismatch/);
 assert.throws(()=>inspectMainnetPayoutBody(body,{...input,opcode:0x71b00102}),/opcode mismatch/);
});

test("S09 completed-order observer never promotes a failed native proof",async()=>{
 const files=setup();let writes=0;
 try{
  const out=await runMainnetCompletedOrderFinalityOnce({
   ...files,verifyOrder:async()=>{throw Error("untrusted chain proof");},
   fetcher:async(_url,opts)=>{
    const request=JSON.parse(opts.body);
    if(request.action!=="completed_candidates"){writes++;throw Error("unexpected finality write");}
    return {ok:true,json:async()=>({success:true,networkGlobalId:-239,maySign:false,mayBroadcast:false,
     orders:[{id,networkGlobalId:-239}]})};
   }
  });
  assert.equal(out.completedScanned,1);assert.equal(out.completedRejected,1);
  assert.equal(out.orderCompleted,0);assert.equal(writes,0);
 }finally{files.cleanup();}
});

test("V4 finality discovery rejects legacy orders and never promotes missing proof",async()=>{
 const files=setup();let writes=0,requests=0;
 try{
  const scoped=mockFetcher({rows:[{...row,marketplace_raw:V4_MARKETPLACE}],
    receipts:[{...receipt,account_raw:V4_MARKETPLACE}],onPost:()=>writes++});
  const result=await runMainnetPaymentFinalityOnce({...opts(files,async(url,options)=>{
    requests++;assert.equal(JSON.parse(options.body).chain_version,"v4-mainnet");
    return scoped(url,options);
   }),chainVersion:"v4-mainnet"});
  assert.equal(result.missingProof,1);assert.equal(result.paymentFinalized,0);
  assert.equal(requests,2);assert.equal(writes,0);
  await assert.rejects(runMainnetPaymentFinalityOnce({...opts(files,mockFetcher({onPost:()=>writes++})),chainVersion:"v4-mainnet"}),/identity/i);
  assert.equal(writes,0);
 }finally{files.cleanup();}
});

test("V4 payout verification supports zero to five percent and binds signed fee",()=>{
 const gross=1000000001n;
 for(const bps of [0,1,300,500]){
  const fee=gross*BigInt(bps)/10000n;
  assert.deepEqual(verifyCompletedPayoutAmounts({gross,sellerAmount:gross-fee,platformAmount:fee,v4:true,signedFeeBps:bps}),{sellerAmount:gross-fee,fee});
 }
 const fee=gross*501n/10000n;
 assert.throws(()=>verifyCompletedPayoutAmounts({gross,sellerAmount:gross-fee,platformAmount:fee,v4:true}));
 assert.throws(()=>verifyCompletedPayoutAmounts({gross,sellerAmount:gross,platformAmount:0n,v4:false}));
 assert.throws(()=>verifyCompletedPayoutAmounts({gross,sellerAmount:gross,platformAmount:0n,v4:true,signedFeeBps:300}));
 assert.throws(()=>verifyCompletedPayoutAmounts({gross,sellerAmount:gross-1n,platformAmount:0n,v4:true}));
 assert.throws(()=>verifyCompletedPayoutAmounts({gross,sellerAmount:gross-1n,platformAmount:1n,v4:true}));
});
