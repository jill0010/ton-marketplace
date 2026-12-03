import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,chmodSync,readFileSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {processTestnetSettlementInbox,importTestnetReviewCandidate} from "./v3-testnet-settlement-task-inbox.mjs";

const token="testnet-admin-"+"x".repeat(40);
const policy={networkGlobalId:-3,mode:"review-task-producer",orders:{"12":{networkGlobalId:-3,marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),orderId:"12"}}};
const candidate={kind:"testnet-settlement-candidate/v1",fields:{orderId:"12",expiresAt:Math.floor(Date.now()/1000)+600}};

test("inbox forwards pinned candidate to unsigned relay enqueue without local signer files",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-inbox-"));
 try{
  writeFileSync(join(dir,"12.json"),JSON.stringify(candidate),{mode:0o600});
  let calls=0;
  const results=await processTestnetSettlementInbox({inbox:dir,policy,token,enqueue:async options=>{
    calls++;
    assert.equal(options.fields.orderId,"12");
    assert.deepEqual(options.expected,policy.orders["12"]);
    assert.equal(options.token,token);
    return {id:"aa".repeat(32),orderId:"12",duplicate:false,maySign:false,mayBroadcast:false};
  }});
  assert.equal(calls,1);
  assert.deepEqual(results,[{orderId:"12",queued:true,duplicate:false}]);
 }finally{rmSync(dir,{force:true,recursive:true});}
});

test("inbox rejects candidate with forged identity, unpinned order or unsafe permissions",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-inbox-"));
 try{
  writeFileSync(join(dir,"12.json"),JSON.stringify({...candidate,fields:{orderId:"13"}}),{mode:0o600});
  writeFileSync(join(dir,"13.json"),JSON.stringify({...candidate,fields:{orderId:"13"}}),{mode:0o600});
  const never=async()=>{throw Error("No enqueue allowed");};
  let results=await processTestnetSettlementInbox({inbox:dir,policy,token,enqueue:never});
  assert.equal(results.length,2);
  assert.ok(results.every(r=>!r.queued));
  writeFileSync(join(dir,"12.json"),JSON.stringify(candidate));
  chmodSync(join(dir,"12.json"),0o666);
  results=await processTestnetSettlementInbox({inbox:dir,policy,token,enqueue:never});
  assert.match(results.find(r=>r.orderId==="12").error,/Unsafe/);
  await assert.rejects(processTestnetSettlementInbox({inbox:dir,
    policy:{networkGlobalId:-239,mode:"review-task-producer",orders:{}},token,enqueue:never}));
 }finally{rmSync(dir,{force:true,recursive:true});}
});

test("producer renews only expired testnet statement expiry while preserving pinned order",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-inbox-refresh-"));
 const now=1796100000;
 const expected={schemaVersion:2,networkGlobalId:-3,marketplace:"0:"+"11".repeat(32),
  vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),orderId:"12",
  principal:"200000000",operationId:"7",queryId:"8",epoch:2,
  dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
  dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
  receiptMessageHash:"77".repeat(32),minMasterchainSeqno:100};
 const fields={...expected,masterchainSeqno:100,expiresAt:now+10};
 try{
  writeFileSync(join(dir,"12.json"),JSON.stringify({kind:"testnet-settlement-candidate/v1",fields}),{mode:0o600});
  const result=await processTestnetSettlementInbox({inbox:dir,policy:{
   networkGlobalId:-3,mode:"review-task-producer",orders:{"12":expected}
  },token,now,enqueue:async request=>{
   assert.equal(request.fields.expiresAt,now+600);
   assert.equal(request.fields.dispatchMessageHash,expected.dispatchMessageHash);
   return {id:"ab".repeat(32),orderId:"12",maySign:false,mayBroadcast:false,duplicate:false};
  }});
  assert.equal(result[0].queued,true);
  const persisted=JSON.parse(readFileSync(join(dir,"12.json"),"utf8"));
  assert.equal(persisted.fields.expiresAt,now+600);
  assert.equal(persisted.fields.vault,expected.vault);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("existing TESTNET inbox imports only locally pinned current unsigned order, idempotently",()=>{
 const root=mkdtempSync(join(tmpdir(),"v3-inbox-import-"));
 const now=1796100000;
 const expected={schemaVersion:2,networkGlobalId:-3,
   marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
   orderId:"12",principal:"200000000",operationId:"7",queryId:"8",epoch:2,
   dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
   dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
   receiptMessageHash:"77".repeat(32),minMasterchainSeqno:100};
 const fields={...expected,masterchainSeqno:100,expiresAt:now+600};
 const inbox=join(root,"inbox"),source=join(root,"12-source.json");
 try{
  mkdirSync(inbox,{mode:0o700});
  writeFileSync(source,JSON.stringify({kind:"testnet-settlement-candidate/v1",fields}),{mode:0o600});
  const pins={networkGlobalId:-3,mode:"review-task-producer",orders:{"12":expected}};
  const first=importTestnetReviewCandidate({source,policy:pins,inbox,now});
  assert.equal(first.imported,true);
  assert.equal(first.maySign,false);
  assert.equal(first.mayBroadcast,false);
  assert.equal(JSON.parse(readFileSync(join(inbox,"12.json"),"utf8")).fields.vault,expected.vault);
  const second=importTestnetReviewCandidate({source,policy:pins,inbox,now});
  assert.equal(second.duplicate,true);
  assert.throws(()=>importTestnetReviewCandidate({source,policy:{
   ...pins,orders:{"12":{...expected,vault:"0:"+"dd".repeat(32)}}
  },inbox,now}),/pinned|differs|Candidate/i);
  chmodSync(source,0o666);
  assert.throws(()=>importTestnetReviewCandidate({source,policy:pins,inbox,now}),/Unsafe/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
