// F03-03: testnet-only deployment recovery planner. Read-only; never broadcasts.
// An ambiguous partially completed deployment must be inspected, not retried.
import { F03_CANDIDATES, validateF03Candidates } from "./s08-f03-testnet-account-preflight.mjs";
import { normalizeV3TestnetAddress } from "./verify-v3-testnet.mjs";

const ROLES = Object.freeze(["marketplace", "escrow", "verifier", "coordinator"]);
const KNOWN = new Set(["uninitialized", "active", "frozen"]);
export function classifyF03DeploymentSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) ||
      !snapshot.accounts || typeof snapshot.accounts !== "object") {
    throw new Error("Missing deployment state snapshot");
  }
  validateF03Candidates(snapshot.addresses);
  if (Object.keys(snapshot.accounts).length !== ROLES.length ||
      ROLES.some(role => !Object.hasOwn(snapshot.accounts, role))) {
    throw new Error("Partial or extra F03 account evidence");
  }
  const statuses = {};
  for (const role of ROLES) {
    const entry = snapshot.accounts[role];
    if (!entry || typeof entry !== "object" ||
        normalizeV3TestnetAddress(entry.address) !== normalizeV3TestnetAddress(F03_CANDIDATES[role]) ||
        !KNOWN.has(entry.state)) {
      throw new Error("Invalid F03 deployment state for " + role);
    }
    // A reported active account is NOT accepted without independent code/data
    // and immutable getter verification, even when the address looks correct.
    statuses[role] = entry.state;
  }
  const values = Object.values(statuses);
  const allUninitialized = values.every(value => value === "uninitialized");
  const anyActive = values.some(value => value === "active");
  const anyFrozen = values.some(value => value === "frozen");
  return {
    network: "testnet",
    statuses,
    allUninitialized,
    partialDeploymentPossible: anyActive && !values.every(value => value === "active"),
    decision: allUninitialized ? "PREFLIGHT_ONLY" : anyFrozen ? "HARD_STOP_FROZEN" :
      anyActive ? "READ_ONLY_RECOVERY_REQUIRED" : "HARD_STOP_UNKNOWN",
    deploymentAuthorized: false,
    canRerunFundedDeployment: false,
    noTransactionSent: true,
  };
}
export function assertNoF03AutomaticRecovery(plan) {
  if (!plan || plan.deploymentAuthorized !== false ||
      plan.canRerunFundedDeployment !== false ||
      plan.noTransactionSent !== true) {
    throw new Error("Unsafe F03 recovery plan");
  }
  return { releaseGate: "NO_GO", allowedOperation: "READ_ONLY_INSPECTION" };
}
