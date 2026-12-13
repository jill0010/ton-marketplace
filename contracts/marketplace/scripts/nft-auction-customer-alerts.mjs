// Customer opt-in alerts, not official channel broadcasts. No default send.
import {pathToFileURL} from "node:url";
import {auctionNotice,telegramOutcome} from "./nft-auction-broadcast.mjs";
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
 let outcome={result:"uncertain",message:null,delay:60};
 try{
  if(!/^[1-9][0-9]{0,19}$/.test(row.telegram_id)||!["highest_bid","ending_soon","sold"].includes(row.kind))throw Error("Unexpected recipient");
  const payload=auctionNotice(row);
  const r=await fetcher("https://api.telegram.org/bot"+token+"/sendMessage",{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:row.telegram_id,...payload}),signal:AbortSignal.timeout(10000)});
  outcome=telegramOutcome(r.status,await r.json());
 }catch{/* unknown send outcome: no automatic retry */}
 if(await rpc("v4_auction_finish_customer_alert",{p_key:row.event_key,p_lease:row.lease,p_result:outcome.result,p_message:outcome.message,p_delay:outcome.delay})!==true)throw Error("Alert reconciliation required");
 return {enabled:true,sent:outcome.result==="sent",result:outcome.result};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{console.log(JSON.stringify(await runCustomerAuctionAlerts()))}catch{console.error("Customer auction alerts unavailable");process.exitCode=1}}
