// S09 customer-facing Mainnet V3 order status. No client-supplied payment
// assertion, signing, broadcast or state mutation. Only chain-indexed rows.
import { Address } from "npm:@ton/core@0.63.1";
import {fixedBuyerAdmissionKey} from "../_shared/fixed-buyer-wallet.ts";
import { getV4MainnetBinding } from "../_shared/marketplace-v4-release.ts";

import type { createClient } from "npm:@supabase/supabase-js@2.118.0";

const ORIGINS = new Set(["https://ton-marketplace-cvj.pages.dev", "https://freegment.com", "http://localhost:5173"]);
function allowedOrigin(value: string): boolean {
  if (ORIGINS.has(value)) return true;
  try {
    const url = new URL(value);
    const suffix = ".ton-marketplace-cvj.pages.dev";
    const label = url.hostname.endsWith(suffix)
      ? url.hostname.slice(0, -suffix.length) : "";
    return url.protocol === "https:" && url.port === "" &&
      url.username === "" && url.password === "" &&
      url.pathname === "/" && /^[a-z0-9-]+$/.test(label);
  } catch { return false; }
}
function respond(origin: string, status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status, headers: {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization,apikey,x-client-info,content-type",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Cache-Control": "no-store", "Vary": "Origin",
  } });
}
const MAX_UINT64 = 18446744073709551615n;
type ProjectionRow=Record<string,unknown>;
function projectionRow(value:unknown):value is ProjectionRow {
 return value!==null&&typeof value==="object"&&!Array.isArray(value);
}
const rowUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function createOrderStatusHandler(ports:{env:(key:string)=>string|undefined;client:typeof createClient;now:()=>number}){
 const {env,client,now}=ports;
 return async (req: Request):Promise<Response> => {
  const origin = req.headers.get("origin") ?? "";
  if (!origin || !allowedOrigin(origin)) return new Response("Forbidden", { status: 403 });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization,apikey,x-client-info,content-type",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Cache-Control": "no-store", "Vary": "Origin",
  } });
  if (req.method !== "POST") return respond(origin, 405, { success: false });
  try {
    const configured = env("V3_MAINNET_MARKETPLACE_ADDRESS");
    const url = env("SUPABASE_URL");
    let service = "";
    try {
      const secretKeys = JSON.parse(env("SUPABASE_SECRET_KEYS") ?? "null");
      if (secretKeys && typeof secretKeys === "object" &&
          !Array.isArray(secretKeys) && typeof secretKeys.default === "string") {
        service = secretKeys.default.trim();
      }
    } catch { /* Legacy key fallback only; never log credentials. */ }
    if (!service) service = env("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";
    if (service.length < 20 || service.length > 512) service = "";
    if (!configured || !url || !service || !/^[EU]Q[A-Za-z0-9_-]{46}$/.test(configured) ||
        Address.parseFriendly(configured).isTestOnly) {
      return respond(origin, 503, { success: false, error: "Mainnet order status is not configured" });
    }
    const input: unknown = await req.json();
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return respond(origin, 400, { success: false });
    }
    const body = input as Record<string, unknown>;
    if (Object.keys(body).length !== 3 || typeof body.product_id !== "string" ||
        typeof body.marketplace_address !== "string" ||
        typeof body.buyer_address !== "string" || body.buyer_address.length > 128 ||
        !/^[1-9][0-9]{0,19}$/.test(body.product_id) ||
        BigInt(body.product_id) > MAX_UINT64 ||
        body.marketplace_address.length > 128) {
      return respond(origin, 400, { success: false });
    }
    // A historical read must select the original contract namespace, never the current product number alone.
    const expected = Address.parse(body.marketplace_address);
    const current = Address.parse(configured);
    const historical = Address.parse("EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v");
    const binding=getV4MainnetBinding();
    const pinnedV3 = Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
    // The two accepted V3 namespaces always use the atomic path, even if a
    // bad V4 binding were to overlap them. Do not accept an arbitrary config.
    const v4=!!binding&&expected.equals(Address.parse(binding.marketplace))&&!expected.equals(pinnedV3)&&!expected.equals(historical);
    if (!(expected.equals(current)&&expected.equals(pinnedV3)) && !expected.equals(historical) && !v4) {
      return respond(origin, 404, { success: false });
    }
    // This is a display-only query. A supplied wallet address is not a proof
    // of wallet ownership and must never authorize settlement or transfers.
    // Match the indexed buyer to avoid returning unrelated orders in ordinary
    // product-page browsing. No service-role fields are exposed.
    const buyer = Address.parse(body.buyer_address);
    if (buyer.workChain !== 0) return respond(origin, 400, { success: false });
    const buyerRaw = buyer.toRawString().toLowerCase();
    const admin = client(url, service, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token=req.headers.get("authorization")??"";
    if(!/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(token))return respond(origin,401,{success:false});
    let observedAdmission:string|null=null;
    async function buyerAdmitted(){
      const {data:u,error:ue}=await admin.auth.getUser(token.slice(7));
      if(ue||!u.user?.id||u.user.is_anonymous!==true)return false;
      const {data:c,error:ce}=await admin.auth.getClaims(token.slice(7));
      if(ce||!c?.claims)return false;
      const {data:proof,error:pe}=await admin.rpc("get_current_ton_wallet_identity",{p_auth_user_id:u.user.id});
      const key=pe?null:fixedBuyerAdmissionKey(u.user,c.claims,proof,buyerRaw,x=>Address.parse(x).toRawString().toLowerCase(),now());
      if(!key||observedAdmission!==null&&key!==observedAdmission)return false;
      observedAdmission=key;return true;
    }
    if(!await buyerAdmitted())return respond(origin,403,{success:false});
    let data:ProjectionRow|null=null;
    let atomicSnapshot:ProjectionRow|null=null;
    let admittedActor:string|null=null;
    // V3 never falls back to direct service-role table reads. The RPC owns
    // the native session/proof/intent/order/progress/receipt transaction.
    if(!v4){
      const [a,s,level,exp,wallet,w,revision,expiry]=JSON.parse(observedAdmission!);
      admittedActor=a;
      const {data:snapshot,error}=await admin.rpc("w03_v3_order_status_snapshot",{
        a,s,level,token_exp:new Date(exp*1000).toISOString(),w,wallet,revision,expiry,
        market:expected.toRawString().toLowerCase(),product:body.product_id
      });
      if(error||!projectionRow(snapshot))throw Error("Atomic V3 projection unavailable");
      if(snapshot.outcome==="denied"&&Object.keys(snapshot).length===1)
        return respond(origin,403,{success:false});
      if(snapshot.outcome==="not_found"&&Object.keys(snapshot).length===1){
        data=null;
      }else if(snapshot.outcome==="found"&&Object.keys(snapshot).length===5&&
          projectionRow(snapshot.order)&&projectionRow(snapshot.intent)&&
          (snapshot.progress===null||projectionRow(snapshot.progress))&&
          Array.isArray(snapshot.receipts)&&snapshot.receipts.length<=32&&snapshot.receipts.every(projectionRow)){
        if(snapshot.intent.requester_id!==admittedActor)
          throw Error("Atomic V3 requester mismatch");
        atomicSnapshot=snapshot;data=snapshot.order;
      }else throw Error("Malformed atomic V3 projection");
    }else{
      // Existing V4 status path: separately scoped, not covered by W03-B3-Read.
      const { data: legacyOrder, error } = await admin.from("marketplace_v3_mainnet_orders")
        .select("id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,price_nano,reserve_nano,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,payment_tx_hash,nft_delivery_tx_hash,payment_state,nft_delivery_state,reserve_state,settlement_state,updated_at")
        .eq("network_global_id", -239)
        .eq("marketplace_raw", expected.toRawString().toLowerCase())
        .eq("chain_product_id", body.product_id)
        .eq("buyer_wallet_raw", buyerRaw)
        .maybeSingle();
      if (error) throw Error("Order projection unavailable");
      data=legacyOrder;
    }
    if (!data){
      if(!await buyerAdmitted())return respond(origin,403,{success:false});
      return respond(origin,200,{success:true,network:"mainnet",found:false,product_id:body.product_id,buyer_wallet_raw:buyerRaw,marketplace_raw:expected.toRawString().toLowerCase(),maySign:false,mayBroadcast:false});
    }
    const exactNumeric = (value: unknown): string => {
      if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) return BigInt(value).toString(10);
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
      throw Error("Unsafe Mainnet numeric identity from Data API");
    };
    if (typeof data.id!=="string"||!rowUuid.test(data.id)||
        data.network_global_id !== -239 ||
        data.marketplace_raw !== expected.toRawString().toLowerCase() ||
        data.buyer_wallet_raw !== buyerRaw ||
        exactNumeric(data.chain_product_id) !== body.product_id ||
        !/^[1-9][0-9]{0,19}$/.test(exactNumeric(data.chain_order_id)) || BigInt(exactNumeric(data.chain_order_id))>MAX_UINT64 ||
        !["unverified","observed","finalized","rejected","manual_review"].includes(String(data.payment_state)) ||
        !["unverified","observed","finalized","bounced","manual_review"].includes(String(data.nft_delivery_state)) ||
        !["unverified","allocated","in_flight","refunded","settled","manual_review"].includes(String(data.reserve_state)) ||
        !["unverified","pending","observed","finalized","manual_review"].includes(String(data.settlement_state))) {
      throw Error("Inconsistent Mainnet order projection");
    }
    // Every new S09 order shown to customers must be tied to one immutable
    // server purchase intent, which the on-chain indexer matched before
    // inserting any payment receipt. This is an identity linkage only.
    let intent:ProjectionRow;
    if(!v4){
      if(!atomicSnapshot||!projectionRow(atomicSnapshot.intent))throw Error("Atomic V3 intent unavailable");
      intent=atomicSnapshot.intent;
    }else{
      const {data:intents,error:intentError}=await admin
        .from("marketplace_v3_mainnet_purchase_intents")
        .select("id,network_global_id,marketplace_raw,chain_product_id,buyer_wallet_raw,payment_query_id,price_nano,reserve_nano,state,bound_order_id")
        .eq("bound_order_id",String(data.id)).limit(2);
      if(intentError||!intents||intents.length!==1)throw Error("Mainnet purchase intent binding missing");
      intent=intents[0];
    }
    if(typeof intent.id!=="string"||!rowUuid.test(intent.id)||intent.state!=="observed"||intent.network_global_id!==-239||
       intent.marketplace_raw!==expected.toRawString().toLowerCase()||
       exactNumeric(intent.chain_product_id)!==body.product_id||
       exactNumeric(intent.payment_query_id)!==exactNumeric(data.payment_query_id)||
       exactNumeric(intent.price_nano)!==exactNumeric(data.price_nano)||
       exactNumeric(intent.reserve_nano)!==exactNumeric(data.reserve_nano)||
       intent.buyer_wallet_raw!==buyerRaw||
       intent.bound_order_id!==data.id)
      throw Error("Mainnet purchase intent/order identity mismatch");
    // The separate settlement projection only reports operator-observed
    // process progress. It is not cryptographic chain finality.
    let preparation:ProjectionRow|null;
    if(!v4){
      preparation=atomicSnapshot!.progress as ProjectionRow|null;
    }else{
      const { data: legacyPreparation, error: prepError } = await admin
        .from("marketplace_v3_mainnet_settlement_progress")
        .select("network_global_id,marketplace_raw,chain_order_id,stage,statement_hash,observed_at")
        .eq("network_global_id", -239)
        .eq("marketplace_raw", expected.toRawString().toLowerCase())
        .eq("chain_order_id", exactNumeric(data.chain_order_id))
        .maybeSingle();
      if (prepError) throw Error("Settlement progress projection unavailable");
      preparation=legacyPreparation;
    }
    if (preparation &&
        (preparation.network_global_id !== -239 ||
         preparation.marketplace_raw !== expected.toRawString().toLowerCase() ||
         exactNumeric(preparation.chain_order_id) !== exactNumeric(data.chain_order_id) ||
         !["quorum_assembled","prepared_only","submission_uncertain","vault_observed_unfinalized"].includes(String(preparation.stage)) ||
         !/^[0-9a-f]{64}$/.test(String(preparation.statement_hash)))) {
      throw Error("Inconsistent Mainnet settlement progress");
    }
    // A worker's Vault observation is unfinalized and cannot be reported
    // as a settled buyer order. Confirm both projections agree before
    // displaying a completed state. Never infer finality from this table.
    if (data.settlement_state === "observed" &&
        preparation?.stage !== "vault_observed_unfinalized") {
      throw Error("Unmatched Mainnet settlement observation");
    }
    if (data.settlement_state === "finalized" &&
        (data.payment_state !== "finalized" ||
         data.nft_delivery_state !== "finalized" ||
         data.reserve_state !== "refunded")) {
      throw Error("Incomplete Mainnet settlement finality");
    }
    // A reserve marked "settled" can describe internal accounting, not a
    // buyer refund. Never report the full purchase complete until the
    // buyer's 0.2 TON refund has independent receipt finality.
    const completed = data.payment_state === "finalized" &&
      data.nft_delivery_state === "finalized" &&
      data.settlement_state === "finalized" &&
      data.reserve_state === "refunded";
    if (completed) {
      // The order projection is not proof by itself. A separately audited
      // verifier must persist independently authenticated recipient receipts
      // before a buyer can see a completed order. This endpoint never
      // changes receipt flags, invokes the signer or authorizes a transfer.
      const treasuryAddress = v4?binding!.treasury:env("V3_MAINNET_TREASURY_ADDRESS");
      if (!treasuryAddress) throw Error("Mainnet treasury identity unavailable");
      const treasury = Address.parse(treasuryAddress);
      if (treasury.workChain !== 0 ||
          !/^0:[0-9a-f]{64}$/.test(String(data.seller_wallet_raw)) ||
          !/^0:[0-9a-f]{64}$/.test(String(data.nft_item_raw)) ||
          !/^[0-9a-f]{64}$/.test(String(data.payment_tx_hash)) ||
          !/^[0-9a-f]{64}$/.test(String(data.nft_delivery_tx_hash))) {
        throw Error("Incomplete finalized Mainnet order identity");
      }
      const requiredAccounts = new Map<string, string>([
        ["payment_inbound", expected.toRawString().toLowerCase()],
        ["nft_delivery", String(data.nft_item_raw)],
        ["reserve_refund_receipt", buyerRaw],
        ["seller_payout", String(data.seller_wallet_raw)],
        ["platform_payout", treasury.toRawString().toLowerCase()],
      ]);
      let receipts:ProjectionRow[];
      if(!v4){
        receipts=atomicSnapshot!.receipts as ProjectionRow[];
      }else{
        const { data: legacyReceipts, error: receiptsError } = await admin
          .from("marketplace_v3_mainnet_receipts")
          .select("evidence_kind,account_raw,tx_hash,message_hash,lt,amount_nano,tx_success,recipient_finalized,block_seqno")
          .eq("order_id", String(data.id))
          .in("evidence_kind", Array.from(requiredAccounts.keys()))
          .limit(32);
        if (receiptsError || !legacyReceipts) throw Error("Finalized Mainnet receipts unavailable");
        receipts=legacyReceipts;
      }
      const uniqueTransactions = new Set<string>();
      for (const [kind, account] of requiredAccounts) {
        const matches = receipts.filter(item => item.evidence_kind === kind);
        if (matches.length !== 1) throw Error("Missing or ambiguous Mainnet finality receipt");
        const receipt = matches[0];
        const lt = exactNumeric(receipt.lt);
        const tx = account + ":" + String(receipt.tx_hash) + ":" + lt;
        const refundAmount = kind === "reserve_refund_receipt"
          ? BigInt(exactNumeric(receipt.amount_nano)) : null;
        if ((refundAmount !== null && (refundAmount <= 0n || refundAmount > 200000000n)) ||
            receipt.account_raw !== account ||
            !/^[0-9a-f]{64}$/.test(String(receipt.tx_hash)) ||
            !/^[0-9a-f]{64}$/.test(String(receipt.message_hash)) ||
            !/^[1-9][0-9]*$/.test(lt) ||
            typeof receipt.block_seqno !== "number" || !Number.isSafeInteger(receipt.block_seqno) || receipt.block_seqno < 1 ||
            receipt.tx_success !== true || receipt.recipient_finalized !== true ||
            uniqueTransactions.has(tx) ||
            (kind === "payment_inbound" && receipt.tx_hash !== data.payment_tx_hash) ||
            (kind === "nft_delivery" && receipt.tx_hash !== data.nft_delivery_tx_hash)) {
          throw Error("Unverified or conflicting Mainnet finality receipt");
        }
        uniqueTransactions.add(tx);
      }
      // The persisted recipient_finalized flag is evidence provenance
      // supplied by the trusted verifier, not cryptographic proof performed
      // in this read-only HTTP handler. No verifier => no completed order.
    }
    if(!await buyerAdmitted())return respond(origin,403,{success:false});
    return respond(origin, 200, {
      success: true, network: "mainnet", found: true,buyer_wallet_raw:buyerRaw,marketplace_raw:expected.toRawString().toLowerCase(),
      order_id: exactNumeric(data.chain_order_id), product_id: body.product_id,
      intent_id: intent.id,
      payment_state: data.payment_state, nft_delivery_state: data.nft_delivery_state,
      reserve_state: data.reserve_state, settlement_state: data.settlement_state,
      completed, settlement_progress: preparation?.stage ?? null,
      settlement_statement_hash: preparation?.statement_hash ?? null,
      settlement_progress_observed_at: preparation?.observed_at ?? null,
      // Settlement progress cannot mark the chain transaction finalized.
      updated_at: data.updated_at, maySign: false, mayBroadcast: false,
      // This status mirrors the server's last observation. The client cannot
      // finalize payments, release escrow or instruct settlement through it.
    });
  } catch {
    return respond(origin, 502, { success: false, error: "Mainnet order status unavailable" });
  }
 };
}
