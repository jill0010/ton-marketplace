// W04 isolated candidate only. No DB, network, auth, payments or public route.
// Inputs must come from a future trusted evidence resolver, never authorize a
// sale from this function's result. Legacy public catalog and NFT paths are unchanged.
export const OFFICIAL_KINDS = Object.freeze([
  "username", "phone_number", "gift", "channel", "group", "bot",
]);
const NFT_KINDS = new Set(OFFICIAL_KINDS.slice(0, 3));
const PEER_KINDS = new Set(OFFICIAL_KINDS.slice(3));
const RAW_NFT = /^(?:0|-1):[0-9a-fA-F]{64}$/;
const PUBLIC_HANDLE = /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/;
const PEER_ID = /^-?[1-9][0-9]{0,18}$/;
const CHAT_MAX = (1n << 63n) - 1n;

function exactRecord(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)) &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));
}
function invalid(code) { throw new TypeError(code); }

/**
 * Normalize only evidence identifiers. For three legacy collectible categories
 * use the existing database kind phone_number, also accept catalog alias number.
 * A future resolver must verify chain, official collection/kind/ownership, or
 * stable Telegram peer type, public handle and lawful sale/transfer rights.
 * Do not migrate legacy page-based gift records by guessing an NFT address.
 */
export function normalizeOfficialIdentity(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid("W04_IDENTITY_SHAPE");
  const kind = input.kind === "number" ? "phone_number" : input.kind;
  if (NFT_KINDS.has(kind)) {
    if (!exactRecord(input, ["kind", "nftItemAddress"]) ||
        typeof input.nftItemAddress !== "string" || !RAW_NFT.test(input.nftItemAddress)) {
      invalid("W04_NFT_IDENTITY");
    }
    // Same underlying NFT cannot be duplicated by mislabelling its category.
    const address = input.nftItemAddress.toLowerCase();
    return Object.freeze({ kind, key: `ton:nft:${address}` });
  }
  if (!PEER_KINDS.has(kind) || !exactRecord(input, ["kind", "peerId", "publicHandle"]) ||
      typeof input.peerId !== "string" || !PEER_ID.test(input.peerId) ||
      typeof input.publicHandle !== "string") invalid("W04_PEER_IDENTITY");
  const id = BigInt(input.peerId);
  if (id > CHAT_MAX || id < -CHAT_MAX || (kind === "bot" ? id <= 0n : id >= 0n)) {
    invalid("W04_PEER_IDENTITY");
  }
  const handle = input.publicHandle.startsWith("@") ? input.publicHandle.slice(1) : input.publicHandle;
  if (!PUBLIC_HANDLE.test(handle)) invalid("W04_PUBLIC_HANDLE");
  // The input is a canonical verified Bot API peer ID, not a raw MTProto ID
  // or a guessed ID based on a handle. Channel and group share the chat domain.
  return Object.freeze({
    kind,
    key: `telegram:${kind === "bot" ? "user" : "chat"}:${id}`,
    publicHandle: `@${handle.toLowerCase()}`,
  });
}

/**
 * Reject a repeated asset in a supplied batch or any supplied prior blocked
 * identities (listed/pending/sold, as determined by the trusted caller).
 * This pure guard is NOT a concurrency lock or substitute for DB uniqueness.
 * It never modifies source records; actual published/paid history stays intact.
 */
export function checkOfficialBatch(newIdentities, blockedIdentities = []) {
  if (!Array.isArray(newIdentities) || !newIdentities.length || !Array.isArray(blockedIdentities)) {
    invalid("W04_BATCH_SHAPE");
  }
  const seen = new Set(blockedIdentities.map((item) => normalizeOfficialIdentity(item).key));
  const result = [];
  for (const item of newIdentities) {
    const normalized = normalizeOfficialIdentity(item);
    if (seen.has(normalized.key)) invalid("W04_DUPLICATE_ASSET");
    seen.add(normalized.key);
    result.push(normalized);
  }
  return Object.freeze(result);
}

/** Pure optimistic version guard for a future server-side listing mutation. */
export function nextOfficialListingVersion(current, expected) {
  if (!Number.isSafeInteger(current) || current < 1 || expected !== current ||
      current === Number.MAX_SAFE_INTEGER) invalid("W04_LISTING_VERSION_CONFLICT");
  return current + 1;
}

/**
 * Pure candidate for an identity-only listing revision. A future trusted
 * repository must verify ownership, publication state and version atomically.
 * Never mutate the previously stored revision or any paid-order snapshot.
 * This does not itself grant publish, edit, payment or delivery authority.
 */
export function planOfficialIdentityRevision(currentIdentity, proposedIdentity, currentVersion, expectedVersion) {
  const before = normalizeOfficialIdentity(currentIdentity);
  const after = normalizeOfficialIdentity(proposedIdentity);
  if (before.key !== after.key || before.kind !== after.kind) {
    invalid("W04_LISTING_IDENTITY_CONFLICT");
  }
  const version = nextOfficialListingVersion(currentVersion, expectedVersion);
  return Object.freeze({ ...after, version });
}
