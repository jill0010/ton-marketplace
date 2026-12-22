// Pure offline pricing. Trusted callers provide current W04 rows, server clock and
// a verified rate observation. No fetching, wallet request, default TTL or order grant.
import { nanoToTon, quoteAnchorNano } from "./marketplace-v4-sale-terms.ts";
import { OFFICIAL_KINDS } from "./w04-official-product-domain.mjs";

type Listing = {
  productId: string; version: number; kind: string; state: string;
  priceMode: "fixed_gram" | "anchored_usdt"; priceUnits: string;
};
type Observation = { micros: string; observedAt: number; expiresAt: number };
type Policy = { source: string; maxAgeSeconds: number };
type Rate = Observation & { source: string };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

export function validRate(rate: Rate | null, policy: Policy | null, now: number) {
  if (!rate || !policy || typeof policy.source !== "string" ||
      !/^[a-zA-Z0-9._-]{1,64}$/.test(policy.source) || rate.source !== policy.source ||
      typeof rate.micros !== "string" || !positive(policy.maxAgeSeconds) ||
      !positive(rate.observedAt) || !positive(rate.expiresAt) ||
      rate.observedAt > now || now - rate.observedAt >= policy.maxAgeSeconds ||
      rate.expiresAt <= now) throw Error("W06_RATE_UNAVAILABLE");
  const validUntil = Math.min(rate.expiresAt, rate.observedAt + policy.maxAgeSeconds);
  return Object.freeze({source:rate.source, micros:rate.micros, observedAt:rate.observedAt, validUntil});
}

// Recompute each call. A missing quote never becomes a zero price or a stale fallback.
export function priceOfficial(row: Listing, now: number, rate: Rate | null, policy: Policy | null) {
  if (!positive(now) || !row || row.state !== "listed" || !OFFICIAL_KINDS.includes(row.kind) ||
      typeof row.productId !== "string" || !uuid.test(row.productId) || !positive(row.version) ||
      typeof row.priceUnits !== "string" || !/^[1-9][0-9]{0,18}$/.test(row.priceUnits) ||
      (row.priceMode !== "fixed_gram" && row.priceMode !== "anchored_usdt")) throw Error("W06_LISTING");
  const observation = row.priceMode === "anchored_usdt" ? validRate(rate,policy,now) : null;
  const nano = observation ? quoteAnchorNano(row.priceUnits,observation.micros) : BigInt(row.priceUnits);
  return Object.freeze({
    productId:row.productId, kind:row.kind, version:row.version, priceMode:row.priceMode,
    priceUnits:row.priceUnits, currency:"GRAM" as const, grossNano:nano.toString(),
    grossGram:nanoToTon(nano), observation,
  });
}

export function priceOfficialBatch(rows: Listing[], now: number, rate: Rate | null, policy: Policy | null) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50) throw Error("W06_BATCH");
  const seen = new Set<string>();
  return Object.freeze(Array.from(rows, row => {
    const price = priceOfficial(row,now,rate,policy);
    if (seen.has(price.productId)) throw Error("W06_DUPLICATE_PRODUCT");
    seen.add(price.productId);
    return price;
  }));
}

// W07 supplies a trusted single-order deadline and locked configuration version.
// Reprice immediately before confirmation. No global product lock or implicit TTL.
export function prepareOfficialQuote(orderId: string, configVersion: number, row: Listing,
    now: number, deadline: number, rate: Rate | null, policy: Policy | null) {
  const price = priceOfficial(row,now,rate,policy);
  if (typeof orderId !== "string" || !uuid.test(orderId) || !positive(configVersion) ||
      !positive(deadline) || deadline <= now || row.kind === "bot") throw Error("W06_CONFIRMATION_HOLD");
  const expiresAt = Math.min(deadline,price.observation?.validUntil ?? deadline);
  const snapshot = Object.freeze({...price,orderId,configVersion,quotedAt:now,expiresAt});
  const obs = price.observation;
  return Object.freeze({snapshot, query:Object.freeze({
    text:"SELECT w06_private.freeze_quote($1::uuid,$2::uuid,$3::bigint,$4::bigint,$5::text,$6::bigint,$7::bigint,$8::bigint,$9::bigint,$10::text,$11::bigint,$12::bigint,$13::bigint)",
    values:Object.freeze([orderId,price.productId,price.version,configVersion,price.priceMode,price.priceUnits,
      price.grossNano,now,expiresAt,obs?.source ?? null,obs?.micros ?? null,obs?.observedAt ?? null,obs?.validUntil ?? null]),
  })});
}
