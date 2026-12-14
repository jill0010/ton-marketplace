import test from "node:test";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {beginCell,storeShardIdent} from "@ton/core";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync,chmodSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {
 MAINNET_CHECKPOINT,inspectPinnedMainnetLiteConfig,
 verifyMainnetMasterchainAnchor,verifyMainnetAnchoredTransaction,verifyMainnetAnchoredVaultPostState,
 mainnetMasterchainBlockTime,verifyMainnetCurrentVaultContinuity,
 verifyMainnetSettlementChainEvidence,createMainnetFilesystemEvidenceVerifier,
 fetchCurrentMainnetEvidenceSnapshot,fetchMainnetHistoricalTransactionSnapshot,readMainnetTransportBoc,
 selectMainnetProofSource,fetchMainnetLiteJson,runBoundedMainnetProof
} from "./v3-mainnet-masterchain-proof.mjs";

function config(){
 return {validator:{
  init_block:{workchain:-1,seqno:MAINNET_CHECKPOINT.seqno,
   root_hash:MAINNET_CHECKPOINT.root_hash,
   file_hash:MAINNET_CHECKPOINT.file_hash},
  zero_state:{workchain:-1,seqno:0,
   root_hash:MAINNET_CHECKPOINT.zero_state_root_hash,
   file_hash:MAINNET_CHECKPOINT.zero_state_file_hash}
 },liteservers:[{ip:1,port:1}]};
}
const inspect=source=>inspectPinnedMainnetLiteConfig(Buffer.from(JSON.stringify(source)));
test("S09 official TON Mainnet checkpoint is exact and never trusts a relay-provided checkpoint",()=>{
 const expected=inspect(config());
 assert.equal(expected.networkGlobalId,-239);
 assert.equal(expected.checkpointSeqno,46894135);
 assert.match(expected.checkpointBlock,/^\(-1,8000000000000000,46894135\):[A-F0-9]{64}:[A-F0-9]{64}$/);
 assert.equal(expected.verified,false);
 assert.equal(expected.maySign,false);
 assert.equal(expected.mayBroadcast,false);
 for(const modify of [
  c=>c.validator.init_block.seqno++,
  c=>c.validator.init_block.root_hash="A".repeat(44),
  c=>c.validator.init_block.file_hash="B".repeat(44),
  c=>c.validator.zero_state.root_hash="C".repeat(44),
  c=>c.validator.zero_state.file_hash="D".repeat(44),
  c=>c.validator.init_block.workchain=0
 ]){
  const c=config();modify(c);
  assert.throws(()=>inspect(c),/differs from pinned/);
 }
 assert.throws(()=>inspectPinnedMainnetLiteConfig(Buffer.from(JSON.stringify(config())),1),
  /Lite Server index unavailable/);
 assert.throws(()=>inspect({...config(),liteservers:[]}),/Lite Server index unavailable/);
});
test("S09 mainnet proof reader rejects fake/unpinned Lite Client before evidence is accepted",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-mc-pin-"));
 try{
  const binary=join(dir,"lite-client"),file=join(dir,"mainnet-global.json");
  writeFileSync(binary,"NOT AN OFFICIAL LITE CLIENT",{mode:0o700});
  writeFileSync(file,JSON.stringify(config()),{mode:0o600});
  assert.throws(()=>verifyMainnetMasterchainAnchor({
   binary,config:file,masterchainBlock:"invalid",
   masterchainBytes:Buffer.from("fake")
  }),/Untrusted Mainnet Lite Client executable/);
  assert.throws(()=>verifyMainnetMasterchainAnchor({
   binary:"./lite-client",config:file
  }),/Pinned Linux x64 Mainnet Lite Client paths required/);
  assert.throws(()=>verifyMainnetAnchoredTransaction({
   binary,config:file,masterchainBlock:"invalid",account:"0:"+"11".repeat(32),
   transactionLt:"2",transactionHash:"33".repeat(32),
   shardBlock:"invalid",shardBytes:Buffer.from("fake")
  }),/Untrusted Mainnet Lite Client executable/);
  assert.throws(()=>verifyMainnetAnchoredTransaction({
   binary,config:file,masterchainBlock:"invalid",account:"-1:"+"11".repeat(32),
   transactionLt:"2",transactionHash:"33".repeat(32),
   shardBlock:"invalid",shardBytes:Buffer.from("fake")
  }),/Exact pinned Mainnet transaction BOC identity required/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet Vault post-state requires exact authenticated dispatch and private policy; never claims freshness",()=>{
 const time=1796100000;
 const input={
  schemaVersion:2,networkGlobalId:-239,marketplace:"0:"+"11".repeat(32),
  vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
  orderId:2,principal:"200000000",operationId:1,queryId:1,
  dispatchTransactionHash:"44".repeat(32),
  dispatchMessageHash:"55".repeat(32),
  dispatchTemplateHash:"88".repeat(32),
  receiptTransactionHash:"66".repeat(32),
  receiptMessageHash:"77".repeat(32),
  masterchainSeqno:100,expiresAt:time+300,epoch:1
 };
 const statementBoc=buildV3SettlementStatement(input).toBoc().toString("base64");
 const dir=mkdtempSync(join(tmpdir(),"mainnet-vault-poststate-"));
 try{
  const binary=join(dir,"lite-client"),file=join(dir,"mainnet-global.json");
  writeFileSync(binary,"UNTRUSTED MOCK BINARY",{mode:0o700});
  writeFileSync(file,JSON.stringify(config()),{mode:0o600});
  const args={binary,config:file,masterchainBlock:"invalid",
   masterchainBytes:Buffer.from("invalid"),shardBlock:"invalid",shardBytes:Buffer.from("invalid"),
   accountProofBytes:Buffer.from("invalid"),accountBoc:Buffer.from("invalid"),
   statementBoc,transactionLt:"123",transactionHash:input.dispatchTransactionHash,
   expectedCodeHash:"aa".repeat(32),now:time,
   policy:{owner:"0:"+"aa".repeat(32),fundingSource:"0:"+"bb".repeat(32),
    marketplace:input.marketplace,verifier:"0:"+"cc".repeat(32)}
  };
  assert.throws(()=>verifyMainnetAnchoredVaultPostState(args),/Untrusted Mainnet Lite Client executable/);
  assert.throws(()=>verifyMainnetAnchoredVaultPostState({...args,
    transactionHash:input.receiptTransactionHash}),/Exact Mainnet Vault statement/);
  assert.throws(()=>verifyMainnetAnchoredVaultPostState({...args,
    accountProofBytes:undefined}),/Exact Mainnet Vault statement/);
  assert.throws(()=>verifyMainnetAnchoredVaultPostState({...args,
    policy:undefined}),/Exact Mainnet Vault statement/);
  const testnet=buildV3SettlementStatement({...input,networkGlobalId:-3}).toBoc().toString("base64");
  assert.throws(()=>verifyMainnetAnchoredVaultPostState({...args,
    statementBoc:testnet}),/Statement network mismatch/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 Mainnet current head uses the BlockInfo timestamp, not a relay freshness flag",()=>{
 const genUtime=1796100000,seqno=46894135;
 const info=beginCell().storeUint(0x9bc7a987,32).storeUint(0,32)
  .storeBit(false).storeUint(0,7).storeUint(0,8).storeUint(seqno,32)
  .storeUint(0,32).store(storeShardIdent({
   shardPrefixBits:0,workchainId:-1,shardPrefix:0n
  })).storeUint(genUtime,32).endCell();
 const block=beginCell().storeUint(0x11ef55aa,32).storeInt(-239,32)
  .storeRef(info).storeRef(beginCell().endCell())
  .storeRef(beginCell().endCell()).storeRef(beginCell().endCell()).endCell();
 const bytes=block.toBoc();
 const id="(-1,8000000000000000,"+seqno+"):"+
  block.hash().toString("hex")+":"+
  createHash("sha256").update(bytes).digest("hex");
 assert.equal(mainnetMasterchainBlockTime(bytes,id),genUtime);
 assert.throws(()=>mainnetMasterchainBlockTime(bytes,id.replace(
  "46894135","46894136")),/height mismatch/);
 const testnet=beginCell().storeUint(0x11ef55aa,32).storeInt(-3,32)
  .storeRef(info).storeRef(beginCell().endCell())
  .storeRef(beginCell().endCell()).storeRef(beginCell().endCell()).endCell();
 assert.throws(()=>mainnetMasterchainBlockTime(testnet.toBoc(),id),/Wrong Mainnet/);
});

test("S09 current Vault continuity cannot use forged history or arbitrary network flags",()=>{
 const time=1796100000;
 const statement=buildV3SettlementStatement({
  schemaVersion:2,networkGlobalId:-239,
  marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),
  buyer:"0:"+"33".repeat(32),orderId:2,principal:"200000000",
  operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
  dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
  receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),
  masterchainSeqno:46894135,expiresAt:time+300,epoch:1
 });
 const statementBoc=statement.toBoc().toString("base64");
 const history={
  networkGlobalId:-239,statementHash:statement.hash().toString("hex"),
  marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),
  orderId:"2",masterchainProofVerified:true,
  vaultHistoricalStateAuthenticated:true,accountMerklePathVerified:true,
  vaultStorageMatched:true,authenticatedPostStateHash:"aa".repeat(32),
  transactionHash:"44".repeat(32),transactionLt:"123",
  masterchainBlock:"(-1,8000000000000000,46894135):"+"aa".repeat(32)+":"+"bb".repeat(32),
  maySign:false,mayBroadcast:false
 };
 const dir=mkdtempSync(join(tmpdir(),"mainnet-current-vault-"));
 try{
  const binary=join(dir,"lite-client"),file=join(dir,"global.json");
  writeFileSync(binary,"UNTRUSTED",{mode:0o700});
  writeFileSync(file,JSON.stringify(config()),{mode:0o600});
  const args={binary,config:file,statementBoc,historical:history,
   masterchainBlock:history.masterchainBlock,
   masterchainBytes:Buffer.from("mc"),shardBlock:"invalid",
   accountProofBytes:Buffer.from("proof"),accountBoc:Buffer.from("account"),
   expectedCodeHash:"cc".repeat(32),now:time};
  assert.throws(()=>verifyMainnetCurrentVaultContinuity(args),
   /Untrusted Mainnet Lite Client executable/);
  assert.throws(()=>verifyMainnetCurrentVaultContinuity({
   ...args,historical:{...history,networkGlobalId:-3}
  }),/Same-order authenticated Mainnet historical/);
  assert.throws(()=>verifyMainnetCurrentVaultContinuity({
   ...args,historical:{...history,authenticatedPostStateHash:undefined}
  }),/Same-order authenticated Mainnet historical/);
  assert.throws(()=>verifyMainnetCurrentVaultContinuity({
   ...args,accountProofBytes:undefined
  }),/Same-order authenticated Mainnet historical/);
  assert.throws(()=>verifyMainnetCurrentVaultContinuity({
   ...args,historical:{...history,statementHash:"ff".repeat(32)}
  }),/Same-order authenticated Mainnet historical/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 unified Mainnet settlement proof rejects incomplete or mismatched receipt evidence before any chain query",()=>{
 const time=1796100000;
 const statement=buildV3SettlementStatement({
  schemaVersion:2,networkGlobalId:-239,
  marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),
  buyer:"0:"+"33".repeat(32),orderId:2,principal:"200000000",
  operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
  dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
  receiptTransactionHash:"66".repeat(32),receiptMessageHash:"55".repeat(32),
  masterchainSeqno:46894135,expiresAt:time+300,epoch:1
 });
 const args={statementBoc:statement.toBoc().toString("base64"),now:time,
  dispatch:{},receipt:{},current:{},policy:{},
  expectedCodeHash:"aa".repeat(32),actionListBoc:Buffer.alloc(0),
  receiptBodyHash:"bb".repeat(32)};
 assert.throws(()=>verifyMainnetSettlementChainEvidence(args),/Complete Mainnet/);
 assert.throws(()=>verifyMainnetSettlementChainEvidence({
  ...args,actionListBoc:Buffer.from([0x01])
 }),/Exact Mainnet Vault statement/);
 const mismatched=buildV3SettlementStatement({
  schemaVersion:2,networkGlobalId:-239,
  marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),
  buyer:"0:"+"33".repeat(32),orderId:2,principal:"200000000",
  operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
  dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
  receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),
  masterchainSeqno:46894135,expiresAt:time+300,epoch:1
 });
 assert.throws(()=>verifyMainnetSettlementChainEvidence({
  ...args,statementBoc:mismatched.toBoc().toString("base64"),
  actionListBoc:Buffer.from([0x01])
 }),/outbound and inbound message identities disagree/);
});

test("S09 local signer/submission proof loader requires private order files and pinned identity",async()=>{
 const time=1796100000,marketplace="0:"+"11".repeat(32),vault="0:"+"22".repeat(32);
 const statement=buildV3SettlementStatement({
  schemaVersion:2,networkGlobalId:-239,marketplace,vault,
  buyer:"0:"+"33".repeat(32),orderId:2,principal:"200000000",
  operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
  dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
  receiptTransactionHash:"66".repeat(32),receiptMessageHash:"55".repeat(32),
  masterchainSeqno:46894135,expiresAt:time+300,epoch:1
 });
 const hash=statement.hash().toString("hex"),statementBoc=statement.toBoc().toString("base64");
 const dir=mkdtempSync(join(tmpdir(),"mainnet-proof-files-"));
 const policy={owner:"0:"+"aa".repeat(32),fundingSource:"0:"+"bb".repeat(32),
  verifier:"0:"+"cc".repeat(32),marketplace};
 try{
  const binary=join(dir,"lite-client"),configFile=join(dir,"config.json");
  writeFileSync(binary,"NOT TRUSTED LITE CLIENT",{mode:0o700});
  writeFileSync(configFile,JSON.stringify(config()),{mode:0o600});
  const args={directory:dir,binary,config:configFile,
   policy,expectedCodeHash:"dd".repeat(32),now:()=>time};
  const verifier=createMainnetFilesystemEvidenceVerifier(args);
  const expected={networkGlobalId:-239,statementHash:hash,marketplace,vault,orderId:"2"};
  await assert.rejects(verifier(expected),/ENOENT/);
  const file=join(dir,hash+".json");
  const bogus={masterchainBlock:"invalid",masterchainBoc:"AAAA",
   shardBlock:"invalid",shardBoc:"AAAA",transactionLt:"123",
   accountProofBoc:"AAAA",accountBoc:"AAAA"};
  writeFileSync(file,JSON.stringify({
   schemaVersion:1,networkGlobalId:-239,statementHash:hash,statementBoc,
   dispatch:bogus,receipt:bogus,current:bogus,
   actionListBoc:"AAAA",receiptBodyHash:"ee".repeat(32)
  }),{mode:0o600});
  await assert.rejects(verifier(expected),/Untrusted Mainnet Lite Client executable/);
  await assert.rejects(verifier({...expected,statementHash:"ff".repeat(32)}),/ENOENT/);
  await assert.rejects(verifier({...expected,statementBoc:"invalid"}),/not bound to exact statement/);
  chmodSync(file,0o644);
  await assert.rejects(verifier(expected),/Private bounded Mainnet evidence JSON required/);
  chmodSync(file,0o600);
  chmodSync(dir,0o755);
  assert.throws(()=>createMainnetFilesystemEvidenceVerifier(args),/directory must be private/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 producer obtains fresh untrusted Mainnet Vault BOCs without granting signing",async()=>{
 const now=1796100000,account="0:"+"22".repeat(32);
 const mc=beginCell().storeUint(0x11ef55aa,32).endCell();
 const bytes=mc.toBoc();
 const block={workchain:-1,shard:"-9223372036854775808",
  seqno:46894136,root_hash:mc.hash().toString("base64"),
  file_hash:createHash("sha256").update(bytes).digest("base64")};
 const shard={...block,workchain:0,seqno:1};
 const calls=[];
 const fetcher=async (url)=>{
  calls.push(url);
  const payload=url.includes("get_masterchain_info_ext")
   ? {last:block,last_utime:now}
   : url.includes("get_account_state")
   ? {id:block,shardblk:shard,proof:bytes.toString("hex"),
      state:bytes.toString("base64").replace(/=+$/,"")}
   : {id:block,data:bytes.toString("hex")};
  return {ok:true,json:async()=>payload};
 };
 const acquired=await fetchCurrentMainnetEvidenceSnapshot({
  account,minMasterchainSeqno:46894135,fetcher,now:()=>now
 });
 assert.equal(acquired.networkGlobalId,-239);
 assert.equal(acquired.account,account);
 assert.equal(acquired.current.masterchainBoc,bytes.toString("base64"));
 assert.equal(acquired.current.accountBoc,bytes.toString("base64"));
 assert.equal(acquired.maySign,false);
 assert.equal(acquired.mayBroadcast,false);
 assert.equal(calls.length,3);
 await assert.rejects(fetchCurrentMainnetEvidenceSnapshot({
  account,minMasterchainSeqno:46894137,fetcher,now:()=>now
 }),/stale/);
});

test("S09 pinned Mainnet historical dispatch and receipt BOCs are fetched without signing",async()=>{
 const account="0:"+"22".repeat(32);
 const make=(wc,seq,word)=>{
  const cell=beginCell().storeUint(word,32).endCell();
  const bytes=cell.toBoc();
  const id={workchain:wc,shard:"-9223372036854775808",seqno:seq,
   root_hash:cell.hash().toString("base64"),
   file_hash:createHash("sha256").update(bytes).digest("base64")};
  return {id,bytes,reference:`(${wc},8000000000000000,${seq}):`+
   cell.hash().toString("hex").toUpperCase()+":"+
   createHash("sha256").update(bytes).digest("hex").toUpperCase()};
 };
 const mc=make(-1,46894136,0x11ef55aa),shard=make(0,123,0x22ef55aa);
 const fetcher=async url=>{
  const data=url.includes("/get_account_state/")?{
   id:mc.id,shardblk:shard.id,proof:mc.bytes.toString("base64").replace(/=+$/,""),
   state:mc.bytes.toString("hex")
  }:url.includes("get_block/")&&decodeURIComponent(url).includes("(-1,")
   ?{id:mc.id,data:mc.bytes.toString("base64")}
   :{id:shard.id,data:shard.bytes.toString("base64")};
  return {ok:true,json:async()=>data};
 };
 const snapshot=await fetchMainnetHistoricalTransactionSnapshot({
  account,masterchainBlock:mc.reference,shardBlock:shard.reference,
  transactionLt:"99",withAccount:true,fetcher
 });
 assert.equal(snapshot.networkGlobalId,-239);
 assert.equal(snapshot.masterchainBoc,mc.bytes.toString("base64"));
 assert.equal(snapshot.shardBoc,shard.bytes.toString("base64"));
 assert.equal(snapshot.accountBoc,mc.bytes.toString("base64"));
 assert.equal(snapshot.maySign,false);
 assert.equal(snapshot.mayBroadcast,false);
});


test("S09 transport normalizes exact BOC bytes without relaxing size or serialization checks",()=>{
 const bytes=beginCell().storeUint(123,16).endCell().toBoc();
 for(const value of [bytes.toString("hex"),bytes.toString("hex").toUpperCase(),
  bytes.toString("base64"),bytes.toString("base64").replace(/=+$/,"")])
  assert.deepEqual(readMainnetTransportBoc(value,"test"),bytes);
 for(const invalid of ["AAAA","b5ee9c72"," b5ee9c72","A","b5ee9c72ff",
  bytes.toString("base64")+"="])
  assert.throws(()=>readMainnetTransportBoc(invalid,"test"));
 assert.throws(()=>readMainnetTransportBoc(bytes.toString("hex"),"test",bytes.length-1));
});


test("S09 incremental Mainnet proof starts only from a strictly earlier authenticated anchor",()=>{
 const block=(seqno,suffix)=>"(-1,8000000000000000,"+seqno+"):"+suffix;
 const checkpoint=block(46894135,"checkpoint");
 const anchors=[{seqno:110084513,masterchainBlock:block(110084513,"dispatch")},
  {seqno:110084514,masterchainBlock:block(110084514,"receipt")},
  {seqno:110084600,masterchainBlock:block(110084600,"later")}];
 assert.equal(selectMainnetProofSource(checkpoint,110084513,anchors),checkpoint);
 assert.equal(selectMainnetProofSource(checkpoint,110084514,anchors),anchors[0].masterchainBlock);
 assert.equal(selectMainnetProofSource(checkpoint,110084599,anchors),anchors[1].masterchainBlock);
});


test("S09 LiteServer temporary HTTP failures retry without treating failures as proof",async()=>{
 let calls=0,waits=0;
 const result=await fetchMainnetLiteJson("/v2/liteserver/test",async()=>{
  calls++;
  return calls===1?{ok:false,status:429}:{ok:true,json:async()=>({value:1})};
 },async()=>{waits++;});
 assert.deepEqual(result,{value:1});
 assert.equal(calls,2);assert.equal(waits,1);
 await assert.rejects(fetchMainnetLiteJson("/v2/liteserver/test",async()=>({ok:false,status:403}),async()=>{throw Error("must not retry");}),/HTTP 403/);
});

test("Ads opt-in bounded native proof fallback keeps exact target and rejects invalid proof",()=>{
 const target="(-1,8000000000000000,46894136):"+"a".repeat(64)+":"+"b".repeat(64);
 const good="valid complete proof chain: last block is "+target;
 const seen=[];
 const policy={serverIndex:0,serverCount:4,maxServerAttempts:3,target};
 assert.equal(runBoundedMainnetProof({...policy,prove:index=>{seen.push(index);if(index===0)throw Object.assign(Error("command failed"),{stderr:"Error : 602 : state already gc'd"});return good}}),1);
 assert.deepEqual(seen,[0,1]);
 seen.length=0;
 assert.throws(()=>runBoundedMainnetProof({...policy,prove:index=>{seen.push(index);throw Object.assign(Error("command failed"),{stderr:"Error : 602 : state already gc'd; invalid proof"})}}),/command failed/);
 assert.deepEqual(seen,[0]);
 seen.length=0;
 assert.throws(()=>runBoundedMainnetProof({...policy,prove:index=>{seen.push(index);return good.replace("46894136","46894137")}}),/Exact complete proof required/);
 assert.deepEqual(seen,[0]);
 seen.length=0;
 assert.throws(()=>runBoundedMainnetProof({...policy,prove:index=>{seen.push(index);throw Object.assign(Error("timeout"),{code:"ETIMEDOUT"})}}),/timeout/);
 assert.deepEqual(seen,[0,1,2]);
 assert.throws(()=>runBoundedMainnetProof({...policy,maxServerAttempts:5,prove:()=>good}),/Invalid bounded/);
});
