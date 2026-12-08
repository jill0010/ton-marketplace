import {createClient} from "npm:@supabase/supabase-js@2.118.0";
const ALLOWED_ORIGINS = new Set([
  "https://ton-marketplace-cvj.pages.dev",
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
    const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:w,error:we}=await admin.from("ton_verified_wallets").select("wallet_address").eq("user_id",authData.user.id).eq("network","-239").maybeSingle();
    if(we||!w||w.wallet_address.toLowerCase()!==body?.wallet)return reply({success:false,error:"Verify the connected wallet on the Premium page"},403,origin);
    if(body.action==="report_unmatched"){
     if(typeof body.order_id!=="string"||!/^[0-9a-f-]{36}$/i.test(body.order_id)||typeof body.tx_hash!=="string"||!/^(?:0x)?[0-9a-f]{64}$/i.test(body.tx_hash)||typeof body.amount!=="string"||!/^\d{1,10}(?:\.\d{1,6})?$/.test(body.amount))return reply({success:false,error:"Invalid transfer report"},400,origin);
     const [whole,frac=""]=body.amount.split(".");
     const micros=BigInt(whole)*1000000n+BigInt((frac+"000000").slice(0,6));
     if(micros<=0n||micros>9007199254740991n)return reply({success:false,error:"Invalid amount"},400,origin);
     const {data,error}=await admin.rpc("v4_report_premium_unmatched",{p_invoice:body.order_id,p_user:authData.user.id,p_wallet:body.wallet,p_hash:body.tx_hash.toLowerCase().replace(/^0x/,""),p_amount:micros.toString()});
     return reply(error?{success:false,error:"Report unavailable"}:{success:true,claimId:data},error?409:200,origin);
    }
    if(body.action==="request_refund"){
     if(typeof body.order_id!=="string"||!/^[0-9a-f-]{36}$/i.test(body.order_id)||typeof body.reason!=="string"||body.reason.trim().length<1||body.reason.length>1000)return reply({success:false,error:"Invalid refund request"},400,origin);
     const {data,error}=await admin.rpc("v4_request_premium_refund",{p_order_id:body.order_id,p_user_id:authData.user.id,p_wallet:body.wallet,p_reason:body.reason});
     return reply(error?{success:false,error:"Refund unavailable"}:{success:true,...data},error?409:200,origin);
    }
    if(body.action!=="history")return reply({success:false,error:"Unknown action"},400,origin);
    const [orders,invoices]=await Promise.all([
      admin.from("premium_orders").select("id,order_no,recipient_username,plan_name,usd_amount,gram_amount,gram_usd_rate,payment_method,status,created_at,expires_at,paid_at,completed_at").eq("user_id",authData.user.id).eq("buyer_wallet",body.wallet).order("created_at",{ascending:false}).limit(100),
      admin.from("v4_premium_stablecoin_invoices").select("id,recipient_username,plan_id,base_usd,amount_micros,currency,network,created_at,expires_at").eq("user_id",authData.user.id).eq("buyer_wallet",body.wallet).order("created_at",{ascending:false}).limit(100)
    ]);
    if(orders.error||invoices.error)return reply({success:false,error:"History unavailable"},503,origin);
    const rows=orders.data??[],ids=rows.map(o=>o.id);
    const {data:payments,error:pe}=ids.length?await admin.from("premium_payments").select("order_id,network,tx_hash,chain_status,admin_confirmed").in("order_id",ids):{data:[],error:null};
    if(pe)return reply({success:false,error:"History unavailable"},503,origin);
    for(const i of invoices.data??[]){
      if(ids.includes(i.id))continue;
      // An invoice with an accepted receipt must never reappear as unpaid.
      const {data:r,error}=await admin.from("v4_premium_stablecoin_receipts").select("invoice_id").eq("invoice_id",i.id).maybeSingle();
      if(error)return reply({success:false,error:"History unavailable"},503,origin);
      if(r)continue;
      rows.push({id:i.id,order_no:"SC-"+i.id,recipient_username:i.recipient_username,plan_name:i.plan_id==="year"?"12 months":i.plan_id==="half-year"?"6 months":"3 months",usd_amount:i.base_usd,gram_amount:Number(i.amount_micros)/1e6,gram_usd_rate:1,payment_method:i.currency+"_"+i.network,status:Date.parse(i.expires_at)<=Date.now()?"expired":"pending",created_at:i.created_at,expires_at:i.expires_at,paid_at:null,completed_at:null});
    }
    rows.sort((a,b)=>b.created_at.localeCompare(a.created_at));
    return reply({success:true,orders:rows.slice(0,100),payments:payments??[]},200,origin);
 }catch{return reply({success:false,error:"Premium service unavailable"},503,origin)}
});
