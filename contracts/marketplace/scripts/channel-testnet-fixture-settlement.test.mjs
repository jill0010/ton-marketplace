import test from "node:test";
import assert from "node:assert/strict";
import {verifyArchivedFixture,checkFreshFixture,validateFixtureFields} from "./channel-testnet-fixture-settlement.mjs";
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
