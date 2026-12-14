import { verifyTonInvoice } from "../_shared/v4-premium-ton-proof.ts";
import { findPremiumStablecoinRoute } from "../_shared/v4-premium-stablecoin-routes.ts";
import { verifyTronInvoice } from "../_shared/v4-premium-tron-proof.ts";
import { notifyPremiumPayment } from "../_shared/v4-premium-payment-notification.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";
import { verifyEvmInvoice } from "../_shared/v4-premium-evm-proof.ts";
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

    const body=await req.json();
    if(typeof body?.invoice_id!=="string"||!/^[0-9a-f-]{36}$/i.test(body.invoice_id)||typeof body?.tx_hash!=="string"||!/^(?:0x)?[0-9a-f]{64}$/i.test(body.tx_hash))return reply({success:false,error:"Invalid invoice or transaction"},400,origin);
    const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:i,error:ie}=await admin.from("v4_premium_stablecoin_invoices").select("*").eq("id",body.invoice_id).eq("user_id",authData.user.id).maybeSingle();
    if(ie||!i)return reply({success:false,error:"Invoice not found"},404,origin);
    const route=findPremiumStablecoinRoute(i.currency,i.network),tron=i.network==="TRX",ton=i.network==="TON";
    if(!route||i.token_identifier!==route.token_identifier||i.receiver!==route.receiver)return reply({success:false,error:"Invoice route mismatch"},409,origin);
    if((tron||ton) ? !/^[0-9a-f]{64}$/i.test(body.tx_hash) : !/^0x[0-9a-f]{64}$/i.test(body.tx_hash))return reply({success:false,error:"Transaction network mismatch"},400,origin);
    const {data:identityRows,error:identityError}=await admin.rpc("get_current_ton_wallet_identity",{p_auth_user_id:authData.user.id});
    const identity=Array.isArray(identityRows)&&identityRows.length===1?identityRows[0]:null;
    const proofExpiry=Date.parse(identity?.proof_expires_at??"");
    const verifiedAt=Date.parse(identity?.verified_at??"");
    const validIdentity=!identityError&&identity?.network==="-239"&&typeof identity.wallet_address==="string"&&/^0:[a-fA-F0-9]{64}$/.test(identity.wallet_address)&&Number.isFinite(proofExpiry)&&proofExpiry>Date.now()&&Number.isFinite(verifiedAt)&&verifiedAt<=Date.now()+30000;
    if(!validIdentity||identity.wallet_address.toLowerCase()!==i.buyer_wallet)return reply({success:false,error:"Wallet mismatch"},403,origin);
    const {data:accepted,error:receiptError}=await admin.from("v4_premium_stablecoin_receipts").select("event_id").eq("invoice_id",i.id).maybeSingle();
    if(receiptError)return reply({success:false,error:"Payment status unavailable"},503,origin);
    if(accepted){
      if(!accepted.event_id.startsWith(body.tx_hash.toLowerCase()+":"))return reply({success:false,error:"Another payment is already recorded"},409,origin);
      const {data:payment,error:paymentError}=await admin.from("premium_payments").select("chain_status").eq("order_id",i.id).maybeSingle();
      if(paymentError||payment?.chain_status!=="confirmed")return reply({success:false,error:"Payment requires investigation"},409,origin);
      let confirmationLevel="finalized";
      if(Deno.env.get("V4_PREMIUM_FAST_SCHEMA_READY")==="true"){
       const {data:f,error:fe}=await admin.from("v4_premium_fast_receipts").select("state").eq("invoice_id",i.id).maybeSingle();
       if(fe||f?.state==="reorg")return reply({success:false,error:"Payment requires investigation"},409,origin);
       if(f?.state==="pending")confirmationLevel="safe";
      }
      const telegramNotified=await notifyPremiumPayment(admin,i.id);
      return reply({success:true,paymentVerified:true,orderId:i.id,telegramNotified,confirmationLevel},200,origin);
    }
    if(Deno.env.get(ton?"V4_PREMIUM_TON_VERIFY_ENABLED":tron?"V4_PREMIUM_TRON_VERIFY_ENABLED":"V4_PREMIUM_EVM_VERIFY_ENABLED")!=="true")return reply({success:false,error:"Verification not released"},503,origin);
    const proof=ton?await verifyTonInvoice(i,body.tx_hash):tron?await verifyTronInvoice(i,body.tx_hash):await verifyEvmInvoice(i,body.tx_hash);
    const {data:result,error:pe}=await admin.rpc(ton?"v4_promote_premium_ton_payment":tron?"v4_promote_premium_tron_payment":"v4_promote_premium_evm_payment",{p_invoice_id:i.id,p_event_id:proof.eventId,p_evidence:proof});
    if(pe||result!==i.id)return reply({success:false,error:"Payment reconciliation unavailable"},409,origin);
    const telegramNotified=await notifyPremiumPayment(admin,i.id);
    return reply({success:true,paymentVerified:true,orderId:i.id,telegramNotified},200,origin);
  }catch{return reply({success:false,error:"Payment not confirmed"},409,origin)}
});
