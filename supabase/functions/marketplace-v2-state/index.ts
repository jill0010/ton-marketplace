import { Address, beginCell, Cell, toNano } from "npm:@ton/core";
import { Buffer } from "node:buffer";
import { handleCors, jsonResponse } from "./http.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { v4FeeAmounts, catalogMutation } from "../_shared/marketplace-v4-fee-projection.ts";
import { decodeMarketplaceV4OrderCell } from "../_shared/marketplace-v2-order-cell.ts";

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
async function listingConfiguration(body: Record<string, unknown>) {
  if (body.chain_version === "v4") {
    if (Deno.env.get("V4_LISTING_RELEASE_APPROVED") !== "true" || Deno.env.get("V4_CUSTOMER_PURCHASE_RELEASE_APPROVED") !== "true" || Deno.env.get("V4_SETTLEMENT_RELEASE_APPROVED") !== "true") throw Error("V4 coordinated listing release is closed");
    const m=Address.parse(v4Market()),e=Address.parse(Deno.env.get("V4_MAINNET_ESCROW_ADDRESS")??"");
    if (e.workChain!==0||e.equals(m)||e.equals(V3_MAINNET_MARKETPLACE)||e.equals(V3_MAINNET_ESCROW)) throw Error("Invalid V4 escrow binding");
    const marketplace=m.toRawString(),escrow=e.toRawString();
    const [mv,ev,me,em]=await Promise.all([runGetMethod(marketplace,"listingLifecycleVersionV4"),runGetMethod(escrow,"listingLifecycleVersionV4"),readV4AddressGetter(marketplace,"escrowV2"),readV4AddressGetter(escrow,"marketplace")]);
    if(mv!==4n||ev!==4n||!me.equals(e)||!em.equals(m))throw Error("V4 mutual contract binding mismatch");
    return {marketplace:m.toString({bounceable:true,testOnly:false}),escrow:e.toString({bounceable:true,testOnly:false}),enabled:true};
  }
  if (body.chain_version !== undefined && body.chain_version !== "v3") throw Error("Unsupported listing version");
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
    const args=[["num","0x"+id.toString(16)]];
    const [orderFlag,expiry,anchor,effective]=await Promise.all([runGetMethod(m,"listingHasOrderV4",args),runGetMethod(m,"listingExpiryV4",args),runGetMethod(m,"listingAnchorMicrosV4",args),runGetMethod(m,"listingEffectivePriceV4",args)]);
    if(expiry<0n||expiry>0xffffffffn||anchor<0n||anchor>1000000000000000n||effective<0n||effective>=(1n<<120n))throw Error("Invalid V4 listing terms");
    if (orderFlag !== 0n && orderFlag !== -1n) throw new Error("Invalid listing order binding");
    return {
      product_id: id.toString(), query_id: product.queryId.toString(),
      nft_item: product.nftItem, seller: product.seller, price_nano: product.price.toString(),
      product_status: product.status, escrow_id: escrowId.toString(), escrow_status: recordStatus,
      has_order: orderFlag === -1n,
      expires_at:Number(expiry),anchor_micros:anchor.toString(),effective_price_nano:effective.toString(),
      collection: product.collection, item_index: product.itemIndex.toString(), kind: product.kind,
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


function v4Admin() {
  const url = Deno.env.get("SUPABASE_URL");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
  if (!url || !secret) throw Error("V4 database configuration unavailable");
  return createClient(url, secret, {auth:{persistSession:false, autoRefreshToken:false}});
}
function v4Market() {
  const market = Address.parse(Deno.env.get("V4_MAINNET_MARKETPLACE_ADDRESS") ?? "");
  if (market.workChain !== 0 || market.equals(V3_MAINNET_MARKETPLACE) || market.equals(V3_MAINNET_ESCROW))
    throw Error("Invalid V4 marketplace binding");
  return market.toRawString();
}
async function verifiedV4Seller(req: Request, seller: string) {
  const token = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  const url = Deno.env.get("SUPABASE_URL");
  const publishable = Deno.env.get("SUPABASE_ANON_KEY") ?? JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
  if (!token || !url || !publishable) throw Error("Authenticated seller required");
  const auth = createClient(url,publishable,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error} = await auth.auth.getUser(token);
  if (error || data.user?.is_anonymous !== true) throw Error("Authenticated seller required");
  const admin = v4Admin();
  const {data:ids,error:identityError} = await admin.rpc("get_current_ton_wallet_identity",{p_auth_user_id:data.user.id});
  if (identityError || !Array.isArray(ids) || ids.length !== 1 || ids[0].network !== "-239" ||
      Address.parse(ids[0].wallet_address).toRawString() !== seller ||
      !(Date.parse(ids[0].proof_expires_at) > Date.now())) throw Error("Verified seller identity required");
  return admin;
}
const CATALOG_FIELDS = "id,price::text,status,currency,delivery_mode,seller_wallet_raw,nft_item_address,collection_address,item_index::text,marketplace_contract_address,marketplace_product_id::text,marketplace_query_id::text,escrow_id::text,chain_verified_at,listing_kind,product_metadata";
type V4CatalogRow = {id:string;price:string|number;status:string;currency:string;delivery_mode:string;
 seller_wallet_raw:string;nft_item_address:string;collection_address:string;item_index:string|number;
 marketplace_contract_address:string;marketplace_product_id:string|number;marketplace_query_id:string|number;
 escrow_id:string|number;chain_verified_at:string|null;product_metadata?:Record<string,unknown>|null};
function exactDecimal(x:unknown) {
  if (typeof x === "number" && !Number.isSafeInteger(x)) throw Error("Unsafe database integer");
  if (typeof x !== "string" && typeof x !== "number") throw Error("Missing database identity");
  const s=String(x); if (!/^\d+$/.test(s)) throw Error("Invalid database identity"); return s;
}
async function v4ExactCatalogState(row:V4CatalogRow) {
  const m = v4Market();
  const response = await sellerV4State({wallet_address:row.seller_wallet_raw,product_id:exactDecimal(row.marketplace_product_id)});
  const data = await response.json();
  const chain = data.listings?.[0];
  if (!response.ok || data.success !== true || data.marketplace_address !== m || data.listings?.length !== 1 ||
      row.marketplace_contract_address !== m || row.currency !== "TON" || row.delivery_mode !== "escrow" ||
      chain.seller !== row.seller_wallet_raw || chain.nft_item !== row.nft_item_address ||
      chain.collection !== row.collection_address || chain.item_index !== exactDecimal(row.item_index) ||
      chain.query_id !== exactDecimal(row.marketplace_query_id) || chain.product_id !== exactDecimal(row.marketplace_product_id) ||
      chain.escrow_id !== exactDecimal(row.escrow_id)) throw Error("V4 catalog and chain binding mismatch");
  return chain;
}
async function v4CatalogSync(req:Request,body:Record<string,unknown>) {
  if (Deno.env.get("V4_CATALOG_SYNC_RELEASE_APPROVED") !== "true")
    return jsonResponse({success:false,error:"V4 catalog sync is not released"},403);
  if (typeof body.wallet_address !== "string" || typeof body.product_id !== "string" ||
      !/^[1-9][0-9]{0,19}$/.test(body.product_id) || BigInt(body.product_id)>UINT64_MAX)
    return jsonResponse({success:false,error:"Invalid seller or product"},400);
  const seller=Address.parse(body.wallet_address).toRawString(), m=v4Market();
  const admin=await verifiedV4Seller(req,seller);
  const {data,error}=await admin.from("products").select(CATALOG_FIELDS)
    .eq("marketplace_contract_address",m).eq("marketplace_product_id",body.product_id)
    .eq("seller_wallet_raw",seller).maybeSingle();
  if(error)throw Error("V4 catalog lookup failed");
  if(!data)return jsonResponse({success:true,sync:"not_published"});
  return jsonResponse({success:true,sync:await syncV4CatalogRow(admin,data as V4CatalogRow)});
}
async function syncV4CatalogRow(admin:ReturnType<typeof v4Admin>,row:V4CatalogRow) {
  const m=v4Market(),seller=row.seller_wallet_raw;
  const chain=await v4ExactCatalogState(row);
  const patch=catalogMutation({status:row.status,price:String(row.price)}, {...chain,price_nano:chain.effective_price_nano==="0"?chain.price_nano:chain.effective_price_nano});
  if(!patch)return "unchanged";
  // Compare against the original row to prevent a concurrent terminal update
  // or more recent synchronization from being overwritten.
  let update=admin.from("products").update({...patch,product_metadata:{...row.product_metadata,v4_sale_expires_at:chain.expires_at,v4_anchor_micros:chain.anchor_micros,v4_sale_available:chain.effective_price_nano!=="0"&&chain.product_status===2},chain_verified_at:new Date().toISOString()})
    .eq("id",row.id).eq("marketplace_contract_address",m).eq("seller_wallet_raw",seller)
    .eq("marketplace_product_id",exactDecimal(row.marketplace_product_id)).eq("status","listed").eq("price",row.price);
  update=row.chain_verified_at===null ? update.is("chain_verified_at",null) : update.eq("chain_verified_at",row.chain_verified_at);
  const saved=await update.select("id");
  if(saved.error || saved.data?.length!==1) throw Error("V4 catalog changed concurrently; refresh again");
  return "updated";
}

async function v4CatalogScan(req:Request,body:Record<string,unknown>) {
  if(Deno.env.get("V4_CATALOG_SYNC_RELEASE_APPROVED")!=="true"||Deno.env.get("V4_CATALOG_OBSERVER_ENABLED")!=="true"||req.headers.get("origin"))
    return jsonResponse({success:false,error:"V4 observer unavailable"},403);
  const given=req.headers.get("x-v3-reconcile-token"),secret=Deno.env.get("V3_MAINNET_RECONCILE_TOKEN");
  if(!given||!secret||given.length<32||given.length>256||secret.length<32||secret.length>256)
    return jsonResponse({success:false,error:"V4 observer unauthorized"},403);
  const [x,y]=await Promise.all([given,secret].map(s=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));
  const aa=new Uint8Array(x),bb=new Uint8Array(y);let diff=0;
  for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];
  if(diff!==0)return jsonResponse({success:false,error:"V4 observer unauthorized"},403);
  const cursor=body.cursor??null;
  if(cursor!==null&&(typeof cursor!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor)))
    return jsonResponse({success:false,error:"Invalid V4 catalog cursor"},400);
  const admin=v4Admin();
  let query=admin.from("products").select(CATALOG_FIELDS).eq("marketplace_contract_address",v4Market()).eq("status","listed").order("id").limit(3);
  if(typeof cursor==="string")query=query.gt("id",cursor);
  const {data,error}=await query;
  if(error||!data)throw Error("V4 catalog scan failed");
  let updated=0,failed=0;
  for(const row of data){
    try{if(await syncV4CatalogRow(admin,row as V4CatalogRow)==="updated")updated++;}
    catch{failed++;}
  }
  return jsonResponse({success:true,scanned:data.length,updated,failed,next_cursor:data.length===3?data[2].id:null,maySign:false,mayBroadcast:false});
}

async function v4CheckoutPreview(body:Record<string,unknown>) {
  if (Deno.env.get("V4_CHECKOUT_PREVIEW_APPROVED") !== "true")
    return jsonResponse({success:false,error:"V4 checkout preview not released"},403);
  if(typeof body.product_uuid!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.product_uuid))
    return jsonResponse({success:false,error:"Invalid product"},400);
  const m=v4Market();
  const {data,error}=await v4Admin().from("products").select(CATALOG_FIELDS)
    .eq("id",body.product_uuid).eq("marketplace_contract_address",m).eq("status","listed").maybeSingle();
  if(error||!data)throw Error("V4 listing unavailable");
  const row=data as V4CatalogRow;
  const chain=await v4ExactCatalogState(row);
  const fee=await runGetMethod(m,"marketplaceFeeBpsV4");
  if(chain.product_status!==2||chain.escrow_status!==1||chain.has_order!==false||
     chain.effective_price_nano==="0"||fee<0n||fee>500n)throw Error("V4 listing expired, rate stale or quote unavailable");
  return jsonResponse({success:true,network:"mainnet",chain_version:"v4",marketplace_address:m,
    product_uuid:row.id, product_id:chain.product_id, ...v4FeeAmounts(chain.effective_price_nano,Number(fee)),expires_at:chain.expires_at,anchor_micros:chain.anchor_micros,
    observed_at:new Date().toISOString(),may_broadcast:false});
}

async function v4PreparePurchase(req:Request,body:Record<string,unknown>) {
  const walletRequested=body.request_wallet===true;
  if(walletRequested&&(Deno.env.get("V4_WALLET_CHECKOUT_APPROVED")!=="true"||Deno.env.get("V4_ORDER_INDEX_RELEASE_APPROVED")!=="true")) return jsonResponse({success:false,error:"V4 wallet checkout not released"},403);
  if(Deno.env.get("V4_PURCHASE_INTENT_APPROVED")!=="true"||Deno.env.get("V4_CUSTOMER_PURCHASE_RELEASE_APPROVED")!=="true"||Deno.env.get("V4_SETTLEMENT_RELEASE_APPROVED")!=="true")
    return jsonResponse({success:false,error:"V4 purchase registration is not released"},403);
  if(typeof body.product_uuid!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.product_uuid)||
     typeof body.wallet_address!=="string"||typeof body.price_nano!=="string"||!(/^[1-9][0-9]{0,35}$/.test(body.price_nano)))
    return jsonResponse({success:false,error:"Invalid purchase request"},400);
  const buyer=Address.parse(body.wallet_address).toRawString(),m=v4Market();
  const admin=await verifiedV4Seller(req,buyer);
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
  if(!token)throw Error("Buyer session required");
  const {data:auth,error:authError}=await admin.auth.getUser(token);
  if(authError||!auth.user||auth.user.is_anonymous!==true)throw Error("Invalid buyer session");
  const requester=auth.user.id;
  const {data,error}=await admin.from("products").select(CATALOG_FIELDS)
    .eq("id",body.product_uuid).eq("marketplace_contract_address",m).eq("status","listed").maybeSingle();
  if(error||!data||data.listing_kind==="auction")throw Error("V4 listing unavailable");
  const row=data as V4CatalogRow,chain=await v4ExactCatalogState(row);
  const binding=await listingConfiguration({chain_version:"v4"});
  const escrow=Address.parse(binding.escrow).toRawString();
  if(!binding.enabled||chain.product_status!==2||chain.escrow_status!==1||chain.has_order!==false||
     chain.effective_price_nano==="0"||chain.effective_price_nano!==body.price_nano||
     [m,escrow,chain.nft_item,chain.seller].includes(buyer))throw Error("V4 purchase identity or price changed");
  // Require an independent current NFT owner observation before preparing an
  // unsigned intent; this observation does not establish transaction finality.
  const rpc=await fetch("https://tonapi.io/v2/blockchain/accounts/"+encodeURIComponent(chain.nft_item)+"/methods/get_nft_data",
    {signal:AbortSignal.timeout(10000),redirect:"error"});
  if(!rpc.ok)throw Error("NFT custody lookup unavailable");
  const nft=await rpc.json();
  if(nft.success!==true||nft.exit_code!==0||!nft.decoded||
     typeof nft.decoded.owner_address!=="string"||Address.parse(nft.decoded.owner_address).toRawString()!==escrow||
     typeof nft.decoded.collection_address!=="string"||Address.parse(nft.decoded.collection_address).toRawString()!==chain.collection)
    throw Error("V4 NFT custody observation mismatch");
  const fee=await runGetMethod(m,"marketplaceFeeBpsV4");
  if(fee<0n||fee>500n)throw Error("Invalid V4 fee");
  if(chain.anchor_micros!=="0"&&Deno.env.get("V4_ANCHORED_CHECKOUT_APPROVED")!=="true")throw Error("Anchored wallet checkout not released");
  const amounts=v4FeeAmounts(chain.effective_price_nano,Number(fee));
  const now=Math.floor(Date.now()/1000);
  // Use the existing server-only intent table, scoped by deployment and buyer.
  // An unsigned intent does not create a chain order, reserve the NFT or prove payment.
  const {data:prior,error:priorError}=await admin.from("marketplace_v3_mainnet_purchase_intents")
    .select("id,chain_product_id::text,price_nano::text,reserve_nano::text,payment_query_id::text,deadline_seconds,state,wallet_requested_at,bound_order_id")
    .eq("requester_id",requester).eq("marketplace_raw",m).eq("catalog_product_id",row.id).eq("buyer_wallet_raw",buyer)
    .order("created_at",{ascending:false}).limit(2);
  if(priorError)throw Error("Previous purchase lookup unavailable");
  async function result(intentId:string,queryId:string,deadline:number){
    if(walletRequested){
      if(body.expected_fee_bps!==Number(fee))throw Error("Fee quote changed; refresh before payment");
      if(deadline<=Math.floor(Date.now()/1000)+30)throw Error("V4 purchase intent expired");
      // A conditional UPDATE claims at most one wallet prompt across tabs
      // and retries. Neither this claim nor a wallet acknowledgement proves payment.
      const claimed=await admin.from("marketplace_v3_mainnet_purchase_intents")
        .update({wallet_requested_at:new Date().toISOString()})
        .eq("id",intentId).eq("network_global_id",-239).eq("marketplace_raw",m)
        .eq("requester_id",requester).eq("buyer_wallet_raw",buyer).eq("catalog_product_id",row.id)
        .eq("chain_product_id",chain.product_id).eq("price_nano",chain.effective_price_nano)
        .eq("payment_query_id",queryId).eq("deadline_seconds",deadline)
        .eq("state","prepared").is("wallet_requested_at",null).select("id");
      if(claimed.error||claimed.data?.length!==1)throw Error("Wallet request already claimed or unavailable; do not repeat payment");
    }
    return jsonResponse({success:true,network:"mainnet",chain_version:"v4",marketplace_address:m,product_uuid:row.id,
      product_id:chain.product_id,buyer_wallet_raw:buyer,intent_id:intentId,query_id:queryId,deadline_seconds:deadline,
      ...amounts,wallet_request_claimed:walletRequested,maySign:false,mayBroadcast:false});
  }
  if(prior?.length){
    const old=prior[0];
    if(prior.length!==1||old.state!=="prepared"||old.chain_product_id!==chain.product_id||
       old.reserve_nano!=="200000000"||old.bound_order_id!==null||old.wallet_requested_at!==null||
       !Number.isSafeInteger(old.deadline_seconds))
      throw Error("Existing wallet request needs reconciliation; do not pay twice");
    if(old.price_nano!==chain.effective_price_nano||old.deadline_seconds<=now+30){
      // No wallet payload was authorized. Rotate the *unclaimed* quote by
      // CAS using its old price/deadline, so a concurrent claim cannot win twice.
      const deadline=Math.min(now+300,chain.expires_at||now+300);
      if(deadline<=now+30)throw Error("Sale expiry too close");
      const changed=await admin.from("marketplace_v3_mainnet_purchase_intents")
        .update({price_nano:chain.effective_price_nano,deadline_seconds:deadline})
        .eq("id",old.id).eq("marketplace_raw",m).eq("requester_id",requester)
        .eq("buyer_wallet_raw",buyer).eq("chain_product_id",chain.product_id).eq("state","prepared")
        .eq("price_nano",old.price_nano).eq("deadline_seconds",old.deadline_seconds)
        .is("wallet_requested_at",null).is("bound_order_id",null).select("id");
      if(changed.error||changed.data?.length!==1)throw Error("Quote changed concurrently; refresh without paying");
      return result(old.id,old.payment_query_id,deadline);
    }
    return result(old.id,old.payment_query_id,old.deadline_seconds);
  }
  const {count,error:rateError}=await admin.from("marketplace_v3_mainnet_purchase_intents").select("id",{count:"exact",head:true})
    .eq("requester_id",requester).gte("created_at",new Date(Date.now()-600000).toISOString());
  if(rateError||count===null||count>=5)throw Error("Purchase request rate limit");
  // A deterministic query ID per immutable listing/buyer session makes
  // concurrent duplicate requests collide instead of creating new intents.
  // Keep it within the exact 52-bit JSON integer range. A rare collision
  // fails closed; no wallet transaction has been sent by this endpoint.
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(["v4-purchase",m,row.id,requester,buyer,chain.product_id]))));
  let query=BigInt(digest[0]&15);for(const x of digest.slice(1,7))query=(query<<8n)|BigInt(x);
  const queryId=(query+1n).toString(),deadline=Math.min(now+300,chain.expires_at||now+300);
  if(deadline<=now+30)throw Error("Sale expiry too close");
  const inserted=await admin.from("marketplace_v3_mainnet_purchase_intents").insert({
    network_global_id:-239,marketplace_raw:m,catalog_product_id:row.id,requester_id:requester,
    chain_product_id:chain.product_id,buyer_wallet_raw:buyer,price_nano:chain.effective_price_nano,reserve_nano:"200000000",
    payment_query_id:queryId,deadline_seconds:deadline,state:"prepared"
  }).select("id").single();
  if(inserted.error||!inserted.data)throw Error("V4 intent already exists or could not be recorded; refresh without payment");
  return result(inserted.data.id,queryId,deadline);
}

async function v4OrderFeePreview(body:Record<string,unknown>) {
  if (Deno.env.get("V4_CHECKOUT_PREVIEW_APPROVED") !== "true")
    return jsonResponse({success:false,error:"V4 order preview not released"},403);
  const m=v4Market();
  if(typeof body.order_id!=="string" || !/^[1-9][0-9]{0,19}$/.test(body.order_id) || BigInt(body.order_id)>UINT64_MAX)
    return jsonResponse({success:false,error:"Invalid order"},400);
  if(await runGetMethod(m,"listingLifecycleVersionV4")!==4n)throw Error("V4 version mismatch");
  const key=Deno.env.get("TONCENTER_MAINNET_API_KEY")??Deno.env.get("TONCENTER_API_KEY");
  if(!key)throw Error("TONCENTER configuration unavailable");
  const response=await fetch(TONCENTER_RUN_GET_URL,{method:"POST",signal:AbortSignal.timeout(8000),
    headers:{"Content-Type":"application/json","X-API-Key":key},body:JSON.stringify({address:m,method:"orderCellV2",stack:[["num","0x"+BigInt(body.order_id).toString(16)]]})});
  if(!response.ok)throw Error("V4 order read failed");
  const data=await response.json();const stack=data.result?.stack??data.stack;
  if(data.ok!==true||data.result?.exit_code!==0||!Array.isArray(stack)||stack.length!==1)throw Error("Invalid V4 order response");
  const decoded=decodeMarketplaceV4OrderCell(cellFromStackEntry(stack[0],"cell").toBoc().toString("base64"));
  if(decoded.order.id!==body.order_id)throw Error("V4 order mismatch");
  // Observational data only; not authenticated historical state or settlement authorization.
  return jsonResponse({success:true,network:"mainnet",chain_version:"v4",marketplace_address:m,order_id:decoded.order.id,...decoded.fee});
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

    if(body.action==="sale-rate-v4") {
      if(Deno.env.get("V4_SALE_TERMS_APPROVED")!=="true")return jsonResponse({success:false,error:"V4 sale terms not released"},403);
      const m=v4Market();
      const [version,rate,expiry]=await Promise.all([runGetMethod(m,"listingLifecycleVersionV4"),runGetMethod(m,"tonUsdtRateMicrosV4"),runGetMethod(m,"tonUsdtRateExpiresAtV4")]);
      if(version!==4n||rate<=0n||rate>1000000000n||expiry<=BigInt(Math.floor(Date.now()/1000))||expiry>0xffffffffn)throw Error("TON/USDT rate unavailable");
      return jsonResponse({success:true,network:"mainnet",chain_version:"v4",marketplace_address:m,rate_micros:rate.toString(),expires_at:Number(expiry)});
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

    if (body.action === "scan-catalog-v4") return await v4CatalogScan(request,body);
    if (body.action === "sync-seller-listing-v4") return await v4CatalogSync(request,body);
    if (body.action === "prepare-purchase-v4") return await v4PreparePurchase(request,body);
    if (body.action === "checkout-preview-v4") return await v4CheckoutPreview(body);
    if (body.action === "order-fee-preview-v4") return await v4OrderFeePreview(body);
    if (body.action === "seller-listing-v4") return await sellerV4State(body);

    if (body.action === "next-listing-ids") {
      const config = await listingConfiguration(body);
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
        chain_version: body.chain_version === "v4" ? "v4-mainnet" : "v3-mainnet",
      });
    }

    if (body.action === "escrow-registration") {
      const config = await listingConfiguration(body);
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
        return jsonResponse({ success: true, registered: false, escrow_id: "0", listing_enabled: config.enabled, chain_version: body.chain_version === "v4" ? "v4-mainnet" : "v3-mainnet" });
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
        let termsMatch=true;
        if(body.chain_version==="v4"){
          const args=[["num","0x"+record.productId.toString(16)]];
          const [expiry,anchor,effective]=await Promise.all([runGetMethod(config.marketplace,"listingExpiryV4",args),runGetMethod(config.marketplace,"listingAnchorMicrosV4",args),runGetMethod(config.marketplace,"listingEffectivePriceV4",args)]);
          termsMatch=String(expiry)===String(body.expires_at??0)&&String(anchor)===String(body.anchor_micros??"0")&&effective>0n;
        }
        priceVerified = termsMatch && product.id === record.productId && product.queryId === queryId &&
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
        chain_version: body.chain_version === "v4" ? "v4-mainnet" : "v3-mainnet",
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
