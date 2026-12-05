import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync,chmodSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectMainnetSignerTask,reviewMainnetSignerTask,pollMainnetSignerOnce,readPrivateMainnetSignerConfig}
 from "./v3-mainnet-signer-worker.mjs";

const now=1796100000;
const marketplace="0:"+"11".repeat(32);
const vault="0:"+"22".repeat(32);
const fields={
 schemaVersion:2,networkGlobalId:-239,marketplace,vault,
 buyer:"0:"+"33".repeat(32),orderId:"2",principal:"200000000",
 operationId:"1",queryId:"1",epoch:1,masterchainSeqno:100,
 dispatchTemplateHash:"88".repeat(32),
 dispatchTransactionHash:"44".repeat(32),
 dispatchMessageHash:"55".repeat(32),
 receiptTransactionHash:"66".repeat(32),
 receiptMessageHash:"77".repeat(32),expiresAt:now+600
};
const statement=buildV3SettlementStatement(fields);
const id=statement.hash().toString("hex");
const task={id,statementHash:id,statementBoc:statement.toBoc().toString("base64")};
const config={networkGlobalId:-239,signerIndex:0,mode:"mainnet-review-only",
 marketplace,epoch:1,trustedKeys:["11".repeat(32),"22".repeat(32),"33".repeat(32)]};
const policy={networkGlobalId:-239,mode:"mainnet-order-review-only",
 signerIndex:0,marketplace,epoch:1,orders:{"2":{...fields,minMasterchainSeqno:100}}};
const resolver=async identity=>({...identity,matched:true});

test("S09 mainnet signer verifies exact network, epoch, order and receipt commitments, without signing",()=>{
 const result=inspectMainnetSignerTask({task,config,policy,index:0,now});
 assert.deepEqual({
  networkGlobalId:result.networkGlobalId,signerIndex:result.signerIndex,
  orderId:result.orderId,statementHash:result.statementHash,
  reviewed:result.reviewed,signed:result.signed,
  maySign:result.maySign,mayBroadcast:result.mayBroadcast
 },{networkGlobalId:-239,signerIndex:0,orderId:"2",
  statementHash:id,reviewed:true,signed:false,maySign:false,mayBroadcast:false});
 assert.equal(result.cryptographicMainnetFinalityVerified,false);
 assert.throws(()=>inspectMainnetSignerTask({
  task,config:{...config,networkGlobalId:-3},policy,index:0,now
 }),/Mainnet review-only/);
 assert.throws(()=>inspectMainnetSignerTask({
  task:{...task,id:"ab".repeat(32)},config,policy,index:0,now
 }),/mismatched/);
 assert.throws(()=>inspectMainnetSignerTask({
  task,config,policy:{...policy,orders:{}},index:0,now
 }),/independently pinned/);
 assert.throws(()=>inspectMainnetSignerTask({
  task,config,policy:{...policy,orders:{"2":{...policy.orders["2"],vault:"0:"+"ff".repeat(32)}}},
  index:0,now
 }),/disagrees/);
 assert.throws(()=>inspectMainnetSignerTask({
  task,config,policy:{...policy,orders:{"2":{...policy.orders["2"],dispatchMessageHash:"ff".repeat(32)}}},
  index:0,now
 }),/disagrees/);
 assert.throws(()=>inspectMainnetSignerTask({
  task,config:{...config,mode:"mainnet-signing"},policy,index:0,now
 }),/review-only/);
 const otherNetwork=buildV3SettlementStatement({...fields,networkGlobalId:-3});
 assert.throws(()=>inspectMainnetSignerTask({
  task:{id:otherNetwork.hash().toString("hex"),
   statementHash:otherNetwork.hash().toString("hex"),
   statementBoc:otherNetwork.toBoc().toString("base64")},
  config,policy,index:0,now
 }),/network mismatch/);
});

test("S09 signer independently checks Marketplace order Vault before accepting relay task",async()=>{
 const result=await reviewMainnetSignerTask({
  task,config,policy,index:0,resolveOrderVault:resolver,now
 });
 assert.equal(result.reviewed,true);
 assert.equal(result.signed,false);
 await assert.rejects(reviewMainnetSignerTask({
  task,config,policy,index:0,
  resolveOrderVault:async identity=>({...identity,matched:false}),now
 }),/not bound/);
});

test("S09 signer polls only its own Mainnet relay token and never submits packets",async()=>{
 const urls=[];
 const token="t".repeat(48);
 const fetcher=async(url,options)=>{
  urls.push(url);
  assert.equal(url,"http://127.0.0.1:8788/tasks");
  assert.equal(options.method,"GET");
  assert.equal(options.headers.authorization,"Bearer "+token);
  return {ok:true,json:async()=>({tasks:[task]})};
 };
 const result=await pollMainnetSignerOnce({
  index:0,config,policy,token,resolveOrderVault:resolver,fetcher,now
 });
 assert.equal(result.checked,1);
 assert.equal(result.reviewed,1);
 assert.equal(result.signed,0);
 assert.equal(result.maySign,false);
 assert.equal(result.mayBroadcast,false);
 assert.deepEqual(urls,["http://127.0.0.1:8788/tasks"]);
 const denied=await pollMainnetSignerOnce({
  index:0,config,policy,token,now,fetcher:async()=>({
   ok:true,json:async()=>({tasks:[task,{...task,id:"ff".repeat(32)}]})
  }),resolveOrderVault:resolver
 });
 assert.equal(denied.reviewed,1);
 assert.equal(denied.signed,0);
 assert.equal(denied.results[1].reviewed,false);
 assert.equal(denied.maySign,false);
});

test("S09 validator loads updated private order policy without restarting the service",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-review-policy-"));
 try{
  const file=join(dir,"orders.json");
  writeFileSync(file,JSON.stringify({...policy,orders:{}}),{mode:0o600});
  assert.equal(Object.keys(readPrivateMainnetSignerConfig(file).orders).length,0);
  writeFileSync(file,JSON.stringify(policy),{mode:0o600});
  assert.equal(Object.keys(readPrivateMainnetSignerConfig(file).orders).length,1);
  const unsafe=join(dir,"linked.json");
  symlinkSync(file,unsafe);
  assert.throws(()=>readPrivateMainnetSignerConfig(unsafe),/Unsafe/);
  chmodSync(file,0o644);
  assert.throws(()=>readPrivateMainnetSignerConfig(file),/Unsafe/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
