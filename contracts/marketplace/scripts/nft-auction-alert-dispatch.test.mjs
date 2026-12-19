import test from "node:test";
import assert from "node:assert/strict";
import {runCustomerAuctionAlerts} from "./nft-auction-customer-alerts.mjs";
const env={V4_AUCTION_CUSTOMER_ALERTS_ENABLED:"true",V4_OPS_CUSTOMER_SMART_MENU_ENABLED:"true",SUPABASE_URL:"https://test.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"synthetic",V4_TELEGRAM_BOT_TOKEN:"123:"+"x".repeat(24),V4_AUCTION_CUSTOMER_BOT_ID:"123"};
const row={kind:"highest_bid",auction_ref:"10000000-0000-0000-0000-000000000001",title:"synthetic",amount_nano:"1000000000",telegram_id:"42",event_key:"x",lease:"10000000-0000-0000-0000-000000000002",wallet:"0:"+"a".repeat(64),actor:"10000000-0000-0000-0000-000000000003",session_id:"10000000-0000-0000-0000-000000000004",identity_revision:"2026-12-19T00:00:00.123456Z",consent_at:"2026-12-19T00:00:01Z",subscription_created_at:"2026-12-19T00:00:02Z",subscription_generation:"10000000-0000-0000-0000-000000000005",deadline:null,status:"uncertain"};
const permit={...row,dispatch_authorized_at:"2026-12-19T00:00:03Z"};
function fixture(value,fail=false){
 const calls=[];
 const fetcher=async(url,opts)=>{
  const name=url.split("/").at(-1),body=JSON.parse(opts.body);calls.push({name,body});
  if(name==="sendMessage")return new Response(JSON.stringify({ok:true,result:{message_id:9}}));
  if(name==="v4_auction_authorize_customer_alert"&&fail)return new Response("unavailable",{status:503});
  return new Response(JSON.stringify(name==="v4_auction_claim_customer_alert"?row:name==="v4_auction_authorize_customer_alert"?value:name==="v4_ops_customer_bot_language"?"en":true));
 };
 return {calls,fetcher};
}
test("R6 D dispatch denial makes no synthetic transport or finish request",async()=>{
 const f=fixture(null);assert.deepEqual(await runCustomerAuctionAlerts(env,f.fetcher),{enabled:true,sent:false,result:"authorization_blocked"});
 assert.equal(f.calls.at(-1).name,"v4_auction_authorize_customer_alert");assert.ok(!f.calls.some(c=>c.name==="sendMessage"||c.name==="v4_auction_finish_customer_alert"));
});
test("R6 D dispatch failure or exact binding replacement fails closed",async()=>{
 for(const f of [fixture(true),fixture({...permit,telegram_id:"43"}),fixture({...permit,identity_revision:"2026-12-19T00:00:00.123457Z"}),fixture({...permit,subscription_generation:row.lease}),fixture({...permit,lease:row.actor}),fixture(permit,true)]){
  await assert.rejects(runCustomerAuctionAlerts(env,f.fetcher));assert.ok(!f.calls.some(c=>c.name==="sendMessage"));
 }
});
test("R6 D successful authorization is last RPC before injected fake transport and exact finish",async()=>{
 const f=fixture(permit);assert.equal((await runCustomerAuctionAlerts(env,f.fetcher)).sent,true);
 assert.deepEqual(f.calls.map(c=>c.name),["v4_auction_queue_customer_alerts","v4_auction_claim_customer_alert","v4_ops_customer_bot_language","v4_auction_authorize_customer_alert","sendMessage","v4_auction_finish_customer_alert"]);
 assert.deepEqual(f.calls[3].body,{p_key:row.event_key,p_lease:row.lease});assert.equal(f.calls[4].body.chat_id,row.telegram_id);assert.equal(f.calls[5].body.p_lease,row.lease);assert.equal(f.calls[5].body.p_result,"sent");
});
test("R6 D disabled worker never calls even injected transport",async()=>{assert.deepEqual(await runCustomerAuctionAlerts({},()=>{throw Error("network")}),{enabled:false,sent:false})});
