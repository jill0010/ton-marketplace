import test from "node:test";
import assert from "node:assert/strict";
import {
  F03_CANDIDATES, F03_TESTNET_ENDPOINT,
  validateF03Candidates, inspectF03Account, preflightF03TestnetAccounts, requireF03DeploymentPreflight, requireF03SameRunPreflight, buildF03ReadOnlyExecutionHandoff, validateF03DeploymentIdentity, F03_MANIFEST,
} from "./s08-f03-testnet-account-preflight.mjs";

const ok = (result) => ({ ok: true, json: async () => ({ ok: true, result }) });
const empty = { state: "uninitialized", code: "", data: "" };

test("F03 permits exactly the pinned four TESTNET accounts", () => {
  const result = validateF03Candidates(F03_CANDIDATES);
  assert.equal(Object.keys(result).length, 4);
  assert.notEqual(result.marketplace, result.verifier);
  assert.throws(() => validateF03Candidates({ ...F03_CANDIDATES, verifier: F03_CANDIDATES.marketplace }), /identity mismatch/);
  assert.throws(() => validateF03Candidates({ ...F03_CANDIDATES, extra: "test" }), /exactly four/);
  assert.throws(() => validateF03Candidates({ ...F03_CANDIDATES, marketplace: "EQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM" }), /testnet-only|checksum/);
});
test("F03 fails closed for active, frozen, unknown, or coded accounts", () => {
  assert.deepEqual(inspectF03Account("marketplace", empty), {state:"uninitialized",codePresent:false,dataPresent:false});
  for (const result of [
    { ...empty, state: "active" },
    { ...empty, state: "frozen" },
    { ...empty, state: "nonexist" },
    { ...empty, state: "uninit" },
    { ...empty, code: "boc" },
    { ...empty, data: "boc" },
    null,
  ]) assert.throws(() => inspectF03Account("verifier", result));
});
test("F03 read-only preflight performs four GET requests and never authorizes deployment", async () => {
  let count = 0;
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).origin, new URL(F03_TESTNET_ENDPOINT).origin);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    count++;
    return ok(empty);
  };
  const result = await preflightF03TestnetAccounts(F03_CANDIDATES, fetcher);
  assert.equal(count, 4);
  assert.equal(result.allUninitialized, true);
  assert.equal(result.noTransactionSent, true);
  assert.equal(result.deploymentAuthorized, false);
  assert.equal(result.releaseGate, "NO_GO");
});
test("F03 rejects partial deploy and unavailable RPC", async () => {
  let count=0;
  await assert.rejects(() => preflightF03TestnetAccounts(F03_CANDIDATES, async () =>
    ok(++count === 2 ? { ...empty, state: "active" } : empty)), /not safely uninitialized/);
  await assert.rejects(() => preflightF03TestnetAccounts(F03_CANDIDATES, async () =>
    ({ ok: false, status: 429 })), /RPC unavailable/);
  await assert.rejects(() => preflightF03TestnetAccounts(F03_CANDIDATES, async () =>
    ({ ok: true, json: async () => ({ ok: false }) })), /RPC rejected/);
});

test("F03 preflight evidence gate rejects altered or incomplete account reports", async () => {
  const report = await preflightF03TestnetAccounts(
    F03_CANDIDATES, async () => ok(empty),
  );
  assert.equal(requireF03DeploymentPreflight(report).transactionAuthorized, false);
  assert.throws(() => requireF03DeploymentPreflight({ ...report, deploymentAuthorized: true }), /Missing verified/);
  assert.throws(() => requireF03DeploymentPreflight({ ...report, threshold: 2 }), /Missing verified/);
  assert.throws(() => requireF03DeploymentPreflight({ ...report, accounts: { ...report.accounts, verifier: {...report.accounts.verifier, state:"active"} } }), /mismatch/);
  assert.throws(() => requireF03DeploymentPreflight({ ...report, accounts: { marketplace:report.accounts.marketplace } }), /Incomplete/);
});

test("F03 deployment intent cannot escape exact manifest or authorize a broadcast", () => {
  const intent = {...F03_MANIFEST, addresses: F03_CANDIDATES};
  assert.deepEqual(validateF03DeploymentIdentity(intent), {
    identityVerified: true, broadcastApproved: false, releaseGate: "NO_GO",
  });
  for (const tampered of [
    {...intent, threshold: 2},
    {...intent, networkGlobalId: -239},
    {...intent, epoch: 2},
    {...intent, nonce: 20261202},
    {...intent, sourceCommit: "0".repeat(40)},
    {...intent, addresses: {...F03_CANDIDATES, verifier: F03_CANDIDATES.marketplace}},
  ]) assert.throws(() => validateF03DeploymentIdentity(tampered));
});

test("F03 same-run preflight rejects stale or foreign execution snapshots", async () => {
  const report=await preflightF03TestnetAccounts(F03_CANDIDATES, async()=>ok(empty));
  const current={...report,runId:"12345",checkedAtMs:100000};
  assert.equal(requireF03SameRunPreflight(current,"12345",110000).broadcastApproved,false);
  assert.throws(()=>requireF03SameRunPreflight(current,"other",110000),/Stale or wrong-run/);
  assert.throws(()=>requireF03SameRunPreflight(current,"999",110000),/Stale or wrong-run/);
  assert.throws(()=>requireF03SameRunPreflight(current,"12345",131000),/Stale or wrong-run/);
  assert.throws(()=>requireF03SameRunPreflight({...current,checkedAtMs:120000},"12345",110000),/Stale or wrong-run/);
});

test("F03 handoff combines exact identity and same-run snapshot without a broadcast token", async () => {
  const report=await preflightF03TestnetAccounts(F03_CANDIDATES,async()=>ok(empty));
  const run={...report,runId:"46689513044",checkedAtMs:100000};
  const identity={...F03_MANIFEST,addresses:F03_CANDIDATES};
  const result=buildF03ReadOnlyExecutionHandoff(identity,run,"46689513044",110000);
  assert.equal(result.permittedAction,"READ_ONLY");
  assert.equal(result.broadcastApproved,false);
  assert.equal(result.releaseGate,"NO_GO");
  assert.deepEqual(Object.keys(result.addresses).sort(),Object.keys(F03_CANDIDATES).sort());
  assert.throws(()=>buildF03ReadOnlyExecutionHandoff(identity,run,"46689513045",110000),/Stale or wrong-run/);
  assert.throws(()=>buildF03ReadOnlyExecutionHandoff(identity,run,"46689513044",131000),/Stale or wrong-run/);
  assert.throws(()=>buildF03ReadOnlyExecutionHandoff({...identity,threshold:2},run,"46689513044",110000),/differs/);
});
