import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {signApprovedStatement,aggregateQuorum} from "./v3-independent-signing.mjs";
import {beginCell} from "@ton/core";
import {inspectTestnetSettlementSubmission} from "./v3-testnet-settlement-submission-gate.mjs";
const now=1796100000;
const marketplace="0:"+"11".repeat(32),owner="0:"+"cc".repeat(32),vault="0:"+"22".repeat(32);
const statement=buildV3SettlementStatement({
 schemaVersion:2,networkGlobalId:-3,marketplace,vault,
 buyer:"0:"+"33".repeat(32),orderId:2,principal:"200000000",
 operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
 dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
 receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),
 masterchainSeqno:100,expiresAt:now+300,epoch:1
});
const hash=statement.hash().toString("hex");
const seeds=[0,1,2].map(()=>randomBytes(32).toString("hex"));
const packets=seeds.map((seed,i)=>signApprovedStatement(statement,hash,i,seed));
const bundle=aggregateQuorum(statement,packets.map(p=>p.publicKey),packets);
const body=beginCell().storeUint(0x72730503,32).storeRef(statement).storeRef(bundle).endCell();
const assembled={networkGlobalId:-3,statementHash:hash,
 vault,marketplace,orderId:"2",epoch:1,quorumVerified:true,
 mayBroadcast:false,bodyBoc:body.toBoc().toString("base64")};
const auth={networkGlobalId:-3,sender:marketplace,marketplace,owner,trustedKeys:packets.map(p=>p.publicKey)};
test("historic authenticated Vault proof never enables testnet broadcast",()=>{
 const proof={account:vault,authenticatedVaultStateAtTransaction:true,
   latestMasterchainProofVerified:true,subsequentTransactionsExcluded:false};
 assert.throws(()=>inspectTestnetSettlementSubmission({assembled,proof,authorization:auth,now}),
 /Authenticated current Vault account proof unavailable/);
});
test("unauthorized wallet and wrong network fail before broadcast",()=>{
 assert.throws(()=>inspectTestnetSettlementSubmission({assembled,proof:{},authorization:{...auth,sender:"0:"+"dd".repeat(32)},now}),/Sender is not Vault marketplace or owner/);
 assert.throws(()=>inspectTestnetSettlementSubmission({assembled:{...assembled,networkGlobalId:-239},proof:{},authorization:auth,now}),/Unverified testnet/);
 assert.throws(()=>inspectTestnetSettlementSubmission({assembled:{...assembled,marketplace:"0:"+"dd".repeat(32)},proof:{},authorization:auth,now}),/identity mismatch/);
});
test("forged latest-state booleans cannot trigger an unimplemented broadcast",()=>{
 const proof={account:vault,authenticatedCurrentShardAccount:true,
 latestMasterchainProofVerified:true,subsequentTransactionsExcluded:true};
 assert.throws(()=>inspectTestnetSettlementSubmission({assembled,proof,authorization:auth,now}),
 /TESTNET_SETTLEMENT_BROADCAST_NOT_IMPLEMENTED/);
});

test("forged embedded bundle and changed verifier keys fail closed before wallet authorization",()=>{
 const forged=beginCell().storeUint(0x72730503,32)
  .storeRef(statement)
  .storeRef(beginCell().storeBit(0).endCell()).endCell();
 assert.throws(()=>inspectTestnetSettlementSubmission({
  assembled:{...assembled,bodyBoc:forged.toBoc().toString("base64")},
  proof:{},authorization:auth,now
 }),/Exactly three detached signatures required/);
 assert.throws(()=>inspectTestnetSettlementSubmission({
  assembled,proof:{},
  authorization:{...auth,trustedKeys:[auth.trustedKeys[1],auth.trustedKeys[0],auth.trustedKeys[2]]},now
 }),/signature|wrong|invalid|verify/i);
 assert.throws(()=>inspectTestnetSettlementSubmission({
  assembled,proof:{},authorization:{...auth,trustedKeys:[auth.trustedKeys[0],auth.trustedKeys[0],auth.trustedKeys[2]]},now
 }),/Three distinct pinned verifier/);
});
