import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {safeTelegramId,telegramRead,observeChannel} from "../v4-telegram-login/offchain-channel.ts";
async function equal(a:string,b:string){const e=new TextEncoder();const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",e.encode(a)),crypto.subtle.digest("SHA-256",e.encode(b))]);const u=new Uint8Array(x),v=new Uint8Array(y);let d=0;for(let i=0;i<u.length;i++)d|=u[i]^v[i];return d===0}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
 if(req.method!=="POST")return reply(405,{success:false});
 const token=Deno.env.get("V4_OFFCHAIN_OBSERVER_TOKEN")??"",given=req.headers.get("x-v4-offchain-token")??"";
 if(token.length<48||given.length>256||!await equal(token,given))return reply(403,{success:false});
 if(Deno.env.get("V4_OFFCHAIN_OBSERVER_ENABLED")!=="true")return reply(503,{success:false});
 try{
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"",clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"";
  if(!url||!secret||!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const bot=await telegramRead(botToken,"getMe",{}),botId=safeTelegramId(bot?.id);
  if(botId===null||String(botId)!==clientId||bot?.is_bot!==true)return reply(503,{success:false});
  const due=await db.from("v4_offchain_channels").select("chat_id,seller_telegram_id,username,revision,chat_type").eq("state","listed").lt("checked_at",new Date(Date.now()-60000).toISOString()).order("checked_at").limit(4);
  if(due.error)throw Error("Read failed");
  const observations=await Promise.all((due.data??[]).map(async c=>{
   const id=safeTelegramId(c.chat_id),seller=safeTelegramId(c.seller_telegram_id);
   const result=id===null||id>=0||seller===null||seller<0?"unavailable":await observeChannel(id,c.username,seller,botId,(method,body)=>telegramRead(botToken,method,body),c.chat_type);
   const finish=await db.rpc("v4_offchain_observe",{p_chat:c.chat_id,p_revision:c.revision,p_result:result});
   if(finish.error)throw Error("Observation failed");
   return {result,applied:finish.data===true};
  }));
  return reply(200,{success:true,scanned:observations.length,updated:observations.filter(o=>o.applied).length,removed:observations.filter(o=>o.applied&&o.result!=="verified").length,mayBroadcast:false});
 }catch{return reply(500,{success:false,mayBroadcast:false})}
});
