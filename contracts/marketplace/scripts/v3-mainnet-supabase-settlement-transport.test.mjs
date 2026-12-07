import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createS09SupabaseSettlementTransport} from "./v3-mainnet-supabase-settlement-transport.mjs";

const sender="0:"+"b9".repeat(32);
const vault="0:"+"87".repeat(32);
const marketplace="0:"+"88".repeat(32);
const statementHash="ab".repeat(32);
const boc=Buffer.alloc(24,1).toString("base64");
const endpoint="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v3-mainnet-settlement-sign";
const packet={
 networkGlobalId:-239,orderId:"1",authorizedSender:sender,
 marketplace,vault,statementHash,statementBoc:boc,
 signatureBundleBoc:boc,bodyBoc:boc
};
function setup(){
 const dir=mkdtempSync(join(tmpdir(),"s09-remote-settlement-"));
 const tokenFile=join(dir,"operator-token");
 writeFileSync(tokenFile,"x".repeat(64),{mode:0o600});
 return {dir,tokenFile};
}
test("S09 remote settlement rejects unpinned endpoint and no private token",()=>{
 const {dir,tokenFile}=setup();
 try{
  for(const bad of [
   "http://qmvvlkierfiogituccbo.supabase.co/functions/v1/v3-mainnet-settlement-sign",
   "https://evil.example/functions/v1/v3-mainnet-settlement-sign",
   endpoint+"?redirect=https://evil.example",
   endpoint.replace("v3-mainnet-settlement-sign","other-function")
  ])assert.throws(()=>createS09SupabaseSettlementTransport({
   endpoint:bad,tokenFile,authorizedSender:sender
  }),/not pinned/);
  assert.throws(()=>createS09SupabaseSettlementTransport({
   endpoint,tokenFile:join(dir,"missing"),authorizedSender:sender
  }));
  assert.throws(()=>createS09SupabaseSettlementTransport({
   endpoint,tokenFile,authorizedSender:"0:"+"aa".repeat(31)
  }),/incomplete/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("S09 remote settlement submits canonical uint64 orders and pinned BOC through authenticated POST",async()=>{
 const {dir,tokenFile}=setup();
 try{
  let requests=0;
  const submit=createS09SupabaseSettlementTransport({
   endpoint,tokenFile,authorizedSender:sender,
   fetcher:async(url,options)=>{
    requests++;
    assert.equal(url,endpoint);
    assert.equal(options.method,"POST");
    assert.equal(options.redirect,"error");
    assert.match(options.headers.authorization,/^Bearer x{64}$/);
    const body=JSON.parse(options.body);
    assert.deepEqual(Object.keys(body).sort(),[
     "authorized_sender","marketplace","network_global_id","order_id",
     "settlement_body_boc","signature_bundle_boc","statement_boc",
     "statement_hash","vault"
    ].sort());
    assert.equal(body.network_global_id,-239);
    assert.ok(["1","18446744073709551615"].includes(body.order_id));
    assert.equal(body.vault,vault);
    return {ok:true,json:async()=>({
     submission_accepted:true,network_global_id:-239,
     order_id:body.order_id,statement_hash:statementHash,vault,
     masterchain_finalized:false
    })};
   }
  });
  assert.deepEqual(await submit(packet),{
   submissionAccepted:true,masterchainFinalized:false
  });
  assert.deepEqual(await submit({...packet,orderId:"18446744073709551615"}),{
   submissionAccepted:true,masterchainFinalized:false
  });
  for(const altered of [
   {...packet,orderId:"0"},
   {...packet,orderId:"01"},
   {...packet,orderId:"18446744073709551616"},
   {...packet,networkGlobalId:-3},
   {...packet,authorizedSender:"0:"+"aa".repeat(32)},
   {...packet,bodyBoc:"not-base64!"}
  ])await assert.rejects(submit(altered),/Unpinned/);
  assert.equal(requests,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("S09 remote settlement treats HTTP failures and mismatched receipts as uncertain",async()=>{
 const {dir,tokenFile}=setup();
 try{
  const create=fetcher=>createS09SupabaseSettlementTransport({
   endpoint,tokenFile,authorizedSender:sender,fetcher
  });
  await assert.rejects(create(async()=>({ok:false}))(packet),/rejected/);
  await assert.rejects(create(async()=>({ok:true,json:async()=>({
   submission_accepted:true,network_global_id:-239,order_id:"3",
   statement_hash:statementHash,vault,masterchain_finalized:false
  })}))(packet),/mismatch/);
  await assert.rejects(create(async()=>({ok:true,json:async()=>({
   submission_accepted:true,network_global_id:-239,order_id:"1",
   statement_hash:statementHash,vault,masterchain_finalized:true
  })}))(packet),/mismatch/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 authenticated wallet admission preflight never submits a settlement BOC",async()=>{
 const {dir,tokenFile}=setup();
 try{
  let probes=0;
  const adapter=createS09SupabaseSettlementTransport({
   endpoint,tokenFile,authorizedSender:sender,
   fetcher:async(url,options)=>{
    assert.equal(url,endpoint);
    assert.equal(options.method,"POST");
    assert.match(options.headers.authorization,/^Bearer x{64}$/);
    assert.deepEqual(JSON.parse(options.body),{wallet_gate_probe:true});
    probes++;
    return {ok:true,json:async()=>({
     wallet_available:probes===2,transaction_submitted:false
    })};
   }
  });
  assert.equal(await adapter.preflight(),false);
  assert.equal(await adapter.preflight(),true);
  assert.equal(probes,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("S09 wallet admission preflight fails closed on invalid or unavailable response",async()=>{
 const {dir,tokenFile}=setup();
 try{
  for(const response of [
   {ok:false},
   {ok:true,json:async()=>({wallet_available:true})},
   {ok:true,json:async()=>({wallet_available:"true",transaction_submitted:false})},
   {ok:true,json:async()=>({wallet_available:true,transaction_submitted:true})}
  ]){
   const adapter=createS09SupabaseSettlementTransport({
    endpoint,tokenFile,authorizedSender:sender,fetcher:async()=>response
   });
   await assert.rejects(adapter.preflight(),/wallet gate/);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("V4 transport binds both wallet preflight and acknowledgement to deployment",async()=>{
 const {dir,tokenFile}=setup();let calls=0;
 try{
  const submit=createS09SupabaseSettlementTransport({endpoint,tokenFile,authorizedSender:sender,v4Marketplace:marketplace,fetcher:async(_url,opts)=>{
   calls++;assert.equal(opts.headers["x-marketplace-version"],"v4");
   const body=JSON.parse(opts.body);
   return {ok:true,json:async()=>body.wallet_gate_probe?{wallet_available:true,transaction_submitted:false,chain_version:"v4",marketplace}:
    {submission_accepted:true,network_global_id:-239,order_id:body.order_id,statement_hash:statementHash,vault,masterchain_finalized:false,chain_version:"v4",marketplace}};
  }});
  assert.equal(await submit.preflight(),true);
  await submit(packet);
  await assert.rejects(submit({...packet,marketplace:vault}),/Unpinned/);
  assert.equal(calls,2);
  const wrong=createS09SupabaseSettlementTransport({endpoint,tokenFile,authorizedSender:sender,v4Marketplace:marketplace,fetcher:async()=>({ok:true,json:async()=>({wallet_available:true,transaction_submitted:false})})});
  await assert.rejects(wrong.preflight(),/wallet gate/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
