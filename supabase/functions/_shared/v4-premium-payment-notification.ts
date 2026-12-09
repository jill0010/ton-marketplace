import type { SupabaseClient } from "npm:@supabase/supabase-js@2.118.0";
export async function notifyPremiumPayment(admin:SupabaseClient,orderId:string):Promise<boolean>{
 try {
  const token=Deno.env.get("TELEGRAM_BOT_TOKEN"),chatId=Deno.env.get("TELEGRAM_ADMIN_CHAT_ID");
  if(!token||!chatId||Deno.env.get("V4_PREMIUM_PAID_BOT_ENABLED")!=="true")return false;
  const {data:lease,error}=await admin.rpc("v4_claim_premium_paid_notification",{p_order_id:orderId});
  if(error||!lease)return false;
  const row=Array.isArray(lease)?lease[0]:lease;
  if(!row)return false;
  if(row.already_sent===true)return true;
  if(typeof row.lease_id!=="string")return false;
  let sent=false;
  try{
   let fastPending=false;
   if(Deno.env.get("V4_PREMIUM_FAST_SCHEMA_READY")==="true"){
    const {data:fast,error}=await admin.from("v4_premium_fast_receipts").select("state").eq("invoice_id",orderId).maybeSingle();
    if(error||fast?.state==="reorg")throw Error("Fast confirmation status unavailable");
    fastPending=fast?.state==="pending";
   }
   const text=[fastPending?"✅ Premium 快速到账（Safe，最终性复核中）":"✅ Premium 付款已确认","订单："+row.order_no,"接收用户：@"+row.recipient_username,"套餐："+row.plan_name,"金额："+row.amount+" "+row.payment_method,"交易："+row.tx_hash,"等待管理员交付"].join("\n");
   const response=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:chatId,text,link_preview_options:{is_disabled:true}}),signal:AbortSignal.timeout(8000)});
   const result=await response.json();sent=response.ok&&result.ok===true;
  }catch{/* Leave a retryable notification; never roll back the payment. */}
  const {data:finished,error:finishError}=await admin.rpc("v4_finish_premium_paid_notification",{p_order_id:orderId,p_lease_id:row.lease_id,p_sent:sent});
  return !finishError&&finished===true&&sent;
 }catch{return false}
}
