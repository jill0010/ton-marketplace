// S09: discover existing, successful TON Mainnet V3 purchases and register
// chain-anchored order mirrors. Observation only: never sign, send, or finalize.
import { Address, Cell } from "npm:@ton/core@0.63.1";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { observeMarketplaceV2Buys } from "../_shared/marketplace-v2-chain-observation.ts";
import { extractV3TestnetGetterStack } from "../_shared/marketplace-v3-testnet-getter.ts";

type StackEntry = Record<string, unknown>;
type Observation = ReturnType<typeof observeMarketplaceV2Buys>[number];
type ProductRow = {
  id: string; price: string | number; currency: string; status: string;
  product_metadata: Record<string, unknown> | null;
  marketplace_contract_address: string | null;
  marketplace_product_id: string | number | null;
  nft_item_address: string | null;
};
const MARKETPLACE_RPC = "https://toncenter.com/api/v3/";
function reply(code: number, payload: Record<string, unknown>): Response {
  return Response.json(payload, { status: code, headers: { "cache-control": "no-store" } });
}
async function tokenMatches(given: string | null, secret: string | undefined) {
  if (!given || !secret || given.length < 32 || secret.length < 32 ||
      given.length > 256 || secret.length > 256) return false;
  const text = new TextEncoder();
  const [a, b] = await Promise.all([given, secret].map(x => crypto.subtle.digest("SHA-256", text.encode(x))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let mismatch = 0;
  for (let i = 0; i < x.length; i++) mismatch |= x[i] ^ y[i];
  return mismatch === 0;
}
function positiveUint64(input: string): bigint {
  if (!/^[1-9][0-9]{0,19}$/.test(input) || BigInt(input) > 0xffff_ffff_ffff_ffffn) {
    throw Error("Invalid positive uint64");
  }
  return BigInt(input);
}
function tvmUnsigned(entry: unknown): bigint {
  const x = entry as StackEntry | null;
  if (!x || x.type !== "num" || typeof x.value !== "string" ||
      !(/^(?:0|[1-9][0-9]*)$/.test(x.value) || /^0x[0-9a-f]+$/i.test(x.value))) {
    throw Error("Invalid unsigned TVM number");
  }
  return BigInt(x.value);
}
function tvmAddress(entry: unknown): string {
  const x = entry as StackEntry | null;
  const encoded = x?.cell ?? x?.value;
  if ((x?.type !== "slice" && x?.type !== "cell") || typeof encoded !== "string" ||
      encoded.length > 4096 || !/^[a-z0-9+/]+={0,2}$/i.test(encoded)) throw Error("Invalid TVM address slice");
  const slice = Cell.fromBase64(encoded).beginParse();
  const address = slice.loadAddress();
  if (slice.remainingBits || slice.remainingRefs || address.workChain !== 0) throw Error("Invalid account address");
  return address.toRawString().toLowerCase();
}
function nanos(amount: string | number): bigint {
  const raw = String(amount);
  if (!/^(0|[1-9][0-9]*)(?:\.[0-9]{1,9})?$/.test(raw)) throw Error("Invalid product price precision");
  const [whole, fraction = ""] = raw.split(".");
  return BigInt(whole) * 1000000000n + BigInt((fraction + "000000000").slice(0, 9));
}
async function mainnetRpc(path: string, key: string, request?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const result = await fetch(MARKETPLACE_RPC + path, {
    method: request ? "POST" : "GET",
    headers: { "accept": "application/json", "x-api-key": key,
      ...(request ? { "content-type": "application/json" } : {}) },
    body: request ? JSON.stringify(request) : undefined,
    redirect: "error", signal: AbortSignal.timeout(9000),
  });
  if (!result.ok) throw Error("Mainnet RPC unavailable");
  const data: unknown = await result.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error("Invalid RPC payload");
  return data as Record<string, unknown>;
}
async function getter(marketplace: string, key: string, method: string, id?: string): Promise<StackEntry[]> {
  const payload = await mainnetRpc("runGetMethod", key, {
    address: marketplace, method, stack: id === undefined ? [] : [{ type: "num", value: id }],
  });
  return extractV3TestnetGetterStack(payload, method === "productV2" ? 11 : 8);
}
function oneNumber(stack: StackEntry[]): bigint {
  if (stack.length !== 1) throw Error("Unexpected getter result");
  return tvmUnsigned(stack[0]);
}
function productFields(stack: StackEntry[]): StackEntry[] {
  if (stack.length === 10 || stack.length === 11) return stack.slice(0, 10);
  const value = stack[0] as { type?: unknown; items?: unknown } | undefined;
  if (stack.length === 1 && value?.type === "tuple" && Array.isArray(value.items) && value.items.length === 10) {
    return value.items as StackEntry[];
  }
  throw Error("Unsupported V3 product getter structure");
}
function matchesProduct(row: ProductRow, observed: Observation, marketplace: string, v4 = false): boolean {
  const m = row.product_metadata ?? {};
  const idKey = v4 ? "v4_mainnet_product_id" : "v3_mainnet_product_id";
  const addressKey = v4 ? "v4_mainnet_marketplace_address" : "v3_mainnet_marketplace_address";
  if (v4 && (!row.marketplace_contract_address || !Address.parse(row.marketplace_contract_address).equals(Address.parse(marketplace)) || row.marketplace_product_id == null || String(row.marketplace_product_id) !== observed.productId)) return false;
  if (row.currency !== "TON" ||
      String(m[idKey] ?? "") !== observed.productId ||
      typeof m[addressKey] !== "string" ||
      !Address.parse(m[addressKey] as string).equals(Address.parse(marketplace)) ||
      (row.marketplace_contract_address &&
        !Address.parse(row.marketplace_contract_address).equals(Address.parse(marketplace))) ||
      (row.marketplace_product_id != null &&
        String(row.marketplace_product_id) !== observed.productId) ||
      (!v4 && nanos(row.price).toString() !== observed.expectedPriceNano)) return false;
  return true;
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { success: false });
  if (req.headers.get("origin")) return reply(403, { success: false });
  if (!await tokenMatches(req.headers.get("x-v3-reconcile-token"),
      Deno.env.get("V3_MAINNET_RECONCILE_TOKEN"))) return reply(403, { success: false });
  try {
    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return reply(400, { success: false, error: "Expected index request" });
    }
    const input = body as Record<string, unknown>;
    const fields = Object.keys(input);
    if (input.mode !== "index" || !fields.includes("mode") ||
        fields.some(field => !["mode","end_lt","chain_version"].includes(field)) ||
        (input.chain_version !== undefined && input.chain_version !== "v4") ||
        (input.end_lt !== undefined && (typeof input.end_lt !== "string" ||
          !/^[1-9][0-9]*$/.test(input.end_lt)))) {
      return reply(400, { success: false, error: "Invalid Mainnet index cursor" });
    }
    const v4 = input.chain_version === "v4";
    if (v4 && Deno.env.get("V4_ORDER_INDEX_RELEASE_APPROVED") !== "true") return reply(403, {success:false,error:"V4 order index not released"});
    const url = Deno.env.get("SUPABASE_URL");
    let service = "";
    try {
      const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "null");
      if (secretKeys && typeof secretKeys === "object" &&
          !Array.isArray(secretKeys) && typeof secretKeys.default === "string") {
        service = secretKeys.default.trim();
      }
    } catch { /* Legacy key fallback only; never log credentials. */ }
    if (!service) service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
    if (service.length < 20 || service.length > 512) service = "";
    const key = Deno.env.get("TONCENTER_MAINNET_API_KEY");
    const configured = Deno.env.get(v4 ? "V4_MAINNET_MARKETPLACE_ADDRESS" : "V3_MAINNET_MARKETPLACE_ADDRESS");
    if (!url || !service || !key || !configured ||
        !/^[EU]Q[A-Za-z0-9_-]{46}$/.test(configured) ||
        Address.parseFriendly(configured).isTestOnly) {
      return reply(503, { success: false, error: "Mainnet observer not configured" });
    }
    const marketplace = Address.parse(configured).toRawString().toLowerCase();
    if (!/^0:[0-9a-f]{64}$/.test(marketplace)) throw Error("Wrong workchain");
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const result = (payload: Record<string, unknown>) => reply(200, v4 ? {...payload,chain_version:"v4",marketplace_raw:marketplace} : payload);
    if (v4) {
      const legacyM=Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"),legacyE=Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");
      const m=Address.parse(marketplace),e=Address.parse(Deno.env.get("V4_MAINNET_ESCROW_ADDRESS")??"");
      if(e.workChain!==0||m.equals(e)||[m,e].some(x=>x.equals(legacyM)||x.equals(legacyE))) throw Error("Invalid V4 order index binding");
      const [mv,ev,me,em]=await Promise.all([getter(marketplace,key,"listingLifecycleVersionV4"),getter(e.toRawString(),key,"listingLifecycleVersionV4"),getter(marketplace,key,"escrowV2"),getter(e.toRawString(),key,"marketplace")]);
      if(oneNumber(mv)!==4n||oneNumber(ev)!==4n||me.length!==1||em.length!==1||tvmAddress(me[0])!==e.toRawString()||tvmAddress(em[0])!==marketplace) throw Error("V4 order index binding mismatch");
    }
    // Resume an operator-authenticated history scan via the request. The
    // cursor is not a wallet authorization, and cannot alter any order.
    const inputCursor = input.end_lt as string | undefined;
    const transactions: unknown[] = [];
    let lastLt: bigint | null = inputCursor ? BigInt(inputCursor) + 1n : null;
    let pageLimited = false;
    for (let pageIndex = 0; pageIndex < 3; pageIndex++) {
      const query = new URLSearchParams({ account: marketplace, limit: "100", sort: "desc" });
      if (lastLt !== null) query.set("end_lt", (lastLt - 1n).toString());
      const payload = await mainnetRpc("transactions?" + query, key);
      if (!Array.isArray(payload.transactions) || payload.transactions.length > 100) {
        throw Error("Unexpected Mainnet transaction page");
      }
      for (const transaction of payload.transactions) {
        const lt = (transaction as { lt?: unknown })?.lt;
        if (typeof lt !== "string" || !/^[1-9][0-9]*$/.test(lt)) {
          throw Error("Invalid Mainnet transaction logical time");
        }
        const current = BigInt(lt);
        if (lastLt !== null && current >= lastLt) {
          throw Error("Mainnet transaction pagination is not descending");
        }
        lastLt = current;
        transactions.push(transaction);
      }
      pageLimited = payload.transactions.length === 100;
      if (!pageLimited || lastLt === null || lastLt <= 1n) {
        if (lastLt === 1n) pageLimited = false;
        break;
      }
    }
    const nextEndLt = pageLimited && lastLt !== null && lastLt > 1n
      ? (lastLt - 1n).toString() : null;
    // TON Center V3 transaction pages may omit in_msg_tx_hash. Resolve
    // the emitting transaction by the exact inbound message hash before
    // passing the candidate to the existing strict observation parser.
    for (const value of transactions) {
      const tx = value as { in_msg?: { hash?: string; opcode?: string; source?: string; in_msg_tx_hash?: string } };
      const msg = tx?.in_msg;
      if (!msg || msg.in_msg_tx_hash || msg.opcode?.toLowerCase() !== "0x71b00100" ||
          typeof msg.hash !== "string" || typeof msg.source !== "string") continue;
      const query = new URLSearchParams({ msg_hash: msg.hash, direction: "out" });
      const parents = await mainnetRpc("transactionsByMessage?" + query, key);
      if (!Array.isArray(parents.transactions)) throw Error("Mainnet parent lookup unavailable");
      const matches = parents.transactions.filter((parent: any) =>
        typeof parent?.hash === "string" && typeof parent.account === "string" &&
        Address.parse(parent.account).equals(Address.parse(msg.source!)) &&
        parent.emulated === false && parent.description?.aborted === false &&
        parent.description?.compute_ph?.success === true && parent.description?.action?.success === true &&
        Array.isArray(parent.out_msgs) && parent.out_msgs.some((out: any) =>
          out.hash === msg.hash && typeof out.destination === "string" &&
          Address.parse(out.destination).equals(Address.parse(marketplace))));
      if (matches.length !== 1) throw Error("Mainnet purchase parent lookup ambiguous");
      msg.in_msg_tx_hash = matches[0].hash;
    }
    const purchases = observeMarketplaceV2Buys(transactions, marketplace);
    if (purchases.length === 0) return result({
      success: true, scanned: 0, inserted: 0, receipts: 0,
      pageLimited, pendingBacklog: false, nextEndLt, maySign: false, mayBroadcast: false,
    });
    // Only resolve the product IDs actually present in this bounded chain
    // transaction window. Reading the first 500 catalog items would stop
    // real customer orders from being indexed as the storefront grows.
    // PostgREST's JSON path uses ->> (text), preserving uint64 IDs exactly.
    const purchasedIds = [...new Set(purchases.map(buy => buy.productId))];
    const metadataIdKey=v4?"v4_mainnet_product_id":"v3_mainnet_product_id";
    const metadataAddressKey=v4?"v4_mainnet_marketplace_address":"v3_mainnet_marketplace_address";
    let listingQuery=admin.from("products")
      .select("id,price,currency,status,product_metadata,marketplace_contract_address,marketplace_product_id,nft_item_address")
      .eq("delivery_mode", "escrow").in("status", ["listed", "sold"])
      .in("product_metadata->>"+metadataIdKey, purchasedIds);
    if(v4)listingQuery=listingQuery.eq("marketplace_contract_address",marketplace);
    const {data:listings,error:listingError}=await listingQuery.limit(501);
    if (listingError || !listings || listings.length > 500) throw Error("Matching Mainnet product catalog unavailable or ambiguous");
    const rows = listings as ProductRow[];
    const escrow = await getter(marketplace, key, "escrowV2");
    if (escrow.length !== 1) throw Error("Missing immutable escrow binding");
    const escrowRaw = tvmAddress(escrow[0]);
    let inserted = 0, receipts = 0, inspected = 0;
    // A paginated RPC may repeat the same transaction at a boundary. Accept
    // only an identical immutable payment binding; conflicting purchases for
    // one product must still halt discovery rather than attach a wrong buyer.
    const seen = new Map<string, Observation>();
    const candidates: Array<{ observed: Observation; listing: ProductRow }> = [];
    for (const observed of purchases) {
      const id = observed.productId;
      const matches = rows.filter(row => matchesProduct(row, observed, marketplace, v4));
      if (!matches.length) continue;
      const previous = seen.get(id);
      if (previous) {
        if (previous.marketplaceTransactionHash !== observed.marketplaceTransactionHash ||
            previous.inboundMessageHash !== observed.inboundMessageHash ||
            previous.paymentQueryId !== observed.paymentQueryId ||
            previous.buyerRaw !== observed.buyerRaw ||
            previous.expectedPriceNano !== observed.expectedPriceNano ||
            previous.transactionLt !== observed.transactionLt) {
          throw Error("Conflicting Mainnet purchases for one product");
        }
        continue;
      }
      seen.set(id, observed);
      if (matches.length !== 1) throw Error("Duplicate catalog bindings for Mainnet product");
      candidates.push({ observed, listing: matches[0] });
    }
    // Prioritize orders that have not been indexed, including interrupted
    // inserts. Otherwise the newest five completed observations permanently
    // starve older purchases in the same RPC page.
    if (!candidates.length) return result({ success: true, scanned: 0, inserted: 0, receipts: 0, pageLimited, pendingBacklog: false, nextEndLt, maySign: false, mayBroadcast: false });
    // Supabase's Data API selects column names, not SQL cast expressions.
    // All numeric identities remain exact only when returned as JSON strings;
    // reject unsafe JS numbers rather than silently changing the order ID.
    const { data: indexed, error: indexedError } = await admin
      .from("marketplace_v3_mainnet_orders")
      .select("chain_product_id,payment_state,payment_tx_hash")
      .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
      .in("chain_product_id", candidates.map(x => x.observed.productId));
    if (indexedError) throw Error("Unable to prioritize Mainnet order discovery");
    const exactNumeric = (value: unknown): string => {
      if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value).toString(10);
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
      throw Error("Unsafe Mainnet numeric identity from Data API");
    };
    const known = new Map((indexed ?? []).map(row => [exactNumeric(row.chain_product_id), row]));
    const pending = candidates.filter(({ observed }) => {
      const row = known.get(observed.productId);
      if (!row) return true;
      if (row.payment_state === "unverified") {
        if (row.payment_tx_hash !== null) throw Error("Unverified Mainnet order has a conflicting transaction hash");
        return true;
      }
      if (row.payment_tx_hash !== observed.marketplaceTransactionHash ||
          !["observed", "finalized"].includes(String(row.payment_state))) {
        throw Error("Mainnet indexed payment identity conflict");
      }
      return false;
    });
    for (const { observed, listing } of pending.slice(0, 5)) {
      const id = observed.productId;
      // A real successful chain transaction must match one pre-existing,
      // server-created intent. Browser claims cannot insert chain orders.
      // Already indexed historic orders remain idempotent above.
      const { data: intents, error: intentError } = await admin
        .from("marketplace_v3_mainnet_purchase_intents")
        .select("id,deadline_seconds,chain_product_id,buyer_wallet_raw,price_nano,reserve_nano,payment_query_id,state")
        .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
        .eq("catalog_product_id", listing.id)
        .eq("chain_product_id", id).eq("buyer_wallet_raw", observed.buyerRaw)
        .eq("payment_query_id", observed.paymentQueryId).limit(2);
      if (intentError || !intents || intents.length !== 1) {
        throw Error("Mainnet on-chain purchase lacks one exact prepayment intent");
      }
      const intent = intents[0];
      if (!["prepared", "observed"].includes(String(intent.state)) ||
          exactNumeric(intent.chain_product_id) !== id ||
          exactNumeric(intent.payment_query_id) !== observed.paymentQueryId ||
          exactNumeric(intent.deadline_seconds) !== String(observed.deadline) ||
          exactNumeric(intent.price_nano) !== observed.expectedPriceNano ||
          exactNumeric(intent.reserve_nano) !== observed.reserveNano ||
          observed.reserveNano !== "200000000" ||
          intent.buyer_wallet_raw !== observed.buyerRaw) {
        throw Error("Mainnet on-chain purchase differs from committed quote");
      }
      const [orderResult, statusResult, productResult] = await Promise.all([
        getter(marketplace, key, "orderIdForProductV2", id),
        getter(marketplace, key, "productStatusV2", id),
        getter(marketplace, key, "productV2", id),
      ]);
      const orderId = oneNumber(orderResult), status = oneNumber(statusResult);
      positiveUint64(orderId.toString());
      if (![3n, 5n].includes(status)) throw Error("Observed purchase has invalid chain state");
      const fields = productFields(productResult);
      if (tvmUnsigned(fields[0]) !== positiveUint64(id) ||
          tvmUnsigned(fields[3]).toString() !== observed.expectedPriceNano ||
          tvmUnsigned(fields[7]) !== status) throw Error("Mainnet chain listing differs from buy");
      const seller = tvmAddress(fields[1]), nftItem = tvmAddress(fields[2]);
      const expectedNft = listing.nft_item_address ?? listing.product_metadata?.nft_item_address;
      if (typeof expectedNft !== "string" ||
          !Address.parse(expectedNft).equals(Address.parse(nftItem)) ||
          seller === observed.buyerRaw || escrowRaw === observed.buyerRaw ||
          escrowRaw === seller || escrowRaw === nftItem) throw Error("Mainnet NFT or buyer/seller identity conflict");
      const values = {
        network_global_id: -239, marketplace_raw: marketplace,
        chain_order_id: orderId.toString(), chain_product_id: id,
        payment_query_id: observed.paymentQueryId, buyer_wallet_raw: observed.buyerRaw,
        seller_wallet_raw: seller, nft_item_raw: nftItem, escrow_raw: escrowRaw,
        price_nano: observed.expectedPriceNano, reserve_nano: "200000000",
      };
      const lookup = () => admin.from("marketplace_v3_mainnet_orders")
        .select("id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano")
        .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
        .eq("chain_product_id", id).maybeSingle();
      let { data: existing, error } = await lookup();
      if (error) throw Error("Unable to read Mainnet order binding");
      if (!existing) {
        const created = await admin.from("marketplace_v3_mainnet_orders").insert(values)
          .select("id").single();
        if (created.error && created.error.code !== "23505") throw Error("Mainnet order insertion failed");
        if (!created.error) { inserted++; existing = { ...values, id: created.data.id }; }
        else {
          const again = await lookup();
          if (again.error || !again.data) throw Error("Mainnet order concurrent insertion unresolved");
          existing = again.data;
        }
      }
      for (const [field, val] of Object.entries(values)) {
        const actual = (existing as Record<string, unknown>)[field];
        const matches = ["chain_order_id","chain_product_id","payment_query_id","price_nano","reserve_nano"].includes(field)
          ? exactNumeric(actual) === exactNumeric(val) : actual === val;
        if (!matches) {
          throw Error("Mainnet order immutable identity conflict: " + field);
        }
      }
      // Bind the real chain-assigned order ID to the same prepayment intent,
      // using a service-role-only transactional identity comparison. This is
      // order synchronization, NOT a payment-finality assertion.
      const { data: bound, error: bindError } = await admin.rpc(
        "mainnet_s09_bind_chain_order_intent", {
          p_intent_id: String(intent.id),
          p_order_id: String(existing.id),
          p_deadline_seconds: observed.deadline,
        });
      if (bindError || bound !== true) {
        throw Error("Mainnet purchase intent/order atomic binding failed");
      }
      const saved = await admin.from("marketplace_v3_mainnet_receipts").insert({
        order_id: existing.id, evidence_kind: "payment_inbound",
        account_raw: marketplace, tx_hash: observed.marketplaceTransactionHash,
        message_hash: observed.inboundMessageHash, lt: observed.transactionLt,
        query_id: observed.paymentQueryId,
        amount_nano: observed.totalPaymentNano, tx_success: true,
        recipient_finalized: false, block_seqno: observed.masterchainBlockSeqno,
      });
      if (saved.error && saved.error.code !== "23505") throw Error("Mainnet buy receipt insertion failed");
      if (!saved.error) receipts++;
      // A successful contract transaction is an observed purchase, not proof
      // of buyer-root finality, delivery, payout, or settled reserve.
      // An observed purchase is authoritative only for its exact immutable
      // binding. The receipt unique key is not permission to reuse an order
      // row for a different wallet, price, or query ID.
      const { data: phase, error: phaseError } = await admin.from("marketplace_v3_mainnet_orders")
        .select("payment_state,payment_tx_hash").eq("id", String(existing.id)).single();
      if (phaseError || !phase) throw Error("Mainnet order phase unavailable");
      if (phase.payment_state === "unverified" && phase.payment_tx_hash === null) {
        const { data: updated, error: phaseWriteError } = await admin.from("marketplace_v3_mainnet_orders")
          .update({
            payment_state: "observed",
            payment_tx_hash: observed.marketplaceTransactionHash,
            updated_at: new Date().toISOString(),
          }).eq("id", String(existing.id))
          .eq("network_global_id", -239)
          .eq("payment_state", "unverified")
          .is("payment_tx_hash", null)
          .select("id");
        if (phaseWriteError) throw Error("Unable to preserve observed Mainnet payment phase");
        if (updated?.length === 0) {
          // Lost a concurrent compare-and-set: verify the winner kept exactly
          // this payment hash and never overwrite a later finality decision.
          const reread = await admin.from("marketplace_v3_mainnet_orders")
            .select("payment_state,payment_tx_hash").eq("id", String(existing.id)).single();
          if (reread.error ||
              !["observed", "finalized"].includes(String(reread.data?.payment_state)) ||
              reread.data?.payment_tx_hash !== observed.marketplaceTransactionHash) {
            throw Error("Concurrent Mainnet order state conflict");
          }
        }
      } else if (phase.payment_tx_hash !== observed.marketplaceTransactionHash ||
          !["observed","finalized"].includes(String(phase.payment_state))) {
        throw Error("Mainnet order phase or transaction conflict");
      }
      inspected++;
    }
    // A contract-accepted purchase removes this NFT from sale even while
    // delivery, reserve and seller payout remain independently unfinalized.
    // Retry this idempotent catalog sync on every indexed purchase scan so an
    // outage between order persistence and inventory update cannot relist it.
    let sold = 0;
    for (const { observed, listing } of candidates) {
      if (listing.status !== "listed") continue;
      const { data: bound, error: boundError } = await admin.from("marketplace_v3_mainnet_orders")
        .select("id,buyer_wallet_raw,chain_product_id,price_nano,payment_state,payment_tx_hash")
        .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
        .eq("chain_product_id", observed.productId).maybeSingle();
      if (boundError) throw Error("Mainnet inventory order lookup unavailable");
      if (!bound) continue; // Purchase remains in the bounded pending batch.
      if (bound.buyer_wallet_raw !== observed.buyerRaw ||
          exactNumeric(bound.chain_product_id) !== observed.productId ||
          exactNumeric(bound.price_nano) !== observed.expectedPriceNano ||
          bound.payment_tx_hash !== observed.marketplaceTransactionHash ||
          !["observed", "finalized"].includes(String(bound.payment_state))) {
        throw Error("Mainnet inventory purchase identity conflict");
      }
      // Only server-observed successful payment receipts from the exact
      // Marketplace and order may close a public catalog listing.
      const { data: confirmed, error: receiptError } = await admin
        .from("marketplace_v3_mainnet_receipts")
        .select("id").eq("order_id", String(bound.id))
        .eq("evidence_kind", "payment_inbound")
        .eq("account_raw", marketplace)
        .eq("tx_hash", observed.marketplaceTransactionHash)
        .eq("message_hash", observed.inboundMessageHash)
        .eq("tx_success", true).limit(1);
      if (receiptError) throw Error("Mainnet inventory payment receipt unavailable");
      if (!confirmed?.length) throw Error("Mainnet inventory payment receipt missing");
      const { data: updated, error: catalogError } = await admin.from("products")
        .update({ status: "sold", updated_at: new Date().toISOString() })
        .eq("id", listing.id).eq("status", "listed")
        .eq("delivery_mode", "escrow").eq("currency", "TON")
        .eq("price", listing.price)
        .contains("product_metadata", {
          [metadataIdKey]: listing.product_metadata?.[metadataIdKey],
          [metadataAddressKey]: listing.product_metadata?.[metadataAddressKey],
        })
        .select("id");
      if (catalogError) throw Error("Unable to close purchased Mainnet catalog listing");
      sold += updated?.length ?? 0;
    }
    return result({
      success: true, scanned: inspected, inserted, receipts, sold,
      pageLimited: pageLimited || pending.length > 5,
      pendingBacklog: pending.length > 5,
      // Do not move past the current batch while more than five matching
      // customer purchases remain unindexed. The next poll must retry them.
      nextEndLt: pending.length > 5 ? (inputCursor ?? null) : nextEndLt,
      maySign: false, mayBroadcast: false,
      state: "observed_unfinalized",
    });
  } catch (error) {
    // Keep client responses generic; log only known static validation failures.
    const reason = error instanceof Error ? error.message : "";
    const safeReasons = new Set(["Mainnet on-chain purchase lacks one exact prepayment intent", "Mainnet on-chain purchase differs from committed quote", "Observed purchase has invalid chain state", "Mainnet chain listing differs from buy", "Mainnet purchase intent/order atomic binding failed", "Mainnet inventory payment receipt missing", "Unable to close purchased Mainnet catalog listing", "Mainnet RPC unavailable", "Mainnet parent lookup unavailable", "Mainnet purchase parent lookup ambiguous", "Mainnet purchase intent/order atomic binding failed", "Mainnet NFT or buyer/seller identity conflict", "Mainnet order insertion failed", "Invalid unsigned TVM number", "Unsupported V3 product getter structure"]);
    console.warn("S09 Mainnet order index refused", safeReasons.has(reason) ? reason : "Other validation or upstream failure");
    return reply(502, { success: false, error: "Mainnet order discovery unavailable or inconsistent" });
  }
});
