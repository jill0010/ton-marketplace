import test from "node:test";
import assert from "node:assert/strict";
import {verifyArchivedFixture,checkFreshFixture,validateFixtureFields,makeCoordinatedFields} from "./channel-testnet-fixture-settlement.mjs";
test("archived payment digest and immutable fixture scope",()=>{
 const p=verifyArchivedFixture();
 checkFreshFixture(p);
 assert.throws(()=>checkFreshFixture({...p,amountNano:"1"}),/Different fixture/);
 assert.throws(()=>checkFreshFixture({...p,unchangedFundedStateAtAuthenticatedHead:false}),/Missing independent/);
 const fields={networkGlobalId:-3,vault:p.vault,orderId:p.orderId,evidenceHash:p.evidenceHash,outcome:1,costsNano:"0",expiresAt:1900000900};
 validateFixtureFields(fields,1900000000);
 for(const change of [{networkGlobalId:-239},{outcome:2},{costsNano:"1"},{vault:"0:"+"f".repeat(64)},{expiresAt:1900000001}]){
  assert.throws(()=>validateFixtureFields({...fields,...change},1900000000));
 }
});

// Machine-readable settlement documents must not include native proof progress.
// This also catches regressions if the shared proof adapter reverts to console.log.
import {readFileSync} from "node:fs";
test("native proof progress is on stderr and settlement JSON is on stdout",()=>{
 const proof=readFileSync(new URL("./v3-testnet-masterchain-proof.mjs",import.meta.url),"utf8");
 const cli=readFileSync(new URL("./channel-testnet-fixture-settlement.mjs",import.meta.url),"utf8");
 assert.match(proof,/process\.stderr\.write\("TESTNET authenticated Masterchain segment /);
 assert.doesNotMatch(proof,/console\.log\(/);
 assert.match(cli,/function emit\(value\)\{process\.stdout\.write\(JSON\.stringify\(value,null,2\)/);
});

test("coordinated decision starts after historical readiness, not before",()=>{
 const p=verifyArchivedFixture(),c={vault:p.vault,orderId:p.orderId};
 const fields=makeCoordinatedFields(c,1900000000);
 assert.equal(fields.expiresAt,1900000900);
 assert.equal(fields.evidenceHash,p.evidenceHash);
 assert.equal(fields.outcome,1);
 assert.throws(()=>makeCoordinatedFields({...c,vault:"0:"+"f".repeat(64)},1900000000));
});
