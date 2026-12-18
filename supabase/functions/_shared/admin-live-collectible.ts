// Official Telegram Telemint collections derive item indexes from SHA-256(token_name).
// Public mainnet queries are independent of Freegment's local telegram_nft_items cache.
import { rawNftAddress } from "./admin-nft-upload-policy.ts";

export type TextCollectibleKind = "username" | "phone_number";
type AddressDecoder = (boc: string) => string;
type PublicItem = {
  address?: unknown; collection_address?: unknown; owner_address?: unknown;
  index?: unknown; init?: unknown; content?: Record<string, unknown>;
};
type PublicItems = {
  nft_items?: PublicItem[];
  metadata?: Record<string, {token_info?: Array<{name?: unknown; description?: unknown}>}>;
};
export class CollectibleLookupError extends Error {
  readonly code: string; readonly status: number;
  constructor(code: string, status: number) { super(code); this.code = code; this.status = status; }
}
function invalid() { return new CollectibleLookupError("NFT_CHAIN_EVIDENCE_INVALID", 409); }
function canonical(kind: TextCollectibleKind, value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (kind === "username") {
    const token = input.replace(/^@/, "").toLowerCase();
    return /^[a-z][a-z0-9_]{3,31}$/.test(token) ? token : null;
  }
  if (!/^\+?888(?:[\s-]*\d){8}$/.test(input)) return null;
  return input.replace(/[+\s-]/g, "");
}
export async function telemintItemIndex(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  return BigInt("0x" + hex).toString(10);
}
function exactIndex(value: unknown): string | null {
  // Telemint uses a 256-bit integer. Never accept a lossy JSON number.
  if (typeof value === "string" && /^\d{1,78}$/.test(value)) return BigInt(value).toString(10);
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
}
export async function resolveLiveTextCollectible(
  kind: TextCollectibleKind, identifier: string, collections: string[], apiKey: string,
  request: typeof fetch = fetch, decodeAddress?: AddressDecoder,
) {
  const token = canonical(kind, identifier);
  if (!token) throw new CollectibleLookupError("INVALID_IDENTIFIER", 400);
  const approved = [...new Set(collections.map(a => a.toLowerCase()))];
  if (!approved.length || approved.length > 10 || !approved.every(rawNftAddress)) {
    throw new CollectibleLookupError("COLLECTION_ALLOWLIST_INVALID", 503);
  }
  const index = await telemintItemIndex(token);
  // Prefer read-only smart-contract getters. No provider NFT index is involved.
  // The exact public blockchain API below is only an availability fallback.
  if (decodeAddress) {
    try {
      const settled = await Promise.allSettled(approved.map(async collection => {
        const run = async (address: string, method: string, stack: string[][]) => {
          const response = await request("https://toncenter.com/api/v2/runGetMethod", {
            method:"POST", headers: {"Content-Type":"application/json", ...(apiKey ? {"X-API-Key":apiKey} : {})},
            body:JSON.stringify({address,method,stack}), signal:AbortSignal.timeout(4000),
          });
          if (!response.ok) throw new CollectibleLookupError("NFT_CHAIN_PROVIDER_UNAVAILABLE", 503);
          const data = await response.json();
          if (data?.ok !== true || data.result?.exit_code !== 0 || !Array.isArray(data.result?.stack)) {
            throw new CollectibleLookupError("NFT_CHAIN_PROVIDER_UNAVAILABLE", 503);
          }
          return data.result.stack as unknown[];
        };
        const addr = (entry: unknown) => {
          if (!Array.isArray(entry) || entry.length !== 2 || !["cell","slice"].includes(entry[0])) throw invalid();
          const bytes = typeof entry[1] === "string" ? entry[1] : entry[1]?.bytes;
          if (typeof bytes !== "string" || bytes.length > 2048) throw invalid();
          try {
            const value = decodeAddress(bytes);
            if (!rawNftAddress(value)) throw invalid();
            return value.toLowerCase();
          } catch { throw invalid(); }
        };
        const num = (entry: unknown) => {
          if (!Array.isArray(entry) || entry[0] !== "num" || typeof entry[1] !== "string") throw invalid();
          const value = entry[1];
          if (!/^(?:-?\d+|0x[0-9a-f]+|-0x[0-9a-f]+)$/i.test(value) || value.length > 80) throw invalid();
          return value.startsWith("-0x") ? -BigInt(value.slice(1)) : BigInt(value);
        };
        const collectionStack = await run(collection,"get_nft_address_by_index",[["num",index]]);
        if (collectionStack.length !== 1) throw invalid();
        const address = addr(collectionStack[0]);
        const itemStack = await run(address,"get_nft_data",[]);
        if (itemStack.length !== 5) throw invalid();
        if (num(itemStack[1]).toString() !== index || addr(itemStack[2]) !== collection) throw invalid();
        if (num(itemStack[0]) === 0n) return null;
        if (num(itemStack[0]) !== -1n) throw invalid();
        const owner = addr(itemStack[3]);
        if (/^0:0{64}$/.test(owner)) throw invalid();
        return {
          success:true as const, type:kind, address, collection_address:collection, item_index:index,
          owner_address:owner, name:kind === "username" ? "@" + token : "+" + token,
          description:"", verified_on_chain:true as const, source:"ton_chain_live_identifier",
          metadata:{provider:"toncenter_v2",identity_method:"telemint_get_methods",collection_address:collection,item_index:index},
        };
      }));
      const failures = settled.filter(row => row.status === "rejected");
      // With several approved collections, a contradictory result must not be
      // hidden by an earlier network rejection from another collection.
      for (const failure of failures) {
        if (failure.status === "rejected" && failure.reason instanceof CollectibleLookupError &&
            failure.reason.code !== "NFT_CHAIN_PROVIDER_UNAVAILABLE") throw failure.reason;
      }
      if (failures.length) {
        if (failures.length !== settled.length) throw new CollectibleLookupError("NFT_CHAIN_EVIDENCE_INVALID",409);
        throw new CollectibleLookupError("NFT_CHAIN_PROVIDER_UNAVAILABLE",503);
      }
      const matches = settled.flatMap(row => row.status === "fulfilled" && row.value ? [row.value] : []);
      if (matches.length > 1) throw new CollectibleLookupError("NFT_IDENTIFIER_AMBIGUOUS",409);
      if (matches.length === 1) return matches[0];
      throw new CollectibleLookupError("NFT_IDENTIFIER_NOT_FOUND",404);
    } catch (error) {
      // Never treat contradictory chain evidence as a provider outage.
      if (error instanceof CollectibleLookupError && error.code !== "NFT_CHAIN_PROVIDER_UNAVAILABLE") throw error;
      // Transport failures may fall back to an exact public NFT query, not the local DB.
    }
  }
  // Query each approved collection by exact deterministic index, rather than scanning
  // pages of a collection or relying on the local index to discover the address.
  const results = await Promise.all(approved.map(async collection => {
    const params = new URLSearchParams({collection_address: collection, index, limit:"2", offset:"0"});
    let payload: PublicItems;
    try {
      const response = await request("https://toncenter.com/api/v3/nft/items?" + params, {
        headers: {Accept:"application/json", ...(apiKey ? {"X-API-Key":apiKey} : {})},
        signal: AbortSignal.timeout(decodeAddress ? 7000 : 12000),
      });
      // A rate limit/upstream error is not proof that a collectible does not exist.
      if (!response.ok) throw new Error("TONCENTER_HTTP_" + response.status);
      payload = await response.json() as PublicItems;
      if (!Array.isArray(payload?.nft_items)) throw new Error("TONCENTER_BAD_RESPONSE");
    } catch {
      throw new CollectibleLookupError("NFT_CHAIN_PROVIDER_UNAVAILABLE", 503);
    }
    if (payload.nft_items.length > 1) throw new CollectibleLookupError("NFT_IDENTIFIER_AMBIGUOUS", 409);
    const item = payload.nft_items[0];
    if (!item) return null;
    if (!rawNftAddress(item.address) || !rawNftAddress(item.collection_address) ||
        item.collection_address.toLowerCase() !== collection || exactIndex(item.index) !== index) throw invalid();
    if (item.init !== true || !rawNftAddress(item.owner_address) || /^0:0{64}$/.test(item.owner_address)) throw invalid();
    const info = payload.metadata?.[item.address]?.token_info?.[0];
    // The exact index under the approved Telemint collection binds the identifier.
    // If the provider exposes a name, it must independently agree. Images are not required.
    for (const name of [info?.name, item.content?.name]) {
      if (name !== undefined && name !== null && name !== "" && canonical(kind, name) !== token) throw invalid();
    }
    return {
      success: true as const, type: kind, address: item.address,
      collection_address: item.collection_address, item_index: index,
      owner_address: item.owner_address, name: kind === "username" ? "@" + token : "+" + token,
      description: typeof info?.description === "string" ? info.description :
        typeof item.content?.description === "string" ? item.content.description : "",
      verified_on_chain: true as const, source: "ton_chain_live_identifier",
      metadata: {provider:"toncenter_v3", identity_method:"telemint_sha256_index", collection_address:collection, item_index:index},
    };
  }));
  const matches = results.filter((row): row is NonNullable<typeof row> => row !== null);
  if (matches.length > 1) throw new CollectibleLookupError("NFT_IDENTIFIER_AMBIGUOUS", 409);
  if (!matches.length) throw new CollectibleLookupError("NFT_IDENTIFIER_NOT_FOUND", 404);
  return matches[0];
}
