import { Address, Cell } from "npm:@ton/core@0.63.1";
import { extractV3TestnetGetterStack } from "../_shared/marketplace-v3-testnet-getter.ts";

// S09 replacement deployment. Never authorize payments against an older
// Marketplace or a valid-looking but unrelated escrow/coordinator/verifier.
const PINNED_MAINNET = {
  marketplace: Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"),
  escrow: Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC"),
  coordinator: Address.parse("EQAbPtigEL6T_VyRjCObc68QxIQVbiSifLczGDCLrN7GH3ze"),
  verifier: Address.parse("EQDIO-y0M_WIC8khSjazG_6-F3nl8frIdSyduzcZtXk6R3Eh"),
  treasury: Address.parse("EQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD1-YH"),
} as const;

const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev", "https://freegment.com",
  "http://localhost:5173",
]);
function allowedOrigin(origin: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    const suffix = ".ton-marketplace-cvj.pages.dev";
    const label = url.hostname.endsWith(suffix)
      ? url.hostname.slice(0, -suffix.length) : "";
    return url.protocol === "https:" &&
      url.username === "" && url.password === "" &&
      url.port === "" && url.pathname === "/" &&
      /^[a-z0-9-]+$/.test(label);
  } catch {
    return false;
  }
}
const GETTERS = new Set([
  "purchaseSchemaVersionV3",
  "nextOrderIdV3",
  "nextProductIdV2",
  "nextQueryIdV2",
  "escrowConfiguredV2",
  "treasuryConfiguredV2",
  "marketplaceReserveCoordinatorConfiguredV3",
  "productStatusV2",
  "productEscrowIdV2",
  "productQueryIdV2",
  "productV2",
  "orderIdForProductV2",
  "marketplaceReserveStatusV3",
  "marketplaceReserveVaultV3",
  "get_nft_data",
  "escrowV2",
  "assetProductIdV2",
]);
const WITH_PRODUCT_ID = new Set([
  "productStatusV2",
  "productEscrowIdV2",
  "productQueryIdV2",
  "productV2",
  "orderIdForProductV2",
]);
const WITH_ORDER_ID = new Set(["marketplaceReserveStatusV3", "marketplaceReserveVaultV3"]);
const MAX_UINT64 = 0xffff_ffff_ffff_ffffn;
const MAX_BODY_BYTES = 512;
const NFT_METHOD = "get_nft_data";
const NFT_ADDRESS_METHODS = new Set([NFT_METHOD, "assetProductIdV2"]);
/** Only a fresh Mainnet RPC observation can satisfy checkout configuration.
 * This is a release prerequisite, not a transaction-finality attestation. */
async function checkoutContractsConfigured(marketplace: Address, apiKey: string): Promise<boolean> {
  const expected = [
    ["purchaseSchemaVersionV3", 3n],
    ["escrowConfiguredV2", -1n],
    ["treasuryConfiguredV2", -1n],
    ["marketplaceReserveCoordinatorConfiguredV3", -1n],
  ] as const;
  const checks = await Promise.all(expected.map(async ([method, required]) => {
    const result = await fetch("https://toncenter.com/api/v3/runGetMethod", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "X-API-Key": apiKey },
      body: JSON.stringify({ address: marketplace.toRawString(), method, stack: [] }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) return false;
    const reader = result.body?.getReader();
    if (!reader) return false;
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 8192) { await reader.cancel(); return false; }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const payloadBytes = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) { payloadBytes.set(chunk, offset); offset += chunk.length; }
    const payload: unknown = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(payloadBytes));
    const stack = extractV3TestnetGetterStack(payload as Record<string, unknown>, 8);
    if (stack.length !== 1) return false;
    const entry = stack[0] as {type?: unknown; value?: unknown};
    if (entry?.type !== "num" || typeof entry.value !== "string" ||
        !/^(?:-?[0-9]+|-?0x[0-9a-fA-F]+)$/.test(entry.value)) return false;
    const number = entry.value.startsWith("-0x") ? -BigInt(entry.value.slice(1)) : BigInt(entry.value);
    return number === required;
  }));
  return checks.every(Boolean);
}


// S09 acceptance path: a one-product, one-order release independent of S09
// completion. Disabled unless the operator has confirmed settlement readiness
// AND separately enabled the limited purchase flag. Never sets the public gate.
const S09_ACCEPTANCE_PRODUCT_ID = "1";
const S09_ACCEPTANCE_PRICE_NANO = 10000000n;
const S09_ACCEPTANCE_SELLER = Address.parse("UQDTtkpmLDRH_A1i3Au6blmI1g3JQlrKiiPgZ85d-UKk_G17");
const S09_ACCEPTANCE_NFT = Address.parse("EQCaAbklhCSAAAMakcXY6mBjKLClnb_kw98waK8YgGYnvp76");
function matchesAcceptanceAddress(entry: Record<string, unknown>, expected: Address): boolean {
  if (!entry || !["slice", "cell"].includes(String(entry.type)) || typeof entry.value !== "string" || entry.value.length > 4096) return false;
  try {
    const slice = Cell.fromBase64(entry.value).beginParse();
    const address = slice.loadAddress();
    return address.equals(expected) && slice.remainingBits === 0 && slice.remainingRefs === 0;
  } catch { return false; }
}
async function s09AcceptanceProductReady(marketplace: Address, apiKey: string): Promise<boolean> {
  const request = async (method: string, withProductId = true) => {
    const response = await fetch("https://toncenter.com/api/v3/runGetMethod", {
      method: "POST",
      headers: {"Content-Type":"application/json","Accept":"application/json","X-API-Key":apiKey},
      body: JSON.stringify({address:marketplace.toRawString(),method,
        stack:withProductId ? [{type:"num",value:S09_ACCEPTANCE_PRODUCT_ID}] : []}),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Acceptance RPC failed");
    return extractV3TestnetGetterStack(await response.json(),11);
  };
  try {
    const [status,order,product,nextOrder] = await Promise.all([
      request("productStatusV2"),request("orderIdForProductV2"),request("productV2"),
      request("nextOrderIdV3", false)
    ]);
    const number = (entry: Record<string,unknown>): bigint | null => {
      if (entry?.type !== "num" || typeof entry.value !== "string" ||
          !/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(entry.value)) return null;
      return BigInt(entry.value);
    };
    const emptyOrder = order.length === 1 &&
      (order[0].type === "null" ||
        (order[0].type === "list" && Array.isArray(order[0].value) && order[0].value.length === 0));
    const exactProduct = (product.length === 10 || product.length === 11) &&
      number(product[0]) === 1n &&
      matchesAcceptanceAddress(product[1], S09_ACCEPTANCE_SELLER) &&
      matchesAcceptanceAddress(product[2], S09_ACCEPTANCE_NFT) &&
      number(product[4]) === 1n && number(product[3]) === S09_ACCEPTANCE_PRICE_NANO &&
      number(product[7]) === 2n &&
      (product.length === 10 || number(product[10]) === 0x87n);
    return nextOrder.length === 1 && number(nextOrder[0]) === 1n &&
      status.length === 1 && number(status[0]) === 2n && emptyOrder && exactProduct;
  } catch {
    return false; // Any unrecognized getter result forbids wallet payment.
  }
}

function headers(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}
function reply(origin: string, status: number, data: Record<string, unknown>): Response {
  return Response.json(data, { status, headers: headers(origin) });
}

/**
 * Read-only TON Mainnet getter proxy. No payment authorization or signing. Does not claim that returned stack
 * entries establish ownership, payment, or purchase eligibility.
 * No credentials, signing, database writes or transactions are used.
 */
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!allowedOrigin(origin)) return new Response("Forbidden", { status: 403 });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== "POST") return reply(origin, 405, { success: false, error: "Method not allowed" });

  try {
    // Operator-controlled release flag for production checkout.
    // Read-only RPC configuration alone never enables customer payments.
    // Client purchase must pass this gate again immediately before wallet send.
    // Opening customer payments is a separate S09 production action, not
    // implied by successful code builds or enabling the signer relay.
    // Require all settlement components to have explicit deployment identities.
    // The Vault is bound separately for each order on Marketplace.
    // Never make one global Vault an identity or checkout prerequisite.
    const configuredCoordinator = Deno.env.get("V3_MAINNET_COORDINATOR_ADDRESS");
    const configuredEscrow = Deno.env.get("V3_MAINNET_ESCROW_ADDRESS");
    const configuredTreasury = Deno.env.get("V3_MAINNET_TREASURY_ADDRESS");
    const configuredVerifier = Deno.env.get("V3_MAINNET_VERIFIER_ADDRESS");
    const validMainnetAddress = (value: string | undefined): boolean => {
      if (!value || !/^[EU]Q[A-Za-z0-9_-]{46}$/.test(value)) return false;
      try {
        const account = Address.parseFriendly(value);
        return !account.isTestOnly && account.address.workChain === 0;
      } catch { return false; }
    };
    const identityValues = [configuredCoordinator, configuredEscrow, configuredTreasury];
    const expectedIdentities = [PINNED_MAINNET.coordinator, PINNED_MAINNET.escrow, PINNED_MAINNET.treasury];
    const pinnedProduction = identityValues.every(validMainnetAddress) &&
      new Set(identityValues.map(value => Address.parse(value!).toRawString())).size === identityValues.length &&
      identityValues.every((value, index) => Address.parse(value!).equals(expectedIdentities[index])) &&
      validMainnetAddress(configuredVerifier) &&
      Address.parse(configuredVerifier!).equals(PINNED_MAINNET.verifier);
    const releaseCheck = Deno.env.get("V3_MAINNET_S09_RELIST_RELEASE_READY") === "true" &&
      Deno.env.get("V3_MAINNET_CUSTOMER_PURCHASE_ENABLED") === "true" &&
      Deno.env.get("V3_MAINNET_RELEASE_APPROVED") === "true" &&
      Deno.env.get("V3_MAINNET_S09_ACCEPTANCE_PASSED") === "true" &&
      // This explicit production acceptance cannot be inferred from a
      // successful RPC getter or from the presence of three public keys.
      // Mainnet validators and order-level settlement must be accepted first.
      Deno.env.get("V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED") === "true" &&
      pinnedProduction;
    const configured = Deno.env.get("V3_MAINNET_MARKETPLACE_ADDRESS");
    const apiKey = Deno.env.get("TONCENTER_MAINNET_API_KEY");
    if (!configured || !apiKey) {
      return reply(origin, 503, { success: false, error: "V3 Mainnet RPC is not configured" });
    }
    // A raw account ID carries no test-only flag; forbid it for production
    // configuration so operators must explicitly select a Mainnet address.
    if (!/^[EU]Q[A-Za-z0-9_-]{46}$/.test(configured)) {
      return reply(origin, 503, { success: false, error: "A user-friendly Mainnet Marketplace address is required" });
    }
    const marketplace = Address.parse(configured);
    if (marketplace.workChain !== 0 || !marketplace.equals(PINNED_MAINNET.marketplace)) {
      return reply(origin, 503, { success: false, error: "S09 Mainnet Marketplace deployment identity mismatch" });
    }
    // A Marketplace must never share its account with escrow, coordinator
    // or treasury. Individual order Vault addresses are checked per order.
    const checkoutAllowed = releaseCheck &&
      !identityValues.some(value => Address.parse(value!).equals(marketplace)) &&
      await checkoutContractsConfigured(marketplace, apiKey);
    const lengthHeader = req.headers.get("content-length");
    if (lengthHeader && (!/^[0-9]+$/.test(lengthHeader) ||
        Number(lengthHeader) > MAX_BODY_BYTES)) {
      return reply(origin, 413, { success: false, error: "Request body too large" });
    }
    if (!req.body) return reply(origin, 400, { success: false, error: "Missing request body" });
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
          await reader.cancel();
          return reply(origin, 413, { success: false, error: "Request body too large" });
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const bodyText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    let body: unknown;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return reply(origin, 400, { success: false, error: "Invalid JSON body" });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return reply(origin, 400, { success: false, error: "Invalid JSON body" });
    }
    const input = body as Record<string, unknown>;
    if (input.method === "checkoutReleaseStatus") {
      const fields = Object.keys(input);
      const publicQuery = fields.length === 1;
      // Product pages include the chain product ID for every listing, not
      // just the acceptance NFT. Validate uint64 and exact request keys.
      const productQuery = fields.length === 2 && fields.includes("product_id") &&
        typeof input.product_id === "string" &&
        /^[1-9][0-9]{0,19}$/.test(input.product_id) &&
        BigInt(input.product_id) <= 18446744073709551615n;
      const singleOrderQuery = productQuery && input.product_id === S09_ACCEPTANCE_PRODUCT_ID;
      if (!publicQuery && !productQuery) {
        return reply(origin, 400, {success:false,error:"Unexpected checkout status fields"});
      }
      // Read-only on-chain observations cannot attest settlement service health.
      // An independent operator readiness approval is REQUIRED for the one-off
      // acceptance purchase. This never flips S09 acceptance or public release.
      const singleOrderAuthorized = singleOrderQuery &&
        Deno.env.get("V3_MAINNET_S09_RELIST_RELEASE_READY") === "true" &&
        Deno.env.get("V3_MAINNET_S09_SINGLE_ORDER_PURCHASE_ENABLED") === "true" &&
        Deno.env.get("V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_READY") === "true" &&
        pinnedProduction &&
        !identityValues.some(value => Address.parse(value!).equals(marketplace)) &&
        await checkoutContractsConfigured(marketplace, apiKey) &&
        await s09AcceptanceProductReady(marketplace, apiKey);
      return reply(origin, 200, {
        success:true,network:"mainnet",
        checkout_enabled:checkoutAllowed || singleOrderAuthorized,
        release_scope:checkoutAllowed ? "public" :
          singleOrderAuthorized ? "s09_single_order" : "disabled",
        maySign:false,mayBroadcast:false,
      });
    }
    if (typeof input.method !== "string" || !GETTERS.has(input.method)) {
      return reply(origin, 400, { success: false, error: "Unsupported read-only getter" });
    }
    if (Object.keys(input).some((key) => key !== "method" && key !== "product_id" && key !== "order_id" && key !== "nft_item_address")) {
      return reply(origin, 400, { success: false, error: "Unexpected request fields" });
    }
    const needsId = WITH_PRODUCT_ID.has(input.method);
    const needsOrderId = WITH_ORDER_ID.has(input.method);
    if (needsOrderId !== Object.hasOwn(input, "order_id") ||
        needsId !== Object.hasOwn(input, "product_id")) {
      return reply(origin, 400, { success: false, error: "Unexpected or missing product ID" });
    }
    const needsNft = NFT_ADDRESS_METHODS.has(input.method);
    if (needsNft !== Object.hasOwn(input, "nft_item_address")) {
      return reply(origin, 400, { success: false, error: "Unexpected or missing NFT item address" });
    }
    let nftItem: Address | null = null;
    if (needsNft) {
      if (typeof input.nft_item_address !== "string" || input.nft_item_address.length > 128) {
        return reply(origin, 400, { success: false, error: "Invalid NFT item address" });
      }
      nftItem = Address.parse(input.nft_item_address);
      if (nftItem.workChain !== 0 || nftItem.equals(marketplace)) {
        return reply(origin, 400, { success: false, error: "Invalid Mainnet NFT item" });
      }
    }
    let stack: Array<{ type: "num" | "slice"; value: string }> = [];
    if (needsId || needsOrderId) {
      const identifier = needsOrderId ? input.order_id : input.product_id;
      if (typeof identifier !== "string" ||
          !/^[1-9][0-9]{0,19}$/.test(identifier) ||
          BigInt(identifier) > MAX_UINT64) {
        return reply(origin, 400, { success: false, error: "Invalid uint64 product ID" });
      }
      stack = [{ type: "num", value: identifier }];
    }
    if (input.method === "assetProductIdV2" && nftItem) {
      // TEP-62 address argument encoded as a TVM slice BOC.
      const { beginCell } = await import("npm:@ton/core@0.63.1");
      stack = [{ type: "slice", value: beginCell().storeAddress(nftItem).endCell().toBoc().toString("base64") }];
    }
    const upstream = await fetch("https://toncenter.com/api/v3/runGetMethod", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify({
        address: (input.method === NFT_METHOD && nftItem ? nftItem : marketplace).toRawString(),
        method: input.method,
        stack,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      return reply(origin, 502, { success: false, error: `Mainnet RPC HTTP ${upstream.status}` });
    }
    const upstreamLength = upstream.headers.get("content-length");
    if (upstreamLength && (!/^[0-9]+$/.test(upstreamLength) || Number(upstreamLength) > 32768)) {
      return reply(origin, 502, { success: false, error: "Mainnet RPC response too large" });
    }
    if (!upstream.body) throw new Error("Missing Mainnet RPC response");
    const upstreamReader = upstream.body.getReader();
    const upstreamChunks: Uint8Array[] = [];
    let upstreamBytes = 0;
    try {
      while (true) {
        const { done, value } = await upstreamReader.read();
        if (done) break;
        upstreamBytes += value.byteLength;
        if (upstreamBytes > 32768) {
          await upstreamReader.cancel();
          return reply(origin, 502, { success: false, error: "Mainnet RPC response too large" });
        }
        upstreamChunks.push(value);
      }
    } finally {
      upstreamReader.releaseLock();
    }
    const upstreamBuffer = new Uint8Array(upstreamBytes);
    let upstreamOffset = 0;
    for (const chunk of upstreamChunks) {
      upstreamBuffer.set(chunk, upstreamOffset);
      upstreamOffset += chunk.byteLength;
    }
    const result: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(upstreamBuffer));
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      throw new Error("Invalid Mainnet RPC response");
    }
    const payload = result as Record<string, unknown>;
    const stackResult = extractV3TestnetGetterStack(payload, input.method === "productV2" ? 11 : 8);
    return reply(origin, 200, {
      success: true,
      network: "mainnet",
      contract_address: (input.method === NFT_METHOD && nftItem ? nftItem : marketplace).toRawString(),
      nft_item_address: nftItem?.toRawString() ?? null,
      method: input.method,
      product_id: needsId ? input.product_id : null,
      order_id: needsOrderId ? input.order_id : null,
      stack: stackResult,
      observed_at: new Date().toISOString(),
      verified_purchase_eligibility: false,
      notice: "Read-only RPC result; this is not a purchase authorization or NFT custody attestation.",
    });
  } catch {
    return reply(origin, 502, {
      success: false,
      error: "Mainnet RPC unavailable or returned invalid data",
    });
  }
});
