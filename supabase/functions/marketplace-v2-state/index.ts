import { Address, beginCell, Cell, toNano } from "npm:@ton/core";
import { Buffer } from "node:buffer";
import { handleCors, jsonResponse } from "./http.ts";

const TONCENTER_RUN_GET_URL = "https://toncenter.com/api/v2/runGetMethod";
const UINT64_MAX = (1n << 64n) - 1n;
const V3_MAINNET_MARKETPLACE = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const V3_MAINNET_ESCROW = Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");

type ToncenterRunGetResponse = {
  ok?: boolean;
  error?: string;
  stack?: unknown[];
  result?: {
    stack?: unknown[];
  };
};

function parseNumericStackValue(entry: unknown): bigint {
  let raw: unknown;

  if (Array.isArray(entry) && entry.length >= 2 && entry[0] === "num") {
    raw = entry[1];
  } else if (
    entry !== null &&
    typeof entry === "object" &&
    "type" in entry &&
    entry.type === "num" &&
    "value" in entry
  ) {
    raw = entry.value;
  }

  if (typeof raw !== "string") {
    throw new Error("TONCENTER returned an unexpected getter stack value");
  }

  try {
    // TON Center encodes TVM true (-1) as signed hexadecimal "-0x1".
    // JavaScript BigInt does not accept a sign before a hexadecimal prefix.
    if (/^-0x[0-9a-f]+$/i.test(raw)) return -BigInt(raw.slice(1));
    if (!/^(?:-?[0-9]+|0x[0-9a-f]+)$/i.test(raw)) throw new Error("Invalid integer");
    return BigInt(raw);
  } catch {
    throw new Error("TONCENTER returned an invalid numeric getter value");
  }
}

// TON Center v2 may return a Tolk struct as seven separate TVM stack
// entries, or as a tuple. Older contracts/getters can return one serialized
// Cell. Decode only those exact shapes and reserialize the struct so the
// existing full escrow record parser and identity checks remain unchanged.
function stackItemTag(entry: unknown): string | null {
  if (Array.isArray(entry) && typeof entry[0] === "string") return entry[0];
  if (entry !== null && typeof entry === "object" && "type" in entry &&
      typeof entry.type === "string") return entry.type;
  return null;
}

function stackItemValue(entry: unknown): unknown {
  if (Array.isArray(entry)) return entry[1];
  if (entry !== null && typeof entry === "object" && "value" in entry) return entry.value;
  return undefined;
}

function cellFromStackEntry(entry: unknown, expectedTag: "cell" | "slice"): Cell {
  const tag = stackItemTag(entry);
  if (!tag || !([expectedTag, `tvm.${expectedTag}`].includes(tag.toLowerCase()) || (expectedTag === "slice" && ["cell", "tvm.cell"].includes(tag.toLowerCase())))) {
    throw new Error(`TONCENTER escrow record expected ${expectedTag} stack item`);
  }
  const value = stackItemValue(entry);
  const bytes = typeof value === "string"
    ? value
    : value && typeof value === "object" && "bytes" in value &&
        typeof value.bytes === "string"
    ? value.bytes
    : undefined;
  if (typeof bytes !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)) {
    throw new Error("TONCENTER returned an invalid escrow record BoC");
  }
  const roots = Cell.fromBoc(Buffer.from(bytes, "base64"));
  if (roots.length !== 1) throw new Error("TONCENTER returned an invalid escrow record BoC");
  return roots[0];
}

function escrowRecordFromGetterStack(values: unknown[]): Cell {
  if (values.length === 1 && (stackItemTag(values[0]) === "cell" ||
      stackItemTag(values[0])?.toLowerCase() === "tvm.cell")) {
    return cellFromStackEntry(values[0], "cell");
  }

  let fields: unknown[] = values;
  if (values.length === 1 &&
      (stackItemTag(values[0]) === "tuple" || stackItemTag(values[0]) === "tvm.Tuple")) {
    const value = stackItemValue(values[0]);
    fields = Array.isArray(value) ? value :
      value !== null && typeof value === "object" && "elements" in value &&
      Array.isArray(value.elements) ? value.elements : [];
  }
  // NFTEscrowV2Record: escrowId, nftItem, seller, productId, status,
  // queryId, extra: Cell<NFTEscrowV2RecordExtra>. Nothing may be omitted.
  if (fields.length === 8) {
    if (parseNumericStackValue(fields[7]) !== 0x85n) {
      throw new Error("TONCENTER escrow record invalid optional struct marker");
    }
    fields = fields.slice(0, 7);
  }
  if (fields.length !== 7) {
    throw new Error("TONCENTER escrow record getter has an invalid struct shape");
  }
  const asUnsigned = (entry: unknown, bits: number): bigint => {
    const value = parseNumericStackValue(entry);
    if (value < 0n || value >= (1n << BigInt(bits))) {
      throw new Error("TONCENTER escrow record integer is out of range");
    }
    return value;
  };
  const asAddress = (entry: unknown): Address => {
    const slice = cellFromStackEntry(entry, "slice").beginParse();
    const address = slice.loadAddress();
    slice.endParse();
    if (!address) throw new Error("TONCENTER escrow record contains a null address");
    return address;
  };
  const escrowId = asUnsigned(fields[0], 64);
  const nftItem = asAddress(fields[1]);
  const seller = asAddress(fields[2]);
  const productId = asUnsigned(fields[3], 64);
  const status = asUnsigned(fields[4], 8);
  const queryId = asUnsigned(fields[5], 64);
  const extra = cellFromStackEntry(fields[6], "cell");
  return beginCell()
    .storeUint(escrowId, 64)
    .storeAddress(nftItem)
    .storeAddress(seller)
    .storeUint(productId, 64)
    .storeUint(status, 8)
    .storeUint(queryId, 64)
    .storeRef(extra)
    .endCell();
}

function productRecordFromGetterStack(values: unknown[]): Cell {
  if (values.length === 1 && stackItemTag(values[0])?.toLowerCase().replace("tvm.", "") === "cell") return cellFromStackEntry(values[0], "cell");
  let fields = values;
  if (values.length === 1 && ["tuple", "tvm.Tuple"].includes(stackItemTag(values[0]) ?? "")) {
    const v = stackItemValue(values[0]);
    fields = Array.isArray(v) ? v : v && typeof v === "object" && "elements" in v && Array.isArray(v.elements) ? v.elements : [];
  }
  if (fields.length === 11) {
    if (parseNumericStackValue(fields[10]) !== 0x87n) throw new Error("Invalid product struct marker");
    fields = fields.slice(0, 10);
  }
  if (fields.length !== 10) throw new Error("Invalid product struct shape");
  const n = (i: number, bits: number) => { const v = parseNumericStackValue(fields[i]); if (v < 0n || v >= (1n << BigInt(bits))) throw new Error("Invalid product integer"); return v; };
  const a = (i: number) => { const s = cellFromStackEntry(fields[i], "slice").beginParse(); const v = s.loadAddress(); s.endParse(); return v; };
  return beginCell().storeUint(n(0,64),64).storeAddress(a(1)).storeAddress(a(2)).storeCoins(n(3,120)).storeUint(n(4,64),64).storeUint(n(5,64),64).storeUint(n(6,64),64).storeUint(n(7,8),8).storeUint(n(8,32),32).storeRef(cellFromStackEntry(fields[9],"cell")).endCell();
}

function parseMarketplaceProduct(cell: Cell) {
  const slice = cell.beginParse();
  const id = slice.loadUintBig(64);
  const seller = slice.loadAddress();
  const nftItem = slice.loadAddress();
  const price = slice.loadCoins();
  const escrowId = slice.loadUintBig(64);
  const queryId = slice.loadUintBig(64);
  slice.loadUintBig(64); // refundQueryId
  const status = slice.loadUint(8);
  const createdAt = slice.loadUint(32);
  const extra = slice.loadRef().beginParse();
  const collection = extra.loadAddress();
  const itemIndex = extra.loadUintBig(256);
  const kind = extra.loadUint(8);
  extra.endParse();
  slice.endParse();

  if (!seller || !nftItem || !collection) {
    throw new Error("Marketplace product record contains an invalid address");
  }
  return {
    id,
    seller: seller.toRawString(),
    nftItem: nftItem.toRawString(),
    price,
    escrowId,
    queryId,
    status,
    createdAt,
    collection: collection.toRawString(),
    itemIndex,
    kind,
  };
}


async function runGetMethodCell(
  address: string,
  method: string,
  stack: unknown[] = [],
): Promise<Cell> {
  const apiKey = (Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY"));
  if (!apiKey) throw new Error("TONCENTER server configuration unavailable");

  const response = await fetch(TONCENTER_RUN_GET_URL, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ address, method, stack }),
  });
  if (!response.ok) throw new Error(`TONCENTER getter request failed (${response.status})`);

  const result = await response.json() as ToncenterRunGetResponse & {
    result?: { stack?: unknown[]; exit_code?: number };
  };
  if (result.ok !== true || (result.result?.exit_code !== undefined &&
      result.result.exit_code !== 0)) {
    throw new Error("TONCENTER getter execution failed");
  }
  const values = Array.isArray(result.result?.stack) ? result.result.stack : result.stack;
  if (!Array.isArray(values)) {
    throw new Error("S09 v21: TONCENTER escrow getter missing stack array");
  }
  return method === "productV2" ? productRecordFromGetterStack(values) : escrowRecordFromGetterStack(values);
}

type EscrowRecordSnapshot = {
  escrowId: bigint;
  nftItem: string;
  seller: string;
  productId: bigint;
  status: number;
  queryId: bigint;
  collection: string;
  itemIndex: bigint;
  kind: number;
};

function parseEscrowRecord(cell: Cell): EscrowRecordSnapshot {
  const slice = cell.beginParse();
  const escrowId = slice.loadUintBig(64);
  const nftItem = slice.loadAddress();
  const seller = slice.loadAddress();
  const productId = slice.loadUintBig(64);
  const status = slice.loadUint(8);
  const queryId = slice.loadUintBig(64);
  const extra = slice.loadRef().beginParse();
  const collection = extra.loadAddress();
  const itemIndex = extra.loadUintBig(256);
  const kind = extra.loadUint(8);
  extra.endParse();
  slice.endParse();

  if (!nftItem || !seller || !collection) {
    throw new Error("Escrow record contains an invalid address");
  }
  return {
    escrowId,
    nftItem: nftItem.toRawString(),
    seller: seller.toRawString(),
    productId,
    status,
    queryId,
    collection: collection.toRawString(),
    itemIndex,
    kind,
  };
}

async function runGetMethod(
  address: string,
  method: string,
  stack: unknown[] = [],
): Promise<bigint> {
  const apiKey = (Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY"));
  if (!apiKey) {
    throw new Error("TONCENTER server configuration unavailable");
  }

  const response = await fetch(TONCENTER_RUN_GET_URL, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify({ address, method, stack }),
  });

  if (!response.ok) {
    throw new Error(`TONCENTER getter request failed (${response.status})`);
  }

  const result = await response.json() as ToncenterRunGetResponse;
  if (result.ok !== true) {
    throw new Error(
      typeof result.error === "string"
        ? result.error
        : "TONCENTER getter execution failed",
    );
  }

  const values = result.stack ?? result.result?.stack;
  if (!Array.isArray(values) || values.length !== 1) {
    throw new Error("TONCENTER getter returned an unexpected stack");
  }

  return parseNumericStackValue(values[0]);
}

// Allow this user-authorized S09 Mainnet acceptance listing without opening
// the general listing switch to other sellers or collectibles. The seller
// must still pass TON Proof and sign the on-chain listing and NFT transfer.
const S09_ACCEPTANCE_NFT = Address.parse("EQCaAbklhCSAAAMakcXY6mBjKLClnb_kw98waK8YgGYnvp76");
const S09_ACCEPTANCE_SELLER = Address.parse("UQDTtkpmLDRH_A1i3Au6blmI1g3JQlrKiiPgZ85d-UKk_G17");

function isS09AcceptanceListing(body: Record<string, unknown>): boolean {
  try {
    return typeof body.item_address === "string" &&
      typeof body.wallet_address === "string" &&
      Address.parse(body.item_address).equals(S09_ACCEPTANCE_NFT) &&
      Address.parse(body.wallet_address).equals(S09_ACCEPTANCE_SELLER);
  } catch {
    return false;
  }
}

// The public listing API MUST never fall back to a legacy V2 address.
function listingConfiguration(body: Record<string, unknown>) {
  const configured = Deno.env.get("V3_MAINNET_MARKETPLACE_ADDRESS")?.trim();
  if (!configured || !Address.parse(configured).equals(V3_MAINNET_MARKETPLACE)) {
    throw new Error("S09 V3 Mainnet Marketplace binding is missing or mismatched");
  }
  return {
    marketplace: V3_MAINNET_MARKETPLACE.toString({ testOnly: false, bounceable: true }),
    escrow: V3_MAINNET_ESCROW.toString({ testOnly: false, bounceable: true }),
    // S10 public mode requires the same explicit coordinated release as
    // checkout. In restricted mode retain the exact original S09 scope.
    enabled: (Deno.env.get("V3_MAINNET_S09_RELIST_RELEASE_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_ACCEPTANCE_PASSED") === "true" &&
      Deno.env.get("V3_MAINNET_RELEASE_APPROVED") === "true" &&
      Deno.env.get("V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED") === "true" &&
      Deno.env.get("V3_MAINNET_CUSTOMER_PURCHASE_ENABLED") === "true") ||
      (Deno.env.get("V3_MAINNET_S09_RELIST_ENABLED") === "true" && isS09AcceptanceListing(body)),
  };
}


/** V4 candidate reads only. No client-supplied contract destination, no
 * transaction submission, no production catalog mutation. Separate release
 * pins are required; the existing V3 endpoints retain their original routing. */
async function sellerV4State(body: Record<string, unknown>) {
  if (Deno.env.get("V4_SELLER_MANAGEMENT_RELEASE_APPROVED") !== "true") {
    return jsonResponse({success: false, error: "V4 seller management is not released"}, 403);
  }
  const marketplace = Address.parse(Deno.env.get("V4_MAINNET_MARKETPLACE_ADDRESS") ?? "");
  const escrow = Address.parse(Deno.env.get("V4_MAINNET_ESCROW_ADDRESS") ?? "");
  if (marketplace.workChain !== 0 || escrow.workChain !== 0 || marketplace.equals(escrow) ||
      marketplace.equals(V3_MAINNET_MARKETPLACE) || marketplace.equals(V3_MAINNET_ESCROW) ||
      escrow.equals(V3_MAINNET_MARKETPLACE) || escrow.equals(V3_MAINNET_ESCROW)) {
    throw new Error("V4 replacement contracts are not configured");
  }
  if (typeof body.wallet_address !== "string") return jsonResponse({success: false, error: "Invalid seller"}, 400);
  const seller = Address.parse(body.wallet_address);
  if (seller.workChain !== 0) return jsonResponse({success: false, error: "Invalid seller workchain"}, 400);
  const m = marketplace.toRawString(), e = escrow.toRawString();
  const [mv, ev, next, marketEscrow, escrowMarket] = await Promise.all([
    runGetMethod(m, "listingLifecycleVersionV4"),
    runGetMethod(e, "listingLifecycleVersionV4"),
    runGetMethod(m, "nextProductIdV2"),
    readV4AddressGetter(m, "escrowV2"),
    readV4AddressGetter(e, "marketplace"),
  ]);
  if (mv !== 4n || ev !== 4n || next < 1n || next > UINT64_MAX ||
      !marketEscrow.equals(escrow) || !escrowMarket.equals(marketplace)) throw new Error("V4 contract version or mutual binding mismatch");
  const readId = (value: unknown) => {
    if (typeof value !== "string" || !/^[1-9][0-9]{0,19}$/.test(value)) throw new Error("Invalid product cursor");
    const id = BigInt(value);
    if (id > UINT64_MAX) throw new Error("Invalid product cursor");
    return id;
  };
  const exact = body.product_id === undefined ? null : readId(body.product_id);
  if (exact !== null && exact >= next) return jsonResponse({success: false, error: "Product not found"}, 404);
  const requestedCursor = body.cursor === undefined ? next - 1n : readId(body.cursor);
  const start = exact ?? (requestedCursor < next ? requestedCursor : next - 1n);
  const ids: bigint[] = [];
  for (let id = start; id > 0n && ids.length < (exact === null ? 6 : 1); id--) ids.push(id);
  async function readListing(id: bigint) {
    const product = parseMarketplaceProduct(await runGetMethodCell(m, "productV2", [["num", "0x" + id.toString(16)]]));
    if (product.id !== id || product.seller !== seller.toRawString()) return null;
    if (exact === null && ![1, 2, 5, 6, 7].includes(product.status)) return null;
    const escrowId = await runGetMethod(e, "escrowIdForQueryV2", [["num", "0x" + product.queryId.toString(16)]]);
    let recordStatus: number | null = null;
    if (escrowId !== 0n) {
      const record = parseEscrowRecord(await runGetMethodCell(e, "escrowRecordV2", [["num", "0x" + escrowId.toString(16)]]));
      if (record.escrowId !== escrowId || record.productId !== id || record.queryId !== product.queryId ||
          record.seller !== product.seller || record.nftItem !== product.nftItem ||
          record.collection !== product.collection || record.itemIndex !== product.itemIndex ||
          record.kind !== product.kind || (product.escrowId !== 0n && product.escrowId !== escrowId)) {
        throw new Error("V4 listing and escrow identity mismatch");
      }
      recordStatus = record.status;
    }
    if (exact === null && product.status === 5 && recordStatus !== 7 && recordStatus !== 8) return null;
    const orderFlag = await runGetMethod(m, "listingHasOrderV4", [["num", "0x" + id.toString(16)]]);
    if (orderFlag !== 0n && orderFlag !== -1n) throw new Error("Invalid listing order binding");
    return {
      product_id: id.toString(), query_id: product.queryId.toString(),
      nft_item: product.nftItem, seller: product.seller, price_nano: product.price.toString(),
      product_status: product.status, escrow_id: escrowId.toString(), escrow_status: recordStatus,
      has_order: orderFlag === -1n,
    };
  }
  const listings = [];
  // Bound reads per request. Never silently skip a failed RPC observation.
  for (let i = 0; i < ids.length; i += 2) {
    const values = await Promise.all(ids.slice(i, i + 2).map(readListing));
    listings.push(...values.filter(v => v !== null));
  }
  return jsonResponse({
    success: true, network: "mainnet", chain_version: "v4", marketplace_address: m,
    escrow_address: e, seller: seller.toRawString(), observed_at: new Date().toISOString(),
    listings, next_cursor: exact === null && start > BigInt(ids.length) ? (start - BigInt(ids.length)).toString() : null,
  });
}

async function readV4AddressGetter(address: string, method: "escrowV2" | "marketplace" | "ownerV2"): Promise<Address> {
  const key = Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY");
  if (!key) throw new Error("TONCENTER server configuration unavailable");
  const response = await fetch(TONCENTER_RUN_GET_URL, {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: {"Content-Type": "application/json", "X-API-Key": key},
    body: JSON.stringify({address, method, stack: []}),
  });
  if (!response.ok) throw new Error("V4 binding getter failed");
  const result = await response.json();
  const stack = result.result?.stack ?? result.stack;
  if (result.ok !== true || result.result?.exit_code !== 0 || !Array.isArray(stack) || stack.length !== 1) throw new Error("Invalid V4 binding response");
  const slice = cellFromStackEntry(stack[0], "slice").beginParse();
  const value = slice.loadAddress();
  slice.endParse();
  return value;
}

Deno.serve(async (request: Request) => {
  const corsResponse = handleCors(request);
  if (corsResponse) return corsResponse;

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Invalid request body" }, 400);
    }

    if (body.action === "fee-settings-v4") {
      if (Deno.env.get("V4_FEE_MANAGEMENT_RELEASE_APPROVED") !== "true") {
        return jsonResponse({success: false, error: "V4 fee management not released"}, 403);
      }
      const market = Address.parse(Deno.env.get("V4_MAINNET_MARKETPLACE_ADDRESS") ?? "");
      if (market.workChain !== 0 || market.equals(V3_MAINNET_MARKETPLACE) || market.equals(V3_MAINNET_ESCROW)) throw new Error("Invalid V4 deployment");
      const [version, fee, owner] = await Promise.all([
        runGetMethod(market.toRawString(), "listingLifecycleVersionV4"),
        runGetMethod(market.toRawString(), "marketplaceFeeBpsV4"),
        readV4AddressGetter(market.toRawString(), "ownerV2"),
      ]);
      if (version !== 4n || fee < 0n || fee > 500n) throw new Error("Invalid V4 fee settings");
      return jsonResponse({success: true, network: "mainnet", chain_version: "v4",
        marketplace_address: market.toRawString(), owner: owner.toRawString(),
        fee_bps: Number(fee), observed_at: new Date().toISOString()});
    }

    if (body.action === "seller-listing-v4") return await sellerV4State(body);

    if (body.action === "next-listing-ids") {
      const config = listingConfiguration(body);
      const { marketplace, escrow } = config;
      const [
        nextProductId,
        nextQueryId,
        escrowConfigured,
        treasuryConfigured,
        coordinatorConfigured,
      ] = await Promise.all([
        runGetMethod(marketplace, "nextProductIdV2"),
        runGetMethod(marketplace, "nextQueryIdV2"),
        runGetMethod(marketplace, "escrowConfiguredV2"),
        runGetMethod(marketplace, "treasuryConfiguredV2"),
        runGetMethod(marketplace, "marketplaceReserveCoordinatorConfiguredV3"),
      ]);

      if (
        nextProductId <= 0n || nextProductId > UINT64_MAX ||
        nextQueryId <= 0n || nextQueryId > UINT64_MAX
      ) {
        throw new Error("Marketplace V2 returned invalid listing identifiers");
      }

      return jsonResponse({
        success: true,
        next_product_id: nextProductId.toString(),
        next_query_id: nextQueryId.toString(),
        marketplace_address: marketplace,
        escrow_address: escrow,
        escrow_configured: escrowConfigured === -1n,
        treasury_configured: treasuryConfigured === -1n,
        listing_enabled: config.enabled && escrowConfigured === -1n && treasuryConfigured === -1n && coordinatorConfigured === -1n,
        chain_version: "v3-mainnet",
      });
    }

    if (body.action === "escrow-registration") {
      const config = listingConfiguration(body);
      const { escrow } = config;
      if (
        typeof body.query_id !== "string" ||
        !/^[0-9]{1,20}$/.test(body.query_id)
      ) {
        return jsonResponse({ error: "Invalid query_id" }, 400);
      }

      const queryId = BigInt(body.query_id);
      if (queryId <= 0n || queryId > UINT64_MAX) {
        return jsonResponse({ error: "Invalid query_id" }, 400);
      }

      const escrowId = await runGetMethod(
        escrow,
        "escrowIdForQueryV2",
        [["num", `0x${queryId.toString(16)}`]],
      );

      if (escrowId === 0n) {
        return jsonResponse({ success: true, registered: false, escrow_id: "0", listing_enabled: config.enabled });
      }

      const recordCell = await runGetMethodCell(
        escrow,
        "escrowRecordV2",
        [["num", `0x${escrowId.toString(16)}`]],
      );
      const record = parseEscrowRecord(recordCell);
      const hasExpectedFields =
        typeof body.product_id === "string" &&
        typeof body.wallet_address === "string" &&
        typeof body.item_address === "string" &&
        typeof body.collection_address === "string" &&
        typeof body.item_index === "string" &&
        typeof body.kind === "string";

      let matches = hasExpectedFields && record.escrowId === escrowId && record.queryId === queryId;
      if (hasExpectedFields) {
        const kindMap: Record<string, number> = { username: 1, phone_number: 2, gift: 3 };
        matches = matches &&
          record.productId === BigInt(body.product_id) &&
          record.seller === Address.parse(body.wallet_address).toRawString() &&
          record.nftItem === Address.parse(body.item_address).toRawString() &&
          record.collection === Address.parse(body.collection_address).toRawString() &&
          record.itemIndex === BigInt(body.item_index) &&
          record.kind === kindMap[body.kind];
      }

      let priceVerified = false;
      let chainPriceNano: string | null = null;
      if (matches && typeof body.price === "string") {
        const product = parseMarketplaceProduct(await runGetMethodCell(config.marketplace, "productV2", [["num", "0x" + record.productId.toString(16)]]));
        chainPriceNano = product.price.toString();
        priceVerified = product.id === record.productId && product.queryId === queryId &&
          product.seller === record.seller && product.nftItem === record.nftItem &&
          product.collection === record.collection && product.itemIndex === record.itemIndex &&
          product.kind === record.kind && product.price === toNano(body.price) &&
          ((record.status === 0 && product.status === 1 && product.escrowId === 0n) ||
           (record.status === 1 && product.status === 2 && product.escrowId === escrowId));
      }
      return jsonResponse({
        price_verified: priceVerified,
        chain_price_nano: chainPriceNano,
        success: true,
        registered: matches && (record.status === 0 || record.status === 1),
        record_matches: matches,
        escrow_id: escrowId.toString(),
        record_status: record.status,
        listing_enabled: config.enabled,
      });
    }

    return jsonResponse({ error: "Unsupported action" }, 400);
  } catch (error) {
    return jsonResponse({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Marketplace V2 state lookup failed",
    }, 503);
  }
});
