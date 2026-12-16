import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {safeTelegramId,telegramRead,observeChannel} from "../v4-telegram-login/offchain-channel.ts";
import {publicChatInfo} from "./public-chat-info.ts";
import {observerCredentialDigest} from "./credential.ts";
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(req.method!=="POST")return reply(405,{success:false});
 const given=req.headers.get("x-v4-offchain-token")??"";
 const digest=await observerCredentialDigest(given);
 if(digest===null)return reply(403,{success:false});
 try{
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"",clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"";
  if(!url||!secret||!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const admission=await db.rpc("v4_offchain_listing_observer_admitted",{p_digest:digest});
  if(admission.error)return reply(503,{success:false,mayBroadcast:false});
  if(admission.data!==true)return reply(403,{success:false,mayBroadcast:false});
  const bot=await telegramRead(botToken,"getMe",{}),botId=safeTelegramId(bot?.id);
  if(botId===null||String(botId)!==clientId||bot?.is_bot!==true)return reply(503,{success:false});
  const due=await db.from("v4_offchain_channels").select("chat_id,seller_telegram_id,username,revision,chat_type").eq("state","listed").lt("checked_at",new Date(Date.now()-60000).toISOString()).order("checked_at").limit(4);
  if(due.error)throw Error("Read failed");
  const observations=await Promise.all((due.data??[]).map(async c=>{
   const id=safeTelegramId(c.chat_id),seller=safeTelegramId(c.seller_telegram_id);
   let publicChat:Record<string,unknown>|null=null;
   const result=id===null||id>=0||seller===null||seller<0?"unavailable":await observeChannel(id,c.username,seller,botId,async(method,body)=>{const value=await telegramRead(botToken,method,body);if(method==="getChat"&&body.chat_id===id)publicChat=value;return value},c.chat_type);
   const finish=await db.rpc("v4_offchain_observe",{p_chat:c.chat_id,p_revision:c.revision,p_result:result});
   if(finish.error)throw Error("Observation failed");
   // Metadata failures never change ownership observations or listing state.
   if(finish.data===true&&result==="verified"&&publicChat){
    try{
     const cache=await db.from("v4_offchain_public_chat_info").select("fetched_at,username,chat_type").eq("chat_id",c.chat_id).maybeSingle();
     if(!cache.error&&(!cache.data||cache.data.username!==c.username||cache.data.chat_type!==c.chat_type||Date.now()-Date.parse(cache.data.fetched_at)>900000)){
      const info=await publicChatInfo(botToken,publicChat);
      await db.from("v4_offchain_public_chat_info").upsert({chat_id:c.chat_id,username:c.username,chat_type:c.chat_type,...info,fetched_at:new Date().toISOString()});
     }
    }catch{/* Optional display only. */}
   }
   return {result,applied:finish.data===true};
  }));
  return reply(200,{success:true,scanned:observations.length,updated:observations.filter(o=>o.applied).length,removed:observations.filter(o=>o.applied&&o.result!=="verified").length,mayBroadcast:false});
 }catch{return reply(500,{success:false,mayBroadcast:false})}
});
