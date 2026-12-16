import {copy} from "./freegment-customer-copy.mjs";
import {validLanguage} from "./freegment-smart-menu.mjs";
import {compactBroadcast,customEmojiRejected,repairStrippedEmoji} from "./freegment-broadcast-template.mjs";
// Separate read/notification worker; never handles wallet keys or customer payments.
import {pathToFileURL} from "node:url";
const labels={urgent:"Urgent Freegment operations task / Freegment 紧急待办",assignment:"Freegment assigned task / Freegment 已分配待办",ordinary:"Freegment has new operations tasks / Freegment 有新待处理事项"};
export function noticePayload(row){
 if(!Object.hasOwn(labels,row?.kind)||!/^[1-9][0-9]{0,19}$/.test(row.chat_id))throw Error("Invalid notice");
 const prefix=row.kind!=="ordinary"&&row.template?["en","zh"].map(lang=>{const v=row.template[row.kind+"_"+lang];if(typeof v!=="string"||v.length<10||v.length>160||!v.includes("Freegment")||/[\x00-\x1f\x7f<>@0-9{}\u202a-\u202e\u2066-\u2069]/.test(v)||/(https?:\/\/|www\.|\.[a-z]{2,})/i.test(v))throw Error("Invalid template");return v}).join(" / "):labels[row.kind];
 return {chat_id:row.chat_id,text:prefix+"\nSign in to review / 登录后台核查\nhttps://freegment.com/admin/tasks",link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:"View tasks / 查看待办",url:"https://freegment.com/admin/tasks"}]]}};
}
export async function runOpsBots(env=process.env,fetcher=fetch){
 if(env.V4_OPS_BOT_WORKER_ENABLED!=="true")return {enabled:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)throw Error("Missing configuration");
 const rpc=async(name,args={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("Operations RPC failed");return r.json();
 };
 const tokenOk=t=>/^\d+:[A-Za-z0-9_-]{20,}$/.test(t??"");
 const telegram=async(token,method,body={})=>{
  const res=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  return {status:res.status,body:await res.json()};
 };
 const tokens={internal:env.V4_OPS_INTERNAL_BOT_TOKEN,customer:env.V4_OPS_CUSTOMER_BOT_TOKEN};
 const expected={internal:"nfttzbot",customer:"fgmtbot"},health={};
 for(const kind of ["internal","customer"]){
  let ok=false;try{if(tokenOk(tokens[kind])){const r=await telegram(tokens[kind],"getMe");ok=r.status===200&&r.body?.ok===true&&r.body.result?.is_bot===true&&r.body.result?.username?.toLowerCase()===expected[kind]}}catch{}
  health[kind]=ok;await rpc("v4_ops_bot_health",{p_kind:kind,p_healthy:ok});
 }
 if(!health.internal)return {enabled:true,health,sent:false};
 const row=await rpc("v4_ops_bot_claim");if(!row)return {enabled:true,health,sent:false};
 let result="uncertain",message=null;
 try{
  const payload=noticePayload(row);
  const chat=await telegram(tokens.internal,"getChat",{chat_id:row.chat_id});
  if(chat.status!==200||chat.body?.ok!==true||chat.body.result?.type!=="private"||String(chat.body.result.id)!==row.chat_id)result="failed";
  else if(await rpc("v4_ops_bot_authorize_send",{p_id:row.id,p_lease:row.lease})!==true)result="failed";
  else{
   const res=await telegram(tokens.internal,"sendMessage",payload);
   if(res.status===200&&res.body?.ok===true&&Number.isSafeInteger(res.body.result?.message_id)&&res.body.result.message_id>0){result="sent";message=String(res.body.result.message_id)}
   else if([400,401,403,404,429].includes(res.status)&&res.body?.ok===false)result="failed";
  }
 }catch{}
 if(await rpc("v4_ops_bot_finish",{p_id:row.id,p_lease:row.lease,p_result:result,p_message:message})!==true)throw Error("Notice reconciliation required");
 return {enabled:true,health,sent:result==="sent",result};
}
const customerOrigin="https://freegment.com";
export function customerPayload(row,lang){
 if(!["menu_preview","official_announcement","growth_status"].includes(row?.kind)||!(/^([1-9][0-9]{0,19}|-[1-9][0-9]{5,19})$/).test(row.chat_id))throw Error("Invalid customer notice");
 if(row.kind!=="official_announcement"&&row.chat_id.startsWith("-")||row.kind==="official_announcement"&&!row.chat_id.startsWith("-"))throw Error("Invalid customer target");
 let text=[row.body_en,row.body_zh].map(s=>{if(typeof s!=="string"||s.length<5||s.length>600||/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/.test(s))throw Error("Invalid customer template");return s}).join("\n");
 // Localize only the two exact authorized reward event templates. Public and administrator-authored notices remain as published.
 let localized=false;
 if(row.kind==="growth_status"&&validLanguage(lang)){
  if(row.body_en==="Ads reward credited to your Ads account. Open My Rewards."&&row.body_zh==="广告金已自动入账原广告账户，请查看我的奖励。"){text=copy(lang,"creditedAds");localized=true}
  if(row.body_en==="TON reward credited. Open My Rewards."&&row.body_zh==="TON 奖励已入账，请查看我的奖励。"){text=copy(lang,"creditedTon");localized=true}
 }
 const button=(text,path)=>({text,url:customerOrigin+path});
 const keyboard=row.kind==="menu_preview"?[
 [button("Marketplace / 商城","/"),button("My Assets / 我的资产","/assets")],
 [button("My Auctions / 我的竞拍","/my-bids"),button("Orders / 频道订单","/channels/orders")],
 [button("My Ads / 我的广告","/ads")],
 [button("Account / 个人中心","/profile")]
 ]:row.kind==="growth_status"?[[{text:localized?copy(lang,"rewards"):"My Rewards / 我的奖励",url:"https://freegment.com/invite#rewards"}]]:[[button("Marketplace / 商城","/")]];
 return {chat_id:row.chat_id,text,reply_markup:{inline_keyboard:keyboard},link_preview_options:{is_disabled:true}};
}
export async function runCustomerDispatch(env=process.env,fetcher=fetch){
 if(env.V4_OPS_CUSTOMER_DISPATCH_ENABLED!=="true")return {customer_dispatch:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,token=env.V4_OPS_CUSTOMER_BOT_TOKEN;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key||!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token??""))throw Error("Missing customer configuration");
 const rpc=async(name,args={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("Customer Bot RPC failed");return r.json();
 };
 const telegram=async(method,args={})=>{
  const r=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});
  return {status:r.status,data:await r.json()};
 };
 const me=await telegram("getMe");
 const bot=me.data?.result;
 if(me.status!==200||me.data?.ok!==true||bot?.is_bot!==true||bot.username?.toLowerCase()!=="fgmtbot"||!Number.isSafeInteger(bot.id))return {customer_dispatch:true,healthy:false,sent:false};
 let webhook="unknown";
 try{const w=await telegram("getWebhookInfo");if(w.status===200&&w.data?.ok===true&&typeof w.data.result?.url==="string")webhook=w.data.result.url?"configured":"none"}catch{}
 if(env.V4_OPS_TRADE_BROADCAST_ENABLED==="true")await rpc("v4_ops_trade_broadcast_tick");
 const row=await rpc("v4_ops_customer_bot_claim");if(!row)return {customer_dispatch:true,healthy:true,webhook,sent:false};
 let result="uncertain",message=null,emojiRendering;
 try{
  let lang=null;
  if(row.kind==="growth_status"&&env.V4_OPS_CUSTOMER_SMART_MENU_ENABLED==="true"){
   try{lang=await rpc("v4_ops_customer_bot_language",{p_id:row.chat_id})}catch{}
  }
  let payload=customerPayload(row,lang);
  const chat=await telegram("getChat",{chat_id:row.chat_id});
  let eligible=chat.status===200&&chat.data?.ok===true&&String(chat.data.result?.id)===row.chat_id&&chat.data.result?.type===(row.kind==="official_announcement"?"channel":"private");
  if(eligible&&row.kind==="official_announcement"){
   const m=await telegram("getChatMember",{chat_id:row.chat_id,user_id:bot.id}),v=m.data?.result;
   eligible=m.status===200&&m.data?.ok===true&&v?.user?.id===bot.id&&(v.status==="creator"||(v.status==="administrator"&&v.can_post_messages===true));
  }
  const authorized=async()=>eligible&&(row.kind!=="official_announcement"||await rpc("v4_ops_trade_broadcast_authorize",{p_id:row.id,p_runtime:env.V4_OPS_TRADE_BROADCAST_ENABLED==="true"})===true)&&await rpc("v4_ops_customer_bot_authorize",{p_id:row.id,p_lease:row.lease})===true;
  if(!await authorized())result="failed";
  else{
   const compact=row.kind==="official_announcement"&&env.V4_OPS_COMPACT_BROADCAST_ENABLED==="true"?await rpc("v4_ops_trade_broadcast_content",{p_id:row.id,p_lease:row.lease}):null;
   const custom=env.V4_OPS_BROADCAST_CUSTOM_EMOJI_ENABLED==="true";
   if(compact)payload={chat_id:row.chat_id,...compactBroadcast(compact,{custom})};
   let res=await telegram("sendMessage",payload);
   // Only retry an explicit rejection, never an uncertain network result.
   if(compact&&custom&&customEmojiRejected(res.status,res.data)&&await authorized()){
    const current=await rpc("v4_ops_trade_broadcast_content",{p_id:row.id,p_lease:row.lease});
    if(current){res=await telegram("sendMessage",{chat_id:row.chat_id,...compactBroadcast(current)});emojiRendering="fallback_sent";}
   }
   if(res.status===200&&res.data?.ok===true&&Number.isSafeInteger(res.data.result?.message_id)&&res.data.result.message_id>0){
    result="sent";message=String(res.data.result.message_id);
    if(compact&&custom&&emojiRendering!=="fallback_sent")emojiRendering=await repairStrippedEmoji({payload,response:res,chatId:row.chat_id,edit:args=>telegram("editMessageText",args)});
   }
   else if([400,401,403,404,429].includes(res.status)&&res.data?.ok===false)result="failed";
  }
 }catch{}
 if(await rpc("v4_ops_customer_bot_finish",{p_id:row.id,p_lease:row.lease,p_result:result,p_message:message})!==true)throw Error("Customer notice reconciliation required");
 return {customer_dispatch:true,healthy:true,webhook,sent:result==="sent",result,...(result==="sent"&&emojiRendering?{emoji_rendering:emojiRendering}:{})};
}
// Independent, opt-in discovery worker. No Telegram token or signing material required.
export async function runGrowthDiscovery(env=process.env,fetcher=fetch){
 if(env.V4_OPS_GROWTH_DISCOVERY_ENABLED!=="true")return {growth_discovery:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)throw Error("Missing growth configuration");
 const r=await fetcher(url+"/rest/v1/rpc/v4_growth_discovery_tick",{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error("Growth discovery RPC failed");
 const v=await r.json();
 if(typeof v?.enabled!=="boolean"||!["campaigns","reserved","skipped","budget_exhausted"].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)||v.campaigns>5||v.reserved+v.skipped>100||v.budget_exhausted>5)throw Error("Invalid growth response");
 for(const k of ["auto_ads_posted","auto_ads_blocked"])if(v[k]!==undefined&&(!Number.isSafeInteger(v[k])||v[k]<0||v[k]>100))throw Error("Invalid automatic Ads result");
 return {growth_discovery:true,enabled:v.enabled,busy:v.busy===true,campaigns:v.campaigns,reserved:v.reserved,skipped:v.skipped,budget_exhausted:v.budget_exhausted,auto_ads_posted:v.auto_ads_posted??0,auto_ads_blocked:v.auto_ads_blocked??0};
}
export async function runGrowthNoticeEnqueue(env=process.env,fetcher=fetch){
 if(env.V4_OPS_GROWTH_NOTICE_ENABLED!=="true"||env.V4_OPS_CUSTOMER_DISPATCH_ENABLED!=="true")return {growth_notice:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)throw Error("Missing growth notice configuration");
 const r=await fetcher(url+"/rest/v1/rpc/v4_growth_notice_tick",{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error("Growth notice RPC failed");
 const v=await r.json();
 if(typeof v?.enabled!=="boolean"||![0,1].includes(v.queued)||(!v.enabled&&v.queued!==0))throw Error("Invalid growth notice response");
 return {growth_notice:true,enabled:v.enabled,queued:v.queued};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runOpsBots()))}catch{console.error("Freegment operations bot worker unavailable");process.exitCode=1}
 try{console.log(JSON.stringify(await runGrowthNoticeEnqueue()))}catch{console.error("Freegment growth notice enqueue unavailable");process.exitCode=1}
 try{console.log(JSON.stringify(await runCustomerDispatch()))}catch{console.error("Freegment customer Bot dispatch unavailable");process.exitCode=1}
 try{console.log(JSON.stringify(await runGrowthDiscovery()))}catch{console.error("Freegment growth discovery unavailable");process.exitCode=1}
}
