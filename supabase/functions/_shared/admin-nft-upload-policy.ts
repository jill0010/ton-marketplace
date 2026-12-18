// Browser origin and media policy for the legacy root-only NFT registration flow.
const origins = new Set(["https://freegment.com", "https://ton-marketplace-cvj.pages.dev"]);
export function adminNftCors(origin: string | null, extraHeaders = ""): Record<string, string> {
  return {
    ...(origin && origins.has(origin) ? {"Access-Control-Allow-Origin": origin} : {}),
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" + extraHeaders,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
export function adminNftOriginAllowed(origin: string | null): boolean {
  return origin === null || origins.has(origin);
}
export function isTextCollectible(type: string): boolean {
  return type === "username" || type === "phone_number";
}
export function rawNftAddress(value: unknown): value is string {
  return typeof value === "string" && /^0:[0-9a-f]{64}$/i.test(value);
}
export function verifiedTextCollectible(nft: {
  type: string; verified_on_chain: boolean; address: string | null;
  collection_address: string | null; item_index: string | null;
}): boolean {
  return isTextCollectible(nft.type) && nft.verified_on_chain === true &&
    rawNftAddress(nft.address) && rawNftAddress(nft.collection_address) &&
    typeof nft.item_index === "string" && /^[0-9]+$/.test(nft.item_index);
}
export function adminNftPublishable(nft: {
  type: string; verified_on_chain: boolean; address: string | null;
  collection_address: string | null; item_index: string | null;
  image_url: string | null; source: string;
}): boolean {
  if (isTextCollectible(nft.type)) return verifiedTextCollectible(nft);
  return nft.type === "gift" && Boolean(nft.image_url) &&
    (nft.source === "telegram_web" || (nft.verified_on_chain === true && rawNftAddress(nft.address)));
}
