import { inactiveWalletWindow } from "../_shared/wallet-attempt.ts";
import { parseUnifiedSaleTerms, nanoToTon, assertUnifiedOriginalReceipt } from "../_shared/marketplace-v4-sale-terms.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { Address, beginCell, Cell, toNano } from "npm:@ton/core";
import { Buffer } from "node:buffer";
import { getV4MainnetBinding, v4MainnetReleaseReady } from "../_shared/marketplace-v4-release.ts";

const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev", "https://freegment.com",
  "http://localhost:5173",
]);
const TONCENTER_BASE = "https://toncenter.com/api/v2";
const TONCENTER_V3_BASE = "https://toncenter.com/api/v3";
const APPROVED_ITEM_CODE_HASHES: Record<string, ReadonlySet<string>> = {
  username: new Set(["a7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca"]),
  phone_number: new Set(["5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4"]),
  gift: new Set([
    "8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32",
    "30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251",
  ]),
};
const UINT64_MAX = (1n << 64n) - 1n;

const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
});

function reply(data: Record<string, unknown>, status: number, origin: string) {
  if (status >= 400) console.warn("publish-nft-product rejected", JSON.stringify({status, code: typeof data.code === "string" ? data.code : "REQUEST_FAILED"}));
  return Response.json(data, { status, headers: cors(origin) });
}

function serviceKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  return keys.default as string | undefined;
}

function requireAddress(value: unknown, field: string): Address {
  if (typeof value !== "string" || value.length > 128) {
    throw new Error("Invalid " + field);
  }
  try {
    const address = Address.parse(value);
    if (address.workChain !== 0) throw new Error("Only TON basechain addresses are supported");
    return address;
  } catch {
    throw new Error("Invalid " + field);
  }
}

function parseUint64(value: unknown, field: string): bigint {
  const raw = String(value ?? "");
  if (!/^\d{1,20}$/.test(raw)) throw new Error("Invalid " + field);
  const parsed = BigInt(raw);
  if (parsed <= 0n || parsed > UINT64_MAX) throw new Error("Invalid " + field);
  return parsed;
}

function parseStackNumber(entry: unknown): bigint {
  if (Array.isArray(entry) && entry[0] === "num" && typeof entry[1] === "string") {
    return BigInt(entry[1]);
  }
  if (entry && typeof entry === "object" && "type" in entry &&
      entry.type === "num" && "value" in entry && typeof entry.value === "string") {
    return BigInt(entry.value);
  }
  throw new Error("TON Center returned an unexpected getter stack value");
}

async function runGetMethod(address: string, method: string, stack: unknown[] = [], nullableId = false) {
  const apiKey = Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY");
  if (!apiKey) throw new Error("TONCenter Mainnet API key is not configured");
  const response = await fetch(TONCENTER_BASE + "/runGetMethod", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify({ address, method, stack }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("TON Center getter request failed (" + response.status + ")");
  const data = await response.json();
  if (data?.ok !== true) throw new Error("TON Center getter execution failed");
  const values = data.stack ?? data.result?.stack;
  if (!Array.isArray(values) || values.length !== 1) {
    throw new Error("TON Center getter returned an unexpected stack");
  }
  if(nullableId){
    if((data.result?.exit_code??data.exit_code)!==0)throw Error("Optional getter did not exit successfully");
    const tag=stackItemTag(values[0])?.toLowerCase().replace("tvm.",""),v=stackItemValue(values[0]);
    if(tag==="null"&&v===null)return 0n;
    if(tag==="list"&&v&&typeof v==="object"&&"elements" in v&&Array.isArray(v.elements)&&v.elements.length===0)return 0n;
    const id=parseStackNumber(values[0]);
    if(id<=0n||id>UINT64_MAX)throw Error("Invalid optional identifier");
    return id;
  }
  return parseStackNumber(values[0]);
}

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

async function runGetMethodCell(address: string, method: string, stack: unknown[] = []): Promise<Cell> {
  const apiKey = Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY");
  if (!apiKey) throw new Error("TONCenter API key missing");
  const response = await fetch(TONCENTER_BASE + "/runGetMethod", {method:"POST",headers:{"Content-Type":"application/json","X-API-Key":apiKey},body:JSON.stringify({address,method,stack}),signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error("TONCenter getter HTTP " + response.status);
  const data = await response.json();
  const values = data.result?.stack ?? data.stack;
  if (data.ok !== true || data.result?.exit_code !== 0 || !Array.isArray(values)) throw new Error("Invalid getter response");
  if (method === "productV2") return productRecordFromGetterStack(values);
  if (method === "escrowRecordV2") return escrowRecordFromGetterStack(values);
  if(method==="originalListingExtraCellV4"&&values.length===1)return cellFromStackEntry(values[0],"cell");
  throw new Error("Unsupported record getter");
}

function parseEscrowRecord(cell: Cell) {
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
  if (!nftItem || !seller || !collection) throw new Error("Escrow record contains an invalid address");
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

function hashHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.startsWith("0x") ? value.slice(2) : value;
  if (/^[0-9a-f]{64}$/i.test(normalized)) return normalized.toLowerCase();
  try {
    const decoded = Buffer.from(normalized, "base64");
    return decoded.length === 32 ? decoded.toString("hex") : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.has(origin)) { console.warn("publish-nft-product rejected: ORIGIN_NOT_ALLOWED"); return new Response("Forbidden", { status: 403 }); }
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply({ success: false, error: "Method not allowed" }, 405, origin);

  try {
    const authToken = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!authToken) return reply({ success: false, error: "Authentication required" }, 401, origin);

    const url = Deno.env.get("SUPABASE_URL");
    const publishable = Deno.env.get("SUPABASE_ANON_KEY") ??
      JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
    const secret = serviceKey();
    const apiKey = Deno.env.get("TONCENTER_MAINNET_API_KEY") ?? Deno.env.get("TONCENTER_API_KEY");
    const configuredV3 = Deno.env.get("V3_MAINNET_MARKETPLACE_ADDRESS")?.trim();
    const body = await req.json();
    const v4Request=body?.action==="v4-sync-listing";
    const v4=v4Request?getV4MainnetBinding():null;
    if(v4Request&&(!v4||body.chain_version!=="v4-mainnet"||body.network_global_id!==-239||!v4MainnetReleaseReady(k=>Deno.env.get(k))))
      return reply({success:false,code:"V4_MAINNET_RELEASE_CLOSED",error:"V4 Mainnet publication is not enabled."},503,origin);
    if(!v4Request&&body?.chain_version==="v4-mainnet")return reply({success:false,error:"Unsupported V4 action"},400,origin);
    const marketplaceValue = v4?.marketplace??configuredV3;
    const escrowValue = v4?.escrow??"EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC";
    if (!configuredV3 || !Address.parse(configuredV3).equals(Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"))) {
      return reply({ success: false, code: "V3_MAINNET_BINDING_MISMATCH", error: "S09 production listing requires the pinned V3 Marketplace." }, 503, origin);
    }
    if (!url || !publishable || !secret || !apiKey || !marketplaceValue || !escrowValue) {
      return reply({ success: false, code: "MARKETPLACE_V2_NOT_CONFIGURED", error: "Marketplace V2 mainnet contracts are not configured; NFT listings remain disabled." }, 503, origin);
    }

    const auth = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(authToken);
    if (authError || !authData.user || authData.user.is_anonymous !== true) {
      return reply({ success: false, error: "A valid anonymous seller session is required" }, 401, origin);
    }

    // Seller delisting uses the already deployed CancelProductV2 message.
    // No server signing, administrative cancellation, or client-asserted
    // ownership. The database is changed only after the NFT is returned.
    const inspectOnly=body?.action==="seller-delist-check";
    if(inspectOnly||body?.action==="seller-delist-status"){
      const seller=requireAddress(body.wallet_address,"seller address").toRawString();
      if(typeof body.product_uuid!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.product_uuid))return reply({success:false,error:"Invalid product"},400,origin);
      const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
      const {data:identities,error:identityError}=await admin.rpc("get_current_ton_wallet_identity",{p_auth_user_id:authData.user.id});
      if(identityError||!Array.isArray(identities)||identities.length!==1)return reply({success:false,error:"Verify the seller wallet before delisting."},403,origin);
      const identity=identities[0],expires=Date.parse(identity.proof_expires_at);
      if(identity.network!=="-239"||!Number.isFinite(expires)||expires<=Date.now()||requireAddress(identity.wallet_address,"verified wallet").toRawString()!==seller)return reply({success:false,error:"Seller wallet verification required."},403,origin);
      const {data:row,error:rowError}=await admin.from("products").select("id,created_at,status,delivery_mode,seller_wallet_raw,nft_item_address,collection_address,item_index::text,marketplace_contract_address,marketplace_product_id::text,marketplace_query_id::text,escrow_id::text,price::text,type").eq("id",body.product_uuid).maybeSingle();
      if(rowError)throw rowError;
      const market=Address.parse(marketplaceValue).toRawString(),escrow=Address.parse(escrowValue).toRawString();
      if(!row||row.delivery_mode!=="escrow"||row.seller_wallet_raw!==seller||row.marketplace_contract_address!==market||!["listed","delisted"].includes(row.status))return reply({success:false,error:"Only the original seller can delist this NFT."},403,origin);
      // PostgREST numeric JSON values otherwise round uint256 in JavaScript.
      // Reject unexpected numeric types instead of silently losing precision.
      if(typeof row.item_index!=="string"||!/^\d{1,78}$/.test(row.item_index)||BigInt(row.item_index)>=(1n<<256n)||
         [row.marketplace_product_id,row.marketplace_query_id,row.escrow_id,row.price].some(v=>typeof v!=="string"))
        return reply({success:false,code:"DELIST_EXACT_FIELDS_REQUIRED",error:"Exact listing fields unavailable."},503,origin);
      const id=parseUint64(row.marketplace_product_id,"product_id"),escrowId=parseUint64(row.escrow_id,"escrow_id"),queryId=parseUint64(row.marketplace_query_id,"query_id");
      const nft=requireAddress(row.nft_item_address,"NFT").toRawString(),collection=requireAddress(row.collection_address,"collection").toRawString();
      const arg=(v:bigint)=>[["num","0x"+v.toString(16)]];
      const [product,record,orderId]=await Promise.all([
        runGetMethodCell(market,"productV2",arg(id)).then(parseMarketplaceProduct),
        runGetMethodCell(escrow,"escrowRecordV2",arg(escrowId)).then(parseEscrowRecord),
        runGetMethod(market,"orderIdForProductV2",arg(id),true),
      ]);
      const kind=({username:1,phone_number:2,gift:3} as Record<string,number>)[row.type];
      if(orderId!==0n||product.id!==id||product.seller!==seller||product.nftItem!==nft||product.escrowId!==escrowId||product.queryId!==queryId||product.price!==toNano(String(row.price))||product.collection!==collection||product.itemIndex!==BigInt(row.item_index)||product.kind!==kind||record.escrowId!==escrowId||record.productId!==id||record.seller!==seller||record.nftItem!==nft||record.queryId!==queryId||record.collection!==collection||record.itemIndex!==product.itemIndex||record.kind!==kind)return reply({success:false,code:"DELIST_BINDING_MISMATCH",error:"Listing binding changed or a buyer order exists."},409,origin);
      const key=Deno.env.get("TONAPI_API_KEY");
      const getterResponse=await fetch("https://tonapi.io/v2/blockchain/accounts/"+encodeURIComponent(nft)+"/methods/get_nft_data",{headers:key?{Authorization:"Bearer "+key}:{},redirect:"error",signal:AbortSignal.timeout(12000)});
      if(!getterResponse.ok)throw Error("Unable to confirm NFT owner");
      const getter=await getterResponse.json(),d=getter.decoded;
      if(getter.success!==true||getter.exit_code!==0||d?.init!==true||typeof d.index!=="string"||!/^\d{1,78}$/.test(d.index)||BigInt(d.index)!==product.itemIndex||requireAddress(d.collection_address,"NFT collection").toRawString()!==collection)throw Error("NFT identity could not be confirmed");
      const owner=requireAddress(d.owner_address,"NFT owner").toRawString();
      if(product.status===5&&record.status===5&&owner===seller){
        if(inspectOnly) return reply({success:true,read_only:true,delisted:true,sync_required:row.status==="listed",
          can_cancel:false,product_id:id.toString(),marketplace_address:market,mayBroadcast:false},200,origin);
        // Guard the update against another status transition. Keep the old
        // listing and order history, never delete the NFT's product row.
        if(row.status==="listed"){
          const {data:changed,error:updateError}=await admin.from("products").update({status:"delisted",chain_status:"refunded",chain_verified_at:new Date().toISOString()}).eq("id",row.id).eq("status","listed").eq("seller_wallet_raw",seller).eq("marketplace_product_id",id.toString()).eq("marketplace_contract_address",market).select("id");
          if(updateError)throw updateError;
          if(!changed?.length){const {data:current,error:currentError}=await admin.from("products").select("status").eq("id",row.id).single();if(currentError||current.status!=="delisted")throw Error("Listing changed during delist synchronization");}
        }
        return reply({success:true,delisted:true,can_cancel:false,product_id:id.toString(),marketplace_address:market,mayBroadcast:false},200,origin);
      }
      const canCancel=row.status==="listed"&&product.status===2&&record.status===1&&owner===escrow;
      // Legacy clients stored only browser time. Require inactivity since
      // creation of this listing, which necessarily precedes its cancellation.
      const anchor=body.attempt_start===undefined?Date.parse(row.created_at):body.attempt_start;
      const inactive=inspectOnly && canCancel && body.attempt_product_id===id.toString() &&
        await inactiveWalletWindow(seller,body.attempted_at,body.valid_until,Deno.env.get("TONCENTER_MAINNET_API_KEY")??Deno.env.get("TONCENTER_API_KEY"),anchor);
      return reply({success:true,...(inspectOnly?{read_only:true,inactive,server_time_ms:Date.now()}:{}),delisted:false,can_cancel:canCancel,return_pending:product.status===6,product_id:id.toString(),marketplace_address:market,mayBroadcast:false},200,origin);
    }
    const sellerAddress = requireAddress(body?.wallet_address, "wallet address");
    const nftItem = requireAddress(body?.item_address, "NFT Item address");
    // S10 public listing is authorized only by the coordinated production
    // release, not by a client flag. Keep S09's scoped exception separate.
    // TON Proof, verified collection/code hash, escrow custody and exact
    // product identity are still required below in BOTH modes.
    const publicListingEnabled = Deno.env.get("V3_MAINNET_S09_RELIST_RELEASE_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_ACCEPTANCE_PASSED") === "true" &&
      Deno.env.get("V3_MAINNET_RELEASE_APPROVED") === "true" &&
      Deno.env.get("V3_MAINNET_PER_ORDER_VAULT_SETTLEMENT_READY") === "true" &&
      Deno.env.get("V3_MAINNET_S09_REMOTE_BROADCAST_ENABLED") === "true" &&
      Deno.env.get("V3_MAINNET_CUSTOMER_PURCHASE_ENABLED") === "true";
    const restrictedListingEnabled = Deno.env.get("V3_MAINNET_S09_RELIST_ENABLED") === "true" &&
        sellerAddress.equals(Address.parse("UQDTtkpmLDRH_A1i3Au6blmI1g3JQlrKiiPgZ85d-UKk_G17")) &&
        nftItem.equals(Address.parse("EQCaAbklhCSAAAMakcXY6mBjKLClnb_kw98waK8YgGYnvp76"));
    if (!v4Request && !publicListingEnabled && !restrictedListingEnabled) {
      return reply({ success: false, code: "S09_RELIST_NOT_AUTHORIZED", error: "Replacement listing is not authorized for this wallet and NFT." }, 403, origin);
    }
    const collection = requireAddress(body?.collection_address, "NFT collection address");
    const marketplace = requireAddress(marketplaceValue, "Marketplace V2 address");
    const escrow = requireAddress(escrowValue, "NFT Escrow V2 address");
    const productId = parseUint64(body?.product_id, "product_id");
    const queryId = parseUint64(body?.query_id, "query_id");
    const requestedEscrowId = parseUint64(body?.escrow_id, "escrow_id");
    const itemIndexRaw = String(body?.item_index ?? "");
    if (!/^\d{1,78}$/.test(itemIndexRaw)) return reply({ success: false, error: "Invalid NFT item index" }, 400, origin);
    const itemIndex = BigInt(itemIndexRaw);
    if (itemIndex < 0n || itemIndex >= (1n << 256n)) return reply({ success: false, error: "Invalid NFT item index" }, 400, origin);

    const kindMap: Record<string, number> = { username: 1, phone_number: 2, gift: 3 };
    const assetType = typeof body?.kind === "string" ? body.kind : "";
    const kind = kindMap[assetType];
    if (!kind) return reply({ success: false, error: "Unsupported Telegram NFT type" }, 400, origin);

    // The official TeleMint number collection is immutable in the escrow contract.
    if (assetType === "phone_number" && collection.toRawString() !== "0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2") {
      return reply({ success: false, code: "COLLECTION_NOT_APPROVED", error: "Not the official Telegram number collection." }, 403, origin);
    }

    const priceRaw = String(body?.price ?? "");
    let priceNano: bigint;
    try {
      priceNano = toNano(priceRaw);
    } catch {
      return reply({ success: false, error: "Invalid GRAM listing price" }, 400, origin);
    }
    if (priceNano <= 0n || priceNano > toNano("1000000000")) {
      return reply({ success: false, error: "GRAM listing price is outside the allowed range" }, 400, origin);
    }

    const requestedName = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
    const requestedDescription = typeof body?.description === "string"
      ? body.description.trim().slice(0, 2000)
      : "";

    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const sellerRaw = sellerAddress.toRawString();
    const nftRaw = nftItem.toRawString();
    const collectionRaw = collection.toRawString();
    const marketplaceRaw = marketplace.toRawString();
    const escrowRaw = escrow.toRawString();

    const { data: identities, error: identityError } = await admin.rpc("get_current_ton_wallet_identity", { p_auth_user_id: authData.user.id });
    if (identityError || !Array.isArray(identities) || identities.length > 1) {
      return reply({success:false,code:"WALLET_IDENTITY_QUERY_FAILED",error:"Unable to verify current wallet identity."},503,origin);
    }
    let wallet: {wallet_address:string;network:string} | null = null;
    if (identities.length === 1) {
      const identity = identities[0];
      const expires = Date.parse(identity.proof_expires_at);
      if (identity.network !== "-239" || !Number.isFinite(expires) || expires <= Date.now()) {
        return reply({success:false,code:"WALLET_PROOF_EXPIRED",error:"Complete TON Proof verification again."},403,origin);
      }
      wallet = identity;
    } else {
      const {data:legacy,error:legacyError} = await admin.from("ton_verified_wallets").select("wallet_address, network").eq("user_id",authData.user.id).eq("network","-239").maybeSingle();
      if (!legacyError) wallet = legacy;
    }
    if (!wallet) return reply({success:false,code:"WALLET_NOT_VERIFIED",error:"Complete TON Proof verification before listing."},403,origin);
    if (Address.parse(wallet.wallet_address).toRawString() !== sellerRaw) return reply({success:false,code:"SELLER_WALLET_MISMATCH",error:"The listing wallet does not match the verified wallet."},403,origin);

    const { data: allowlist, error: allowlistError } = await admin
      .from("telegram_nft_collection_allowlist")
      .select("asset_type, collection_address, network, enabled")
      .eq("network", "-239")
      .eq("collection_address", collectionRaw)
      .eq("asset_type", assetType)
      .eq("enabled", true)
      .maybeSingle();
    if (allowlistError || !allowlist) {
      return reply({ success: false, code: "COLLECTION_NOT_APPROVED", error: "This Telegram NFT collection is not approved for marketplace escrow." }, 403, origin);
    }

    const productRecord = parseMarketplaceProduct(await runGetMethodCell(
      marketplaceRaw,
      "productV2",
      [["num", "0x" + productId.toString(16)]],
    ));
    let saleMetadata:Record<string,unknown>={},catalogPrice=priceRaw;
    if(v4Request){
      const terms=parseUnifiedSaleTerms(body.sale_terms);
      const idArg=(id:bigint)=>[["num","0x"+id.toString(16)]];
      if(await runGetMethod(marketplaceRaw,"unifiedListingProtocolV4")!==1n||await runGetMethod(escrowRaw,"unifiedListingProtocolV4")!==1n)throw Error("Unified ABI required");
      assertUnifiedOriginalReceipt((await runGetMethodCell(marketplaceRaw,"originalListingExtraCellV4",idArg(requestedEscrowId))).beginParse(),{itemIndex,kind,price:priceNano,terms});
      const [expiry,anchor,effective]=await Promise.all(["listingExpiryV4","listingAnchorMicrosV4","listingEffectivePriceV4"].map(method=>runGetMethod(marketplaceRaw,method,idArg(productId))));
      if(expiry<0n||expiry>0xffffffffn||anchor<0n||anchor>1000000000000000n||effective<0n||effective>1000000000000000000n)throw Error("Invalid current unified listing terms");
      catalogPrice=nanoToTon(effective>0n?effective:productRecord.price);
      saleMetadata={v4_unified_protocol:1,v4_sale_expires_at:Number(expiry),v4_anchor_micros:anchor.toString(),v4_sale_available:effective>0n};
    }
    const registeredEscrowId = await runGetMethod(
      escrowRaw,
      "escrowIdForQueryV2",
      [["num", "0x" + queryId.toString(16)]],
    );

    if (
      productRecord.status !== 2 ||
      productRecord.id !== productId ||
      productRecord.seller !== sellerRaw ||
      productRecord.nftItem !== nftRaw ||
      (!v4Request && productRecord.price !== priceNano) ||
      productRecord.escrowId !== requestedEscrowId ||
      productRecord.queryId !== queryId ||
      productRecord.collection !== collectionRaw ||
      productRecord.itemIndex !== itemIndex ||
      productRecord.kind !== kind ||
      registeredEscrowId !== requestedEscrowId
    ) {
      return reply({ success: false, code: "ESCROW_NOT_CONFIRMED", error: "The Marketplace product and Escrow registration do not yet match this seller, NFT, collection, index, kind, and price." }, 409, origin);
    }

    const escrowRecord = parseEscrowRecord(await runGetMethodCell(
      escrowRaw,
      "escrowRecordV2",
      [["num", "0x" + requestedEscrowId.toString(16)]],
    ));
    if (
      escrowRecord.status !== 1 ||
      escrowRecord.escrowId !== requestedEscrowId ||
      escrowRecord.productId !== productId ||
      escrowRecord.queryId !== queryId ||
      escrowRecord.nftItem !== nftRaw ||
      escrowRecord.seller !== sellerRaw ||
      escrowRecord.collection !== collectionRaw ||
      escrowRecord.itemIndex !== itemIndex ||
      escrowRecord.kind !== kind
    ) {
      return reply({ success: false, code: "ESCROW_RECORD_MISMATCH", error: "The on-chain escrow record does not match this seller, NFT Item, collection, index, and listing. The database listing was not created." }, 409, origin);
    }

    const nftParams = new URLSearchParams({
      address: nftRaw,
      collection_address: collectionRaw,
      limit: "1",
    });
    const nftResponse = await fetch(
      TONCENTER_V3_BASE + "/nft/items?" + nftParams.toString(),
      {
        headers: { Accept: "application/json", "X-API-Key": apiKey },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!nftResponse.ok) {
      return reply({ success: false, error: "Unable to verify the NFT Item on TON Mainnet" }, 502, origin);
    }
    const nftData = await nftResponse.json();
    const nftItemData = Array.isArray(nftData?.nft_items)
      ? nftData.nft_items.find((item: Record<string, unknown>) => {
        try {
          return Address.parse(String(item.address ?? "")).toRawString() === nftRaw;
        } catch {
          return false;
        }
      })
      : null;
    if (!nftItemData) {
      return reply({ success: false, code: "NFT_ITEM_NOT_FOUND", error: "TON Center could not find this NFT Item in the specified collection." }, 409, origin);
    }

    const ownerValue = nftItemData.owner_address;
    const collectionValue = nftItemData.collection_address;
    if (typeof ownerValue !== "string" || Address.parse(ownerValue).toRawString() !== escrowRaw) {
      return reply({ success: false, code: "NFT_NOT_IN_ESCROW", error: "TON Mainnet does not report the NFT Item as owned by the Marketplace Escrow." }, 409, origin);
    }
    if (typeof collectionValue !== "string" || Address.parse(collectionValue).toRawString() !== collectionRaw) {
      return reply({ success: false, code: "NFT_COLLECTION_MISMATCH", error: "The NFT Item collection does not match the approved collection." }, 409, origin);
    }
    let indexMatches = String(nftItemData.index ?? "") === itemIndex.toString();
    if (["username", "phone_number", "gift"].includes(assetType)) {
      // Confirm the full uint256 index directly from the official NFT contract.
      // Indexed NFT data can expose a different, truncated index.
      const getterResponse = await fetch(
        `https://tonapi.io/v2/blockchain/accounts/${encodeURIComponent(nftRaw)}/methods/get_nft_data`,
        { signal: AbortSignal.timeout(12000) },
      );
      if (!getterResponse.ok) {
        return reply({ success: false, code: "NFT_INDEX_GETTER_FAILED", error: "Unable to confirm the NFT item index on Mainnet." }, 502, origin);
      }
      const getter = await getterResponse.json();
      const decoded = getter?.decoded;
      indexMatches = getter?.success === true && getter?.exit_code === 0 && decoded?.init === true &&
        typeof decoded.index === "string" && /^\d{1,78}$/.test(decoded.index) &&
        BigInt(decoded.index) === itemIndex &&
        typeof decoded.owner_address === "string" &&
        Address.parse(decoded.owner_address).toRawString() === escrowRaw &&
        typeof decoded.collection_address === "string" &&
        Address.parse(decoded.collection_address).toRawString() === collectionRaw;
    }
    if (
      nftItemData.init !== true ||
      nftItemData.on_sale === true ||
      !indexMatches
    ) {
      return reply({ success: false, code: "NFT_ITEM_STATE_MISMATCH", error: "The indexed NFT Item state does not match the submitted Item Index." }, 409, origin);
    }

    const itemCodeHash = hashHex(nftItemData.code_hash);
    if (!itemCodeHash || !APPROVED_ITEM_CODE_HASHES[assetType]?.has(itemCodeHash)) {
      return reply({ success: false, code: "NFT_ITEM_CODE_NOT_APPROVED", error: "This NFT Item code hash is not approved by the Marketplace V2 escrow contract." }, 403, origin);
    }

    const metadata = nftData?.metadata && typeof nftData.metadata === "object"
      ? nftData.metadata as Record<string, Record<string, unknown>>
      : {};
    const addressBook = nftData?.address_book && typeof nftData.address_book === "object"
      ? nftData.address_book as Record<string, Record<string, unknown>>
      : {};

    const metadataFor = (targetRaw: string) => {
      for (const [address, value] of Object.entries(metadata)) {
        try {
          if (Address.parse(address).toRawString() === targetRaw) return value;
        } catch {
          continue;
        }
      }
      return undefined;
    };
    const itemMetadata = metadataFor(nftRaw);
    const collectionMetadata = metadataFor(collectionRaw);
    const verifiedMetadata = (
      value: Record<string, unknown> | undefined,
      expectedType: string,
    ) => {
      const info = Array.isArray(value?.token_info)
        ? value.token_info[0] as Record<string, unknown> | undefined
        : undefined;
      return value?.is_indexed === true &&
        info?.type === expectedType &&
        info?.valid === true &&
        info?.is_scam === false &&
        info?.is_nsfw === false
        ? info
        : undefined;
    };
    const itemInfo = verifiedMetadata(itemMetadata, "nft_items");
    const collectionInfo = verifiedMetadata(collectionMetadata, "nft_collections");
    if (!itemInfo || !collectionInfo) {
      return reply({ success: false, code: "NFT_METADATA_NOT_VERIFIED", error: "TON Center has not verified this NFT Item and collection metadata." }, 403, origin);
    }

    if (assetType === "username" || assetType === "phone_number") {
      let hasTeleitem = false;
      for (const [address, entry] of Object.entries(addressBook)) {
        try {
          if (
            Address.parse(address).toRawString() === nftRaw &&
            Array.isArray(entry.interfaces) &&
            entry.interfaces.includes("teleitem")
          ) {
            hasTeleitem = true;
            break;
          }
        } catch {
          continue;
        }
      }
      if (!hasTeleitem) {
        return reply({
          success: false,
          code: "TELEITEM_INTERFACE_MISSING",
          error: "This Telegram collectible does not expose the required teleitem interface.",
        }, 403, origin);
      }
    }

    const content = nftItemData.content && typeof nftItemData.content === "object"
      ? nftItemData.content as Record<string, unknown>
      : {};
    const name = (typeof itemInfo.name === "string" && itemInfo.name.trim()
      ? itemInfo.name.trim()
      : typeof content.name === "string" && content.name.trim()
      ? content.name.trim()
      : requestedName || nftRaw).slice(0, 120);
    const metadataDescription = typeof itemInfo.description === "string"
      ? itemInfo.description
      : typeof content.description === "string"
      ? content.description
      : "";
    const description = (requestedDescription || metadataDescription).slice(0, 2000);
    const imageCandidate = typeof itemInfo.image === "string"
      ? itemInfo.image
      : typeof content.image === "string"
      ? content.image
      : typeof content.image_url === "string"
      ? content.image_url
      : "";
    const imageUrl = imageCandidate.startsWith("https://")
      ? imageCandidate.slice(0, 2048)
      : null;

    // A catalog row identifies one listing, not the lifetime of an NFT.
    // Keep sold/delisted rows for historical order reconciliation.
    const { data: existing, error: existingError } = await admin
      .from("products")
      .select("id, seller_wallet_raw, nft_item_address")
      .eq("marketplace_contract_address", marketplaceRaw)
      .eq("marketplace_product_id", productId.toString())
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) {
      if (existing.seller_wallet_raw === sellerRaw && existing.nft_item_address === nftRaw) {
        return reply({ success: true, alreadyListed: true, product: { id: existing.id } }, 200, origin);
      }
      return reply({ success: false, code: "NFT_ALREADY_LISTED", error: "This marketplace product ID is already bound to another listing." }, 409, origin);
    }
    const { data: active, error: activeError } = await admin.from("products")
      .select("id").eq("nft_item_address", nftRaw)
      .not("status", "in", "(sold,delisted)").limit(1);
    if (activeError) throw activeError;
    if (active?.length) {
      return reply({ success: false, code: "NFT_ALREADY_LISTED", error: "An active marketplace product record already exists for this NFT." }, 409, origin);
    }

    const now = new Date().toISOString();
    const { data: product, error: insertError } = await admin
      .from("products")
      .insert({
        name,
        type: assetType,
        description,
        price: catalogPrice,
        // Native chain denomination used by purchase intent and order index; UI may display GRAM.
        currency: "TON",
        image_url: imageUrl,
        status: "listed",
        delivery_mode: "escrow",
        product_metadata: v4Request?{
          chain_version:"v4-mainnet",
          ...saleMetadata,
          v4_mainnet_product_id:productId.toString(),
          v4_mainnet_marketplace_address:marketplace.toString({testOnly:false,bounceable:true}),
        }:{
          v3_mainnet_product_id: productId.toString(),
          v3_mainnet_marketplace_address: marketplace.toString({ testOnly: false, bounceable: true }),
        },
        seller_wallet_raw: sellerRaw,
        nft_item_address: nftRaw,
        collection_address: collectionRaw,
        item_index: itemIndex.toString(),
        marketplace_contract_address: marketplaceRaw,
        marketplace_product_id: productId.toString(),
        marketplace_query_id: queryId.toString(),
        escrow_id: requestedEscrowId.toString(),
        chain_status: "escrowed",
        chain_verified_at: now,
      })
      .select("id, name, price, currency, status")
      .single();

    if (insertError || !product) {
      // Concurrent polling can win the unique insert. Reconcile only the
      // exact instance/product/seller/NFT; never update another product.
      if(insertError?.code==="23505"){
        const {data:prior,error:priorError}=await admin.from("products").select("id,seller_wallet_raw,nft_item_address").eq("marketplace_contract_address",marketplaceRaw).eq("marketplace_product_id",productId.toString()).maybeSingle();
        if(!priorError&&prior?.seller_wallet_raw===sellerRaw&&prior?.nft_item_address===nftRaw)return reply({success:true,alreadyListed:true,product:{id:prior.id}},200,origin);
      }
      console.error("Verified Marketplace V2 listing database insert failed", insertError?.message);
      return reply({ success: false, error: "The NFT is escrowed on-chain, but the database listing could not be created. Contact support with the NFT Item address; do not transfer it again." }, 500, origin);
    }

    return reply({
      success: true,
      product: { id: product.id },
      onchain: {
        marketplace_product_id: productId.toString(),
        query_id: queryId.toString(),
        escrow_id: requestedEscrowId.toString(),
        marketplace_product_status: productRecord.status,
        nft_item_code_hash: itemCodeHash,
        verified_at: now,
      },
    }, 200, origin);
  } catch (error) {
    console.error("publish-nft-product verification failed", error);
    return reply({ success: false, error: error instanceof Error ? error.message : "Unable to verify NFT escrow listing" }, 500, origin);
  }
});
