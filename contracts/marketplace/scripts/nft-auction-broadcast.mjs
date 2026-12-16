import {channelButton,compactBroadcast,customEmojiRejected,repairStrippedEmoji} from "./freegment-broadcast-template.mjs";
// Official public channel only. Separate token and explicit runtime switch.
// No payment, wallet, or customer channel access. A lost response is uncertain.
import {pathToFileURL} from "node:url";
const labels={listing:["New auction listing","新拍卖上架"],started:["Auction started","拍卖开始"],highest_bid:["New highest bid","新的最高出价"],ending_soon:["Auction ending soon","拍卖即将结束"],ended:["Auction ended — delivery/settlement status pending verification","拍卖已结束，交付与结算状态待核验"],sold:["Sale completed — settlement verified","商品成交，结算已核验"]};
export function auctionNotice(row,options={}){
 if(!Object.hasOwn(labels,row.kind)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(row.auction_ref)||typeof row.title!=="string"||!/^[1-9][0-9]{0,18}$/.test(row.amount_nano))throw Error("Invalid notice");
 const title=row.title.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").slice(0,255);
 const n=BigInt(row.amount_nano),f=(n%1000000000n).toString().padStart(9,"0").replace(/0+$/,""),amount=String(n/1000000000n)+(f?"."+f:"");
 if(options.compact&&["listing","sold"].includes(row.kind)){
  const type=/^@[a-z0-9_]{1,32}$/i.test(title)?"username":/^\+888[0-9 ]+$/.test(title)?"number":"asset";
  return compactBroadcast({kind:row.kind==="sold"?"auction_sold":"auction",name:title,type,amount,url:"https://freegment.com/auction/"+row.auction_ref,deadline:row.deadline??null},{custom:options.custom,now:options.now});
 }
 const [en,zh]=labels[row.kind],text=[en,zh,title,"Amount / 金额: "+amount+" TON",...(row.kind==="ending_soon"&&Number.isSafeInteger(row.deadline)?["Ends / 结束: "+new Date(row.deadline*1000).toISOString()]:[])].join("\n");
 return {text,reply_markup:{inline_keyboard:[[{text:"View auction / 查看拍卖",url:"https://freegment.com/auction/"+row.auction_ref}],[channelButton()]]},link_preview_options:{is_disabled:true}};
}
export function telegramOutcome(status,result){
 if(status===200&&result?.ok===true&&Number.isSafeInteger(result.result?.message_id)&&result.result.message_id>0)return {result:"sent",message:String(result.result.message_id),delay:60};
 if(status===429&&result?.ok===false&&result.error_code===429)return {result:"retry",message:null,delay:Math.max(60,Math.min(3600,Number(result.parameters?.retry_after)||60))};
 if([400,401,403,404].includes(status)&&result?.ok===false)return {result:"failed",message:null,delay:60};
 return {result:"uncertain",message:null,delay:60};
}
export async function runAuctionBroadcast(env=process.env,fetcher=fetch){
 if(env.V4_AUCTION_OFFICIAL_BROADCAST_ENABLED!=="true")return {enabled:false,sent:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,token=env.V4_AUCTION_OFFICIAL_BOT_TOKEN,chat=env.V4_AUCTION_OFFICIAL_CHANNEL_ID;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key||!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token??"")||!/^\-100\d{5,16}$/.test(chat??""))throw Error("Official channel configuration missing");
 const rpc=async(name,body={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Auction notice RPC failed");return r.json();
 };
 await rpc("v4_auction_queue_notices");
 const row=await rpc("v4_auction_claim_notice");if(!row)return {enabled:true,sent:false};
 let outcome={result:"uncertain",message:null,delay:60},emojiRendering;
 try{
  const compact=env.V4_OPS_COMPACT_BROADCAST_ENABLED==="true",custom=env.V4_OPS_BROADCAST_CUSTOM_EMOJI_ENABLED==="true";
  const tg=async(method,payload)=>{const res=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:chat,...payload}),signal:AbortSignal.timeout(10000)});return {status:res.status,data:await res.json()};};
  const payload=auctionNotice(row,{compact,custom});
  let res=await tg("sendMessage",payload);
  const customNotice=compact&&custom&&["listing","sold"].includes(row.kind);
  if(customNotice&&customEmojiRejected(res.status,res.data)){res=await tg("sendMessage",auctionNotice(row,{compact,custom:false}));emojiRendering="fallback_sent";}
  outcome=telegramOutcome(res.status,res.data);
  if(customNotice&&outcome.result==="sent"&&emojiRendering!=="fallback_sent")emojiRendering=await repairStrippedEmoji({payload,response:res,chatId:chat,edit:args=>tg("editMessageText",args)});
 }catch{/* Never print token, URL or uncertain request error. */}
 const done=await rpc("v4_auction_finish_notice",{p_key:row.event_key,p_lease:row.lease,p_result:outcome.result,p_message:outcome.message,p_delay:outcome.delay});
 if(done!==true)throw Error("Auction notice reconciliation required");
 return {enabled:true,sent:outcome.result==="sent",result:outcome.result,...(outcome.result==="sent"&&emojiRendering?{emoji_rendering:emojiRendering}:{})};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runAuctionBroadcast()))}catch{console.error("Auction broadcast unavailable; inspect private configuration and outbox");process.exitCode=1}
}
