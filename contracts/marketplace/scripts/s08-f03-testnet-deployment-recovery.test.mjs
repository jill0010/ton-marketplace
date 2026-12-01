import test from "node:test";
import assert from "node:assert/strict";
import { F03_CANDIDATES } from "./s08-f03-testnet-account-preflight.mjs";
import {classifyF03DeploymentSnapshot, assertNoF03AutomaticRecovery} from "./s08-f03-testnet-deployment-recovery.mjs";

function snapshot(states) {
  return { addresses: F03_CANDIDATES, accounts: Object.fromEntries(
    Object.entries(F03_CANDIDATES).map(([role, address]) => [role, {address, state: states[role] ?? "uninitialized"}]),
  ) };
}
test("all four uninitialized accounts produce only a preflight, never deployment approval", () => {
  const r=classifyF03DeploymentSnapshot(snapshot({}));
  assert.equal(r.decision,"PREFLIGHT_ONLY");
  assert.equal(r.allUninitialized,true);
  assert.equal(r.deploymentAuthorized,false);
  assert.equal(r.canRerunFundedDeployment,false);
  assert.equal(assertNoF03AutomaticRecovery(r).releaseGate,"NO_GO");
});
test("partial completed deployment must stop and be inspected read-only", () => {
  for (const role of Object.keys(F03_CANDIDATES)) {
    const r=classifyF03DeploymentSnapshot(snapshot({[role]:"active"}));
    assert.equal(r.decision,"READ_ONLY_RECOVERY_REQUIRED");
    assert.equal(r.partialDeploymentPossible,true);
    assert.equal(r.canRerunFundedDeployment,false);
  }
});
test("all four active cannot bypass read-only evidence and reauthorize a rerun", () => {
  const all=Object.fromEntries(Object.keys(F03_CANDIDATES).map(role=>[role,"active"]));
  const r=classifyF03DeploymentSnapshot(snapshot(all));
  assert.equal(r.decision,"READ_ONLY_RECOVERY_REQUIRED");
  assert.equal(r.canRerunFundedDeployment,false);
});
test("frozen accounts or malformed evidence stop closed", () => {
  assert.equal(classifyF03DeploymentSnapshot(snapshot({verifier:"frozen"})).decision,"HARD_STOP_FROZEN");
  const broken=snapshot({});
  broken.accounts.marketplace.address=F03_CANDIDATES.verifier;
  assert.throws(()=>classifyF03DeploymentSnapshot(broken),/Invalid F03/);
  const incomplete=snapshot({});
  delete incomplete.accounts.escrow;
  assert.throws(()=>classifyF03DeploymentSnapshot(incomplete),/Partial or extra/);
  assert.throws(()=>classifyF03DeploymentSnapshot(snapshot({coordinator:"unknown"})),/Invalid F03/);
  assert.throws(()=>assertNoF03AutomaticRecovery({deploymentAuthorized:true,canRerunFundedDeployment:false,noTransactionSent:true}),/Unsafe F03/);
});
