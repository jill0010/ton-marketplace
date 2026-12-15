import {legacyRootAccess} from "../_shared/admin-wallet-business.ts";
import { Address, Cell } from "npm:@ton/core@0.63.1";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { reconcileV3MainnetPurchaseObservation } from "../_shared/marketplace-v3-mainnet-payment-reconciliation.ts";
import { extractV3TestnetGetterStack } from "../_shared/marketplace-v3-testnet-getter.ts";
import { getV4MainnetBinding } from "../_shared/marketplace-v4-release.ts";

import { verifyMainnetOrderVaultBinding } from "../_shared/marketplace-v3-mainnet-vault-binding.mjs";

const ADMIN_UID = "0744f173-3f36-438f-b265-9cb3be95ad78";
const ORIGINS = new Set(["https://ton-marketplace-cvj.pages.dev", "http://localhost:5173"]);
function allowedOrigin(origin: string): boolean {
  if (ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    const suffix = ".ton-marketplace-cvj.pages.dev";
    const label = url.hostname.endsWith(suffix) ? url.hostname.slice(0, -suffix.length) : "";
    return url.protocol === "https:" && url.port === "" &&
      url.username === "" && url.password === "" &&
      url.pathname === "/" && /^[a-z0-9-]+$/.test(label);
  } catch { return false; }
}
function response(origin: string, status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization,apikey,x-client-info,content-type",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Cache-Control": "no-store", "Vary": "Origin",
  } });
}
function chainNumber(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Missing chain getter value");
  const x = value as Record<string, unknown>;
  if (x.type !== "num" || typeof x.value !== "string" ||
      !(/^(0|[1-9][0-9]*)$/.test(x.value) || /^0x[0-9a-f]+$/i.test(x.value))) {
    throw Error("Invalid chain getter number");
  }
  return BigInt(x.value).toString(10);
}

/**
 * S09 admin-only, MAINNET-only, one existing order per invocation.
 * No transaction signing, dispatch, order creation or finalization.
 * DB rows are only candidate bindings: independently verify product/order
 * binding and status on chain before storing unfinalized observations.
 */

async function operatorTokenMatches(actual: string | null, expected: string | undefined): Promise<boolean> {
  if (!actual || !expected || actual.length < 32 || expected.length < 32 ||
      actual.length > 256 || expected.length > 256) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([actual, expected].map(x => crypto.subtle.digest("SHA-256", encoder.encode(x))));
  let difference = 0;
  const lhs = new Uint8Array(a), rhs = new Uint8Array(b);
  for (let i = 0; i < lhs.length; i++) difference |= lhs[i] ^ rhs[i];
  return difference === 0;
}

// The old hash is already recorded in the operator-only projection. Check
// its exact original Cell, not a caller-supplied expiration timestamp.
function matchesExpiredMainnetPreparation(value: unknown, hash: string,
  marketplace: string, vault: string, orderId: string): boolean {
  if (typeof value !== "string" || value.length > 8192 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  try {
    const cell = Cell.fromBase64(value);
    if (cell.hash().toString("hex") !== hash) return false;
    const root = cell.beginParse();
    if (root.loadUint(32) !== 0x56523301 || root.loadUint(16) !== 2 ||
        root.loadInt(32) !== -239) return false;
    const identity = root.loadRef().beginParse();
    root.loadRef(); root.loadRef();
    const result = root.loadRef().beginParse();
    root.endParse();
    if (identity.loadAddress().toRawString() !== marketplace ||
        identity.loadAddress().toRawString() !== vault) return false;
    identity.loadAddress();
    if (identity.loadUintBig(64).toString() !== orderId ||
        identity.loadCoins() !== 200000000n) return false;
    identity.endParse();
    if (result.loadUint(8) !== 1) return false;
    result.skip(512);
    if (result.loadCoins() !== 200000000n || result.loadUint(32) < 1) return false;
    const expiry = result.loadUintBig(64);
    if (result.loadUint(32) < 1) return false;
    result.endParse();
    return expiry > 0n && expiry <= BigInt(Math.floor(Date.now()/1000));
  } catch { return false; }
}

Deno.serve(async req => {
  const origin = req.headers.get("origin") ?? "";
  if (origin && !allowedOrigin(origin)) return new Response("Forbidden", { status: 403 });
  if (req.method === "OPTIONS") return response(origin, 204, {});
  if (req.method !== "POST") return response(origin, 405, { success: false });
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const key = Deno.env.get("TONCENTER_MAINNET_API_KEY");
    let configured = Deno.env.get("V3_MAINNET_MARKETPLACE_ADDRESS");
    if (!url || !anon || !service || !key || !configured) {
      return response(origin, 503, { success: false, error: "Mainnet indexer is not configured" });
    }
    if (!/^[EU]Q[A-Za-z0-9_-]{46}$/.test(configured) ||
        Address.parseFriendly(configured).isTestOnly) {
      return response(origin, 503, { success: false, error: "Mainnet-friendly contract required" });
    }
    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response(origin, 400, { success: false, error: "Invalid request" });
    }
    const input = body as Record<string, unknown>;
    const v4=input.chain_version==="v4-mainnet";
    if(v4){
      const binding=getV4MainnetBinding();
      if(!binding)return response(origin,503,{success:false,error:"V4 observation not configured"});
      configured=Address.parse(binding.marketplace).toString({testOnly:false,bounceable:true});
      if(!["scan","settlement_candidates","settlement_progress","admin_reobserve"].includes(String(input.mode)))
        return response(origin,400,{success:false,error:"Invalid V4 operator mode"});
    }
    const scan = Object.keys(input).length === (v4?2:1) && input.mode === "scan";
    // Existing scoped operator endpoint also supplies exact observed order
    // identities to the resident S09 producer. These are discovery facts,
    // never chain finality, receipt proof or settlement authorization.
    const discover = Object.keys(input).length === (v4?2:1) &&
      input.mode === "settlement_candidates";
    const progressFields = ["mode","network_global_id","marketplace_raw","chain_order_id",
      "vault_raw","statement_hash","stage"];
    const expiredBocs = input.expired_statement_bocs;
    const hasExpiredBocs = Object.hasOwn(input, "expired_statement_bocs");
    const progress = input.mode === "settlement_progress" &&
      progressFields.every(key => Object.hasOwn(input, key)) &&
      Object.keys(input).every(key => progressFields.includes(key) || key === "expired_statement_bocs" || (v4&&key==="chain_version")) &&
      (!hasExpiredBocs || (Array.isArray(expiredBocs) && expiredBocs.length <= 32 &&
        expiredBocs.every(value => typeof value === "string" && value.length <= 8192)));
    const v4Single=v4&&input.mode==="admin_reobserve"&&Object.keys(input).length===5&&
      typeof input.reason==="string"&&input.reason.trim().length>=5&&input.reason.length<=500&&
      typeof input.request_id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.request_id)&&
      typeof input.order_id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.order_id);
    const single = (!v4&&Object.keys(input).length === 1 && typeof input.order_id === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.order_id)) || v4Single;
    if (!scan && !discover && !single && !progress) return response(origin, 400, { success: false, error: "Invalid request" });
    let reviewActor:string|null=null;
    if (scan || discover || progress) {
      if (origin !== "" || !await operatorTokenMatches(req.headers.get("x-v3-reconcile-token"),
          Deno.env.get(v4?"V4_MAINNET_RECONCILE_TOKEN":"V3_MAINNET_RECONCILE_TOKEN"))) {
        return response(origin, 403, { success: false, error: "Scoped Mainnet operator required" });
      }
    } else {
      if (!origin) return response(origin, 403, { success: false, error: "Administrator required" });
      const token = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
      if (!token) return response(origin, 401, { success: false, error: "Authentication required" });
      const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: who, error: authError } = await auth.auth.getUser(token);
      if (authError || who.user?.id !== ADMIN_UID || who.user.is_anonymous) {
        return response(origin, 403, { success: false, error: "Administrator required" });
      }
      if(!await legacyRootAccess(url,token,true))return response(origin,403,{success:false,error:"Administrator session or wallet confirmation required"});
      if(v4Single){
       const {data:claims,error:claimError}=await auth.auth.getClaims(token);
       if(claimError||claims?.claims.sub!==who.user.id||claims?.claims.aal!=="aal2")return response(origin,403,{success:false,error:"Administrator MFA required"});
       reviewActor=who.user.id;
      }
    }
    const marketplace = Address.parse(configured).toRawString().toLowerCase();
    if (!/^[EU]Q[A-Za-z0-9_-]{46}$/.test(configured)) throw Error("Mainnet-friendly address required");
    if (!marketplace.startsWith("0:")) throw Error("Invalid Mainnet marketplace workchain");
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    if (discover) {
      // Only chain-indexed payments may enter the local candidate discovery.
      // No operator-controlled unsigned request can create a database order.
      const { data: rows, error } = await admin
        .from("marketplace_v3_mainnet_orders")
        .select("chain_order_id,marketplace_raw,network_global_id,buyer_wallet_raw,payment_tx_hash,reserve_nano,payment_state,settlement_state")
        .eq("network_global_id",-239).eq("marketplace_raw",marketplace)
        .in("payment_state",["observed","finalized"])
        // The first twenty historical orders must not mask new eligible
        // payments forever. Only orders still awaiting settlement preparation
        // belong in this discovery feed; uncertain/observed submissions are
        // recovered by the existing order-bound read-only worker path.
        .in("settlement_state",["unverified","pending"])
        // Prefer recently indexed candidates when a backlog exceeds one
        // bounded batch. This is discovery only, never signing approval.
        .order("updated_at",{ascending:false})
        .order("chain_order_id",{ascending:false}).limit(20);
      if (error || !rows) throw Error("Mainnet indexed settlement orders unavailable");
      const orders = rows.map(row => {
        const exact = (value:unknown):string=>{
          if(typeof value==="string" && /^(0|[1-9][0-9]*)$/.test(value))
            return BigInt(value).toString(10);
          if(typeof value==="number" && Number.isSafeInteger(value) && value>=0)
            return String(value);
          throw Error("Unsafe Mainnet indexed numeric identity");
        };
        const id=exact(row.chain_order_id),reserve=exact(row.reserve_nano);
        if(!/^[1-9][0-9]{0,19}$/.test(id)||
           BigInt(id)>0xffff_ffff_ffff_ffffn||
           reserve!=="200000000"||
           row.network_global_id!==-239||row.marketplace_raw!==marketplace||
           typeof row.buyer_wallet_raw!=="string"||
           !/^0:[a-f0-9]{64}$/.test(row.buyer_wallet_raw)||
           typeof row.payment_tx_hash!=="string"||
           !/^[a-f0-9]{64}$/.test(row.payment_tx_hash))
          throw Error("Untrusted Mainnet settlement order index identity");
        return {chainOrderId:id,marketplace,networkGlobalId:-239,
          buyer:row.buyer_wallet_raw,paymentTxHash:row.payment_tx_hash,
          paymentState:row.payment_state,
          maySign:false,mayBroadcast:false};
      });
      return response(origin,200,{success:true,networkGlobalId:-239,
        marketplace,orders,maySign:false,mayBroadcast:false});
    }
    if (progress) {
      // A 3/3-signature worker report can establish only local preparation
      // progress, never a chain payment, NFT delivery, settlement or finality.
      const stage = input.stage;
      const orderId = input.chain_order_id;
      const statementHash = input.statement_hash;
      const vault = input.vault_raw;
      if (input.network_global_id !== -239 ||
          input.marketplace_raw !== marketplace ||
          typeof orderId !== "string" || !/^[1-9][0-9]{0,19}$/.test(orderId) ||
          BigInt(orderId) > 0xffff_ffff_ffff_ffffn ||
          typeof statementHash !== "string" || !/^[0-9a-f]{64}$/.test(statementHash) ||
          typeof vault !== "string" || !/^0:[0-9a-f]{64}$/.test(vault) ||
          !["quorum_assembled","prepared_only","submission_uncertain","vault_observed_unfinalized"].includes(String(stage))) {
        return response(origin, 400, { success: false, error: "Invalid Mainnet settlement progress" });
      }
      const { data: order, error: orderError } = await admin
        .from("marketplace_v3_mainnet_orders")
        .select("id,chain_order_id,network_global_id,marketplace_raw,payment_state,settlement_state")
        .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
        .eq("chain_order_id", orderId).maybeSingle();
      if (orderError) throw Error("Mainnet progress order lookup failed");
      if (!order || order.network_global_id !== -239 || order.marketplace_raw !== marketplace) {
        return response(origin, 404, { success: false, error: "On-chain order not yet indexed" });
      }
      const exact = typeof order.chain_order_id === "string"
        ? BigInt(order.chain_order_id).toString(10)
        : Number.isSafeInteger(order.chain_order_id) ? String(order.chain_order_id) : "";
      if (exact !== orderId ||
          !["observed","finalized"].includes(String(order.payment_state))) {
        return response(origin, 409, { success: false, error: "Payment evidence not yet indexed" });
      }
      // Marketplace owns each order's Vault. The old global
      // V3_MAINNET_VAULT_ADDRESS check blocked legitimate later orders.
      // Query the current on-chain order binding before accepting a worker
      // progress report. This read-only check is NOT settlement finality.
      try {
        await verifyMainnetOrderVaultBinding({
          marketplace, orderId, vault: vault as string, apiKey: key,
          decodeAddress: (boc: string) => {
            const slice = Cell.fromBase64(boc).beginParse();
            const address = slice.loadAddress();
            if (!address || slice.remainingBits !== 0 || slice.remainingRefs !== 0) {
              throw Error("Invalid Mainnet bound Vault address slice");
            }
            return address.toRawString().toLowerCase();
          },
        });
      } catch (error) {
        // Fail closed: neither a forged worker report nor an RPC outage
        // can advance the buyer-facing settlement projection.
        return response(origin, 409, {
          success: false, error: "Mainnet order Vault binding not verified",
        });
      }
      const { data: previous, error: previousError } = await admin
        .from("marketplace_v3_mainnet_settlement_progress")
        .select("statement_hash,vault_raw,stage")
        .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
        .eq("chain_order_id", orderId).maybeSingle();
      if (previousError) throw Error("Unable to load Mainnet settlement phase");
      const stages = ["quorum_assembled","prepared_only","submission_uncertain","vault_observed_unfinalized"];
      if (previous && (previous.statement_hash !== statementHash || previous.vault_raw !== vault)) {
        if (previous.vault_raw !== vault || stage !== "prepared_only" ||
            !["quorum_assembled", "prepared_only"].includes(previous.stage) ||
            !Array.isArray(expiredBocs) || !expiredBocs.some(value =>
              matchesExpiredMainnetPreparation(value, previous.statement_hash, marketplace, vault as string, orderId))) {
          return response(origin, 409, { success: false, error: "Settlement progress identity conflict" });
        }
        // Coordinate with the irreversible wallet-claim transaction. This
        // only replaces the projection; never resets an attempt or wallet lock.
        const { data: rotated, error: rotationError } = await admin.rpc("mainnet_s09_replace_expired_preparation", {
          p_marketplace_raw: marketplace, p_order_id: orderId, p_vault_raw: vault,
          p_previous_statement_hash: previous.statement_hash, p_statement_hash: statementHash
        });
        if (rotationError || rotated !== true)
          return response(origin, 409, { success: false, error: "Expired settlement preparation remains locked" });
        return response(origin, 200, { success: true, order_id: orderId, stage: "prepared_only",
          finalized: false, maySign: false, mayBroadcast: false });
      }
      if (previous && stages.indexOf(String(stage)) < stages.indexOf(String(previous.stage))) {
        return response(origin, 200, { success: true, order_id: orderId, stage: previous.stage,
          finalized: false, maySign: false, mayBroadcast: false });
      }
      let effectiveStage = String(stage);
      if (!previous || previous.stage !== stage) {
        const values = { network_global_id: -239, marketplace_raw: marketplace,
          chain_order_id: orderId, vault_raw: vault, statement_hash: statementHash,
          stage, observed_at: new Date().toISOString() };
        const result = previous
          ? await admin.from("marketplace_v3_mainnet_settlement_progress").update(values)
              .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
              .eq("chain_order_id", orderId).eq("statement_hash", statementHash)
              .eq("stage", previous.stage).select("stage")
          : await admin.from("marketplace_v3_mainnet_settlement_progress").insert(values).select("stage");
        if (result.error || result.data?.length !== 1) {
          // Concurrent worker polls must not incorrectly report a successful
          // transition or downgrade a later stage.
          const latest = await admin.from("marketplace_v3_mainnet_settlement_progress")
            .select("statement_hash,vault_raw,stage")
            .eq("network_global_id",-239).eq("marketplace_raw",marketplace)
            .eq("chain_order_id",orderId).maybeSingle();
          if (latest.error || !latest.data ||
              latest.data.statement_hash !== statementHash || latest.data.vault_raw !== vault ||
              !stages.includes(latest.data.stage) ||
              stages.indexOf(latest.data.stage) < stages.indexOf(String(stage))) {
            throw Error("Mainnet settlement progress compare-and-set failed");
          }
          effectiveStage = latest.data.stage;
        }
      }
      // Advance the customer-visible order projection only on a persisted
      // Vault observation. Quorum assembly and an uncertain wallet send
      // are NOT settlement events and must never advance this field.
      // A Vault getter observation is still unfinalized; the finality
      // verifier is the only component allowed to mark 'finalized'.
      if (effectiveStage === "vault_observed_unfinalized" &&
          ["unverified", "pending"].includes(String(order.settlement_state))) {
        const { data: advanced, error: phaseError } = await admin
          .from("marketplace_v3_mainnet_orders")
          .update({ settlement_state: "observed", updated_at: new Date().toISOString() })
          .eq("id", String(order.id)).eq("network_global_id", -239)
          .eq("marketplace_raw", marketplace).eq("chain_order_id", orderId)
          .in("payment_state", ["observed", "finalized"])
          .in("settlement_state", ["unverified", "pending"])
          .select("id");
        if (phaseError) throw Error("Unable to mirror unfinalized Mainnet settlement state");
        if (advanced?.length !== 1) {
          // Compare-and-set conflict: accept a concurrent valid transition,
          // but never downgrade an already finalized order.
          const latest = await admin.from("marketplace_v3_mainnet_orders")
            .select("payment_state,settlement_state").eq("id", String(order.id))
            .eq("network_global_id", -239).eq("marketplace_raw", marketplace)
            .eq("chain_order_id", orderId).single();
          if (latest.error ||
              !["observed", "finalized"].includes(String(latest.data?.payment_state)) ||
              !["observed", "finalized"].includes(String(latest.data?.settlement_state)))
            throw Error("Concurrent Mainnet settlement state conflict");
        }
      }
      return response(origin, 200, { success: true, order_id: orderId, stage: effectiveStage,
        finalized: false, maySign: false, mayBroadcast: false });
    }
    const select = "id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,nft_item_raw,nft_delivery_state,price_nano,reserve_nano,payment_state,payment_tx_hash,last_observed_at";
    const exactNumeric = (value: unknown): string => {
      if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value).toString(10);
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
      throw Error("Unsafe Mainnet numeric identity from Data API");
    };
    let orders: Array<Record<string, unknown>> = [];
    if (scan) {
      const { data, error } = await admin.from("marketplace_v3_mainnet_orders")
        .select(select).eq("network_global_id", -239).eq("marketplace_raw", marketplace)
        .in("payment_state", ["unverified","observed","finalized"])
        // Keep observed-only deliveries in the recurring mainnet index.
        // They are not finalized, and later payment/settlement reconciliation
        // must not silently stop just because NFT ownership was seen once.
        // The NFT owner getter below still runs only for unverified delivery.
        .in("nft_delivery_state", ["unverified", "observed"])
        .order("last_observed_at", { ascending: true, nullsFirst: true })
        .order("id", { ascending: true }).limit(5);
      if (error) throw Error("Unable to load Mainnet scan candidates");
      orders = data ?? [];
    } else {
      const { data, error } = await admin.from("marketplace_v3_mainnet_orders")
        .select(select).eq("id", String(input.order_id)).eq("network_global_id",-239).eq("marketplace_raw",marketplace).maybeSingle();
      if (error) throw Error("Unable to load Mainnet order");
      if (!data || data.network_global_id !== -239 || data.marketplace_raw !== marketplace) {
        return response(origin, 404, { success: false, error: "Matching Mainnet order not found" });
      }
      if (!["unverified", "observed", "finalized"].includes(String(data.payment_state))) {
        return response(origin, 409, { success: false, error: "Existing payment requires review" });
      }
      if(v4Single){
       if(!reviewActor)throw Error("Missing review actor");
       const {error:auditError}=await admin.from("v4_admin_order_reviews").insert({request_id:input.request_id,actor:reviewActor,order_id:data.id,marketplace_raw:marketplace,reason:String(input.reason).trim()});
       if(auditError)return response(origin,409,{success:false,error:"Review audit unavailable or duplicate request"});
      }
      orders = [data];
    }
    async function recordV4Scan(scanned:number,found:number,persisted:number){
      if(!v4||!scan)return;
      const {error}=await admin.from("v4_observer_scan_status").upsert({marketplace_raw:marketplace,last_success_at:new Date().toISOString(),scanned,found,persisted},{onConflict:"marketplace_raw"});
      // Telemetry must not block the existing observer loop.
      if(error)console.warn("V4 observer scan telemetry unavailable");
    }
    if (orders.length === 0) {
      await recordV4Scan(0,0,0);
      return response(origin, 200, { success: true, scanned: 0, found: 0, persisted: 0,
        maySign: false, mayBroadcast: false });
    }
    const outcomes: Array<{ order_id: string; found: boolean; persisted: boolean }> = [];
    for (const order of orders) {
      if (order.network_global_id !== -239 || order.marketplace_raw !== marketplace ||
          !["unverified","observed","finalized"].includes(String(order.payment_state)) ||
          exactNumeric(order.reserve_nano) !== "200000000" ||
          !/^[1-9][0-9]{0,19}$/.test(exactNumeric(order.chain_product_id)) ||
          !/^[1-9][0-9]{0,19}$/.test(exactNumeric(order.chain_order_id)) ||
          !/^[1-9][0-9]{0,19}$/.test(exactNumeric(order.payment_query_id)) ||
          (typeof order.nft_item_raw !== "string" || !/^0:[0-9a-f]{64}$/.test(order.nft_item_raw)) ||
          (typeof order.buyer_wallet_raw !== "string" || !/^0:[0-9a-f]{64}$/.test(order.buyer_wallet_raw)) ||
          !["unverified","observed","finalized","bounced","manual_review"].includes(String(order.nft_delivery_state)) ||
          (order.payment_state === "unverified" && order.payment_tx_hash !== null) ||
          (["observed","finalized"].includes(String(order.payment_state)) &&
           !/^[0-9a-f]{64}$/.test(String(order.payment_tx_hash)))) {
        throw Error("Mainnet order identity mismatch");
      }
      const chainProductId = exactNumeric(order.chain_product_id);
    const headers = { "Accept": "application/json", "X-API-Key": key };
    async function getter(method: string): Promise<string> {
      const rpc = await fetch("https://toncenter.com/api/v3/runGetMethod", {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          address: marketplace, method,
          stack: [{ type: "num", value: chainProductId }],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!rpc.ok) throw Error("Mainnet chain getter unavailable");
      const payload: unknown = await rpc.json();
      const stack = extractV3TestnetGetterStack(payload as Record<string, unknown>, 8);
      if (stack.length !== 1) throw Error("Unexpected chain getter stack");
      return chainNumber(stack[0]);
    }
    const [orderId, status] = await Promise.all([
      getter("orderIdForProductV2"), getter("productStatusV2"),
    ]);
    const txUrl = new URL("https://toncenter.com/api/v3/transactions");
    txUrl.searchParams.set("account", marketplace);
    txUrl.searchParams.set("limit", "100");
    txUrl.searchParams.set("sort", "desc");
    // Reconcile an indexed payment by immutable hash rather than repeatedly
    // scanning only the newest 100 transactions. This survives high volume.
    if (["observed","finalized"].includes(String(order.payment_state))) {
      txUrl.searchParams.set("hash", String(order.payment_tx_hash));
    }
    const txResponse = await fetch(txUrl, { headers, signal: AbortSignal.timeout(10000) });
    if (!txResponse.ok) throw Error("Mainnet transactions unavailable");
    const page: unknown = await txResponse.json();
    if (!page || typeof page !== "object" || !Array.isArray((page as { transactions?: unknown }).transactions) ||
        (page as { transactions: unknown[] }).transactions.length > 100) {
      throw Error("Invalid Mainnet transaction page");
    }
    // Resolve omitted parent transaction hashes using the same strict
    // message binding as the production purchase indexer.
    for (const value of (page as { transactions: unknown[] }).transactions) {
      const tx = value as { in_msg?: { hash?: string; opcode?: string; source?: string; in_msg_tx_hash?: string } };
      const msg = tx?.in_msg;
      if (!msg || msg.in_msg_tx_hash || !(msg.opcode?.toLowerCase()==="0x71b00100"||(v4&&msg.opcode?.toLowerCase()==="0x71b0020d")) ||
          typeof msg.hash !== "string" || typeof msg.source !== "string") continue;
      const parentUrl = new URL("https://toncenter.com/api/v3/transactionsByMessage");
      parentUrl.searchParams.set("msg_hash", msg.hash);
      parentUrl.searchParams.set("direction", "out");
      const parentResponse = await fetch(parentUrl, { headers, redirect: "error", signal: AbortSignal.timeout(9000) });
      if (!parentResponse.ok) throw Error("Mainnet parent lookup unavailable");
      const parents = await parentResponse.json();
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
    const evidence = reconcileV3MainnetPurchaseObservation(
      (page as { transactions: unknown[] }).transactions,
      {
        network: "-239", marketplaceRaw: marketplace,allowV4Signed:v4,
        orderId: exactNumeric(order.chain_order_id), productId: exactNumeric(order.chain_product_id),
        paymentQueryId: exactNumeric(order.payment_query_id), buyerRaw: String(order.buyer_wallet_raw),
        priceNano: exactNumeric(order.price_nano), reserveNano: exactNumeric(order.reserve_nano) as "200000000",
        onChainOrderIdForProduct: orderId, onChainProductStatus: status,
      },
    );
    if (evidence) {
    if (["observed","finalized"].includes(String(order.payment_state)) &&
        order.payment_tx_hash !== evidence.paymentTxHash) {
      throw Error("Observed Mainnet payment transaction mismatch");
    }
    const { error: insertError } = await admin.from("marketplace_v3_mainnet_receipts").insert({
      order_id: order.id, evidence_kind: "payment_inbound",
      account_raw: marketplace, tx_hash: evidence.paymentTxHash,
      message_hash: evidence.inboundMessageHash, lt: evidence.transactionLt,
      query_id: evidence.paymentQueryId,
      amount_nano: (BigInt(evidence.priceNano) + 200000000n).toString(),
      tx_success: true, recipient_finalized: false, block_seqno: evidence.blockSeqno,
    });
    if (insertError && insertError.code !== "23505") throw Error("Could not persist Mainnet receipt");
    // Preserve only the unfinalized observed phase. Never infer finality
    // or delivery from a TON Center transaction page.
    if (order.payment_state === "unverified") {
      const { data: updated, error: phaseError } = await admin.from("marketplace_v3_mainnet_orders")
        .update({
          payment_state: "observed",
          payment_tx_hash: evidence.paymentTxHash,
          updated_at: new Date().toISOString(),
        }).eq("id", String(order.id))
        .eq("network_global_id", -239).eq("payment_state", "unverified")
        .is("payment_tx_hash", null).select("id");
      if (phaseError) throw Error("Unable to preserve Mainnet observed payment phase");
      if (updated?.length === 0) {
        const reread = await admin.from("marketplace_v3_mainnet_orders")
          .select("payment_state,payment_tx_hash").eq("id", String(order.id)).single();
        if (reread.error ||
            !["observed", "finalized"].includes(String(reread.data?.payment_state)) ||
            reread.data?.payment_tx_hash !== evidence.paymentTxHash) {
          throw Error("Concurrent Mainnet payment state conflict");
        }
      }
    }
    // When the purchased NFT is now owned by this exact indexed buyer,
    // mirror delivery as *observed* only. Neither a Marketplace status of 5
    // nor a successful NFT getter is Masterchain finality or payout evidence.
    if (["3", "5"].includes(status) && order.nft_delivery_state === "unverified") {
      const nftResponse = await fetch("https://toncenter.com/api/v3/runGetMethod", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          address: String(order.nft_item_raw), method: "get_nft_data", stack: [],
        }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!nftResponse.ok) throw Error("Mainnet NFT owner getter unavailable");
      const nftPayload: unknown = await nftResponse.json();
      const nftStack = extractV3TestnetGetterStack(nftPayload as Record<string, unknown>, 8);
      if (nftStack.length !== 5) throw Error("Invalid Mainnet NFT getter stack");
      const init = nftStack[0] as {type?: unknown; value?: unknown};
      const owner = nftStack[3] as {type?: unknown; cell?: unknown; value?: unknown};
      const encoded = owner?.cell ?? owner?.value;
      if (init?.type !== "num" || !["-1","-0x1"].includes(String(init.value)) ||
          (owner?.type !== "slice" && owner?.type !== "cell") || typeof encoded !== "string" ||
          encoded.length > 4096 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
        throw Error("Uninitialized or invalid Mainnet NFT owner");
      }
      const ownerSlice = Cell.fromBase64(encoded).beginParse();
      const nftOwner = ownerSlice.loadAddress();
      if (ownerSlice.remainingBits !== 0 || ownerSlice.remainingRefs !== 0 ||
          nftOwner.workChain !== 0) throw Error("Malformed Mainnet NFT owner");
      if (nftOwner.toRawString().toLowerCase() === order.buyer_wallet_raw) {
        const { data: delivered, error: deliveryError } = await admin.from("marketplace_v3_mainnet_orders")
          .update({ nft_delivery_state: "observed", updated_at: new Date().toISOString() })
          .eq("id", String(order.id))
          .eq("network_global_id", -239)
          .eq("marketplace_raw", marketplace)
          .eq("buyer_wallet_raw", order.buyer_wallet_raw)
          .eq("nft_item_raw", order.nft_item_raw)
          .in("payment_state", ["observed","finalized"])
          .eq("payment_tx_hash", evidence.paymentTxHash)
          .eq("nft_delivery_state", "unverified")
          .select("id");
        if (deliveryError) throw Error("Unable to mirror observed Mainnet NFT delivery");
        if (delivered?.length === 0) {
          const latest = await admin.from("marketplace_v3_mainnet_orders")
            .select("payment_state,payment_tx_hash,nft_delivery_state")
            .eq("id", String(order.id)).single();
          if (latest.error || latest.data?.payment_tx_hash !== evidence.paymentTxHash ||
              !["observed","finalized"].includes(String(latest.data?.payment_state)) ||
              !["observed","finalized"].includes(String(latest.data?.nft_delivery_state))) {
            throw Error("Concurrent Mainnet NFT delivery state conflict");
          }
        }
      }
    }
    // Only independently authenticated finality evidence may advance observed
    // states to finalized or mark the catalog sale as completed.
      outcomes.push({ order_id: String(order.id), found: true, persisted: !insertError });
    } else {
      outcomes.push({ order_id: String(order.id), found: false, persisted: false });
    }
    if (scan) {
      // Rotate pending observations; never change payment or settlement state.
      const { error } = await admin.from("marketplace_v3_mainnet_orders")
        .update({ last_observed_at: new Date().toISOString() })
        .eq("id", String(order.id)).eq("network_global_id", -239)
        .eq("marketplace_raw", marketplace);
      if (error) throw Error("Unable to advance read-only scan cursor");
    }
    }
    await recordV4Scan(outcomes.length,outcomes.filter(o=>o.found).length,outcomes.filter(o=>o.persisted).length);
    return response(origin, 200, {
      success: true, scanned: outcomes.length,
      found: outcomes.filter(o => o.found).length,
      persisted: outcomes.filter(o => o.persisted).length,
      pageLimited: true, maySign: false, mayBroadcast: false,
      state: "observed_unfinalized", outcomes,
    });
  } catch {
    return response(origin, 502, { success: false, error: "Mainnet reconciliation unavailable or evidence inconsistent" });
  }
});
