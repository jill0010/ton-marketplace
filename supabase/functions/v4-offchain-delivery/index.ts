import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {safeTelegramId,telegramRead} from "../v4-telegram-login/offchain-channel.ts";
import {observeDelivery,noticeText} from "./delivery.ts";
async function equal(a:string,b:string){const e=new TextEncoder();const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",e.encode(a)),crypto.subtle.digest("SHA-256",e.encode(b))]);const u=new Uint8Array(x),v=new Uint8Array(y);let d=0;for(let i=0;i<u.length;i++)d|=u[i]^v[i];return d===0}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 const token=Deno.env.get("V4_OFFCHAIN_DELIVERY_TOKEN")??"",given=req.headers.get("x-v4-offchain-delivery-token")??"";
 if(req.method!=="POST")return reply(405,{success:false});
 if(token.length<48||given.length>256||!await equal(token,given))return reply(403,{success:false});
 if(Deno.env.get("V4_OFFCHAIN_DELIVERY_PILOT_ENABLED")!=="true")return reply(503,{success:false});
 try{
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"",clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"";
  if(!url||!secret||!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const bot=await telegramRead(botToken,"getMe",{}),botId=safeTelegramId(bot?.id);
  if(botId===null||String(botId)!==clientId||bot?.is_bot!==true)return reply(503,{success:false});
  const due=await db.rpc("v4_offchain_delivery_due");
  if(due.error||!Array.isArray(due.data))throw Error("Read failed");
  const scope=Deno.env.get("V4_OFFCHAIN_DELIVERY_PILOT_ORDER")??"";
  if(scope!=="3910f03d-511c-48f5-bfb4-ba430ab3c760")return reply(503,{success:false});
  let applied=0;
  for(const row of due.data.filter(r=>r.order_id===scope)){
   const chat=safeTelegramId(row.chat_id),seller=safeTelegramId(row.seller_telegram_id),recipient=safeTelegramId(row.recipient_telegram_id);
   const result=chat===null||seller===null||recipient===null?"unknown":await observeDelivery(chat,row.username,seller,recipient,botId,(m,b)=>telegramRead(botToken,m,b));
   const r=await db.rpc("v4_offchain_delivery_observe",{p_order:row.order_id,p_revision:row.revision,p_result:result});
   if(r.error)throw Error("Observation failed");
   if(r.data===true)applied++;
  }
  let notified=0;
  if(Deno.env.get("V4_OFFCHAIN_DELIVERY_NOTICE_PILOT_ENABLED")==="true"){
   const claim=await db.rpc("v4_offchain_claim_notice");
   if(claim.error)throw Error("Notice claim failed");
   const n=claim.data;
   if(n){
    let sent=false;
    try{
     const seller=safeTelegramId(n.seller_id);
     const allowed=(Deno.env.get("V4_OFFCHAIN_CHANNEL_PILOT_TELEGRAM_IDS")??"").split(",").map(x=>x.trim());
     if(n.order_id===scope&&seller!==null&&seller>0&&allowed.includes(String(seller))){
      const r=await fetch("https://api.telegram.org/bot"+botToken+"/sendMessage",{method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:seller,text:noticeText(n.kind,n.username,n.recipient,n.order_id)})});
      const payload=await r.json();
      sent=r.ok&&payload?.ok===true&&safeTelegramId(payload.result?.chat?.id)===seller;
     }
    }catch{/* retry under lease */}
    const finished=await db.rpc("v4_offchain_finish_notice",{p_order:n.order_id,p_kind:n.kind,p_lease:n.lease_id,p_sent:sent});
    if(finished.error)throw Error("Notice acknowledgement failed");
    notified=sent&&finished.data===true?1:0;
   }
  }
  return reply(200,{success:true,scanned:due.data.filter(r=>r.order_id===scope).length,applied,notified,maySign:false,mayBroadcast:false});
 }catch{return reply(500,{success:false,maySign:false,mayBroadcast:false})}
});
