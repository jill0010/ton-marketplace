import test from "node:test";
import assert from "node:assert/strict";
import {generateReviewTask,prepareTestnetReviewTask,deriveTestnetReviewCandidate} from "./v3-testnet-settlement-task-generator.mjs";

const now=1796100000;
const fields={
  schemaVersion:2,networkGlobalId:-3,
  marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
  orderId:"12",principal:"200000000",operationId:"7",queryId:"8",epoch:2,
  dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
  dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
  receiptMessageHash:"77".repeat(32),masterchainSeqno:100,expiresAt:now+300
};
const expected={...fields,orderId:"12",principal:"200000000",networkGlobalId:-3,
  schemaVersion:2,minMasterchainSeqno:100};
const token="testnet-admin-"+"a".repeat(40);

test("producer creates an unsigned schema-2 testnet review task",()=>{
  const task=prepareTestnetReviewTask({fields,expected,now});
  assert.match(task.statementHash,/^[a-f0-9]{64}$/);
  assert.equal(task.orderId,"12");
  assert.equal(task.networkGlobalId,-3);
  assert.equal(task.maySign,false);
  assert.equal(task.mayBroadcast,false);
});

test("producer rejects unpinned identities, commitments, sequence, network and expiry",()=>{
  const reject=(f,p=expected)=>assert.throws(()=>prepareTestnetReviewTask({fields:f,expected:p,now}));
  reject({...fields,networkGlobalId:-239});
  reject({...fields,schemaVersion:1});
  reject({...fields,buyer:"0:"+"aa".repeat(32)});
  reject({...fields,dispatchTemplateHash:"99".repeat(32)});
  reject({...fields,receiptMessageHash:"aa".repeat(32)});
  reject({...fields,masterchainSeqno:99});
  reject({...fields,expiresAt:now-1});
  reject(fields,{...expected,vault:"0:"+"ab".repeat(32)});
  reject(fields,{...expected,networkGlobalId:-239});
  reject(fields,{...expected,minMasterchainSeqno:101});
  reject(fields,{...expected,principal:"300000000"});
});

test("producer posts only statement and hash to loopback, never signer bundles",async()=>{
  let calls=0;
  const fetchImpl=async(url,opts)=>{
    calls++;
    assert.equal(url,"http://127.0.0.1:8787/tasks");
    assert.equal(opts.method,"POST");
    assert.equal(opts.headers.authorization,"Bearer "+token);
    const payload=JSON.parse(opts.body);
    assert.deepEqual(Object.keys(payload).sort(),["statementBoc","statementHash"]);
    const task=prepareTestnetReviewTask({fields,expected,now});
    assert.equal(payload.statementHash,task.statementHash);
    return {status:201,json:async()=>({id:task.statementHash})};
  };
  const result=await generateReviewTask({fields,expected,token,now,fetchImpl});
  assert.equal(calls,1);
  assert.equal(result.duplicate,false);
  assert.equal(result.maySign,false);
  assert.equal(result.mayBroadcast,false);
});

test("producer handles exact duplicate as idempotent but rejects all other relay errors",async()=>{
  const dup=await generateReviewTask({fields,expected,token,now,
    fetchImpl:async()=>({status:400,json:async()=>({error:"duplicate task"})})});
  assert.equal(dup.duplicate,true);
  assert.equal(dup.maySign,false);
  await assert.rejects(generateReviewTask({fields,expected,token,now,
    fetchImpl:async()=>({status:201,json:async()=>({id:"00".repeat(32)})})}));
  await assert.rejects(generateReviewTask({fields,expected,token,now,
    fetchImpl:async()=>({status:400,json:async()=>({error:"invalid signature"})})}));
  await assert.rejects(generateReviewTask({fields,expected,token,now,
    fetchImpl:async()=>({status:500,json:async()=>({error:"internal"})})}));
  await assert.rejects(generateReviewTask({fields,expected,token:"short",now,
    fetchImpl:async()=>{throw Error("Must not send");}}));
});

test("stage producer derives fresh statement from all three exact authenticated receipt anchors",()=>{
 const anchor={masterchainSeqno:100,masterchainRootHash:"aa".repeat(32),masterchainFileHash:"bb".repeat(32)};
 const signerBundles=[0,1,2].map(signerIndex=>({
  policy:{signerIndex},evidence:{networkGlobalId:-3,testnetOnly:true,dispatch:anchor,receipt:anchor}
 }));
 const fields=deriveTestnetReviewCandidate({expected,signerBundles,now});
 assert.equal(fields.expiresAt,now+600);
 assert.equal(fields.masterchainSeqno,100);
 assert.equal(fields.networkGlobalId,-3);
 assert.equal(fields.orderId,"12");
 assert.equal(prepareTestnetReviewTask({fields,expected,now}).maySign,false);
 assert.throws(()=>deriveTestnetReviewCandidate({expected,signerBundles:[
  signerBundles[0],{...signerBundles[1],evidence:{...signerBundles[1].evidence,dispatch:{...anchor,masterchainSeqno:101}}},
  signerBundles[2]],now}),/anchor/);
 assert.throws(()=>deriveTestnetReviewCandidate({expected,signerBundles:[
  signerBundles[0],{...signerBundles[1],policy:{signerIndex:0}},signerBundles[2]],now}),/Signer-specific/);
 assert.throws(()=>deriveTestnetReviewCandidate({expected:{...expected,networkGlobalId:-239},signerBundles,now}));
});
