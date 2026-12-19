// Customer opt-in alerts, not official channel broadcasts. No default send.
import {copy} from "./freegment-customer-copy.mjs";
import {menuWords,validLanguage} from "./freegment-smart-menu.mjs";
import {pathToFileURL} from "node:url";
import {auctionNotice,telegramOutcome} from "./nft-auction-broadcast.mjs";
export function customerAuctionNotice(row,lang){
 const legacy=auctionNotice(row);
 if(!validLanguage(lang))return legacy;
 const key={highest_bid:"auctionBid",ending_soon:"auctionEnding",sold:"auctionSold"}[row.kind];
 if(!key)return legacy;
 const n=BigInt(row.amount_nano),f=(n%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");
 const title=row.title.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu," ").slice(0,255);
 const text=[copy(lang,key),title,String(n/1000000000n)+(f?"."+f:"")+" GRAM"];
 if(row.kind==="ending_soon"&&Number.isSafeInteger(row.deadline)&&row.deadline>0&&row.deadline<=4102444800)text.push(new Date(row.deadline*1000).toISOString());
 return {...legacy,text:text.join("\n"),reply_markup:{inline_keyboard:[[{text:copy(lang,"detail"),url:"https://freegment.com/auction/"+row.auction_ref}],[{text:menuWords(lang)[1],url:"https://t.me/FgmtAlerts"}]]}};
}
// A claimed lease cannot be reused or silently replaced by the send check.
function sameAuthorizedAlert(row,permit){
 const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
 return !!permit&&permit.status==="uncertain"&&typeof permit.dispatch_authorized_at==="string"&&Number.isFinite(Date.parse(permit.dispatch_authorized_at))&&
 uuid.test(row.lease??"")&&uuid.test(row.actor??"")&&uuid.test(row.session_id??"")&&uuid.test(row.subscription_generation??"")&&
 typeof row.identity_revision==="string"&&Number.isFinite(Date.parse(row.identity_revision))&&typeof row.consent_at==="string"&&Number.isFinite(Date.parse(row.consent_at))&&
 ["event_key","lease","wallet","actor","session_id","telegram_id","identity_revision","consent_at","subscription_created_at","subscription_generation","auction_ref","kind","title","amount_nano","deadline"].every(k=>Object.hasOwn(row,k)&&Object.hasOwn(permit,k)&&row[k]===permit[k]);
}
export async function runCustomerAuctionAlerts(env=process.env,fetcher=fetch){
 if(env.V4_AUCTION_CUSTOMER_ALERTS_ENABLED!=="true")return {enabled:false,sent:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY,token=env.V4_TELEGRAM_BOT_TOKEN,bot=env.V4_AUCTION_CUSTOMER_BOT_ID;
 if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key||!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token??"")||!bot||token.split(":")[0]!==bot)throw Error("Customer bot configuration unavailable");
 const rpc=async(name,body={})=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error("Customer alert RPC failed");return r.json();
 };
 await rpc("v4_auction_queue_customer_alerts");
 const row=await rpc("v4_auction_claim_customer_alert");if(!row)return {enabled:true,sent:false};
 if(!/^[1-9][0-9]{0,19}$/.test(row.telegram_id)||!["highest_bid","ending_soon","sold"].includes(row.kind))throw Error("Unexpected recipient");
 let lang=null;
 if(env.V4_OPS_CUSTOMER_SMART_MENU_ENABLED==="true")try{lang=await rpc("v4_ops_customer_bot_language",{p_id:row.telegram_id})}catch{}
 const payload=customerAuctionNotice(row,lang);
 // Last database check after preparation. No fallback to the claimed row.
 const permit=await rpc("v4_auction_authorize_customer_alert",{p_key:row.event_key,p_lease:row.lease});
 if(permit===null)return {enabled:true,sent:false,result:"authorization_blocked"};
 if(!sameAuthorizedAlert(row,permit))throw Error("Alert dispatch binding mismatch");
 let outcome={result:"uncertain",message:null,delay:60};
 try{
  const r=await fetcher("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:row.telegram_id,...payload}),signal:AbortSignal.timeout(10000)});
  outcome=telegramOutcome(r.status,await r.json());
 }catch{/* unknown send outcome: no automatic retry */}
 if(await rpc("v4_auction_finish_customer_alert",{p_key:row.event_key,p_lease:row.lease,p_result:outcome.result,p_message:outcome.message,p_delay:outcome.delay})!==true)throw Error("Alert reconciliation required");
 return {enabled:true,sent:outcome.result==="sent",result:outcome.result};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await runCustomerAuctionAlerts()))}catch{console.error("Customer auction alerts unavailable");process.exitCode=1}}
