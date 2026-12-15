import {premiumAdminRead} from "../_shared/admin-wallet-business-policy.ts";
import {legacyRootAccess} from "../_shared/admin-wallet-business.ts";
import {verifyEvmInvoice} from "../_shared/v4-premium-evm-proof.ts";
import {verifyTronInvoice} from "../_shared/v4-premium-tron-proof.ts";
import {verifyTonInvoice} from "../_shared/v4-premium-ton-proof.ts";
import {verifyPremiumRefund} from "../_shared/v4-premium-refund-proof.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const ADMIN_UID = "0744f173-3f36-438f-b265-9cb3be95ad78";
const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev", "https://freegment.com",
  "http://localhost:5173",
]);

function headers(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
}

function reply(data: Record<string, unknown>, status: number, origin: string) {
  return Response.json(data, { status, headers: headers(origin) });
}

function serviceKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  return typeof keys.default === "string" ? keys.default : undefined;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") ?? "";
  if (!ALLOWED_ORIGINS.has(origin)) return new Response("Forbidden", { status: 403 });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(origin) });
  if (req.method !== "POST") return reply({ success: false, error: "Method not allowed" }, 405, origin);

  try {
    const token = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return reply({ success: false, error: "Authentication required" }, 401, origin);

    const url = Deno.env.get("SUPABASE_URL");
    const publishable = Deno.env.get("SUPABASE_ANON_KEY") ??
      JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
    const secret = serviceKey();
    if (!url || !publishable || !secret) return reply({ success: false, error: "Service unavailable" }, 503, origin);

    const auth = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || authData.user?.id !== ADMIN_UID || authData.user.is_anonymous === true) {
      return reply({ success: false, error: "Administrator access required" }, 403, origin);
    }

    const body = await req.json();
    const action = typeof body?.action === "string" ? body.action : "";
    if(!await legacyRootAccess(url,token,!premiumAdminRead(action))) return reply({ success: false, error: "Administrator session or wallet confirmation required" }, 403, origin);
    const orderId = typeof body?.order_id === "string" ? body.order_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return reply({ success: false, error: "Invalid order ID" }, 400, origin);

    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    let data: unknown;
    let error: { message: string } | null = null;

    if(action==="fast_policy"||action==="fast_settings"){
      if(Deno.env.get("V4_PREMIUM_FAST_SCHEMA_READY")!=="true")return reply({success:false,error:"Fast payment schema not released"},503,origin);
      if(action==="fast_settings"&&(typeof body.enabled!=="boolean"||!Number.isSafeInteger(body.maxOrderMicros)||!Number.isSafeInteger(body.maxExposureMicros)||!Number.isInteger(body.confirmations)))return reply({success:false,error:"Invalid fast policy"},400,origin);
      const args=action==="fast_policy"?{p_actor:ADMIN_UID}:{p_actor:ADMIN_UID,p_enabled:body.enabled,p_max_order:body.maxOrderMicros,p_max_exposure:body.maxExposureMicros,p_confirmations:body.confirmations};
      const {data,error}=await admin.rpc(action==="fast_policy"?"v4_admin_premium_fast_snapshot":"v4_admin_premium_fast_settings",args);
      return reply(error||!data?{success:false,error:"Fast payment policy unavailable or risk limit exceeded"}:{success:true,...data},error||!data?409:200,origin);
    }
    if(action==="order_page"){
      const {data,error}=await admin.rpc("v4_admin_premium_order_page",{p_actor_id:ADMIN_UID});
      return reply(error||!data?{success:false,error:"Order page unavailable"}:{success:true,...data},error||!data?503:200,origin);
    }
    if(action==="delete_abandoned_order"){
      if(!["order","invoice"].includes(body.kind))return reply({success:false,error:"Invalid record kind"},400,origin);
      const {data,error}=await admin.rpc("v4_admin_archive_premium_order",{p_actor_id:ADMIN_UID,p_order_id:orderId,p_kind:body.kind});
      return reply(error||data?.status!=="archived"?{success:false,error:"Only expired unpaid records without financial evidence may be deleted"}:{success:true,status:"archived"},error||data?.status!=="archived"?409:200,origin);
    }
    if(action==="fulfillment_snapshot"){
      if(!Array.isArray(body.order_ids)||body.order_ids.length>200||body.order_ids.some((id:unknown)=>typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))return reply({success:false,error:"Invalid order page"},400,origin);
      const {data,error}=await admin.rpc("v4_admin_premium_fulfillment_snapshot",{p_actor_id:ADMIN_UID,p_order_ids:body.order_ids});
      return reply(error||!data?{success:false,error:"Fulfillment snapshot unavailable"}:{success:true,...data},error||!data?503:200,origin);
    }
    if(action==="list_unmatched"){
      const {data,error}=await admin.from("v4_premium_unmatched_claims").select("id,invoice_id,tx_hash,claimed_amount_micros,state,created_at").order("created_at",{ascending:false}).limit(100);
      return reply(error?{success:false}:{success:true,claims:data??[]},error?503:200,origin);
    }
    if(action==="verify_unmatched"){
      const {data:c,error:ce}=await admin.from("v4_premium_unmatched_claims").select("*").eq("id",orderId).maybeSingle();
      if(ce||!c||c.state!=="reported")return reply({success:false,error:"Claim unavailable"},409,origin);
      const {data:i,error:ie}=await admin.from("v4_premium_stablecoin_invoices").select("*").eq("id",c.invoice_id).maybeSingle();
      if(ie||!i)return reply({success:false,error:"Invoice unavailable"},409,origin);
      const candidate={...i,amount_micros:String(c.claimed_amount_micros),expires_at:new Date().toISOString()};
      const proof=i.network==="TON"?await verifyTonInvoice(candidate,c.tx_hash):i.network==="TRX"?await verifyTronInvoice(candidate,c.tx_hash):await verifyEvmInvoice(candidate,"0x"+c.tx_hash);
      const {data,error}=await admin.rpc("v4_record_premium_unmatched",{p_claim:c.id,p_actor:ADMIN_UID,p_evidence:proof});
      return reply(error?{success:false,error:"Transfer may be allocated or require normal verification"}:{success:true,classification:data},error?409:200,origin);
    }
    if(action==="list_review_queue"){
      const [exceptions,refunds]=await Promise.all([
       admin.from("v4_premium_payment_exceptions").select("invoice_id,reason,occurrences,candidate_hashes,last_seen_at,reviewed_at,review_note").order("last_seen_at",{ascending:false}).limit(100),
       admin.from("v4_premium_refunds").select("order_id,network,original_sender,amount,state,reason,refund_tx,requested_at").order("requested_at",{ascending:false}).limit(200)
      ]);
      if(exceptions.error||refunds.error)return reply({success:false,error:"Review queue unavailable"},503,origin);
      const ids=(exceptions.data??[]).map(x=>x.invoice_id);
      const invoiceRows=ids.length?await admin.from("v4_premium_stablecoin_invoices").select("id,currency,network,recipient_username,amount_micros,receiver,expires_at").in("id",ids):{data:[],error:null};
      if(invoiceRows.error)return reply({success:false,error:"Invoice details unavailable"},503,origin);
      return reply({success:true,exceptions:exceptions.data??[],refunds:refunds.data??[],invoices:invoiceRows.data??[]},200,origin);
    }
    if(action==="review_exception"){
      const note=typeof body.note==="string"?body.note.trim():"";
      const {data,error}=await admin.rpc("v4_review_premium_payment_exception",{p_invoice_id:orderId,p_actor_id:ADMIN_UID,p_note:note});
      return reply({success:!error&&data===true},!error&&data===true?200:409,origin);
    }
    if (action === "confirm_gram_payment") {
      const paymentId = typeof body?.payment_id === "string" ? body.payment_id : "";
      if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return reply({ success: false, error: "Invalid payment ID" }, 400, origin);
      const result = await admin.rpc("admin_confirm_premium_gram_payment", {
        p_order_id: orderId,
        p_payment_id: paymentId,
        p_actor_id: ADMIN_UID,
      });
      data = result.data;
      error = result.error;
    } else if (["approve_refund","reject_refund","record_manual_refund"].includes(action)) {
      const tx=typeof body?.refund_tx==="string"?body.refund_tx.trim().toLowerCase():null;
      if(action==="record_manual_refund"){
        const [invoice,refund]=await Promise.all([
         admin.from("v4_premium_stablecoin_invoices").select("*").eq("id",orderId).maybeSingle(),
         admin.from("v4_premium_refunds").select("original_sender,reviewed_at,network,state").eq("order_id",orderId).maybeSingle()
        ]);
        if(invoice.error||refund.error||!refund.data)return reply({success:false,error:"Refund details unavailable"},409,origin);
        if(invoice.data){
          if(!tx)return reply({success:false,error:"Refund hash required"},400,origin);
          const proof=await verifyPremiumRefund(invoice.data,refund.data,tx);
          const result=await admin.rpc("v4_record_verified_premium_refund",{p_order_id:orderId,p_actor_id:ADMIN_UID,p_tx:tx,p_evidence:proof});
          data=result.data;error=result.error;
        }else{
          const result=await admin.rpc("v4_admin_premium_refund",{p_order_id:orderId,p_actor_id:ADMIN_UID,p_action:action,p_tx:tx});
          data=result.data;error=result.error;
        }
      }else{
        const result=await admin.rpc("v4_admin_premium_refund",{p_order_id:orderId,p_actor_id:ADMIN_UID,p_action:action,p_tx:tx});
        data=result.data;error=result.error;
      }
    } else if (action === "start_delivery") {
      const result=await admin.rpc("v4_admin_start_premium_delivery",{p_order_id:orderId,p_actor_id:ADMIN_UID});
      data=result.data;error=result.error;
    } else if (action === "complete_delivery") {
      const reference = typeof body?.delivery_reference === "string" ? body.delivery_reference.trim() : "";
      const note = typeof body?.note === "string" ? body.note.trim() : "";
      if (reference.length > 512 || note.length > 2000) {
        return reply({ success: false, error: "Delivery reference or note is too long" }, 400, origin);
      }
      const result = await admin.rpc("admin_complete_premium_delivery", {
        p_order_id: orderId,
        p_actor_id: ADMIN_UID,
        p_delivery_reference: reference || null,
        p_note: note || null,
      });
      data = result.data;
      error = result.error;
    } else {
      return reply({ success: false, error: "Unsupported administrator action" }, 400, origin);
    }

    if (error) {
      console.error("Premium administrator transition rejected", error.message);
      return reply({ success: false, error: "The order is not eligible for this action, or the change could not be saved." }, 409, origin);
    }
    const result = Array.isArray(data) ? data[0] : data;
    if (!result || typeof result.status !== "string") {
      return reply({ success: false, error: "The order transition could not be confirmed." }, 500, origin);
    }
    return reply({ success: true, ...result }, 200, origin);
  } catch (error) {
    console.error("admin-premium-order-action failed", error);
    return reply({ success: false, error: "Unable to process the Premium order action." }, 500, origin);
  }
});
