import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {safeTelegramId,telegramRead} from "../v4-telegram-login/offchain-channel.ts";
import {observeDelivery,noticeText,authorizeDeliveryPilot} from "./delivery.ts";
import {customerNoticeText} from "./customer-notice.ts";
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 const config=Deno.env.get("V4_OFFCHAIN_DELIVERY_PILOT_ENABLED")??"",given=req.headers.get("x-v4-offchain-delivery-token")??"";
 if(req.method!=="POST")return reply(405,{success:false});
 if(!await authorizeDeliveryPilot(config,given))return reply(403,{success:false});
 try{
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"",clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"";
  if(!url||!secret||!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const bot=await telegramRead(botToken,"getMe",{}),botId=safeTelegramId(bot?.id);
  if(botId===null||String(botId)!==clientId||bot?.is_bot!==true)return reply(503,{success:false});
  const rawBody=await req.text();
  const input=rawBody.trim()?JSON.parse(rawBody):{};
  const legacy="3910f03d-511c-48f5-bfb4-ba430ab3c760";
  const scope=input?.order_id??legacy;
  if(typeof scope!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(scope))return reply(400,{success:false});
  const due=await db.rpc("v4_offchain_delivery_due_for_pilot",{p_order:scope});
  if(due.error||!Array.isArray(due.data))throw Error("Read failed");
  let applied=0;
  for(const row of due.data.filter(r=>r.order_id===scope)){
   const chat=safeTelegramId(row.chat_id),seller=safeTelegramId(row.seller_telegram_id),recipient=safeTelegramId(row.recipient_telegram_id);
   const result=chat===null||seller===null||recipient===null?"unknown":await observeDelivery(chat,row.username,seller,recipient,botId,(m,b)=>telegramRead(botToken,m,b),row.chat_type);
   const r=await db.rpc("v4_offchain_delivery_observe",{p_order:row.order_id,p_revision:row.revision,p_result:result});
   if(r.error)throw Error("Observation failed");
   if(r.data===true)applied++;
  }
  // Explicit scoped opt-in, separate from the existing pilot refund approval.
  // Run only after the ownership observation; existing orders are unaffected
  // unless their exact UUID is separately configured for timeout handling.
  let timeoutStarted=false;
  const timeoutOrders=(Deno.env.get("V4_OFFCHAIN_TIMEOUT_PILOT_ORDER_IDS")??"").split(",").map(x=>x.trim()).filter(x=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x));
  if(timeoutOrders.includes(scope)){
   const timeout=await db.rpc("v4_channel_timeout_cancel",{p_order:scope});
   if(timeout.error)throw Error("Timeout review failed");
   timeoutStarted=timeout.data===true;
  }
  let notified=0;
  if(Deno.env.get("V4_OFFCHAIN_DELIVERY_NOTICE_PILOT_ENABLED")==="true"){
   const claim=await db.rpc("v4_offchain_claim_pilot_cancel_notice",{p_order:scope});
   if(claim.error)throw Error("Notice claim failed");
   const n=claim.data;
   if(n){
    let sent=false;
    try{
     const seller=safeTelegramId(n.seller_id);
     const allowed=(Deno.env.get("V4_OFFCHAIN_CHANNEL_PILOT_TELEGRAM_IDS")??"").split(",").map(x=>x.trim());
     if(n.kind==="cancel"&&n.order_id===scope&&seller!==null&&seller>0&&allowed.includes(String(seller))){
      const r=await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage",{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:seller,text:noticeText(n.kind,n.username,n.recipient,n.order_id)})});
      const payload=await r.json();
      sent=r.ok&&payload?.ok===true&&safeTelegramId(payload.result?.chat?.id)===seller;
     }
    }catch{/* retry under lease */}
    const finished=await db.rpc("v4_offchain_finish_pilot_cancel_notice",{p_order:n.order_id,p_kind:n.kind,p_lease:n.lease_id,p_sent:sent});
    if(finished.error)throw Error("Notice acknowledgement failed");
    notified=sent&&finished.data===true?1:0;
   }
  }
  // Optional and isolated: failures cannot change cancellation notification acknowledgement.
  let customerNotified=0,customerNoticeError=false;
  if(Deno.env.get("V4_OFFCHAIN_CUSTOMER_NOTICE_PILOT_ENABLED")==="true"){
   try{
    const allowed=(Deno.env.get("V4_OFFCHAIN_CHANNEL_PILOT_TELEGRAM_IDS")??"").split(",").map(x=>x.trim()).filter(x=>/^[1-9][0-9]{0,19}$/.test(x));
    const claim=await db.rpc("v4_channel_claim_customer_notice",{p_order:scope,p_allowed:allowed});
    if(claim.error)throw Error("Customer notice claim failed");
    const n=claim.data;
    if(n){
     let sent=false;
     try{
      const recipient=safeTelegramId(n.recipient_id);
      if(n.order_id===scope&&recipient!==null&&recipient>0&&allowed.includes(String(recipient))){
       const r=await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage",{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:recipient,text:customerNoticeText(n.kind,n.order_id)})});
       const payload=await r.json();sent=r.ok&&payload?.ok===true&&safeTelegramId(payload.result?.chat?.id)===recipient;
      }
     }catch{/* lease and retry */}
     const done=await db.rpc("v4_channel_finish_customer_notice",{p_event:n.event_id,p_kind:n.kind,p_lease:n.lease_id,p_sent:sent});
     if(done.error||done.data!==true)throw Error("Customer notice acknowledgement failed");
     customerNotified=sent?1:0;
    }
   }catch{customerNoticeError=true;}
  }
  return reply(200,{timeoutStarted,customerNotified,customerNoticeError,success:true,scanned:due.data.filter(r=>r.order_id===scope).length,applied,notified,maySign:false,mayBroadcast:false});
 }catch{return reply(500,{success:false,maySign:false,mayBroadcast:false})}
});
