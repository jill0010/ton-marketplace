// F03-03: read-only, fail-closed preflight for an exact isolated 3/3 candidate.
// Never accepts signing material; never calls a broadcast/transaction endpoint.
import { pathToFileURL } from "node:url";
import { normalizeV3TestnetAddress } from "./verify-v3-testnet.mjs";

export const F03_CANDIDATES = Object.freeze({
  marketplace: "kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM",
  escrow: "kQBg0r8DE-yw95FomzFnxyP43eZ8yw0Ju98hDzBK2Q6FWDXr",
  verifier: "kQAeznSLiBrXnv96g1Lq1is9gF-6hwT2UPbDau8s1RD_fEny",
  coordinator: "kQAf8UiIUcRFbz785xPQKfThpwamSJ1UiMo_XuldhcJn3td4",
});
export const F03_MANIFEST = Object.freeze({
  sourceCommit: "a1a293aa0a186f34f02dbe7740c824b5e3814584",
  networkGlobalId: -3, threshold: 3, epoch: 1, nonce: 20261201,
});
export const F03_TESTNET_ENDPOINT = "https://testnet.toncenter.com/api/v2/getAddressInformation";

// Independent preflight identity: a caller cannot turn the read-only result
// into an execution token simply by setting a boolean. Source and manifest
// must match the exact candidate that passed offline F03-02.
export function validateF03DeploymentIdentity(intent) {
  if (!intent || typeof intent !== "object") throw new Error("Missing F03 deployment intent");
  if (intent.networkGlobalId !== -3 || intent.threshold !== 3 ||
      intent.epoch !== 1 || intent.nonce !== 20261201 ||
      intent.sourceCommit !== F03_MANIFEST.sourceCommit) {
    throw new Error("F03 deployment intent differs from accepted 3/3 candidate");
  }
  validateF03Candidates(intent.addresses);
  return { identityVerified: true, broadcastApproved: false, releaseGate: "NO_GO" };
}

export function validateF03Candidates(addresses, pinnedCandidates=F03_CANDIDATES) {
  if (!addresses || typeof addresses !== "object") throw new Error("Missing exact F03 candidate addresses");
  const entries = Object.entries(pinnedCandidates);
  const normalized = {};
  for (const [role, expected] of entries) {
    if (typeof addresses[role] !== "string") throw new Error("Missing F03 " + role);
    const actual = normalizeV3TestnetAddress(addresses[role]);
    const pinned = normalizeV3TestnetAddress(expected);
    if (actual !== pinned) throw new Error("F03 candidate identity mismatch for " + role);
    normalized[role] = actual;
  }
  if (Object.keys(addresses).length !== entries.length ||
      new Set(Object.values(normalized)).size !== entries.length) {
    throw new Error("F03 candidate set must contain exactly four distinct accounts");
  }
  return normalized;
}

export function inspectF03Account(role, result) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error("Invalid account data: " + role);
  }
  // Only TON Center's uninitialized state is accepted. An active, frozen,
  // unknown or malformed state is a hard stop, including partially deployed sets.
  if (result.state !== "uninitialized") {
    throw new Error("F03 account not safely uninitialized: " + role + " (" + String(result.state) + ")");
  }
  if (result.code !== "" && result.code !== null && result.code !== undefined) {
    throw new Error("Unexpected code in F03 uninitialized account: " + role);
  }
  if (result.data !== "" && result.data !== null && result.data !== undefined) {
    throw new Error("Unexpected data in F03 uninitialized account: " + role);
  }
  return { state: "uninitialized", codePresent: false, dataPresent: false };
}

// This is not a transaction gate: only a locked same-run deployment workflow
// may consume such a snapshot, and even then every broadcast needs a fresh
// account-state read and per-address receipt reconciliation.
export function requireF03SameRunPreflight(report, expectedRunId, nowMs = Date.now()) {
  requireF03DeploymentPreflight(report);
  if (typeof expectedRunId !== "string" || !/^[0-9]+$/.test(expectedRunId) ||
      report.runId !== expectedRunId ||
      !Number.isSafeInteger(report.checkedAtMs) ||
      report.checkedAtMs > nowMs ||
      nowMs - report.checkedAtMs > 30_000) {
    throw new Error("Stale or wrong-run F03 account snapshot");
  }
  return { freshSnapshot: true, sameRun: true, broadcastApproved: false, releaseGate: "NO_GO" };
}

// Deployment is never permitted directly from a successful read-only RPC snapshot.
// Keep account evidence separate from a same-run authorized execution plan.
export function requireF03DeploymentPreflight(report, expectedAddresses = F03_CANDIDATES) {
  if (!report || report.noTransactionSent !== true ||
      report.allUninitialized !== true ||
      report.deploymentAuthorized !== false ||
      report.releaseGate !== "NO_GO" ||
      report.networkGlobalId !== -3 || report.threshold !== 3 ||
      report.candidateNonce !== 20261201) {
    throw new Error("Missing verified F03 read-only preflight evidence");
  }
  validateF03Candidates(expectedAddresses);
  const expected = Object.keys(F03_CANDIDATES);
  if (!report.accounts || Object.keys(report.accounts).length !== expected.length) {
    throw new Error("Incomplete F03 account preflight evidence");
  }
  for (const role of expected) {
    const item = report.accounts[role];
    if (!item || normalizeV3TestnetAddress(item.address) !==
        normalizeV3TestnetAddress(F03_CANDIDATES[role]) ||
        item.state !== "uninitialized" ||
        item.codePresent !== false || item.dataPresent !== false) {
      throw new Error("F03 preflight evidence mismatch: " + role);
    }
  }
  return { identityVerified: true, chainStateSnapshotVerified: true,
           transactionAuthorized: false, releaseGate: "NO_GO" };
}

// Fail closed before constructing any executable operation. This plan carries
// only the exact accepted contract identities; it deliberately has no broadcast
// target, no transaction, no secrets and no approval token.
export function buildF03ReadOnlyExecutionHandoff(identity, preflight, runId, nowMs) {
  const manifestGate = validateF03DeploymentIdentity(identity);
  const snapshotGate = requireF03SameRunPreflight(preflight, runId, nowMs);
  if (manifestGate.broadcastApproved !== false || snapshotGate.broadcastApproved !== false) {
    throw new Error("Unsafe F03 handoff unexpectedly authorized a broadcast");
  }
  return Object.freeze({
    runId,
    sourceCommit: F03_MANIFEST.sourceCommit,
    addresses: F03_CANDIDATES,
    networkGlobalId: -3,
    threshold: 3,
    epoch: 1,
    candidateNonce: 20261201,
    checkTimestampMs: preflight.checkedAtMs,
    identityVerified: true,
    allUninitializedAtSnapshot: true,
    permittedAction: "READ_ONLY",
    broadcastApproved: false,
    releaseGate: "NO_GO",
  });
}

export async function preflightF03TestnetAccounts(
  addresses = F03_CANDIDATES,
  fetcher = fetch,
  apiKey = "",
) {
  const pinned = validateF03Candidates(addresses);
  const accounts = {};
  for (const [role, address] of Object.entries(F03_CANDIDATES)) {
    const url = new URL(F03_TESTNET_ENDPOINT);
    url.searchParams.set("address", address);
    const response = await fetcher(url.toString(), {
      method: "GET", redirect: "error",
      ...(apiKey ? { headers: { "X-API-Key": apiKey } } : {}),
    });
    if (!response?.ok) throw new Error("F03 RPC unavailable for " + role);
    const payload = await response.json();
    if (payload?.ok !== true) throw new Error("F03 RPC rejected account " + role);
    accounts[role] = {
      address,
      raw: pinned[role],
      ...inspectF03Account(role, payload.result),
    };
  }
  return {
    networkGlobalId: F03_MANIFEST.networkGlobalId,
    candidateNonce: F03_MANIFEST.nonce,
    threshold: F03_MANIFEST.threshold,
    accounts,
    allUninitialized: true,
    noTransactionSent: true,
    // This RPC snapshot is a necessary safety check, never permission to send.
    deploymentAuthorized: false,
    releaseGate: "NO_GO",
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await preflightF03TestnetAccounts(
      F03_CANDIDATES, fetch, process.env.TONCENTER_API_KEY ?? "",
    );
    console.log(JSON.stringify(result, null, 2));
    console.log("F03_TESTNET_DEPLOYMENT_PREFLIGHT: ACCOUNTS_UNINITIALIZED; NO_TRANSACTION; NO_GO");
  } catch (error) {
    console.error("F03_TESTNET_DEPLOYMENT_BLOCKED: " + error.message);
    process.exitCode = 1;
  }
}
