import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync,writeFileSync,chmodSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Address,beginCell} from "@ton/core";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {signApprovedStatement,aggregateQuorum} from "./v3-independent-signing.mjs";
import {assembleMainnetReadyOnce,createMainnetRecordStore,createMainnetSubmissionQueue,inspectMainnetPreparedRecord,createMainnetSettlementStatusSnapshot,createMainnetSettlementSubmitter,createMainnetOrderVaultResolver,assertMainnetSettlementProductionRelease,mainnetS09SubmissionOrderRestriction,createMainnetProgressPublisher,createMainnetVaultSettlementObserver,recoverMainnetUncertainSettlement,listMainnetSettlementProgress,synchronizeMainnetSettlementCycle} from "./v3-mainnet-settlement-worker.mjs";

const now=1796100000;
const marketplace="0:"+"11".repeat(32);
const statementFields={
 schemaVersion:2,networkGlobalId:-239,marketplace,vault:"0:"+"22".repeat(32),
 buyer:"0:"+"33".repeat(32),orderId:2,principal:"200000000",operationId:1,queryId:1,
 dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
 dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
 receiptMessageHash:"77".repeat(32),masterchainSeqno:100,expiresAt:now+300,epoch:1
};
const statement=buildV3SettlementStatement(statementFields);
const id=statement.hash().toString("hex");
const seeds=[0,1,2].map(()=>randomBytes(32).toString("hex"));
const packets=seeds.map((seed,i)=>signApprovedStatement(statement,id,i,seed));
const keys=packets.map(p=>p.publicKey);
const config={networkGlobalId:-239,mode:"assemble-only",marketplace,epoch:1,trustedKeys:keys};
const signatureBundleBoc=aggregateQuorum(statement,keys,packets).toBoc().toString("base64");
const response={statementBoc:statement.toBoc().toString("base64"),statementHash:id,signatureBundleBoc};
const relayCall=async(path,body)=>path==="/ready"?{tasks:[{id}]}:path==="/assemble"&&body?.id===id?response:Promise.reject(Error("Unexpected relay call"));

test("S09 Mainnet worker assembles verified 3/3 and persists idempotently without broadcasting",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-quorum-"));
 try{
  const store=createMainnetRecordStore(dir);
  const first=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  assert.deepEqual(first,{ready:1,prepared:1,alreadyPrepared:0,rejected:0,mayBroadcast:false});
  const record=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
  assert.equal(record.networkGlobalId,-239);
  assert.equal(record.quorumVerified,true);
  assert.equal(record.mayBroadcast,false);
  assert.equal(record.statementBoc,response.statementBoc);
  assert.equal(record.signatureBundleBoc,response.signatureBundleBoc);
  assert.equal(record.bodyBoc.length>0,true);
  const second=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  assert.equal(second.alreadyPrepared,1);
  assert.equal(second.prepared,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 worker rejects testnet config and forged relay response before writing",async()=>{
 const saved=[];
 await assert.rejects(assembleMainnetReadyOnce({config:{...config,networkGlobalId:-3},relayCall,saveRecord:r=>saved.push(r),now}));
 const result=await assembleMainnetReadyOnce({config,relayCall:async(path)=>path==="/ready"?{tasks:[{id}]}:{...response,statementHash:"00".repeat(32)},saveRecord:r=>saved.push(r),now});
 assert.equal(result.rejected,1);
 assert.equal(saved.length,0);
});

test("S09 worker keeps near-expiry Mainnet records out of the settlement queue",async()=>{
 const saved=[];
 const result=await assembleMainnetReadyOnce({config,relayCall,saveRecord:r=>{saved.push(r);return "created";},now:now+190});
 assert.equal(result.prepared,0);
 assert.equal(result.rejected,1);
 assert.equal(saved.length,0);
});

test("S09 worker refuses conflicting stored payload and expired quorum",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-quorum-"));
 try{
  const store=createMainnetRecordStore(dir);
  const first=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  assert.equal(first.prepared,1);
  const record=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
  assert.throws(()=>store({...record,bodyBoc:"different"}),/Conflicting/);
  assert.throws(()=>store({...record,statementBoc:"tampered"}),/Conflicting/);
  assert.throws(()=>store({...record,signatureBundleBoc:"tampered"}),/Conflicting/);
  const expired=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now:now+301});
  assert.equal(expired.rejected,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 queue re-verifies stored Mainnet signatures, locks by order, and never broadcasts",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-queue-"));
 try{
  const saveRecord=createMainnetRecordStore(dir);
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord,now})).prepared,1);
  const record=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
  const checked=inspectMainnetPreparedRecord(record,config,now);
  assert.equal(checked.statementHash,id);
  assert.equal(checked.mayBroadcast,false);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const first=queue.prepare(id);
  assert.equal(first.lockCreated,true);
  assert.equal(first.mayBroadcast,false);
  const again=queue.prepare(id);
  assert.equal(again.blocked,true);
  assert.equal(again.lockCreated,false);
  assert.equal(again.mayBroadcast,false);
  const swapped={...record,bodyBoc:"different"};
  assert.throws(()=>inspectMainnetPreparedRecord(swapped,config,now),/changed/);
  assert.throws(()=>inspectMainnetPreparedRecord(record,{...config,networkGlobalId:-3},now),/configuration/);
  assert.throws(()=>inspectMainnetPreparedRecord(record,config,now+240),/expires|validity/i);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 order-lock identity is network specific and cannot be replaced by a new statement hash",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-queue-"));
 try{
  const store=createMainnetRecordStore(dir);
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const first=queue.prepare(id);
  assert.equal(first.lockCreated,true);
  const record=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
  assert.throws(()=>inspectMainnetPreparedRecord({...record,networkGlobalId:-3},config,now),/Invalid/);
  assert.equal(queue.prepare(id).blocked,true);
 }finally{rmSync(dir,{recursive:true,force:true});}
});


test("S09 Mainnet refuses refreshed quorum for a locked order before persistence",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-refreshed-quorum-lock-"));
 try{
  const store=createMainnetRecordStore(dir);
  const first=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  assert.equal(first.prepared,1);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const prepared=queue.prepare(id);
  assert.equal(prepared.lockCreated,true);
  const record=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
  const freshHash="af".repeat(32);
  assert.throws(()=>store({...record,statementHash:freshHash}),/already locked to a different statement/);
  assert.equal(existsSync(join(dir,freshHash+".json")),false);
  assert.equal(store(record),"existing");
  const statuses=listMainnetSettlementProgress(dir,{config,now:()=>now});
  assert.equal(statuses.length,1);
  assert.equal(statuses[0].stage,"prepared_only");
  assert.equal(statuses[0].statementHash,id);
  assert.equal(statuses[0].finalized,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 resident Mainnet worker persists and prepares each signed order without wallet submission",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-integrated-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const prepareRecord=statementHash=>queue.prepare(statementHash);
  const first=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,prepareRecord,now});
  assert.deepEqual(first,{ready:1,prepared:1,alreadyPrepared:0,rejected:0,mayBroadcast:false});
  const lock=queue.prepare(id);
  assert.equal(lock.blocked,true);
  assert.equal(lock.mayBroadcast,false);
  const repeated=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,prepareRecord,now});
  assert.equal(repeated.alreadyPrepared,1);
  assert.equal(repeated.rejected,0);
  const broken=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,prepareRecord:()=>({statementHash:id,networkGlobalId:-239,mayBroadcast:true,lockCreated:true}),now});
  assert.equal(broken.rejected,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 operating worker emits order-specific quorum progress without claiming chain settlement",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-status-"));
 try{
  const store=createMainnetRecordStore(dir);
  const status=createMainnetSettlementStatusSnapshot(dir,{config,now:()=>now});
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const statuses=[];
  const result=await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now,prepareRecord:hash=>{
   const prepared=queue.prepare(hash);
   statuses.push(status(hash));
   return prepared;
  }});
  assert.equal(result.prepared,1);
  assert.equal(statuses.length,1);
  assert.equal(statuses[0].orderId,"2");
  assert.equal(statuses[0].stage,"prepared_only");
  assert.equal(statuses[0].quorumVerified,true);
  assert.equal(statuses[0].submitted,false);
  assert.equal(statuses[0].finalized,false);
  assert.equal(statuses[0].mayBroadcast,false);
  assert.equal(statuses[0].maySign,false);
  const unchanged=status(id);
  assert.equal(unchanged.stage,"prepared_only");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet submission is disabled in current assembly-only production mode",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-submit-disabled-"));
 try{
  let called=false;
  assert.throws(()=>createMainnetSettlementSubmitter(dir,{
   config:{...config,mode:"mainnet-submit"},releaseApproved:false,
   executor:()=>{called=true;throw Error("should never execute");}
  }),/not released/);
  assert.throws(()=>createMainnetSettlementSubmitter(dir,{
   config,releaseApproved:true,
   executor:()=>{called=true;throw Error("should never execute");}
  }),/not released/);
  assert.equal(called,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 settlement progress distinguishes a wallet attempt from on-chain finality",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-vault-observer-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  const prepared=queue.prepare(id);
  const snapshot=createMainnetSettlementStatusSnapshot(dir,{config,now:()=>now});
  assert.equal(snapshot(id).stage,"prepared_only");
  const prefix=join(dir,"order-"+prepared.orderKey);
  writeFileSync(prefix+".submitting",JSON.stringify({
    networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
    orderId:prepared.orderId,statementHash:id,
    stage:"uncertain-submission",mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  assert.equal(snapshot(id).stage,"submission_uncertain");
  assert.equal(snapshot(id).submitted,false);
  writeFileSync(prefix+".vault-observed.json",JSON.stringify({
    networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
    orderId:prepared.orderId,statementHash:id,stage:"vault-observed-unfinalized",
    masterchainFinalized:false
  }),{flag:"wx",mode:0o600});
  const progress=snapshot(id);
  assert.equal(progress.stage,"vault_observed_unfinalized");
  assert.equal(progress.submitted,true);
  assert.equal(progress.finalized,false);
  assert.equal(progress.mayBroadcast,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet quorum progress publishes to the existing scoped reconciliation endpoint without finalizing",async()=>{
 const calls=[];
 const publish=createMainnetProgressPublisher({
  endpoint:"https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders",
  anonKey:"a".repeat(32),token:"b".repeat(48),
  fetcher:async (_url,request)=>{
   calls.push(JSON.parse(request.body));
   return {ok:true,json:async()=>({success:true,stage:"prepared_only",order_id:"2",
    maySign:false,mayBroadcast:false,finalized:false})};
  }
 });
 const progress={networkGlobalId:-239,marketplace,vault:"0:"+"22".repeat(32),
  orderId:"2",statementHash:id,stage:"prepared_only",quorumVerified:true,
  maySign:false,mayBroadcast:false,finalized:false};
 const response=await publish(progress);
 assert.equal(response.finalized,false);
 assert.equal(calls.length,1);
 assert.equal(calls[0].mode,"settlement_progress");
 assert.equal(calls[0].chain_order_id,"2");
 await assert.rejects(publish({...progress,finalized:true}),/Unsafe Mainnet/);
 await assert.rejects(publish({...progress,mayBroadcast:true}),/Unsafe Mainnet/);
});

test("S09 Mainnet progress accepts a newer persisted phase but refuses a downgrade",async()=>{
 const base={networkGlobalId:-239,marketplace,vault:"0:"+"22".repeat(32),
  orderId:"2",statementHash:id,stage:"prepared_only",quorumVerified:true,
  maySign:false,mayBroadcast:false,finalized:false};
 let stage="submission_uncertain";
 const publish=createMainnetProgressPublisher({
  endpoint:"https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders",
  anonKey:"a".repeat(32),token:"b".repeat(48),
  fetcher:async()=>({ok:true,json:async()=>({
   success:true,stage,order_id:"2",maySign:false,mayBroadcast:false,finalized:false
  })})
 });
 assert.equal((await publish(base)).stage,"submission_uncertain");
 stage="quorum_assembled";
 await assert.rejects(publish(base),/mirror rejected/);
});

test("S09 Mainnet settlement progress publisher refuses non-Supabase endpoints",()=>{
 assert.throws(()=>createMainnetProgressPublisher({
  endpoint:"https://attacker.example/functions/v1/admin-reconcile-v3-mainnet-orders",
  anonKey:"a".repeat(32),token:"b".repeat(48)
 }),/Unexpected Mainnet/);
});

test("S09 worker recovers already prepared Mainnet order progress after restart",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-progress-backlog-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  queue.prepare(id);
  const recovered=listMainnetSettlementProgress(dir,{config,now:()=>now});
  assert.equal(recovered.length,1);
  assert.equal(recovered[0].statementHash,id);
  assert.equal(recovered[0].stage,"prepared_only");
  assert.equal(recovered[0].mayBroadcast,false);
  assert.equal(recovered[0].finalized,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 resident Mainnet loop assembles 3/3 and mirrors durable order progress without broadcasting",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-full-cycle-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const published=[];
  const run=()=>synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),now,
   listProgress:()=>listMainnetSettlementProgress(dir,{config,now:()=>now}),
   publishProgress:async progress=>{published.push(progress);return {success:true};}
  });
  const first=await run();
  assert.equal(first.prepared,1);
  assert.equal(first.progressPublished,1);
  assert.equal(first.progressDelayed,0);
  assert.equal(first.orderProgress[0].stage,"prepared_only");
  assert.equal(first.mayBroadcast,false);
  assert.equal(published[0].mayBroadcast,false);
  const restarted=await run();
  assert.equal(restarted.alreadyPrepared,1);
  assert.equal(restarted.progressPublished,1);
  assert.equal(restarted.progressDelayed,0);
  assert.equal(restarted.mayBroadcast,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 locked Mainnet order still recovers during a signer relay outage without a second send",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-relay-outage-recovery-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  queue.prepare(id);
  const initial=listMainnetSettlementProgress(dir,{config,now:()=>now});
  assert.equal(initial.length,1);
  assert.equal(initial[0].stage,"prepared_only");
  const orderKey=createHash("sha256").update(JSON.stringify([-239,marketplace,"0:"+"22".repeat(32),"2"])).digest("hex");
  writeFileSync(join(dir,"order-"+orderKey+".submitting"),JSON.stringify({
   networkGlobalId:-239,marketplace,vault:"0:"+"22".repeat(32),orderId:"2",
   statementHash:id,startedAt:Date.now(),stage:"uncertain-submission",
   mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  let recovered=0,published=0,walletCalls=0;
  const result=await synchronizeMainnetSettlementCycle({
   config,relayCall:async()=>{throw Error("relay temporarily offline");},
   saveRecord:store,prepareRecord:hash=>queue.prepare(hash),now,
   listProgress:()=>listMainnetSettlementProgress(dir,{config,now:()=>now}),
   publishProgress:async()=>{published++;return {success:true};},
   recoverUncertain:async hash=>{
    assert.equal(hash,id);
    recovered++;
    return {stage:"vault_observed_unfinalized",finalized:false,mayBroadcast:false};
   }
  });
  assert.equal(result.rejected,1);
  assert.equal(result.recovered,1);
  assert.equal(result.progressPublished,1);
  assert.equal(result.submitted,0);
  assert.equal(result.mayBroadcast,false);
  assert.equal(recovered,1);
  assert.equal(published,1);
  assert.equal(walletCalls,0);
  assert.equal(result.orderProgress[0].stage,"submission_uncertain");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet settlement cycle preserves orders when progress database is temporarily unavailable",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-delayed-progress-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const result=await synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),now,
   listProgress:()=>listMainnetSettlementProgress(dir,{config,now:()=>now}),
   publishProgress:async()=>{throw Error("temporarily offline");}
  });
  assert.equal(result.prepared,1);
  assert.equal(result.progressPublished,0);
  assert.equal(result.progressDelayed,1);
  assert.equal(result.orderProgress[0].stage,"prepared_only");
  assert.equal(result.mayBroadcast,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet worker refuses submission without separate production release",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-submit-disabled-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  let attempted=0;
  await assert.rejects(synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:()=>[],submitPrepared:()=>{attempted++;},
   releaseApproved:false
  }),/explicit release/);
  assert.equal(attempted,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 released worker submits only prepared orders and mirrors resulting unfinalized progress",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-submit-cycle-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const snapshots=()=>listMainnetSettlementProgress(dir,{config,now:()=>now});
  const submitted=[];
  const published=[];
  const result=await synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:snapshots,releaseApproved:true,
   submitPrepared:hash=>{
    submitted.push(hash);
    const original=snapshots()[0];
    assert.equal(original.stage,"prepared_only");
    const record=JSON.parse(readFileSync(join(dir,hash+".json"),"utf8"));
    const checked=inspectMainnetPreparedRecord(record,config,now);
    const prefix=join(dir,"order-"+checked.orderKey);
    writeFileSync(prefix+".submitting",JSON.stringify({
     networkGlobalId:-239,marketplace:checked.marketplace,
     vault:checked.vault,orderId:checked.orderId,
     statementHash:hash,stage:"uncertain-submission",mayBroadcast:false
    }),{flag:"wx",mode:0o600});
    return {submitted:false};
   },
   publishProgress:async state=>{
    published.push(state.stage);
    return {success:true,order_id:state.orderId,stage:state.stage,
     finalized:false,maySign:false,mayBroadcast:false};
   }
  });
  assert.deepEqual(submitted,[id]);
  assert.equal(result.submitted,0);
  assert.equal(result.submissionUncertain,1);
  assert.deepEqual(published,["prepared_only","submission_uncertain"]);
  assert.equal(result.orderProgress[0].finalized,false);
  assert.equal(result.mayBroadcast,false);
  const again=await synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:snapshots,releaseApproved:true,
   submitPrepared:()=>{throw Error("must not resubmit an uncertain order");}
  });
  assert.equal(again.submitted,0);
  assert.equal(again.orderProgress[0].stage,"submission_uncertain");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 counts only an explicitly observed Mainnet receipt and awaits submitter",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-observed-submission-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const snapshots=()=>listMainnetSettlementProgress(dir,{config,now:()=>now});
  let calls=0;
  const result=await synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:snapshots,releaseApproved:true,
   submitPrepared:async hash=>{
    calls++;
    assert.equal(hash,id);
    const prepared=snapshots()[0];
    assert.equal(prepared.stage,"prepared_only");
    const record=JSON.parse(readFileSync(join(dir,hash+".json"),"utf8"));
    const checked=inspectMainnetPreparedRecord(record,config,now);
    const prefix=join(dir,"order-"+checked.orderKey);
    writeFileSync(prefix+".submitting",JSON.stringify({
     networkGlobalId:-239,marketplace:checked.marketplace,vault:checked.vault,
     orderId:checked.orderId,statementHash:hash,
     stage:"uncertain-submission",mayBroadcast:false
    }),{flag:"wx",mode:0o600});
    writeFileSync(prefix+".vault-observed.json",JSON.stringify({
     networkGlobalId:-239,marketplace:checked.marketplace,vault:checked.vault,
     orderId:checked.orderId,statementHash:hash,stage:"vault-observed-unfinalized",
     masterchainFinalized:false
    }),{flag:"wx",mode:0o600});
    return {networkGlobalId:-239,statementHash:hash,submitted:true,masterchainFinalized:false};
   },
   publishProgress:async state=>({
    success:true,order_id:state.orderId,stage:state.stage,
    finalized:false,maySign:false,mayBroadcast:false
   })
  });
  assert.equal(calls,1);
  assert.equal(result.submitted,1);
  assert.equal(result.submissionUncertain,0);
  assert.equal(result.orderProgress[0].finalized,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 expired signed order retains historic Vault progress but cannot be resubmitted",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-progress-expired-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  const prepared=queue.prepare(id);
  const prefix=join(dir,"order-"+prepared.orderKey);
  writeFileSync(prefix+".submitting",JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,
   stage:"uncertain-submission",mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  writeFileSync(prefix+".vault-observed.json",JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,
   stage:"vault-observed-unfinalized",masterchainFinalized:false
  }),{flag:"wx",mode:0o600});
  const expiredAt=now+3600;
  const recovered=listMainnetSettlementProgress(dir,{config,now:()=>expiredAt});
  assert.equal(recovered.length,1);
  assert.equal(recovered[0].stage,"vault_observed_unfinalized");
  assert.equal(recovered[0].finalized,false);
  assert.equal(recovered[0].mayBroadcast,false);
  assert.equal(recovered[0].statementHash,id);
  const old=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
  assert.throws(()=>inspectMainnetPreparedRecord(old,config,expiredAt),/expires|validity/i);
  assert.throws(()=>createMainnetSubmissionQueue(dir,{config,now:()=>expiredAt}).prepare(id),
   /expires|validity/i);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 expired unsigned observation is never mistaken for finality",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-expired-uncertain-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  const prepared=queue.prepare(id);
  writeFileSync(join(dir,"order-"+prepared.orderKey+".submitting"),JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,
   stage:"uncertain-submission",mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  const recovered=listMainnetSettlementProgress(dir,{config,now:()=>now+3600});
  assert.equal(recovered.length,1);
  assert.equal(recovered[0].stage,"submission_uncertain");
  assert.equal(recovered[0].submitted,false);
  assert.equal(recovered[0].finalized,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 uncertain Mainnet settlement can recover only a signed order's read-only Vault observation",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-uncertain-recovery-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  const prepared=queue.prepare(id);
  writeFileSync(join(dir,"order-"+prepared.orderKey+".submitting"),JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,stage:"uncertain-submission",mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  let observed=0;
  const observeVault=async identity=>{
   observed++;
   assert.equal(identity.principal,"200000000");
   assert.equal(identity.operationId,"1");
   assert.equal(identity.queryId,"1");
   assert.equal(identity.networkGlobalId,-239);
   return {...identity,vaultStatus:3,vaultInFlight:"0",
    vaultPaid:identity.principal,vaultPrincipal:identity.principal,
    vaultOperationId:identity.operationId,
    vaultQueryId:identity.queryId,
    vaultDispatchMessageHash:identity.dispatchTemplateHash,masterchainFinalized:false};
  };
  const recover=()=>recoverMainnetUncertainSettlement(dir,{
   config,statementHash:id,observeVault,now:()=>now+3600
  });
  const result=await recover();
  assert.equal(result.recovered,true);
  assert.equal(result.finalized,false);
  assert.equal(result.mayBroadcast,false);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now+3600})[0].stage,
   "vault_observed_unfinalized");
  assert.equal((await recover()).recovered,false);
  assert.equal(observed,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet recovery never accepts mismatched Vault values or resends locked transactions",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-uncertain-reject-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const prepared=queue.prepare(id);
  writeFileSync(join(dir,"order-"+prepared.orderKey+".submitting"),JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,stage:"uncertain-submission",mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  let checked=0;
  const run=()=>recoverMainnetUncertainSettlement(dir,{config,statementHash:id,
   observeVault:async identity=>{
    checked++;
    return {...identity,vaultStatus:3,vaultInFlight:"0",
     vaultPaid:"1",vaultPrincipal:identity.principal,
     vaultOperationId:identity.operationId,
     vaultQueryId:identity.queryId,
     vaultDispatchMessageHash:identity.dispatchTemplateHash,masterchainFinalized:false};
   },now:()=>now+3600});
  await assert.rejects(run(),/not bound/);
  assert.equal(checked,1);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now+3600})[0].stage,
   "submission_uncertain");
  assert.equal(prepared.mayBroadcast,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet Vault observer validates every getter without broadcasting",async()=>{
 const values={
  reserveVaultStatusV3:"3",reserveVaultPrincipalV3:"200000000",
  reserveVaultInFlightV3:"0",reserveVaultPaidV3:"200000000",reserveVaultOperationV3:"1",
  reserveVaultQueryV3:"1",reserveVaultDispatchMessageHashV3:"0x"+ "88".repeat(32)
 };
 let calls=0;
 const observe=createMainnetVaultSettlementObserver({apiKey:"test-api-key",
  fetcher:async (url,req)=>{
   assert.equal(url,"https://toncenter.com/api/v3/runGetMethod");
   assert.equal(req.method,"POST");
   assert.equal(req.redirect,"error");
   const arg=JSON.parse(req.body);
   assert.equal(arg.address,"0:"+"22".repeat(32));
   assert.deepEqual(arg.stack,[]);
   calls++;
   return {ok:true,json:async()=>({exit_code:0,stack:[{type:"num",value:values[arg.method]}]})};
  }
 });
 const identity={networkGlobalId:-239,marketplace,
  vault:"0:"+"22".repeat(32),orderId:"2",principal:"200000000",
  operationId:"1",queryId:"1",dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),statementHash:id};
 const seen=await observe(identity);
 assert.equal(calls,14);
 assert.equal(seen.vaultStatus,3);
 assert.equal(seen.vaultPaid,identity.principal);
 assert.equal(seen.vaultPrincipal,identity.principal);
 assert.equal(seen.vaultDispatchMessageHash,identity.dispatchTemplateHash);
 assert.notEqual(seen.vaultDispatchMessageHash,identity.dispatchMessageHash);
 assert.equal(seen.masterchainFinalized,false);
});

test("S09 Mainnet observer refuses inconsistent getter snapshots rather than reporting a settlement",async()=>{
 let calls=0;
 const observe=createMainnetVaultSettlementObserver({apiKey:"test-api-key",
  fetcher:async (_url,req)=>{
   calls++;
   const method=JSON.parse(req.body).method;
   const base={
    reserveVaultStatusV3:"3",reserveVaultPrincipalV3:"200000000",
    reserveVaultInFlightV3:"0",reserveVaultPaidV3:"200000000",reserveVaultOperationV3:"1",
    reserveVaultQueryV3:"1",
    reserveVaultDispatchMessageHashV3:"0x"+"88".repeat(32)
   };
   if(calls>7 && method==="reserveVaultPaidV3")base[method]="200000001";
   return {ok:true,json:async()=>({exit_code:0,stack:[{type:"num",value:base[method]}]})};
  }
 });
 const identity={networkGlobalId:-239,marketplace,
  vault:"0:"+"22".repeat(32),orderId:"2",principal:"200000000",
  operationId:"1",queryId:"1",dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),statementHash:id};
 await assert.rejects(observe(identity),/state changed/);
 assert.equal(calls,14);
});

test("S09 Mainnet recovery refuses paid Vault state with mismatched locked principal",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-principal-mismatch-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const prepared=queue.prepare(id);
  writeFileSync(join(dir,"order-"+prepared.orderKey+".submitting"),JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,stage:"uncertain-submission",
   mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  await assert.rejects(recoverMainnetUncertainSettlement(dir,{
   config,statementHash:id,now:()=>now+3600,
   observeVault:async identity=>({...identity,
    vaultStatus:3,vaultPrincipal:"1",vaultPaid:identity.principal,
    vaultInFlight:"0",vaultOperationId:identity.operationId,
    vaultQueryId:identity.queryId,
    vaultDispatchMessageHash:identity.dispatchTemplateHash,
    masterchainFinalized:false})
  }),/not bound/);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now+3600})[0].stage,
   "submission_uncertain");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 expired prepared Mainnet statement is not reported as a wallet submission",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-expired-prepared-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  queue.prepare(id);
  const run=await synchronizeMainnetSettlementCycle({
   config,relayCall:async path=>path==="/ready"?{tasks:[]}:Promise.reject(Error("Unexpected relay")),
   saveRecord:store,now:now+3600,listProgress:()=>listMainnetSettlementProgress(dir,{config,now:()=>now+3600}),
   releaseApproved:true,submitPrepared:()=>{throw Error("Mainnet settlement record expires too soon");},
   publishProgress:async state=>({
    success:true,order_id:state.orderId,stage:state.stage,
    finalized:false,maySign:false,mayBroadcast:false
   })
  });
  assert.equal(run.expiredPrepared,1);
  assert.equal(run.submissionUncertain,0);
  assert.equal(run.submitted,0);
  assert.equal(run.orderProgress[0].stage,"prepared_only");
  assert.equal(run.mayBroadcast,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet Marketplace getter resolves canonical per-order Vault",async()=>{
 const vault="0:"+"22".repeat(32);
 const boc=beginCell().storeAddress(Address.parse(vault)).endCell().toBoc().toString("base64");
 const calls=[];
 const lookup=createMainnetOrderVaultResolver({apiKey:"key-"+"x".repeat(32),
  fetcher:async(url,options)=>{
   calls.push({url,body:JSON.parse(options.body)});
   return {ok:true,json:async()=>({exit_code:0,stack:[{type:"slice",value:boc}]})};
  }
 });
 const input={networkGlobalId:-239,marketplace,orderId:"2",vault};
 assert.deepEqual(await lookup(input),{...input,matched:true});
 const tupleLookup=createMainnetOrderVaultResolver({apiKey:"key-"+"x".repeat(32),
  fetcher:async()=>({ok:true,json:async()=>({ok:true,result:{exit_code:0,
   stack:[["tvm.Slice",{bytes:boc}]]}})})});
 assert.deepEqual(await tupleLookup(input),{...input,matched:true});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,"https://toncenter.com/api/v3/runGetMethod");
 assert.deepEqual(calls[0].body,{address:marketplace,method:"marketplaceReserveVaultV3",
  stack:[{type:"num",value:"2"}]});
 await assert.rejects(lookup({...input,vault:"0:"+"99".repeat(32)}),/differs/);
 await assert.rejects(lookup({...input,networkGlobalId:-3}),/Unpinned/);
 await assert.rejects(lookup({...input,orderId:"18446744073709551616"}),/Unpinned/);
 const invalid=createMainnetOrderVaultResolver({apiKey:"key-"+"x".repeat(32),
  fetcher:async()=>({ok:true,json:async()=>({exit_code:0,stack:[{type:"num",value:"0"}]})})});
 await assert.rejects(invalid(input),/Invalid/);
});

test("S09 submitter checks order Vault before wallet execution and irreversible lock",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-vault-binding-reject-"));
 try{
  const store=createMainnetRecordStore(dir);
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  queue.prepare(id);
  const binary=join(dir,"acton");
  writeFileSync(binary,"#!/bin/sh\nexit 0\n",{mode:0o700});
  chmodSync(binary,0o700);
  let executed=0;
  const production={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32),
   vault:"0:"+"ff".repeat(32)};
  const submit=createMainnetSettlementSubmitter(dir,{
   config:production,actonBinary:binary,authorizedSender:production.owner,
   releaseApproved:true,now:()=>now,
   resolveOrderVault:async identity=>({...identity,matched:false}),
   verifyMainnetEvidence:async()=>{throw Error("evidence should not be checked");},
   observeVault:async()=>{throw Error("observer must not run");},
   executor:()=>{executed++;return "S09_MAINNET_VAULT_SETTLEMENT_OBSERVED";}
  });
  await assert.rejects(submit(id),/binding not verified/);
  assert.equal(executed,0);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now})[0].stage,"prepared_only");
  assert.throws(()=>createMainnetSettlementSubmitter(dir,{
   config:production,actonBinary:binary,authorizedSender:production.owner,
   releaseApproved:true,observeVault:async()=>{}
  }),/requires live per-order/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet submitter cannot send without independently authenticated transaction finality",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-finality-gate-"));
 try{
  const store=createMainnetRecordStore(dir);
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  queue.prepare(id);
  const executable=join(dir,"acton");
  writeFileSync(executable,"#!/bin/sh\nexit 0\n",{mode:0o700});
  chmodSync(executable,0o700);
  const params={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32)};
  let attempted=0,evidenceChecks=0;
  const args={
   config:params,actonBinary:executable,authorizedSender:params.owner,
   releaseApproved:true,now:()=>now,currentTime:()=>now,
   resolveOrderVault:async identity=>({...identity,matched:true}),
   observeVault:async()=>{throw Error("Vault observer must not run");},
   executor:()=>{attempted++;throw Error("wallet should not run");}
  };
  assert.throws(()=>createMainnetSettlementSubmitter(dir,args),/requires independently authenticated transaction finality/);
  const submit=createMainnetSettlementSubmitter(dir,{
   ...args,verifyMainnetEvidence:async identity=>{
    evidenceChecks++;
    assert.equal(identity.epoch,config.epoch);
    return {...identity,masterchainProofVerified:true,
     shardTransactionIncluded:true,currentVaultStateAuthenticated:false,
     statementReceiptsBound:true,maySign:false,mayBroadcast:false};
   }
  });
  await assert.rejects(submit(id),/lacks authenticated finality/);
  assert.equal(evidenceChecks,1);
  assert.equal(attempted,0);
  assert.equal(existsSync(join(dir,"order-"+createHash("sha256").update(JSON.stringify([-239,marketplace,"0:"+"22".repeat(32),"2"])).digest("hex")+".submitting")),false);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now})[0].stage,"prepared_only");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet submitter never treats Acton stdout alone as Vault confirmation",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-submit-observation-"));
 try{
  const store=createMainnetRecordStore(dir);
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  queue.prepare(id);
  const executable=join(dir,"acton");
  writeFileSync(executable,"#!/bin/sh\nexit 0\n",{mode:0o700});
  chmodSync(executable,0o700);
  const params={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32),
   vault:"0:"+"22".repeat(32)};
  const sender=params.owner;
  let executions=0;
  const submit=createMainnetSettlementSubmitter(dir,{
   config:params,actonBinary:executable,authorizedSender:sender,
   releaseApproved:true,now:()=>now,currentTime:()=>now,
   resolveOrderVault:async identity=>({...identity,matched:true}),
   verifyMainnetEvidence:async identity=>({...identity,masterchainProofVerified:true,
    shardTransactionIncluded:true,currentVaultStateAuthenticated:true,
    statementReceiptsBound:true,actionPreimageVerified:true,maySign:false,mayBroadcast:false}),
   executor:()=>{executions++;return "S09_MAINNET_VAULT_SETTLEMENT_OBSERVED";},
   observeVault:async identity=>({...identity,
    vaultStatus:2,vaultPrincipal:identity.principal,
    vaultPaid:"0",vaultInFlight:identity.principal,
    vaultOperationId:identity.operationId,vaultQueryId:identity.queryId,
    vaultDispatchMessageHash:identity.dispatchTemplateHash,
    masterchainFinalized:false})
  });
  await assert.rejects(submit(id),/not bound/);
  assert.equal(executions,1);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now})[0].stage,
   "submission_uncertain");
  await assert.rejects(submit(id),/EEXIST/);
  assert.equal(executions,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet submitter records unfinalized Vault status only after read-only corroboration",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-submit-corroborated-"));
 try{
  const store=createMainnetRecordStore(dir);
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  queue.prepare(id);
  const executable=join(dir,"acton");
  writeFileSync(executable,"#!/bin/sh\nexit 0\n",{mode:0o700});
  chmodSync(executable,0o700);
  const params={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32),
   vault:"0:"+"22".repeat(32)};
  let observations=0;
  const submit=createMainnetSettlementSubmitter(dir,{
   config:params,actonBinary:executable,authorizedSender:params.owner,
   releaseApproved:true,now:()=>now,currentTime:()=>now,
   resolveOrderVault:async identity=>({...identity,matched:true}),
   verifyMainnetEvidence:async identity=>({...identity,masterchainProofVerified:true,
    shardTransactionIncluded:true,currentVaultStateAuthenticated:true,
    statementReceiptsBound:true,actionPreimageVerified:true,maySign:false,mayBroadcast:false}),
   executor:()=> "S09_MAINNET_VAULT_SETTLEMENT_OBSERVED",
   observeVault:async identity=>{
    observations++;
    return {...identity,vaultStatus:3,vaultPrincipal:identity.principal,
     vaultPaid:identity.principal,vaultInFlight:"0",
     vaultOperationId:identity.operationId,vaultQueryId:identity.queryId,
     vaultDispatchMessageHash:identity.dispatchTemplateHash,
     masterchainFinalized:false};
   }
  });
  const receipt=await submit(id);
  assert.equal(receipt.submitted,true);
  assert.equal(receipt.masterchainFinalized,false);
  assert.equal(observations,1);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now})[0].stage,
   "vault_observed_unfinalized");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 refuses wallet execution if statement expires during slow Mainnet proof",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-send-expiry-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  assert.equal((await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now})).prepared,1);
  queue.prepare(id);
  const executable=join(dir,"acton");
  writeFileSync(executable,"#!/bin/sh\\nexit 0\\n",{mode:0o700});
  chmodSync(executable,0o700);
  const params={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32)};
  let executed=0;
  const submit=createMainnetSettlementSubmitter(dir,{
   config:params,actonBinary:executable,authorizedSender:params.owner,
   releaseApproved:true,now:()=>now,currentTime:()=>now+3600,
   resolveOrderVault:async identity=>({...identity,matched:true}),
   verifyMainnetEvidence:async identity=>({...identity,
    masterchainProofVerified:true,shardTransactionIncluded:true,
    currentVaultStateAuthenticated:true,statementReceiptsBound:true,
    actionPreimageVerified:true,maySign:false,mayBroadcast:false}),
   executor:()=>{executed++;throw Error("Expired proof must never reach wallet");},
   observeVault:async()=>{throw Error("Vault observer must not run");}
  });
  await assert.rejects(submit(id),/outside short testnet validity window|expired before wallet execution/i);
  assert.equal(executed,0);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now})[0].stage,"prepared_only");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 released Mainnet submitter rejects missing observer before any wallet attempt",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-no-observer-"));
 try{
  const executable=join(dir,"acton");
  writeFileSync(executable,"#!/bin/sh\nexit 0\n",{mode:0o700});
  chmodSync(executable,0o700);
  const params={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32),
   vault:"0:"+"22".repeat(32)};
  let calls=0;
  assert.throws(()=>createMainnetSettlementSubmitter(dir,{
   config:params,actonBinary:executable,authorizedSender:params.owner,
   releaseApproved:true,executor:()=>{calls++;return "S09_MAINNET_VAULT_SETTLEMENT_OBSERVED";}
  }),/requires configured Vault observer/);
  assert.equal(calls,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 worker rejects unpersisted Mainnet receipt as a confirmed submission",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-false-submission-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const snapshots=()=>listMainnetSettlementProgress(dir,{config,now:()=>now});
  const result=await synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:snapshots,releaseApproved:true,
   submitPrepared:async hash=>({
    networkGlobalId:-239,statementHash:hash,submitted:true,masterchainFinalized:false
   }),
   publishProgress:async state=>({
    success:true,order_id:state.orderId,stage:state.stage,
    finalized:false,maySign:false,mayBroadcast:false
   })
  });
  assert.equal(result.submitted,0);
  assert.equal(result.submissionUncertain,1);
  assert.equal(result.orderProgress[0].stage,"prepared_only");
  assert.equal(result.orderProgress[0].finalized,false);
  assert.equal(result.mayBroadcast,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 single-order settlement keeps full production gate closed",()=>{
 const scoped={settlementSubmitApproved:true,s09AcceptancePassed:false,
  mainnetReleaseApproved:false,s09SingleOrderSettlementApproved:true,
  restrictedOrderId:"1",progressPublisherReady:true,vaultObserverReady:true};
 assert.equal(assertMainnetSettlementProductionRelease(scoped),true);
 assert.throws(()=>assertMainnetSettlementProductionRelease({
  ...scoped,restrictedOrderId:"2"
 }),/restricted one-order approval/);
 assert.throws(()=>assertMainnetSettlementProductionRelease({
  ...scoped,s09SingleOrderSettlementApproved:false
 }),/restricted one-order approval/);
 assert.throws(()=>assertMainnetSettlementProductionRelease({
  ...scoped,progressPublisherReady:false
 }),/progress synchronization/);
});

test("S09 restricted settlement cycle never broadcasts an unrelated order",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-scoped-s09-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  let attempts=0;
  const result=await synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:()=>listMainnetSettlementProgress(dir,{config,now:()=>now}),
   releaseApproved:true,restrictedOrderId:"1",
   submitPrepared:async()=>{attempts++;throw Error("Unrelated order must not be submitted");},
   publishProgress:async()=>{throw Error("Unrelated order must not be published for submission");}
  });
  assert.equal(attempts,0);
  assert.equal(result.submitted,0);
  assert.equal(result.submissionUncertain,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 production Mainnet settlement requires acceptance and buyer order synchronization",()=>{
 const ready={settlementSubmitApproved:true,s09AcceptancePassed:true,
  mainnetReleaseApproved:true,progressPublisherReady:true,vaultObserverReady:true};
 assert.equal(assertMainnetSettlementProductionRelease(ready),true);
 assert.equal(assertMainnetSettlementProductionRelease({
  ...ready,settlementSubmitApproved:false
 }),false);
 for(const field of ["s09AcceptancePassed","mainnetReleaseApproved",
  "progressPublisherReady","vaultObserverReady"]){
  assert.throws(()=>assertMainnetSettlementProductionRelease({
   ...ready,[field]:false
  }),/Mainnet settlement submission requires/);
 }
 assert.equal(assertMainnetSettlementProductionRelease(),false);
});

test("S09 Mainnet wallet execution requires current Supabase prepared-order acknowledgement",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-pre-submit-sync-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const snapshots=()=>listMainnetSettlementProgress(dir,{config,now:()=>now});
  let sends=0;
  const run=publishProgress=>synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:snapshots,releaseApproved:true,
   submitPrepared:()=>{sends++;throw Error("No Mainnet wallet send expected");},
   publishProgress
  });
  const missing=await run(null);
  assert.equal(missing.submissionBlockedBySync,1);
  assert.equal(missing.submitted,0);
  const lagging=await run(async state=>({
   success:true,order_id:state.orderId,stage:"quorum_assembled",
   finalized:false,maySign:false,mayBroadcast:false
  }));
  assert.equal(lagging.submissionBlockedBySync,1);
  for(const stage of ["submission_uncertain","vault_observed_unfinalized"]){
   const alreadyAdvanced=await run(async state=>({
    success:true,order_id:state.orderId,stage,
    finalized:false,maySign:false,mayBroadcast:false
   }));
   assert.equal(alreadyAdvanced.submissionBlockedBySync,1);
   assert.equal(alreadyAdvanced.submissionUncertain,0);
   assert.equal(alreadyAdvanced.submitted,0);
  }
  const offline=await run(async()=>{throw Error("Mainnet order index unavailable");});
  assert.equal(offline.submissionBlockedBySync,1);
  assert.equal(sends,0);
  assert.equal(snapshots()[0].stage,"prepared_only");
 }finally{rmSync(dir,{recursive:true,force:true});}
});


test("S09 staged remote credentials never imply release; scoped acceptance still permits order 1 only",()=>{
 assert.equal(mainnetS09SubmissionOrderRestriction({remoteConfigured:true}),null);
 assert.equal(mainnetS09SubmissionOrderRestriction({remoteConfigured:true,globallyApproved:true}),null);
 assert.equal(mainnetS09SubmissionOrderRestriction({remoteConfigured:true,scopedApproved:true}),"1");
 assert.equal(mainnetS09SubmissionOrderRestriction({remoteConfigured:false,scopedApproved:true}),"1");
 assert.equal(mainnetS09SubmissionOrderRestriction({remoteConfigured:false,globallyApproved:true}),null);
 assert.equal(mainnetS09SubmissionOrderRestriction(),null);
 assert.throws(()=>mainnetS09SubmissionOrderRestriction({remoteConfigured:"true"}),/sender capability/);
 assert.equal(assertMainnetSettlementProductionRelease({
  settlementSubmitApproved:false,
  progressPublisherReady:true,
  vaultObserverReady:true,
  restrictedOrderId:mainnetS09SubmissionOrderRestriction({remoteConfigured:true,scopedApproved:true})
 }),false);
});

test("S09 busy wallet lane does not consume per-order irreversible submission lock",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-serial-wallet-busy-"));
 try{
  const store=createMainnetRecordStore(dir);
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  queue.prepare(id);
  const production={...config,mode:"mainnet-submit",owner:"0:"+"99".repeat(32)};
  let probes=0,sends=0;
  const remoteSubmit=async()=>{sends++;throw Error("Never send a busy wallet");};
  remoteSubmit.preflight=async()=>{probes++;return false;};
  const submit=createMainnetSettlementSubmitter(dir,{
   config:production,authorizedSender:production.owner,
   releaseApproved:true,now:()=>now,currentTime:()=>now,
   remoteSubmit,
   resolveOrderVault:async identity=>({...identity,matched:true}),
   verifyMainnetEvidence:async identity=>({...identity,
    masterchainProofVerified:true,shardTransactionIncluded:true,
    currentVaultStateAuthenticated:true,statementReceiptsBound:true,
    actionPreimageVerified:true,maySign:false,mayBroadcast:false}),
   observeVault:async()=>{throw Error("No observer needed for blocked preflight");}
  });
  await assert.rejects(submit(id),/wallet lane busy/);
  await assert.rejects(submit(id),/wallet lane busy/);
  assert.equal(probes,2);
  assert.equal(sends,0);
  assert.equal(listMainnetSettlementProgress(dir,{config,now:()=>now})[0].stage,
   "prepared_only");
  const orderKey=createHash("sha256").update(JSON.stringify([
   -239,marketplace,"0:"+"22".repeat(32),"2"
  ])).digest("hex");
  assert.equal(existsSync(join(dir,"order-"+orderKey+".submitting")),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 resident cycle defers a busy Mainnet wallet lane without classifying a broadcast",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-cycle-wallet-lane-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  const snapshots=()=>listMainnetSettlementProgress(dir,{config,now:()=>now});
  let attempted=0;
  const run=()=>synchronizeMainnetSettlementCycle({
   config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),
   now,listProgress:snapshots,releaseApproved:true,
   publishProgress:async state=>({
    success:true,order_id:state.orderId,stage:state.stage,
    finalized:false,maySign:false,mayBroadcast:false
   }),
   submitPrepared:async()=>{
    attempted++;
    throw Error("Mainnet V5R1 wallet lane busy; no local submission attempted");
   }
  });
  const first=await run();
  assert.equal(first.submissionDeferredWalletBusy,1);
  assert.equal(first.submissionUncertain,0);
  assert.equal(first.submitted,0);
  assert.equal(first.orderProgress[0].stage,"prepared_only");
  assert.equal(first.mayBroadcast,false);
  const second=await run();
  assert.equal(second.submissionDeferredWalletBusy,1);
  assert.equal(second.submissionUncertain,0);
  assert.equal(second.orderProgress[0].stage,"prepared_only");
  assert.equal(attempted,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});


test("S09 expired never-submitted preparation rotates to fresh verified 3/3 but attempted orders stay locked",async()=>{
 for(const attempted of [false,true]){
  const dir=mkdtempSync(join(tmpdir(),"mainnet-expired-preparation-"));
  try{
   let clock=now;
   const store=createMainnetRecordStore(dir,{config,now:()=>clock});
   const queue=createMainnetSubmissionQueue(dir,{config,now:()=>clock});
   await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,prepareRecord:hash=>queue.prepare(hash),now});
   const old=JSON.parse(readFileSync(join(dir,id+".json"),"utf8"));
   const checked=inspectMainnetPreparedRecord(old,config,now);
   const prefix=join(dir,"order-"+checked.orderKey);
   if(attempted)writeFileSync(prefix+".submitting",JSON.stringify({
    networkGlobalId:-239,marketplace:checked.marketplace,vault:checked.vault,
    orderId:checked.orderId,statementHash:id,stage:"uncertain-submission",mayBroadcast:false
   }),{mode:0o600});
   const next=buildV3SettlementStatement({...statementFields,expiresAt:now+600});
   const nextHash=next.hash().toString("hex");
   const nextPackets=seeds.map((seed,i)=>signApprovedStatement(next,nextHash,i,seed));
   const nextReply={statementHash:nextHash,statementBoc:next.toBoc().toString("base64"),
    signatureBundleBoc:aggregateQuorum(next,keys,nextPackets).toBoc().toString("base64")};
   const nextRelay=async path=>path==="/ready"?{tasks:[{id:nextHash}]}:nextReply;
   clock=now+100;
   assert.equal((await assembleMainnetReadyOnce({config,relayCall:nextRelay,saveRecord:store,
    prepareRecord:hash=>queue.prepare(hash),now:clock})).rejected,1);
   clock=now+301;
   const result=await assembleMainnetReadyOnce({config,relayCall:nextRelay,saveRecord:store,
    prepareRecord:hash=>queue.prepare(hash),now:clock});
   assert.equal(result.rejected,attempted?1:0);
   assert.equal(JSON.parse(readFileSync(prefix+".preparing","utf8")).statementHash,attempted?id:nextHash);
   assert.equal(existsSync(prefix+".retired-"+id+".json"),!attempted);
   assert.equal(existsSync(join(dir,id+".json")),true);
   assert.equal(existsSync(prefix+".submitting"),attempted);
   if(!attempted){
    const snapshots=listMainnetSettlementProgress(dir,{config,now:()=>clock});
    assert.equal(snapshots.length,1);
    assert.equal(snapshots[0].statementHash,nextHash);
    let sent;
    const publish=createMainnetProgressPublisher({out:dir,
     endpoint:"https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders",
     anonKey:"a".repeat(32),token:"b".repeat(32),
     fetcher:async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({
      success:true,order_id:"2",stage:"prepared_only",finalized:false,maySign:false,mayBroadcast:false})};}});
    await publish(snapshots[0]);
    assert.deepEqual(sent.expired_statement_bocs,[old.statementBoc]);
   }
  }finally{rmSync(dir,{recursive:true,force:true});}
 }
});

test("S09 read-only recovery rejects actual message hash in place of Vault template commitment",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-template-recovery-"));
 try{
  const store=createMainnetRecordStore(dir);
  const queue=createMainnetSubmissionQueue(dir,{config,now:()=>now});
  await assembleMainnetReadyOnce({config,relayCall,saveRecord:store,now});
  const prepared=queue.prepare(id);
  const prefix=join(dir,"order-"+prepared.orderKey);
  writeFileSync(prefix+".submitting",JSON.stringify({
   networkGlobalId:-239,marketplace:prepared.marketplace,vault:prepared.vault,
   orderId:prepared.orderId,statementHash:id,stage:"uncertain-submission",mayBroadcast:false
  }),{flag:"wx",mode:0o600});
  const recover=actual=>recoverMainnetUncertainSettlement(dir,{config,statementHash:id,
   now:()=>now+3600,observeVault:async identity=>({...identity,
    vaultStatus:3,vaultPrincipal:identity.principal,vaultPaid:identity.principal,
    vaultInFlight:"0",vaultOperationId:identity.operationId,vaultQueryId:identity.queryId,
    vaultDispatchMessageHash:actual?identity.dispatchMessageHash:identity.dispatchTemplateHash,
    masterchainFinalized:false})});
  await assert.rejects(recover(true),/not bound/);
  assert.equal(existsSync(prefix+".vault-observed.json"),false);
  assert.equal((await recover(false)).stage,"vault_observed_unfinalized");
  assert.equal(existsSync(prefix+".submitting"),true);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("V4 runtime isolates relay and state from V3",async()=>{
 const {mainnetRuntime,assertMainnetRuntimeVersion,assertV4StagePaths,V4_MARKETPLACE}=await import("./v4-mainnet-runtime.mjs");
 const legacy=mainnetRuntime(marketplace),v4=mainnetRuntime(V4_MARKETPLACE);
 assert.equal(legacy.port,8788);assert.equal(v4.port,8789);
 assert.notEqual(v4.state,legacy.state);assert.notEqual(v4.etc,legacy.etc);
 assert.throws(()=>assertMainnetRuntimeVersion(V4_MARKETPLACE,"v3-mainnet"),/version mismatch/);
 assert.throws(()=>assertMainnetRuntimeVersion(marketplace,"v4-mainnet"),/version mismatch/);
 assert.throws(()=>assertV4StagePaths(v4,legacy.etc+"settlement/config.json",legacy.state+"settlement"),/isolated/);
 assert.doesNotThrow(()=>assertV4StagePaths(v4,v4.etc+"settlement/config.json",v4.state+"settlement"));
});

test("V4 progress publisher isolates contract version",async()=>{
 const {V4_MARKETPLACE}=await import("./v4-mainnet-runtime.mjs");
 let calls=0;
 const pub=createMainnetProgressPublisher({endpoint:"https://qmvvlkierfiogituccbo.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders",anonKey:"a".repeat(32),token:"b".repeat(32),chainVersion:"v4-mainnet",fetcher:async(_,opts)=>{calls++;const body=JSON.parse(opts.body);assert.equal(body.chain_version,"v4-mainnet");assert.equal(body.marketplace_raw,V4_MARKETPLACE);return {ok:true,json:async()=>({success:true,maySign:false,mayBroadcast:false,finalized:false,stage:"prepared_only",order_id:"1"})};}});
 const record={networkGlobalId:-239,marketplace:V4_MARKETPLACE,vault:"0:"+"22".repeat(32),orderId:"1",statementHash:"ab".repeat(32),stage:"prepared_only",quorumVerified:true,maySign:false,mayBroadcast:false,finalized:false};
 await assert.rejects(pub({...record,marketplace}),/version mismatch/);assert.equal(calls,0);await pub(record);assert.equal(calls,1);
});
