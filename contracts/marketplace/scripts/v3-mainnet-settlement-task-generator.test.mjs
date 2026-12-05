import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,symlinkSync,mkdirSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {prepareMainnetReviewTask,enqueueMainnetReviewTask,processMainnetSettlementInbox,enqueueIndexedMainnetOrders}
 from "./v3-mainnet-settlement-task-generator.mjs";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const now=1796100000;
const marketplace="0:"+"11".repeat(32),vault="0:"+"22".repeat(32);
const fields={
 schemaVersion:2,networkGlobalId:-239,marketplace,vault,
 buyer:"0:"+"33".repeat(32),orderId:"2",principal:"200000000",
 operationId:"1",queryId:"1",epoch:1,masterchainSeqno:100,
 dispatchTemplateHash:"88".repeat(32),dispatchTransactionHash:"44".repeat(32),
 dispatchMessageHash:"55".repeat(32),receiptTransactionHash:"66".repeat(32),
 receiptMessageHash:"77".repeat(32),expiresAt:now+600
};
const expected={...fields,minMasterchainSeqno:100};
const config={networkGlobalId:-239,mode:"assemble-only",marketplace,epoch:1};
const token="t".repeat(48);
const resolver=async identity=>({...identity,matched:true});

test("S09 Mainnet producer binds unsigned task to separately pinned per-order receipt facts",()=>{
 const task=prepareMainnetReviewTask({fields,expected,config,now});
 assert.equal(task.networkGlobalId,-239);
 assert.equal(task.maySign,false);
 assert.equal(task.mayBroadcast,false);
 assert.equal(task.orderId,"2");
 const s=inspectNetworkStatementBoc(task.statementBoc,-239,now);
 assert.equal(s.statementHash,task.statementHash);
 assert.equal(s.vault,vault);
 assert.equal(s.marketplace,marketplace);
 assert.throws(()=>prepareMainnetReviewTask({fields:{...fields,networkGlobalId:-3},expected,config,now}),/pinned Mainnet order/);
 assert.throws(()=>prepareMainnetReviewTask({fields:{...fields,vault:"0:"+"ab".repeat(32)},expected,config,now}),/differs/);
 assert.throws(()=>prepareMainnetReviewTask({fields:{...fields,dispatchMessageHash:"ab".repeat(32)},expected,config,now}),/differs/);
 assert.throws(()=>prepareMainnetReviewTask({fields:{...fields,epoch:2},expected,config,now}),/epoch/);
 assert.throws(()=>prepareMainnetReviewTask({fields:{...fields,expiresAt:now+30},expected,config,now}),/fresh/);
 assert.throws(()=>prepareMainnetReviewTask({fields:{...fields,masterchainSeqno:99},expected,config,now}),/Masterchain/);
});

test("S09 Mainnet producer resolves live Marketplace order Vault before relay enqueue",async()=>{
 const task=prepareMainnetReviewTask({fields,expected,config,now});
 let calls=0;
 const fetcher=async(url,options)=>{
  calls++;
  assert.equal(url,"http://127.0.0.1:8788/tasks");
  assert.equal(options.method,"POST");
  const payload=JSON.parse(options.body);
  assert.equal(payload.statementHash,task.statementHash);
  assert.equal(payload.statementBoc,task.statementBoc);
  return {status:201,json:async()=>({id:task.statementHash})};
 };
 const queued=await enqueueMainnetReviewTask({fields,expected,config,token,
  resolveOrderVault:resolver,fetcher,now,currentTime:()=>now});
 assert.equal(queued.id,task.statementHash);
 assert.equal(queued.maySign,false);
 assert.equal(queued.mayBroadcast,false);
 assert.equal(calls,1);
 await assert.rejects(enqueueMainnetReviewTask({fields,expected,config,token,
  resolveOrderVault:async id=>({...id,matched:false}),fetcher,now,
  currentTime:()=>now}),/not corroborated/);
 assert.equal(calls,1);
 await assert.rejects(enqueueMainnetReviewTask({fields,expected,config,token,
  resolveOrderVault:resolver,fetcher,now,currentTime:()=>now+601}),
  /expired while resolving/);
 assert.equal(calls,1);
 const duplicate=await enqueueMainnetReviewTask({fields,expected,config,token,
  resolveOrderVault:resolver,now,currentTime:()=>now,fetcher:async()=>({
   status:400,json:async()=>({error:"duplicate task"})
  })});
 assert.equal(duplicate.duplicate,true);
 assert.equal(duplicate.mayBroadcast,false);
 await assert.rejects(enqueueMainnetReviewTask({fields,expected,config,token,
  resolveOrderVault:resolver,now,currentTime:()=>now,fetcher:async()=>({
   status:201,json:async()=>({id:"aa".repeat(32)})
  })}),/mismatched/);
});

test("S09 bound order distributes fresh Mainnet Vault evidence to all three signers and submitter",async()=>{
 const root=mkdtempSync(join(tmpdir(),"v3-mainnet-evidence-fanout-"));
 try{
  const destinations=["signer-0","signer-1","signer-2","submitter"]
   .map(name=>join(root,name));
  for(const dir of destinations)mkdirSync(dir,{mode:0o700});
  const task=prepareMainnetReviewTask({fields,expected,config,now});
  const evidence={
   schemaVersion:1,networkGlobalId:-239,
   statementHash:task.statementHash,statementBoc:task.statementBoc,
   dispatch:{masterchainBlock:"mc",masterchainBoc:"YQ==",
    shardBlock:"shard",shardBoc:"Yg==",transactionLt:"10",
    accountProofBoc:"Yw==",accountBoc:"ZA=="},
   receipt:{masterchainBlock:"mc",masterchainBoc:"YQ==",
    shardBlock:"shard",shardBoc:"Yg==",transactionLt:"11"},
   actionListBoc:"ZQ==",receiptBodyHash:"aa".repeat(32)
  };
  let acquired=0,historicalAcquired=0,posted=0;
  const result=await enqueueMainnetReviewTask({
   fields,expected,config,token,resolveOrderVault:resolver,now,
   currentTime:()=>now,evidence,evidenceDestinations:destinations,
   acquireHistoricalEvidence:async ({account,masterchainBlock,shardBlock,
    transactionLt,withAccount})=>{
    historicalAcquired++;
    assert.equal(account,withAccount?vault:fields.buyer);
    return {networkGlobalId:-239,account,masterchainBlock,shardBlock,
     transactionLt,masterchainBoc:"YQ==",shardBoc:"Yg==",
     ...(withAccount?{accountProofBoc:"Yw==",accountBoc:"ZA=="}:{}),
     maySign:false,mayBroadcast:false};
   },
   acquireCurrentEvidence:async ({account,minMasterchainSeqno})=>{
    acquired++;
    assert.equal(account,vault);
    assert.equal(minMasterchainSeqno,100);
    return {networkGlobalId:-239,account,maySign:false,mayBroadcast:false,
     current:{masterchainBlock:"fresh-mc",masterchainBoc:"Zg==",
      shardBlock:"fresh-shard",accountProofBoc:"Zw==",accountBoc:"aA=="}};
   },
   fetcher:async()=>{posted++;return {status:201,json:async()=>({id:task.statementHash})};}
  });
  assert.equal(result.orderId,"2");
  assert.equal(result.mayBroadcast,false);
  assert.equal(acquired,1);
  assert.equal(historicalAcquired,2);
  assert.equal(posted,1);
  const copies=destinations.map(dir=>JSON.parse(readFileSync(join(dir,task.statementHash+".json"),"utf8")));
  assert.equal(copies.every(item=>item.current.masterchainBlock==="fresh-mc"),true);
  assert.equal(copies.every(item=>item.statementBoc===task.statementBoc),true);
  assert.equal(copies.every(item=>item.dispatch.masterchainBlock==="mc"),true);
  assert.equal(copies.every(item=>item.receipt.masterchainBlock==="mc"),true);
  assert.equal(copies.every(item=>item.dispatch.accountProofBoc==="Yw=="),true);
  assert.equal(copies.every(item=>!Object.hasOwn(item.dispatch,"maySign")),true);
  assert.equal(copies.every(item=>!Object.hasOwn(item.receipt,"account")),true);
  assert.equal(copies.every(item=>item.maySign!==true&&item.mayBroadcast!==true),true);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test("S09 real indexed order identity feeds only an independently pinned proof-backed candidate",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-mainnet-indexed-order-"));
 try{
  const task=prepareMainnetReviewTask({fields,expected,config,now});
  writeFileSync(join(dir,"2.json"),JSON.stringify({
   schemaVersion:1,networkGlobalId:-239,
   statementHash:task.statementHash,statementBoc:task.statementBoc
  }),{mode:0o600});
  const policy={networkGlobalId:-239,mode:"mainnet-order-task-producer",
   marketplace,epoch:1,orders:{"2":expected}};
  const reply={success:true,networkGlobalId:-239,marketplace,maySign:false,
   mayBroadcast:false,orders:[{chainOrderId:"2",networkGlobalId:-239,
    marketplace,buyer:fields.buyer,paymentTxHash:"aa".repeat(32),
    paymentState:"observed",maySign:false,mayBroadcast:false}]};
  let submitted=0;
  const run=payload=>enqueueIndexedMainnetOrders({
   endpoint:"https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders",
   anonKey:"a".repeat(32),operatorToken:"b".repeat(48),
   policy,config,token,resolveOrderVault:resolver,
   evidenceDirectory:dir,evidenceDestinations:[dir],now,
   fetcher:async (url,options)=>{
    assert.equal(new URL(url).hostname,"example.supabase.co");
    assert.deepEqual(JSON.parse(options.body),{mode:"settlement_candidates"});
    assert.equal(options.headers["x-v3-reconcile-token"],"b".repeat(48));
    return {ok:true,json:async()=>payload};
   },
   enqueue:async args=>{
    submitted++;
    assert.equal(args.fields.orderId,"2");
    assert.equal(String(args.fields.expiresAt),String(fields.expiresAt));
    assert.equal(args.evidence.statementHash,task.statementHash);
    return {orderId:"2",networkGlobalId:-239,id:task.statementHash,
     duplicate:false,maySign:false,mayBroadcast:false};
   }
  });
  const first=await run(reply);
  assert.deepEqual(first,[{orderId:"2",queued:true,duplicate:false}]);
  assert.equal(submitted,1);
  const forged=await run({...reply,orders:[{...reply.orders[0],buyer:"0:"+"ff".repeat(32)}]});
  assert.equal(forged[0].queued,false);
  assert.equal(submitted,1);
  await assert.rejects(run({...reply,mayBroadcast:true}),/Untrusted Mainnet indexed order list/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 opted-in Mainnet discovery accepts finalized indexed orders without per-order pins only with existing proof",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-mainnet-auto-index-"));
 try{
  const task=prepareMainnetReviewTask({fields,expected,config,now});
  const evidence={schemaVersion:1,networkGlobalId:-239,
   statementHash:task.statementHash,statementBoc:task.statementBoc};
  writeFileSync(join(dir,"2.json"),JSON.stringify(evidence),{mode:0o600});
  const policy={networkGlobalId:-239,mode:"mainnet-order-task-producer",
   marketplace,epoch:1,orders:{},autoIndexedOrders:true,
   minMasterchainSeqno:100};
  const order={chainOrderId:"2",networkGlobalId:-239,
   marketplace,buyer:fields.buyer,paymentTxHash:"aa".repeat(32),
   paymentState:"finalized",maySign:false,mayBroadcast:false};
  const reply={success:true,networkGlobalId:-239,marketplace,
   maySign:false,mayBroadcast:false,orders:[order]};
  let enqueued=0;
  const run=(candidate,configuredPolicy=policy)=>enqueueIndexedMainnetOrders({
   endpoint:"https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders",
   anonKey:"a".repeat(32),operatorToken:"b".repeat(48),
   policy:configuredPolicy,config,token,resolveOrderVault:resolver,
   evidenceDirectory:dir,evidenceDestinations:[dir],now,
   fetcher:async()=>({ok:true,json:async()=>candidate}),
   enqueue:async args=>{
    enqueued++;
    assert.equal(args.expected.orderId,"2");
    assert.equal(args.expected.minMasterchainSeqno,100);
    assert.equal(args.expected.receiptTransactionHash,fields.receiptTransactionHash);
    assert.equal(args.evidence.statementHash,task.statementHash);
    return {orderId:"2",networkGlobalId:-239,id:task.statementHash,
     maySign:false,mayBroadcast:false,duplicate:false};
   }
  });
  assert.deepEqual(await run(reply),[{orderId:"2",queued:true,duplicate:false}]);
  assert.equal(enqueued,1);
  let blocked=await run({...reply,orders:[{...order,paymentState:"observed"}]});
  assert.equal(blocked[0].queued,false);
  assert.match(blocked[0].error,/finalized payment/);
  blocked=await run(reply,{...policy,autoIndexedOrders:false});
  assert.equal(blocked[0].queued,false);
  assert.match(blocked[0].error,/independently pinned/);
  blocked=await run(reply,{...policy,minMasterchainSeqno:101});
  assert.equal(blocked[0].queued,false);
  assert.match(blocked[0].error,/anchor below/);
  blocked=await run(reply,{...policy,minMasterchainSeqno:undefined});
  assert.equal(blocked[0].queued,false);
  assert.match(blocked[0].error,/Masterchain floor/);
  assert.equal(enqueued,1);
  // The same complete proof may arrive as an immutable statement-hash
  // artifact: no operator-created orderId.json alias is necessary.
  rmSync(join(dir,"2.json"));
  writeFileSync(join(dir,task.statementHash+".json"),JSON.stringify(evidence),{mode:0o600});
  assert.deepEqual(await run(reply),[{orderId:"2",queued:true,duplicate:false}]);
  assert.equal(enqueued,2);
  rmSync(join(dir,task.statementHash+".json"));
  blocked=await run(reply);
  assert.equal(blocked[0].queued,false);
  assert.match(blocked[0].error,/No matching original Mainnet settlement proof/);
  assert.equal(enqueued,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet producer prioritizes numeric chain order IDs",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-mainnet-producer-order-"));
 try{
  const orderIds=["10","2","11"];
  for(const orderId of orderIds)
   writeFileSync(join(dir,orderId+".json"),JSON.stringify({
    kind:"mainnet-settlement-candidate/v1",fields:{...fields,orderId}
   }),{mode:0o600});
  const policy={networkGlobalId:-239,mode:"mainnet-order-task-producer",
   marketplace,epoch:1,orders:Object.fromEntries(orderIds.map(orderId=>[
    orderId,{...expected,orderId}
   ]))};
  const seen=[];
  const result=await processMainnetSettlementInbox({
   inbox:dir,policy,config,token,resolveOrderVault:resolver,now,
   enqueue:async ({fields})=>{
    seen.push(fields.orderId);
    return {orderId:fields.orderId,networkGlobalId:-239,
     id:"aa".repeat(32),duplicate:false,maySign:false,mayBroadcast:false};
   }
  });
  assert.deepEqual(seen,["2","10","11"]);
  assert.equal(result.every(item=>item.queued),true);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 current worker inbox reads pinned order candidates without granting signatures",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-mainnet-producer-"));
 try{
  writeFileSync(join(dir,"2.json"),JSON.stringify({
   kind:"mainnet-settlement-candidate/v1",fields
  }),{mode:0o600});
  let enqueues=0;
  const policy={networkGlobalId:-239,mode:"mainnet-order-task-producer",
   marketplace,epoch:1,orders:{"2":expected}};
  const results=await processMainnetSettlementInbox({inbox:dir,policy,config,
   token,resolveOrderVault:resolver,now,
   enqueue:async args=>{
    enqueues++;
    assert.equal(args.expected,expected);
    const prepared=prepareMainnetReviewTask(args);
    return {id:prepared.statementHash,orderId:"2",networkGlobalId:-239,
     duplicate:false,maySign:false,mayBroadcast:false};
   }});
  assert.deepEqual(results,[{orderId:"2",queued:true,duplicate:false}]);
  assert.equal(enqueues,1);
  const noPolicy=await processMainnetSettlementInbox({inbox:dir,
   policy:{...policy,orders:{}},config,token,resolveOrderVault:resolver,now});
  assert.equal(noPolicy[0].queued,false);
  assert.match(noPolicy[0].error,/not pinned/);
  await assert.rejects(processMainnetSettlementInbox({inbox:dir,
   policy:{...policy,networkGlobalId:-3},config,token,
   resolveOrderVault:resolver,now}),/Pinned Mainnet/);
  symlinkSync(join(dir,"2.json"),join(dir,"3.json"));
  await assert.rejects(processMainnetSettlementInbox({inbox:dir,
   policy,config,token,resolveOrderVault:resolver,now}),/Unsafe Mainnet order inbox entry/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
