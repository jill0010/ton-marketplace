import {tonProviders,resolvePremiumUsdtSenderWallet,discoverTonInvoice} from "../_shared/v4-premium-ton-proof.ts";
import { tronProviders } from "../_shared/v4-premium-tron-proof.ts";
import QRCode from "npm:qrcode@1.5.4";
import { findPremiumStablecoinRoute } from "../_shared/v4-premium-stablecoin-routes.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev", "https://freegment.com",
  "http://localhost:5173",
]);
const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
});
function reply(data: Record<string, unknown>, status: number, origin: string) {
  return Response.json(data, { status, headers: cors(origin) });
}
function serviceKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  return keys.default as string | undefined;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.has(origin)) return new Response("Forbidden", { status: 403 });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply({ success: false, error: "Method not allowed" }, 405, origin);

  try {
    const token = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return reply({ success: false, error: "Authentication required" }, 401, origin);
    const url = Deno.env.get("SUPABASE_URL");
    const publishable = Deno.env.get("SUPABASE_ANON_KEY") ??
      JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
    const secret = serviceKey();
    if (!url || !publishable || !secret) return reply({ success: false, error: "Checkout service is not configured" }, 503, origin);

    const auth = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData.user || authData.user.is_anonymous !== true) {
      return reply({ success: false, error: "A valid anonymous buyer session is required" }, 401, origin);
    }

    const body = await req.json();
    // New checkout is TON-only. Keep historical network verification code and data intact.
    if(body?.currency!=="USDT"||body?.network!=="TON")return reply({success:false,code:"PAYMENT_ROUTE_RETIRED",error:"Payment route retired; only USDT-TON is supported for new checkout"},410,origin);
    const planId = body?.plan_id;
    const username = typeof body?.recipient_username === "string" ? body.recipient_username.trim().replace(/^@+/, "") : "";
    if (!["quarter", "half-year", "year"].includes(planId)) {
      return reply({ success: false, error: "Invalid Premium plan" }, 400, origin);
    }
    if (username.length < 4 || username.length > 32 || !/^[A-Za-z][A-Za-z0-9_]*$/.test(username)) {
      return reply({ success: false, error: "请输入有效的 Telegram 用户名（4–32 位，字母开头，可包含数字和下划线）。" }, 400, origin);
    }

    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const {data:identityRows,error:identityError}=await admin.rpc("get_current_ton_wallet_identity",{p_auth_user_id:authData.user.id});
    const identity=Array.isArray(identityRows)&&identityRows.length===1?identityRows[0]:null;
    const proofExpiry=Date.parse(identity?.proof_expires_at??"");
    const verifiedAt=Date.parse(identity?.verified_at??"");
    const validIdentity=!identityError&&identity?.network==="-239"&&typeof identity.wallet_address==="string"&&/^0:[a-fA-F0-9]{64}$/.test(identity.wallet_address)&&Number.isFinite(proofExpiry)&&proofExpiry>Date.now()&&Number.isFinite(verifiedAt)&&verifiedAt<=Date.now()+30000;
    if(!validIdentity)return reply({success:false,code:"WALLET_NOT_VERIFIED",error:"Verify your TON Mainnet wallet before placing a Premium order"},403,origin);
    const wallet=identity;
    const route = findPremiumStablecoinRoute(body?.currency, body?.network);
    const requestId = body?.request_id;
    if (!route || typeof requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      return reply({success:false,error:"Invalid payment route or request ID"},400,origin);
    }
    // Keep this independent of the database switch until a real observer is integrated.
    const publicReleased=Deno.env.get("V4_PREMIUM_STABLECOIN_RELEASED")==="true";
    const acceptance=!publicReleased&&Deno.env.get("V4_PREMIUM_ACCEPTANCE_ENABLED")==="true";
    if ((!publicReleased&&!acceptance) || Deno.env.get("V4_PREMIUM_AUTO_SCAN_ENABLED") !== "true") {
      return reply({success:false,error:"Stablecoin checkout is not released"},503,origin);
    }
    if(route.network==="TON"){
      // Reject legacy clients before allocating or returning a payable invoice.
      if(body?.wallet_payment!=="jetton-v1")return reply({success:false,code:"WALLET_CHECKOUT_REQUIRED",error:"Refresh the page: USDT-TON requires wallet payment, not an address QR code"},409,origin);
      if(Deno.env.get("V4_PREMIUM_TON_VERIFY_ENABLED")!=="true"||Deno.env.get("V4_PREMIUM_AUTO_SCAN_ENABLED")!=="true")return reply({success:false,error:"TON verification not released"},503,origin);
      tonProviders();
    }else if(route.network==="TRX"){
      if(Deno.env.get("V4_PREMIUM_TRON_VERIFY_ENABLED")!=="true")return reply({success:false,error:"TRON verification not released"},503,origin);
      tronProviders();
    }else if(Deno.env.get("V4_PREMIUM_EVM_VERIFY_ENABLED")!=="true")return reply({success:false,error:"EVM verification not released"},503,origin);
    const {data:bound,error:bindingError}=await admin.from("v4_premium_stablecoin_routes").select("receiver,token_identifier,enabled,observer_ready").eq("currency",route.currency).eq("network",route.network).maybeSingle();
    if(bindingError||!bound||bound.receiver!==route.receiver||bound.token_identifier!==route.token_identifier||(acceptance?(bound.enabled!==false||bound.observer_ready!==false):(bound.enabled!==true||bound.observer_ready!==true)))return reply({success:false,error:"Payment route unavailable"},503,origin);
    const resumeId=body?.resume_invoice_id;
    // Discovery is read-only. A separate explicit resume request is required
    // before returning a wallet-payment payload. No new invoice is allocated.
    if(acceptance&&route.currency==="USDT"&&route.network==="TON"&&resumeId===undefined){
      const {data:permit,error:pe}=await admin.from("v4_premium_acceptance_permit").select("invoice_id,buyer_wallet,recipient_username,plan_id,currency,network,authorized_until,consumed_at").eq("singleton",true).maybeSingle();
      if(pe)return reply({success:false,code:"INVOICE_LOOKUP_UNAVAILABLE",error:"Unable to check existing order"},503,origin);
      if(permit?.invoice_id&&permit.consumed_at&&Date.parse(permit.authorized_until)>Date.now()&&permit.buyer_wallet===wallet.wallet_address.toLowerCase()&&permit.recipient_username===username&&permit.plan_id===planId&&permit.currency===route.currency&&permit.network===route.network){
        const {data:i,error:ie}=await admin.from("v4_premium_stablecoin_invoices").select("id,buyer_wallet,recipient_username,plan_id,currency,network,receiver,token_identifier,expires_at").eq("id",permit.invoice_id).eq("user_id",authData.user.id).maybeSingle();
        const {data:receipt,error:re}=await admin.from("v4_premium_stablecoin_receipts").select("invoice_id").eq("invoice_id",permit.invoice_id).maybeSingle();
        if(ie||re||!i||receipt||i.buyer_wallet!==wallet.wallet_address.toLowerCase()||i.recipient_username!==username||i.plan_id!==planId||i.currency!==route.currency||i.network!==route.network||i.receiver!==route.receiver||i.token_identifier!==route.token_identifier||Date.parse(i.expires_at)<=Date.now()+30000)
          return reply({success:false,code:"CONTROLLED_RESUME_DENIED",error:"Existing invoice unavailable, expired or paid; check history"},409,origin);
        return reply({success:false,code:"CONTROLLED_INVOICE_EXISTS",error:"An existing controlled order requires explicit resume confirmation",resumeInvoiceId:i.id},409,origin);
      }
    }
    // Resume only the current controlled invoice, never an earlier permit's invoice.
    if(acceptance&&resumeId!==undefined){
      const {data:permit,error:permitError}=await admin.from("v4_premium_acceptance_permit").select("invoice_id,buyer_wallet,recipient_username,plan_id,currency,network,authorized_until,consumed_at").eq("singleton",true).maybeSingle();
      if(permitError||!permit||permit.invoice_id!==resumeId||!permit.consumed_at||Date.parse(permit.authorized_until)<=Date.now()||permit.buyer_wallet!==wallet.wallet_address.toLowerCase()||permit.recipient_username!==username||permit.plan_id!==planId||permit.currency!==route.currency||permit.network!==route.network)
        return reply({success:false,code:"CONTROLLED_RESUME_DENIED",error:"Controlled invoice is not bound to the current permit"},409,origin);
    }
    if(resumeId!==undefined&&(route.network!=="TON"||route.currency!=="USDT"||typeof resumeId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resumeId)))return reply({success:false,error:"Invalid existing invoice"},400,origin);
    const tonWallet=route.network==="TON"?await resolvePremiumUsdtSenderWallet(wallet.wallet_address):null;
    let invoice;
    if(resumeId){
      const {data:i,error:ie}=await admin.from("v4_premium_stablecoin_invoices").select("id,user_id,buyer_wallet,recipient_username,plan_id,currency,network,receiver,token_identifier,amount_micros,created_at,expires_at").eq("id",resumeId).eq("user_id",authData.user.id).maybeSingle();
      if(ie||!i||i.buyer_wallet!==wallet.wallet_address.toLowerCase()||i.recipient_username!==username||i.plan_id!==planId||i.currency!==route.currency||i.network!==route.network||i.receiver!==route.receiver||i.token_identifier!==route.token_identifier||Date.parse(i.expires_at)<=Date.now()+30000)return reply({success:false,error:"Existing invoice unavailable or expired; check history before paying"},409,origin);
      const {data:receipt,error:re}=await admin.from("v4_premium_stablecoin_receipts").select("invoice_id").eq("invoice_id",i.id).maybeSingle();
      if(re||receipt)return reply({success:false,error:"Existing invoice may already be paid; check history"},409,origin);
      const n=BigInt(i.amount_micros);invoice={...i,amount_text:String(n/1000000n)+"."+String(n%1000000n).padStart(6,"0")};
    }else{
      const {data,error} = await admin.rpc("v4_create_premium_invoice_core", {
        p_user_id:authData.user.id,p_request_id:requestId,p_buyer_wallet:wallet.wallet_address.toLowerCase(),
        p_plan_id:planId,p_recipient:username,p_currency:route.currency,p_network:route.network,p_receiver:route.receiver,p_acceptance:acceptance,p_token_identifier:route.token_identifier
      });
      if(error || !data){
        if(acceptance&&error?.message==="acceptance permit already consumed"){
          const {data:permit,error:pe}=await admin.from("v4_premium_acceptance_permit").select("invoice_id,buyer_wallet,recipient_username,plan_id,currency,network,authorized_until").eq("singleton",true).maybeSingle();
          if(!pe&&permit?.invoice_id&&permit.buyer_wallet===wallet.wallet_address.toLowerCase()&&permit.recipient_username===username&&permit.plan_id===planId&&permit.currency===route.currency&&permit.network===route.network&&Date.parse(permit.authorized_until)>Date.now())
            return reply({success:false,code:"CONTROLLED_INVOICE_EXISTS",error:"A controlled invoice already exists. Check transaction history before any further payment."},409,origin);
        }
        return reply({success:false,code:"INVOICE_CREATION_UNCONFIRMED",error:"Unable to confirm invoice creation. Check transaction history before retrying."},409,origin);
      }
      invoice=Array.isArray(data)?data[0]:data;
    }
    if(!invoice || invoice.receiver!==route.receiver || invoice.currency!==route.currency || invoice.network!==route.network)
      return reply({success:false,error:"Invoice route mismatch"},503,origin);
    if(tonWallet){
      // Covers idempotent allocator retries too, not only explicitly resumed invoices.
      const {data:stored,error:se}=await admin.from("v4_premium_stablecoin_invoices").select("id,currency,network,receiver,token_identifier,amount_micros,created_at,expires_at").eq("id",invoice.id).eq("user_id",authData.user.id).maybeSingle();
      const {data:receipt,error:re}=await admin.from("v4_premium_stablecoin_receipts").select("invoice_id").eq("invoice_id",invoice.id).maybeSingle();
      if(se||!stored||re||receipt||Date.parse(stored.expires_at)<=Date.now()+30000||(await discoverTonInvoice(stored)).length>0)return reply({success:false,error:"Existing payment or invoice verification required; check history before paying"},409,origin);
    }
    const qrDataUrl = route.network==="TON"?null:await QRCode.toDataURL(invoice.receiver, { errorCorrectionLevel: "M", width: 256, margin: 4 });
    return reply({success:true,qrDataUrl,orderId:invoice.id,currency:invoice.currency,network:invoice.network,
      paymentAddress:invoice.receiver,tokenIdentifier:route.token_identifier,controlledAcceptance:acceptance,amount:invoice.amount_text,expiresAt:invoice.expires_at,...(tonWallet?{tonWallet,buyerWallet:wallet.wallet_address}: {})},200,origin);
  } catch {
    return reply({success:false,error:"Unable to create stablecoin invoice"},500,origin);
  }
});
