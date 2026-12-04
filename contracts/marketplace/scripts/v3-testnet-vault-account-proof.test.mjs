import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {verifyVaultPostStateAtAuthenticatedTransaction} from "./v3-testnet-vault-account-proof.mjs";
const now=1796100000;
const statementBoc=buildV3SettlementStatement({
 schemaVersion:2,networkGlobalId:-3,
 marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
 orderId:1,principal:"200000000",operationId:1,queryId:1,
 dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
 dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
 receiptMessageHash:"77".repeat(32),masterchainSeqno:100,
 expiresAt:now+300,epoch:1
}).toBoc().toString("base64");
test("cannot convert relayed JSON or RPC getters into an authenticated Vault state",()=>{
 const args={statementBoc,now,policy:{},expectedCodeHash:"aa".repeat(32),
  proof:{masterchainSeqno:100,authenticatedAccountState:true,masterchainProofVerified:true,
   shardDescriptorChecked:true,latestVaultStateVerified:true},
  local:{binary:"relative",config:"relative",blockFile:"relative",accountBocFile:"relative"}};
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction(args),/Pinned testnet account proof/);
 // Missing transaction location must fail BEFORE Lite Client I/O.
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction({
  ...args,local:{binary:"/fake/lite-client",config:"/fake/config",
   blockFile:"/fake/block.boc",accountBocFile:"/fake/account.boc"}
 }),/Pinned testnet account proof/);
 // A syntactically valid transaction locator reaches the independently
 // pinned local Lite Client, which must refuse the nonexistent binary.
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction({
  ...args,
  proof:{...args.proof,transactionHash:"44".repeat(32),transactionLt:"1"},
  local:{binary:"/fake/lite-client",config:"/fake/config",
   blockFile:"/fake/block.boc",accountBocFile:"/fake/account.boc"}
 }),/ENOENT|Untrusted|Local/);
});
test("older Masterchain and unsigned statement cannot authenticate current Vault",()=>{
 const args={statementBoc,now,policy:{},expectedCodeHash:"aa".repeat(32),
  proof:{masterchainSeqno:99},local:{}};
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction(args),/Pinned testnet account proof/);
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction({...args,statementBoc:"not-boc"}));
});

test("forged latest-state flags cannot substitute for authenticated account state",()=>{
 const args={statementBoc,now,policy:{},expectedCodeHash:"aa".repeat(32),
  proof:{masterchainSeqno:101,latestVaultStateVerified:true,subsequentTransactionsExcluded:true},
  local:{binary:"relative",config:"relative",blockFile:"relative",accountBocFile:"relative",
   latestVaultStateVerified:true}};
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction(args),/Pinned testnet account proof/);
});

test("an unauthenticated or missing post-state transaction locator fails before Lite Client execution",()=>{
 const base={statementBoc,now,policy:{},expectedCodeHash:"aa".repeat(32),
   proof:{masterchainSeqno:100,transactionHash:"44".repeat(32),transactionLt:"1"},
   local:{binary:"/fake/lite-client",config:"/fake/config",
     blockFile:"/fake/block.boc",accountBocFile:"/fake/account.boc"}};
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction({...base,proof:{...base.proof,transactionHash:"bad"}}),/Pinned testnet account proof/);
 assert.throws(()=>verifyVaultPostStateAtAuthenticatedTransaction({...base,proof:{masterchainSeqno:100}}),/Pinned testnet account proof/);
});
