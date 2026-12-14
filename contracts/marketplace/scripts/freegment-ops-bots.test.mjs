import test from "node:test";import assert from "node:assert/strict";import {noticePayload,runOpsBots,customerPayload,runCustomerDispatch,runGrowthDiscovery,runGrowthNoticeEnqueue} from "./freegment-ops-bots.mjs";
test("disabled does not contact services",async()=>assert.deepEqual(await runOpsBots({},()=>{throw Error("unexpected")}),{enabled:false}));
test("private notice has no business or customer details",()=>{const p=noticePayload({kind:"urgent",chat_id:"10001",title:"secret",order_id:"secret"});assert.ok(!JSON.stringify(p).includes("secret"));assert.throws(()=>noticePayload({kind:"urgent",chat_id:"-1001"}))});
test("customer token is health only and wrong internal bot fails closed",async()=>{
 const env={V4_OPS_BOT_WORKER_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_INTERNAL_BOT_TOKEN:"1:"+"a".repeat(24),V4_OPS_CUSTOMER_BOT_TOKEN:"2:"+"b".repeat(24)};
 let calls=[];const r=await runOpsBots(env,async(u,o)=>{calls.push(u);if(u.endsWith("/getMe"))return {status:200,json:async()=>({ok:true,result:{is_bot:true,username:"FgmtBot"}})};return {ok:true,json:async()=>true}});
 assert.equal(r.health.internal,false);assert.equal(r.health.customer,true);assert.ok(!calls.some(x=>x.endsWith("v4_ops_bot_claim")||x.endsWith("sendMessage")));
});

test("published bilingual template retains fixed operations URL",()=>{const p=noticePayload({kind:"urgent",chat_id:"10001",template:{urgent_en:"Freegment urgent review",urgent_zh:"Freegment 紧急核查"}});assert.ok(p.text.includes("Freegment urgent review / Freegment 紧急核查"));assert.ok(p.text.endsWith("https://freegment.com/admin/tasks"));assert.throws(()=>noticePayload({kind:"urgent",chat_id:"10001",template:{urgent_en:"Freegment https://example.com",urgent_zh:"Freegment 紧急核查"}}))});

test("revoked notice is rejected immediately before send",async()=>{
 const env={V4_OPS_BOT_WORKER_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_INTERNAL_BOT_TOKEN:"1:"+"a".repeat(24)};
 const calls=[];const result=await runOpsBots(env,async(u,o)=>{const method=u.split("/").at(-1);calls.push(method);if(method==="getMe")return {status:200,json:async()=>({ok:true,result:{is_bot:true,username:"NFTtzbot"}})};if(method==="getChat")return {status:200,json:async()=>({ok:true,result:{type:"private",id:10001}})};if(method==="v4_ops_bot_claim")return {ok:true,json:async()=>({id:"fixture",lease:"lease",kind:"urgent",chat_id:"10001"})};return {ok:true,json:async()=>method!=="v4_ops_bot_authorize_send"}});
 assert.equal(result.sent,false);assert.ok(calls.includes("v4_ops_bot_authorize_send"));assert.ok(!calls.includes("sendMessage"));
});

test("customer pilot disabled and public links only",async()=>{
 assert.deepEqual(await runCustomerDispatch({},()=>{throw Error("network")}),{customer_dispatch:false});
 const p=customerPayload({kind:"menu_preview",chat_id:"10001",body_en:"Welcome to Freegment",body_zh:"欢迎使用 Freegment"});
 assert.equal(p.reply_markup.inline_keyboard.length,4);
 assert.ok(!JSON.stringify(p).includes("/admin"));
 assert.throws(()=>customerPayload({kind:"menu_preview",chat_id:"-1000001",body_en:"Welcome",body_zh:"欢迎使用"}));
});
test("customer dispatch does not replace webhook and rejects unauthorized channel",async()=>{
 const env={V4_OPS_CUSTOMER_DISPATCH_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_CUSTOMER_BOT_TOKEN:"2:"+"b".repeat(24)};
 const calls=[];const result=await runCustomerDispatch(env,async(u,o)=>{
 const method=u.split("/").at(-1);calls.push(method);
 const api=data=>({status:200,json:async()=>({ok:true,result:data})});
 if(method==="getMe")return api({id:20001,is_bot:true,username:"FgmtBot"});
 if(method==="getWebhookInfo")return api({url:"https://example.com/private-hook"});
 if(method==="getChat")return api({id:-1000001,type:"channel"});
 if(method==="getChatMember")return api({user:{id:20001},status:"administrator",can_post_messages:false});
 if(method==="v4_ops_customer_bot_claim")return {ok:true,json:async()=>({id:"fixture",lease:"lease",kind:"official_announcement",chat_id:"-1000001",body_en:"Official announcement",body_zh:"官方公告测试"})};
 return {ok:true,json:async()=>true};
 });
 assert.equal(result.webhook,"configured");assert.equal(result.sent,false);assert.ok(!calls.includes("sendMessage")&&!calls.includes("deleteWebhook")&&!calls.includes("getUpdates"));
});

test("growth discovery requires its own env gate and accepts only bounded aggregate results",async()=>{
 assert.deepEqual(await runGrowthDiscovery({},()=>{throw Error("network")}),{growth_discovery:false});
 const env={V4_OPS_GROWTH_DISCOVERY_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture"};
 const calls=[];
 const r=await runGrowthDiscovery(env,async(u,o)=>{calls.push(u);assert.equal(o.body,"{}");return {ok:true,json:async()=>({enabled:true,campaigns:2,reserved:3,skipped:0,budget_exhausted:0})}});
 assert.equal(r.reserved,3);assert.equal(calls.length,1);assert.ok(calls[0].endsWith("/v4_growth_discovery_tick"));
 await assert.rejects(()=>runGrowthDiscovery(env,async()=>({ok:true,json:async()=>({enabled:true,campaigns:6,reserved:3,skipped:0,budget_exhausted:0})})));
});

test("growth notification uses private chat, fixed rewards URL and separate opt-in",async()=>{
 const row={kind:"growth_status",chat_id:"10001",body_en:"Reward credited. Open My Rewards to review.",body_zh:"奖励已入账，请打开我的奖励查看。"};
 const p=customerPayload(row);
 assert.equal(p.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/invite#rewards");
 assert.throws(()=>customerPayload({...row,chat_id:"-1000001"}));
 assert.deepEqual(await runGrowthNoticeEnqueue({},()=>{throw Error("network")}),{growth_notice:false});
 const env={V4_OPS_GROWTH_NOTICE_ENABLED:"true",V4_OPS_CUSTOMER_DISPATCH_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture"};
 const r=await runGrowthNoticeEnqueue(env,async(u,o)=>{assert.ok(u.endsWith("/v4_growth_notice_tick"));assert.equal(o.body,"{}");return {ok:true,json:async()=>({enabled:true,queued:1})}});
 assert.equal(r.queued,1);
});

test("ordinary digest is a generic private operations message with official task link",()=>{const p=noticePayload({kind:"ordinary",chat_id:"10001",title:"private source",template:{ordinary_en:"untrusted secret"}});assert.ok(p.text.includes("有新待处理事项"));assert.ok(!JSON.stringify(p).includes("private source")&&!JSON.stringify(p).includes("untrusted secret"));assert.equal(p.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/admin/tasks");assert.throws(()=>noticePayload({kind:"ordinary",chat_id:"-10001"}));});

test("growth discovery exposes bounded automatic Ads counts without financial operations",async()=>{const env={V4_OPS_GROWTH_DISCOVERY_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture"};const v={enabled:true,campaigns:1,reserved:1,skipped:0,budget_exhausted:0,auto_ads_posted:1,auto_ads_blocked:0};const r=await runGrowthDiscovery(env,async()=>({ok:true,json:async()=>v}));assert.equal(r.auto_ads_posted,1);await assert.rejects(()=>runGrowthDiscovery(env,async()=>({ok:true,json:async()=>({...v,auto_ads_posted:101})})));});
