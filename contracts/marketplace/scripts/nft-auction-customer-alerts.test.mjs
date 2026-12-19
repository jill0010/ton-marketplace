import test from "node:test";import assert from "node:assert/strict";import {runCustomerAuctionAlerts} from "./nft-auction-customer-alerts.mjs";import {syncObservedAuction} from "./nft-auction-sync.mjs";
test("customer alerts default disabled and never call network",async()=>assert.deepEqual(await runCustomerAuctionAlerts({},()=>{throw Error("network")}),{enabled:false,sent:false}));
test("private snapshot sync needs disabled Testnet policy; no public state",async()=>{
 const p={networkGlobalId:-3,fixtureOnly:true,executionApproved:false,approvalExpiresAt:0,auction:"a",nft:"b",auctionId:"1",codeHash:"c"};
 const snapshot={...p,chainTime:1700000000,anchor:"f".repeat(64),state:2,paused:false,leading:"2",endsAt:"1700000100",lockedNano:"1500000000",nftOwner:"a",bids:[{id:"1",status:1},{id:"2",status:0}]};
 const observe=async(_p,_l,f)=>f({}, {snapshot,mayBroadcast:false});
 const r=await syncObservedAuction(p,{},observe,()=>{throw Error("network")});assert.equal(r.state,"active");assert.equal(r.bids,2);assert.equal(r.publicVisible,false);assert.equal(r.mayBroadcast,false);
 await assert.rejects(syncObservedAuction({...p,networkGlobalId:-239},{},observe));await assert.rejects(syncObservedAuction({...p,executionApproved:true},{},observe));
});
test("uncertain Telegram response is recorded and never replayed",async()=>{
 const calls=[],env={V4_AUCTION_CUSTOMER_ALERTS_ENABLED:"true",SUPABASE_URL:"https://test.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fake",V4_TELEGRAM_BOT_TOKEN:"123:"+"x".repeat(24),V4_AUCTION_CUSTOMER_BOT_ID:"123"};
 const row={kind:"highest_bid",auction_ref:"10000000-0000-0000-0000-000000000001",title:"synthetic",amount_nano:"1000000000",telegram_id:"42",event_key:"x",lease:"10000000-0000-0000-0000-000000000002",wallet:"0:"+"a".repeat(64),actor:"10000000-0000-0000-0000-000000000003",session_id:"10000000-0000-0000-0000-000000000004",identity_revision:"2026-12-19T00:00:00.123456Z",consent_at:"2026-12-19T00:00:01Z",subscription_created_at:"2026-12-19T00:00:02Z",subscription_generation:"10000000-0000-0000-0000-000000000005",deadline:null,status:"uncertain"};
 const f=async(url,opt)=>{calls.push({url,body:JSON.parse(opt.body)});if(url.includes("api.telegram.org"))throw Error("timeout");return new Response(JSON.stringify(url.endsWith("claim_customer_alert")?row:url.endsWith("authorize_customer_alert")?{...row,dispatch_authorized_at:"2026-12-19T00:00:03Z"}:true),{status:200})};
 const r=await runCustomerAuctionAlerts(env,f);assert.equal(r.result,"uncertain");assert.equal(calls.filter(x=>x.url.includes("api.telegram.org")).length,1);assert.equal(calls.at(-1).body.p_result,"uncertain");
});
