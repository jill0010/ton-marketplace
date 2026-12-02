import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {compareVaultObservedHeads,observeVaultHeadProgression}
 from "./v3-testnet-vault-head-progression.mjs";

const now=1796100000, vault="0:"+"22".repeat(32);
const statement=buildV3SettlementStatement({
 schemaVersion:2,networkGlobalId:-3,marketplace:"0:"+"11".repeat(32),
 vault,buyer:"0:"+"33".repeat(32),orderId:1,principal:"200000000",
 operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
 dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
 receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),
 masterchainSeqno:100,expiresAt:now+300,epoch:1
});
const statementBoc=statement.toBoc().toString("base64");
const report=seqno=>({
 account:vault,networkGlobalId:-3,
 observedMasterchainHeadAuthenticated:true,
 accountTranscriptBoundToHead:true,
 currentShardMerkleMembershipVerified:false,
 latestVaultStateVerified:false,maySign:false,mayBroadcast:false,
 masterchainBlock:`(-1,8000000000000000,${seqno}):${"AA".repeat(32)}:${"BB".repeat(32)}`,
 shardBlock:`(0,8000000000000000,${seqno}):${"CC".repeat(32)}:${"DD".repeat(32)}`
});
test("two independently authenticated heads advance without granting signing",()=>{
 const r=compareVaultObservedHeads({statementBoc,first:report(105),second:report(109),now});
 assert.equal(r.observedHeadAdvanced,true);
 assert.equal(r.firstMasterchainSeqno,105);
 assert.equal(r.secondMasterchainSeqno,109);
 assert.equal(r.currentShardMerkleMembershipVerified,false);
 assert.equal(r.latestVaultStateVerified,false);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});
test("head progression rejects stale, identical and non-monotonic observations",()=>{
 const bad=(first,second)=>assert.throws(()=>compareVaultObservedHeads({
  statementBoc,first,second,now
 }));
 bad(report(99),report(101));
 bad(report(105),report(105));
 bad(report(105),report(104));
 bad(report(105),{...report(106),account:"0:"+"ee".repeat(32)});
 bad(report(105),{...report(106),maySign:true});
 bad(report(105),{...report(106),accountTranscriptBoundToHead:false});
});
test("progression requests the second authenticated observation after the first",()=>{
 const seen=[];
 const fetchVault=options=>{
  seen.push(options);
  return seen.length===1?report(105):report(108);
 };
 const r=observeVaultHeadProgression({
  statementBoc,binary:"/irrelevant/pinned",config:"/irrelevant/pinned",fetchVault,now
 });
 assert.equal(seen.length,2);
 assert.equal(seen[0].minMasterchainSeqno,100);
 assert.equal(seen[1].minMasterchainSeqno,106);
 assert.equal(r.maySign,false);
});
