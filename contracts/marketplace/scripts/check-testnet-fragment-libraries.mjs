import process from "node:process";

const apiKey = process.env.TONCENTER_API_KEY;
if (!apiKey) {
  console.error("TONCENTER_API_KEY is required for the read-only Testnet library check.");
  process.exit(1);
}

const allLibraries = [
  "2498bd63f3e9cc2c20c79abe58899a4816ea156855b8d4fcd47cda4bae9e911a",
  "91d9e2ac169fc785ce00de0a81af27622b9b7d1764415c775e7e50c03ce98aa2",
];

const variant = process.env.TESTNET_ITEM_VARIANT ?? "all";
if (variant !== "all" && variant !== "peppermint") {
  console.error("Unknown TESTNET_ITEM_VARIANT; expected all or peppermint.");
  process.exit(1);
}
const requiredLibraries = variant === "peppermint" ? [allLibraries[1]] : allLibraries;

function normalizeTonHash(value) {
  const hash = String(value ?? "").trim().replace(/^0x/i, "");
  if (/^[0-9a-f]{64}$/i.test(hash)) return hash.toLowerCase();

  // TON API hash fields may be returned as standard or URL-safe Base64.
  const base64 = hash.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]{43}=?$/.test(base64)) return null;

  const bytes = Buffer.from(base64, "base64");
  if (bytes.length !== 32) return null;
  if (bytes.toString("base64").replace(/=+$/, "") !== base64.replace(/=+$/, "")) {
    return null;
  }
  return bytes.toString("hex");
}

const url = new URL("https://testnet.toncenter.com/api/v2/getLibraries");
for (const hash of requiredLibraries) url.searchParams.append("libraries", hash);

// The general Contracts workflow labels this Testnet check warning-only.
 // Retry transient provider outages; never claim the libraries are present
 // when no response can be verified. Strict live deployment checks still fail.
const strict = process.env.REQUIRE_TESTNET_LIBRARIES === "true";
const transientStatus = new Set([429, 500, 502, 503, 504]);
let response;
for (let attempt = 0; attempt < 3; attempt++) {
  response = await fetch(url, {
    headers: { "X-API-Key": apiKey },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (response.ok || !transientStatus.has(response.status) || attempt === 2) break;
  console.warn(`Testnet getLibraries HTTP ${response.status}; retrying read-only query.`);
  await response.body?.cancel();
  await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
}
if (!response.ok) {
  const message = `TON Center Testnet getLibraries failed with HTTP ${response.status}.`;
  if (!strict && transientStatus.has(response.status)) {
    console.warn("WARNING: " + message + " Testnet library availability UNKNOWN; no live NFT deployment or Mainnet release authorized.");
    process.exit(0);
  }
  console.error(message);
  process.exit(1);
}

const payload = await response.json();
if (payload?.ok !== true || !Array.isArray(payload?.result?.result)) {
  console.error("TON Center returned an unexpected getLibraries response.");
  process.exit(1);
}

const found = new Set(
  payload.result.result
    .map((entry) => normalizeTonHash(entry?.hash))
    .filter(Boolean),
);

const missing = requiredLibraries.filter((hash) => !found.has(hash));
for (const hash of requiredLibraries) {
  console.log(`${found.has(hash) ? "FOUND" : "MISSING"} testnet library ${hash}`);
}

if (missing.length) {
  console.warn(
    `WARNING: ${missing.length} required Fragment Item library/libraries are missing on Testnet. ` +
    "Only Item variants that depend on a missing library are blocked; " +
    "local emulator tests register the verified library code directly. " +
    "This does not authorize or enable a Mainnet deployment.",
  );
  if (strict) {
    console.error("Selected Testnet Item variant is blocked: its required shared library is missing.");
    process.exit(1);
  }
} else {
  console.log("All libraries required by the selected Item variant are available on TON Testnet.");
}
