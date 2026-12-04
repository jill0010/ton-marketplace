import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Dictionary} from "@ton/core";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectVaultMerkleProofEnvelope}
 from "./v3-testnet-vault-merkle-envelope.mjs";

const now=1796100000;
const cell=buildV3SettlementStatement({
 schemaVersion:2,networkGlobalId:-3,marketplace:"0:"+"11".repeat(32),
 vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
 orderId:1,principal:"200000000",operationId:1,queryId:1,
 dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
 dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
 receiptMessageHash:"77".repeat(32),masterchainSeqno:100,expiresAt:now+300,epoch:1
});
const statementBoc=cell.toBoc().toString("base64");
const masterchainBlock="(-1,8000000000000000,101):"+"AA".repeat(32)+":"+"BB".repeat(32);
const shardBlock="(0,8000000000000000,100):"+"CC".repeat(32)+":"+"DD".repeat(32);
const ordinary=beginCell().storeUint(3,8).storeUint(0,32).endCell().toBoc().toString("base64");
const args={statementBoc,masterchainBlock,shardBlock,
 accountProofBoc:ordinary,shardProofBoc:ordinary,now};

test("rejects ordinary cells pretending to be Merkle proofs",()=>{
 assert.throws(()=>inspectVaultMerkleProofEnvelope(args),/exotic account Merkle proof/);
});
test("rejects missing, invalid or noncanonical BOC data before asserting any chain proof",()=>{
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,accountProofBoc:"!!!"}));
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,shardProofBoc:""}));
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,accountProofBoc:"AA=="}));
});
test("rejects wrong networks, malformed block identities and expired statement",()=>{
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,masterchainBlock:"(0,8000000000000000,101):"+"AA".repeat(32)+":"+"BB".repeat(32)}));
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,shardBlock:"bad shard"}));
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,now:now+301}));
});

test("genuine exotic TON Merkle proof roots match pinned commitments but remain non-authoritative",()=>{
 const d=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.Uint(32));
 d.set(1,11);d.set(2,22);
 const rootHash=beginCell().storeDictDirect(d).endCell().hash().toString("hex");
 const boc=d.generateMerkleProof([1]).toBoc().toString("base64");
 const report=inspectVaultMerkleProofEnvelope({...args,
  accountProofBoc:boc,shardProofBoc:boc,
  expectedAccountRootHash:rootHash,expectedShardRootHash:rootHash
 });
 assert.equal(report.suppliedRootCommitmentsMatched,true);
 assert.equal(report.accountProofRootHash,rootHash);
 assert.equal(report.shardProofRootHash,rootHash);
 assert.equal(report.verifiedAccountDictionaryMembership,false);
 assert.equal(report.verifiedMasterchainToShardRoot,false);
 assert.equal(report.maySign,false);
 assert.throws(()=>inspectVaultMerkleProofEnvelope({...args,
  accountProofBoc:boc,shardProofBoc:boc,
  expectedAccountRootHash:"aa".repeat(32),expectedShardRootHash:rootHash
 }),/does not match/);
});
