import test from "node:test";
import assert from "node:assert/strict";
import { F03_CANDIDATES } from "./s08-f03-testnet-account-preflight.mjs";
import { F03_DEPLOY_STEPS, F03_REFRESHED_CANDIDATES, checkF03DeploymentState } from "./s08-f03-deployment-step-preflight.mjs";

const ZERO = "00".repeat(32);
const HASHES=Object.fromEntries(F03_DEPLOY_STEPS.map(role => [role, ZERO]));
function snapshot(active = []) {
  return Object.fromEntries(F03_DEPLOY_STEPS.map(role => [role, {
    address: F03_CANDIDATES[role],
    state: active.includes(role) ? "active" : "uninitialized",
    codeHash: active.includes(role) ? ZERO : null,
    codePresent: active.includes(role),
    dataPresent: active.includes(role),
  }]));
}
test("F03 fresh preflight for first step requires all four accounts uninitialized", () => {
  assert.equal(checkF03DeploymentState("marketplace","before",snapshot(),HASHES).noTransactionSent,true);
  assert.throws(()=>checkF03DeploymentState("marketplace","before",snapshot(["marketplace"]),HASHES),/occupied/);
});
test("F03 every later step requires previously deployed code hashes and empty target", () => {
  for(let step=1;step<4;step++){
    const previous=F03_DEPLOY_STEPS.slice(0,step);
    const stage=F03_DEPLOY_STEPS[step];
    assert.deepEqual(checkF03DeploymentState(stage,"before",snapshot(previous),HASHES).verifiedRoles,previous);
    const incorrect=snapshot(previous);incorrect[previous[0]].codeHash="ff".repeat(32);
    assert.throws(()=>checkF03DeploymentState(stage,"before",incorrect,HASHES),/not verified/);
    const occupied=snapshot([...previous,stage]);
    assert.throws(()=>checkF03DeploymentState(stage,"before",occupied,HASHES),/occupied/);
  }
});
test("F03 postflight validates completed target without retrying or approving mainnet",()=>{
  const all=F03_DEPLOY_STEPS.slice();
  assert.equal(checkF03DeploymentState("coordinator","after",snapshot(all),HASHES).mainnetApproved,false);
  const lost=snapshot(all);lost.verifier.state="uninitialized";
  assert.throws(()=>checkF03DeploymentState("coordinator","after",lost,HASHES),/not verified/);
});
test("F03 malformed state, wrong identity, and missing hashes are rejected",()=>{
  const rows=snapshot();rows.escrow.address=F03_CANDIDATES.verifier;
  assert.throws(()=>checkF03DeploymentState("marketplace","before",rows,HASHES),/identity mismatch/);
  assert.throws(()=>checkF03DeploymentState("marketplace","before",snapshot(),{}),/expected code hash/);
  assert.throws(()=>checkF03DeploymentState("wrong","before",snapshot(),HASHES),/Invalid/);
});

test("F03 refreshed 2026-12-03 deployment checks use exact new addresses",()=>{
  const fresh=Object.fromEntries(F03_DEPLOY_STEPS.map(role=>[role,{
    address:F03_REFRESHED_CANDIDATES[role],state:"uninitialized",
    codeHash:null,codePresent:false,dataPresent:false
  }]));
  assert.equal(checkF03DeploymentState("marketplace","before",fresh,HASHES,F03_REFRESHED_CANDIDATES).noTransactionSent,true);
  assert.throws(()=>checkF03DeploymentState("marketplace","before",fresh,HASHES),/identity mismatch/);
  assert.throws(()=>checkF03DeploymentState("marketplace","before",fresh,HASHES,{...F03_REFRESHED_CANDIDATES}),/Unknown F03/);
});
