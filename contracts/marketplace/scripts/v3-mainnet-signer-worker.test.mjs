import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync,chmodSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
import {inspectMainnetSignerTask,reviewMainnetSignerTask,pollMainnetSignerOnce,readPrivateMainnetSignerConfig,submitVerifiedMainnetSignerPacket,assertMainnetSignerRuntimeReady,readPrivateMainnetSignerSeed}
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
 }),/independent local Mainnet order review policy/i);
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

test("S09 Mainnet signer relays only independently authenticated 3/3 proof-bound Ed25519 packet",async()=>{
 const seed="ab".repeat(32);
 const pinned=signApprovedStatement(statement,id,0,seed);
 const signingConfig={...config,mode:"mainnet-signing",
  trustedKeys:[pinned.publicKey,...config.trustedKeys.slice(1)]};
 const signingPolicy={...policy,mode:"mainnet-order-signing"};
 let keyReads=0,packets=0,proofChecks=0;
 const proof=async expected=>{
  proofChecks++;
  return {...expected,masterchainProofVerified:true,
   shardTransactionIncluded:true,currentVaultStateAuthenticated:true,
   statementReceiptsBound:true,actionPreimageVerified:true,
   maySign:false,mayBroadcast:false};
 };
 const fetcher=async(url,options)=>{
  packets++;
  assert.equal(url,"http://127.0.0.1:8788/packets");
  assert.equal(options.method,"POST");
  const body=JSON.parse(options.body);
  assert.equal(body.id,id);
  assert.equal(body.packet.publicKey,pinned.publicKey);
  assert.equal(body.packet.signature,pinned.signature);
  return {ok:true,json:async()=>({accepted:true,collected:1})};
 };
 const result=await submitVerifiedMainnetSignerPacket({
  task,config:signingConfig,policy:signingPolicy,index:0,
  token:"t".repeat(48),resolveOrderVault:resolver,now,currentTime:()=>now,
  verifyMainnetEvidence:proof,loadSeed:async()=>{keyReads++;return seed;},
  fetcher
 });
 assert.equal(result.signed,true);
 assert.equal(result.mayBroadcast,false);
 assert.equal(proofChecks,1);
 assert.equal(keyReads,1);
 assert.equal(packets,1);
});

test("S09 Mainnet signer refuses private key access until complete exact chain evidence",async()=>{
 const seed="ab".repeat(32);
 const pinned=signApprovedStatement(statement,id,0,seed);
 const signingConfig={...config,mode:"mainnet-signing",
  trustedKeys:[pinned.publicKey,...config.trustedKeys.slice(1)]};
 const signingPolicy={...policy,mode:"mainnet-order-signing"};
 let keyReads=0,packets=0;
 const options={task,config:signingConfig,policy:signingPolicy,index:0,
  token:"t".repeat(48),resolveOrderVault:resolver,now,currentTime:()=>now,
  loadSeed:async()=>{keyReads++;return seed;},
  fetcher:async()=>{packets++;throw Error("packet must not be sent");}
 };
 await assert.rejects(submitVerifiedMainnetSignerPacket({
  ...options,verifyMainnetEvidence:null
 }),/requires independent authenticated proof/);
 await assert.rejects(submitVerifiedMainnetSignerPacket({
  ...options,verifyMainnetEvidence:async expected=>({...expected,
   masterchainProofVerified:true,shardTransactionIncluded:true,
   currentVaultStateAuthenticated:false,statementReceiptsBound:true,
   actionPreimageVerified:true,maySign:false,mayBroadcast:false})
 }),/cryptographic transaction proof incomplete/);
 await assert.rejects(submitVerifiedMainnetSignerPacket({
  ...options,verifyMainnetEvidence:async expected=>({...expected,
   vault:"0:"+"f0".repeat(32),masterchainProofVerified:true,
   shardTransactionIncluded:true,currentVaultStateAuthenticated:true,
   statementReceiptsBound:true,actionPreimageVerified:true,
   maySign:false,mayBroadcast:false})
 }),/authenticated evidence mismatch/);
 await assert.rejects(submitVerifiedMainnetSignerPacket({
  ...options,currentTime:()=>now+600,
  verifyMainnetEvidence:async expected=>({...expected,
   masterchainProofVerified:true,shardTransactionIncluded:true,
   currentVaultStateAuthenticated:true,statementReceiptsBound:true,
   actionPreimageVerified:true,maySign:false,mayBroadcast:false})
 }),/Statement outside short testnet validity window|expired before key access/);
 await assert.rejects(submitVerifiedMainnetSignerPacket({
  ...options,config:config,policy
 }),/requires independent authenticated proof/);
 assert.equal(keyReads,0);
 assert.equal(packets,0);
});

test("S09 resident Mainnet signer poll sends one verified packet for its exact private key",async()=>{
 const seed="ab".repeat(32);
 const packet=signApprovedStatement(statement,id,0,seed);
 const signingConfig={...config,mode:"mainnet-signing",
  trustedKeys:[packet.publicKey,...config.trustedKeys.slice(1)]};
 const signingPolicy={...policy,mode:"mainnet-order-signing"};
 const calls=[];
 const fetcher=async(url,options)=>{
  calls.push({url,method:options.method});
  if(options.method==="GET")
   return {ok:true,json:async()=>({tasks:[task]})};
  const envelope=JSON.parse(options.body);
  assert.equal(envelope.id,id);
  assert.deepEqual(envelope.packet,packet);
  return {ok:true,json:async()=>({accepted:true,collected:1})};
 };
 const result=await pollMainnetSignerOnce({
  index:0,config:signingConfig,policy:signingPolicy,token:"t".repeat(48),
  resolveOrderVault:resolver,now,currentTime:()=>now,fetcher,
  verifyMainnetEvidence:async fact=>({...fact,
   masterchainProofVerified:true,shardTransactionIncluded:true,
   currentVaultStateAuthenticated:true,statementReceiptsBound:true,
   actionPreimageVerified:true,maySign:false,mayBroadcast:false}),
  loadSeed:async()=>seed
 });
 assert.deepEqual(calls,[
  {url:"http://127.0.0.1:8788/tasks",method:"GET"},
  {url:"http://127.0.0.1:8788/packets",method:"POST"}
 ]);
 assert.equal(result.checked,1);
 assert.equal(result.reviewed,1);
 assert.equal(result.signed,1);
 assert.equal(result.mayBroadcast,false);
 await assert.rejects(pollMainnetSignerOnce({
  index:0,config:signingConfig,policy:signingPolicy,token:"t".repeat(48),
  resolveOrderVault:resolver,now,fetcher
 }),/cannot poll without independently authenticated proof/);
});

test("S09 VPS runtime never silently enables Mainnet signing without native finality verifier",()=>{
 assert.deepEqual(assertMainnetSignerRuntimeReady(config),{
  networkGlobalId:-239,mode:"mainnet-review-only",
  signingEnabled:false,maySign:false,mayBroadcast:false
 });
 assert.throws(()=>assertMainnetSignerRuntimeReady({...config,
  mode:"mainnet-signing"}),/MAINNET_SIGNER_NATIVE_PROOF_VERIFIER_NOT_CONFIGURED/);
 assert.throws(()=>assertMainnetSignerRuntimeReady({...config,
  networkGlobalId:-3}),/Invalid Mainnet signer runtime identity/);
});

test("S09 production signer key is never read unless full release and proof runtime are staged",()=>{
 const signed={...config,mode:"mainnet-signing"};
 assert.throws(()=>assertMainnetSignerRuntimeReady(signed,{verifierReady:true,
  privateKeyReady:true}),/MAINNET_SIGNER_NATIVE_PROOF_VERIFIER_NOT_CONFIGURED/);
 assert.deepEqual(assertMainnetSignerRuntimeReady(signed,{
  verifierReady:true,privateKeyReady:true,releaseApproved:true
 }),{networkGlobalId:-239,mode:"mainnet-signing",signingEnabled:true,
  maySign:false,mayBroadcast:false});
 const directory=mkdtempSync(join(tmpdir(),"mainnet-signer-seed-"));
 try{
  const file=join(directory,"seed.hex");
  writeFileSync(file,"ab".repeat(32)+"\n",{mode:0o600});
  assert.equal(readPrivateMainnetSignerSeed(file),"ab".repeat(32));
  chmodSync(file,0o644);
  assert.throws(()=>readPrivateMainnetSignerSeed(file),/unsafe permissions/);
  chmodSync(file,0o600);
  writeFileSync(file,"INVALID PRIVATE KEY",{mode:0o600});
  assert.throws(()=>readPrivateMainnetSignerSeed(file),/unsafe permissions/);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

// Restriction applies before any signer key can be used.
test("S09 Mainnet acceptance worker can never silently extend signing to order two",async()=>{
 const signingConfig={...config,mode:"mainnet-signing"};
 const signingPolicy={...policy,mode:"mainnet-order-signing"};
 let seedAccesses=0;
 await assert.rejects(submitVerifiedMainnetSignerPacket({
  task,config:signingConfig,policy:signingPolicy,index:0,
  token:"a".repeat(48),resolveOrderVault:resolver,
  restrictedOrderId:"1",now,currentTime:()=>now,
  verifyMainnetEvidence:async()=>{throw Error("Proof must not be read");},
  loadSeed:async()=>{seedAccesses++;return "ab".repeat(32);},
  fetcher:async()=>{throw Error("Network must not be called");}
 }),/outside single-order acceptance/);
 assert.equal(seedAccesses,0);
});

test("S09 independent signer opt-in accepts only proof-backed automatic Mainnet orders",async()=>{
 const seed="ab".repeat(32);
 const packet=signApprovedStatement(statement,id,0,seed);
 const signingConfig={...config,mode:"mainnet-signing",
  trustedKeys:[packet.publicKey,...config.trustedKeys.slice(1)]};
 const automaticPolicy={...policy,mode:"mainnet-order-signing",orders:{},
  autoProofBackedOrders:true,minMasterchainSeqno:100};
 let proofChecks=0,keyReads=0,packets=0;
 const review=inspectMainnetSignerTask({task,config:signingConfig,
  policy:automaticPolicy,index:0,now});
 assert.equal(review.reviewed,true);
 assert.equal(review.cryptographicMainnetFinalityVerified,false);
 assert.equal(review.maySign,false);
 assert.throws(()=>inspectMainnetSignerTask({task,config,
  policy:{...policy,orders:{},autoProofBackedOrders:true,minMasterchainSeqno:100},
  index:0,now}),/independently pinned/);
 for(const denied of [
  {...automaticPolicy,autoProofBackedOrders:false},
  {...automaticPolicy,minMasterchainSeqno:101},
  {...automaticPolicy,minMasterchainSeqno:undefined},
  {...automaticPolicy,orders:{"2":{...fields,minMasterchainSeqno:100,
   buyer:"0:"+"ff".repeat(32)}}}
 ]){
  assert.throws(()=>inspectMainnetSignerTask({task,config:signingConfig,
   policy:denied,index:0,now}),/independently pinned|disagrees/);
 }
 const result=await submitVerifiedMainnetSignerPacket({
  task,config:signingConfig,policy:automaticPolicy,index:0,
  token:"t".repeat(48),resolveOrderVault:resolver,now,currentTime:()=>now,
  verifyMainnetEvidence:async facts=>{
   proofChecks++;
   return {...facts,masterchainProofVerified:true,
    shardTransactionIncluded:true,currentVaultStateAuthenticated:true,
    statementReceiptsBound:true,actionPreimageVerified:true,
    maySign:false,mayBroadcast:false};
  },
  loadSeed:async()=>{keyReads++;return seed;},
  fetcher:async(url,options)=>{
   packets++;
   assert.equal(url,"http://127.0.0.1:8788/packets");
   assert.equal(JSON.parse(options.body).packet.signature,packet.signature);
   return {ok:true,json:async()=>({accepted:true,collected:1})};
  }
 });
 assert.equal(result.signed,true);
 assert.equal(proofChecks,1);
 assert.equal(keyReads,1);
 assert.equal(packets,1);
 const rejected=await submitVerifiedMainnetSignerPacket({
  task,config:signingConfig,policy:automaticPolicy,index:0,
  token:"t".repeat(48),resolveOrderVault:resolver,now,currentTime:()=>now,
  verifyMainnetEvidence:async facts=>({...facts,
   masterchainProofVerified:true,shardTransactionIncluded:true,
   currentVaultStateAuthenticated:true,statementReceiptsBound:false,
   actionPreimageVerified:true,maySign:false,mayBroadcast:false}),
  loadSeed:async()=>{keyReads++;return seed;},
  fetcher:async()=>{packets++;throw Error("unexpected packet");}
 }).then(()=>null,error=>error);
 assert.match(rejected.message,/cryptographic transaction proof incomplete/);
 assert.equal(keyReads,1);
 assert.equal(packets,1);
});
