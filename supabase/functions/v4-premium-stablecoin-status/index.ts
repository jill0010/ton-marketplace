import {createClient} from "npm:@supabase/supabase-js@2.118.0";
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
    if(typeof body?.invoice_id!=="string"||!/^[0-9a-f-]{36}$/i.test(body.invoice_id))return reply({success:false,error:"Invalid invoice"},400,origin);
    const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:i,error}=await admin.from("v4_premium_stablecoin_invoices").select("id,buyer_wallet,expires_at").eq("id",body.invoice_id).eq("user_id",authData.user.id).maybeSingle();
    if(error||!i)return reply({success:false,error:"Invoice not found"},404,origin);
    const {data:identityRows,error:identityError}=await admin.rpc("get_current_ton_wallet_identity",{p_auth_user_id:authData.user.id});
    const identity=Array.isArray(identityRows)&&identityRows.length===1?identityRows[0]:null;
    const proofExpiry=Date.parse(identity?.proof_expires_at??"");
    const verifiedAt=Date.parse(identity?.verified_at??"");
    const validIdentity=!identityError&&identity?.network==="-239"&&typeof identity.wallet_address==="string"&&/^0:[a-fA-F0-9]{64}$/.test(identity.wallet_address)&&Number.isFinite(proofExpiry)&&proofExpiry>Date.now()&&Number.isFinite(verifiedAt)&&verifiedAt<=Date.now()+30000;
    if(!validIdentity||identity.wallet_address.toLowerCase()!==i.buyer_wallet)return reply({success:false,error:"Wallet mismatch"},403,origin);
    const {data:r,error:re}=await admin.from("v4_premium_stablecoin_receipts").select("invoice_id").eq("invoice_id",i.id).maybeSingle();
    if(re)return reply({success:false,error:"Status unavailable"},503,origin);
    if(r){
      const {data:payment,error:pe}=await admin.from("premium_payments").select("chain_status").eq("order_id",i.id).maybeSingle();
      if(pe||!payment)return reply({success:false,error:"Status unavailable"},503,origin);
      if(payment.chain_status!=="confirmed")return reply({success:true,paymentVerified:false,status:"exception"},200,origin);
    }
    let confirmationLevel="finalized";
    if(r&&Deno.env.get("V4_PREMIUM_FAST_SCHEMA_READY")==="true"){
      const {data:f,error:fe}=await admin.from("v4_premium_fast_receipts").select("state").eq("invoice_id",i.id).maybeSingle();
      if(fe)return reply({success:false,error:"Status unavailable"},503,origin);
      if(f?.state==="reorg")return reply({success:true,paymentVerified:false,status:"exception",confirmationLevel:"reorg"},200,origin);
      if(f?.state==="pending")confirmationLevel="safe";
    }
    return reply({success:true,paymentVerified:!!r,status:r?"confirmed":Date.parse(i.expires_at)<=Date.now()?"expired":"pending",confirmationLevel:r?confirmationLevel:null},200,origin);
 }catch{return reply({success:false,error:"Status unavailable"},503,origin)}
});
