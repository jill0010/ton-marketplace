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
  const seen = new Set();
  for (const item of blockedIdentities) seen.add(normalizeOfficialIdentity(item).key);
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

/**
 * Plan one or more drafts, with evidence supplied separately by a trusted
 * resolver. Never accept these attestations from the upload payload. Opaque
 * references identify verified records, and confer no authority by themselves.
 * Persistence must recheck rights, availability and actor scope atomically.
 */
export function planOfficialUploadDrafts(identities, verifiedEvidence, blockedIdentities) {
  // Require an explicit inventory, even when the resolver found no conflicts.
  if (!Array.isArray(blockedIdentities)) invalid("W04_INVENTORY_REQUIRED");
  const assets = checkOfficialBatch(identities, blockedIdentities);
  if (!Array.isArray(verifiedEvidence) || verifiedEvidence.length !== assets.length) {
    invalid("W04_EVIDENCE_COVERAGE");
  }

  const byAsset = new Map();
  for (const entry of verifiedEvidence) {
    if (!exactRecord(entry, ["identity", "verificationRef", "saleRightRef"])) {
      invalid("W04_EVIDENCE_SHAPE");
    }
    const { identity, verificationRef, saleRightRef } = entry;
    for (const ref of [verificationRef, saleRightRef]) {
      if (typeof ref !== "string" || !ref.length || ref.trim() !== ref || /[\x00-\x1f\x7f]/.test(ref)) {
        invalid("W04_EVIDENCE_REFERENCE");
      }
    }
    const asset = normalizeOfficialIdentity(identity);
    if (byAsset.has(asset.key)) invalid("W04_EVIDENCE_DUPLICATE");
    byAsset.set(asset.key, { asset, verificationRef, saleRightRef });
  }

  return Object.freeze(assets.map((asset) => {
    const match = byAsset.get(asset.key);
    if (!match || match.asset.kind !== asset.kind || match.asset.publicHandle !== asset.publicHandle) {
      invalid("W04_EVIDENCE_MISMATCH");
    }
    return Object.freeze({
      source: "official", state: "draft", identity: asset,
      verificationRef: match.verificationRef, saleRightRef: match.saleRightRef,
    });
  }));
}

/**
 * Recheck an existing batch before saving edits. The trusted repository must
 * resolve current per-asset versions, still-valid evidence and other inventory
 * in the same transaction as its eventual compare-and-swap. Never accept
 * current records from the upload payload. No write or publication here.
 */
export function planOfficialDraftSave(edits, currentRecords, blockedIdentities) {
  if (!Array.isArray(edits) || !edits.length || !Array.isArray(currentRecords) ||
      currentRecords.length !== edits.length) invalid("W04_DRAFT_COVERAGE");
  const evidence = [];
  const versions = new Map();
  for (const row of currentRecords) {
    if (!exactRecord(row, ["evidence", "version"]) ||
        !exactRecord(row.evidence, ["identity", "verificationRef", "saleRightRef"])) {
      invalid("W04_DRAFT_CURRENT");
    }
    const { key } = normalizeOfficialIdentity(row.evidence.identity);
    if (versions.has(key)) invalid("W04_EVIDENCE_DUPLICATE");
    versions.set(key, row.version);
    evidence.push(row.evidence);
  }
  const fresh = planOfficialUploadDrafts(evidence.map(e => e.identity), evidence, blockedIdentities);
  const available = new Map(fresh.map(d => [d.identity.key, d]));
  const result = [];
  for (const edit of edits) {
    if (!exactRecord(edit, ["draft", "expectedVersion"]) ||
        !exactRecord(edit.draft, ["source", "state", "identity", "verificationRef", "saleRightRef"])) {
      invalid("W04_DRAFT_SHAPE");
    }
    const { draft, expectedVersion } = edit;
    const current = available.get(draft.identity?.key);
    if (!current || !exactRecord(draft.identity, Object.keys(current.identity)) ||
        !Object.keys(current.identity).every(k => current.identity[k] === draft.identity[k]) ||
        draft.source !== current.source || draft.state !== current.state ||
        draft.verificationRef !== current.verificationRef || draft.saleRightRef !== current.saleRightRef) {
      invalid("W04_DRAFT_MISMATCH");
    }
    const key = current.identity.key;
    const version = nextOfficialListingVersion(versions.get(key), expectedVersion);
    available.delete(key);
    result.push(Object.freeze({ draft: current, version }));
  }
  return Object.freeze(result);
}

/**
 * Isolated backend transaction port for saving an existing batch of drafts.
 *
 * repository is a trusted server dependency, bound to the authenticated actor,
 * not a request field. Its withDraftWriteTransaction(work) MUST run work in a
 * single database transaction, roll back on any throw (including bad CAS
 * acknowledgement), and resolve only after successful commit.
 *
 * Required transaction methods:
 * - authorizeOfficialDraftSave(): true only for a current authorized actor.
 * - readOfficialDraftSaveSnapshot(keys): exact current records, including source,
 *   state, verified ownership/sale rights that are still valid, and inventory.
 * - compareAndSwapOfficialDrafts(changes): atomic conditional writes, rechecking
 *   the same authenticated actor/authority, source, draft state, stable identity
 *   and verified identity details, version, evidence references/validity/expiry
 *   and global asset occupancy at write
 *   time. Lock or otherwise serialize conflicts/uniqueness; never update a paid
 *   order or publish a listing. Return exact [{key, previousVersion, version}]
 *   for successful changes. Do not commit within this method.
 *
 * This orchestrator supplies no real storage, authorization adapter, public
 * endpoint, payment or publishing permission. A production adapter and its
 * actual concurrency/permission proof are separate gates.
 */
export async function saveOfficialDraftsAtomically(edits, repository) {
  if (!Array.isArray(edits) || !edits.length) invalid("W04_DRAFT_COVERAGE");
  // Snapshot only strict, primitive request fields before any asynchronous call.
  // Reuse the canonical asset normalizer so malformed keys cannot enter the port.
  const seen = new Set();
  const requests = Object.freeze(Array.from(edits, (edit) => {
    if (!exactRecord(edit, ["draft", "expectedVersion"]) ||
        !exactRecord(edit.draft, ["source", "state", "identity", "verificationRef", "saleRightRef"])) {
      invalid("W04_DRAFT_SHAPE");
    }
    const { draft, expectedVersion } = edit;
    const { identity, verificationRef, saleRightRef } = draft;
    if (!identity || typeof identity !== "object" || typeof identity.key !== "string" ||
        draft.source !== "official" || draft.state !== "draft" ||
        typeof verificationRef !== "string" || typeof saleRightRef !== "string" ||
        !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
        expectedVersion === Number.MAX_SAFE_INTEGER) invalid("W04_DRAFT_SHAPE");
    let normalized;
    if (NFT_KINDS.has(identity.kind)) {
      if (!exactRecord(identity, ["kind", "key"]) || !identity.key.startsWith("ton:nft:")) {
        invalid("W04_DRAFT_MISMATCH");
      }
      normalized = normalizeOfficialIdentity({
        kind: identity.kind, nftItemAddress: identity.key.slice("ton:nft:".length),
      });
    } else if (PEER_KINDS.has(identity.kind)) {
      const prefix = identity.kind === "bot" ? "telegram:user:" : "telegram:chat:";
      if (!exactRecord(identity, ["kind", "key", "publicHandle"]) || !identity.key.startsWith(prefix)) {
        invalid("W04_DRAFT_MISMATCH");
      }
      normalized = normalizeOfficialIdentity({
        kind: identity.kind, peerId: identity.key.slice(prefix.length), publicHandle: identity.publicHandle,
      });
    } else invalid("W04_DRAFT_MISMATCH");
    if (!Object.keys(normalized).every(k => normalized[k] === identity[k])) invalid("W04_DRAFT_MISMATCH");
    if (seen.has(normalized.key)) invalid("W04_DUPLICATE_ASSET");
    seen.add(normalized.key);
    return Object.freeze({
      draft: Object.freeze({ source: "official", state: "draft", identity: normalized, verificationRef, saleRightRef }),
      expectedVersion,
    });
  }));
  const keys = Object.freeze(requests.map(({ draft }) => draft.identity.key));
  if (typeof repository?.withDraftWriteTransaction !== "function") invalid("W04_DRAFT_TRANSACTION_REQUIRED");

  return await repository.withDraftWriteTransaction(async (tx) => {
    if (typeof tx?.authorizeOfficialDraftSave !== "function" ||
        typeof tx.readOfficialDraftSaveSnapshot !== "function" ||
        typeof tx.compareAndSwapOfficialDrafts !== "function") invalid("W04_DRAFT_TRANSACTION_REQUIRED");
    if (await tx.authorizeOfficialDraftSave() !== true) invalid("W04_DRAFT_FORBIDDEN");

    const snapshot = await tx.readOfficialDraftSaveSnapshot(keys);
    if (!exactRecord(snapshot, ["currentRecords", "blockedIdentities"]) ||
        !Array.isArray(snapshot.currentRecords)) invalid("W04_DRAFT_CURRENT");
    const current = Array.from(snapshot.currentRecords, (row) => {
      if (!exactRecord(row, ["evidence", "version", "source", "state", "identityValid", "saleRightValid"]) ||
          row.source !== "official" || row.state !== "draft" ||
          row.identityValid !== true || row.saleRightValid !== true) invalid("W04_DRAFT_CURRENT");
      return { evidence: row.evidence, version: row.version };
    });
    const plan = planOfficialDraftSave(requests, current, snapshot.blockedIdentities);
    // Each CAS carries exact previous and next versions and the trusted draft
    // (including both evidence refs), not a caller-selected actor or state.
    const changes = Object.freeze(plan.map((row, i) => Object.freeze({
      draft: row.draft, expectedVersion: requests[i].expectedVersion, version: row.version,
    })));
    const acknowledged = await tx.compareAndSwapOfficialDrafts(changes);
    if (!Array.isArray(acknowledged) || acknowledged.length !== changes.length) invalid("W04_DRAFT_CAS_CONFLICT");
    const expected = new Map(changes.map(change => [change.draft.identity.key, change]));
    for (const ack of acknowledged) {
      if (!exactRecord(ack, ["key", "previousVersion", "version"])) invalid("W04_DRAFT_CAS_CONFLICT");
      const change = expected.get(ack.key);
      if (!change || ack.previousVersion !== change.expectedVersion || ack.version !== change.version) {
        invalid("W04_DRAFT_CAS_CONFLICT");
      }
      expected.delete(ack.key);
    }
    if (expected.size !== 0) invalid("W04_DRAFT_CAS_CONFLICT");
    return plan;
  });
}
