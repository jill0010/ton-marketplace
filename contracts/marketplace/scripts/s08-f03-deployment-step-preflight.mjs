// Independent testnet-only deployment-step guard. No wallet or transaction calls.
// Every step re-reads ALL four pinned accounts, never trusts a previous snapshot.
import { pathToFileURL } from "node:url";
import { F03_CANDIDATES, F03_TESTNET_ENDPOINT, validateF03Candidates } from "./s08-f03-testnet-account-preflight.mjs";
import { normalizeV3CodeHash, parseV3ContractCode } from "./verify-v3-testnet.mjs";

// The refreshed 2026-12-03 3/3 candidate is derived from the current
// emulation-proven Vault code. Historical candidate addresses are untouched.
export const F03_REFRESHED_CANDIDATES=Object.freeze({
  marketplace:"kQApSDsr0m55aTbGTRWDrNyRo28wgJXIR0zrfwtM37ZpPmwh",
  escrow:"kQBnXsrNRlsH_Xw3Je3Ie88vYBsdqERHvhcB1FfvaYpSfucB",
  verifier:"kQDS3Not6OhBDHSQzHM6K547tqxc-LYV94f5gwo0wAHDGV1-",
  coordinator:"kQA4ZEuhof8xwRHmFELdZrWun_a1pAVJot0pScHNaPaL9K2h",
});
export const F03_DEPLOY_STEPS = Object.freeze(["marketplace", "escrow", "verifier", "coordinator"]);

export function checkF03DeploymentState(stage, phase, accounts, expectedHashes, candidates=F03_CANDIDATES) {
  if(candidates!==F03_CANDIDATES&&candidates!==F03_REFRESHED_CANDIDATES)
    throw new Error("Unknown F03 testnet candidate manifest");
  if(Object.keys(candidates).length!==4||new Set(Object.values(candidates)).size!==4)
    throw new Error("Invalid F03 deployment candidate manifest");
  const index = F03_DEPLOY_STEPS.indexOf(stage);
  if (index < 0 || (phase !== "before" && phase !== "after")) {
    throw new Error("Invalid F03 deployment stage or phase");
  }
  if (!accounts || Object.keys(accounts).length !== 4 || !expectedHashes) {
    throw new Error("Missing F03 full-account snapshot or expected hashes");
  }
  const expected = {};
  for (const role of F03_DEPLOY_STEPS) {
    if (typeof expectedHashes[role] !== "string") throw new Error("Missing F03 expected code hash for " + role);
    expected[role] = normalizeV3CodeHash(expectedHashes[role]);
  }
  for (const [i, role] of F03_DEPLOY_STEPS.entries()) {
    const row = accounts[role];
    if (!row || row.address !== candidates[role]) {
      throw new Error("F03 candidate identity mismatch for " + role);
    }
    const mustBeActive = i < index || (phase === "after" && i === index);
    if (mustBeActive) {
      if (row.state !== "active" || row.codeHash !== expected[role]) {
        throw new Error("F03 prior/target contract not verified on-chain: " + role);
      }
    } else if (row.state !== "uninitialized" ||
               row.codePresent !== false || row.dataPresent !== false) {
      throw new Error("F03 target/future account is occupied: " + role);
    }
  }
  return Object.freeze({
    stage, phase, networkGlobalId: -3, verifierThreshold: 3,
    verifiedRoles: F03_DEPLOY_STEPS.slice(0, index + (phase === "after" ? 1 : 0)),
    noTransactionSent: true, mainnetApproved: false,
  });
}

export async function readF03DeploymentState(stage, phase, hashes, fetcher = fetch, apiKey = "", pace = async () => {}) {
  if (!F03_DEPLOY_STEPS.includes(stage) || !["before", "after"].includes(phase)) throw new Error("Invalid F03 stage");
  // Only the one explicitly pinned refreshed manifest can bypass the
  // archived 2026-12-01 candidate; never trust arbitrary environment addresses.
  const candidates=process.env.V3_TESTNET_CANDIDATE_NONCE==="20261203"
    ? F03_REFRESHED_CANDIDATES:F03_CANDIDATES;
  for(const role of F03_DEPLOY_STEPS) {
    const pinned=process.env["F03_PINNED_"+role.toUpperCase()+"_ADDRESS"];
    if(pinned!==undefined&&pinned!==candidates[role])
      throw new Error("F03 live pinned address differs from immutable candidate manifest: "+role);
  }
  const accounts = {};
  for (const [i, role] of F03_DEPLOY_STEPS.entries()) {
    if (i) await pace();
    const address = candidates[role];
    const url = new URL(F03_TESTNET_ENDPOINT);
    url.searchParams.set("address", address);
    const res = await fetcher(url.toString(), {
      method: "GET", redirect: "error",
      ...(apiKey ? { headers: { "X-API-Key": apiKey } } : {}),
    });
    if (!res?.ok) throw new Error("F03 RPC failure for " + role + ": " + String(res?.status));
    const json = await res.json();
    if (json?.ok !== true || !json.result || typeof json.result !== "object") {
      throw new Error("F03 malformed account RPC result for " + role);
    }
    const data = json.result;
    const code = parseV3ContractCode(data.code);
    accounts[role] = {
      address, state: data.state,
      codeHash: code?.codeHash ?? null,
      codePresent: code !== null,
      dataPresent: Boolean(data.data),
    };
  }
  return checkF03DeploymentState(stage, phase, accounts, hashes, candidates);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [stage, phase] = process.argv.slice(2);
    if (process.env.GITHUB_RUN_ATTEMPT !== "1" || !/^\d+$/.test(process.env.GITHUB_RUN_ID ?? "")) {
      throw new Error("Only the first explicitly dispatched GitHub run is eligible");
    }
    const hashes = Object.fromEntries(F03_DEPLOY_STEPS.map(role =>
      [role, process.env["F03_EXPECTED_" + role.toUpperCase() + "_CODE_HASH"]]));
    const result = await readF03DeploymentState(
      stage, phase, hashes, fetch, process.env.TONCENTER_API_KEY ?? "",
      () => new Promise(resolve => setTimeout(resolve, 1300)),
    );
    console.log("F03_VERIFIED_TESTNET_STAGE: " + JSON.stringify(result));
  } catch (error) {
    console.error("F03_DEPLOY_STEP_BLOCKED: " + error.message);
    process.exitCode = 1;
  }
}
