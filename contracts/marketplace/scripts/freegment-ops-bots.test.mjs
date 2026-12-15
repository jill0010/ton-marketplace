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

import {broadcastEmoji,compactBroadcast,remainingTime,customEmojiRejected,customEmojiMissing,repairStrippedEmoji} from "./freegment-broadcast-template.mjs";
test("official compact format uses exact custom emoji ids, HTML escaping and short link",()=>{
 const p=compactBroadcast({kind:"listing",type:"username",name:"@svip221",amount:"200",url:"https://freegment.com/username/svip221",deadline:1800000000+86400},{custom:true,now:1800000000000});
 assert.match(p.text,/Freegment\.com<\/a><\/b>\n\n/);assert.ok(p.text.includes(broadcastEmoji.brand[0])&&p.text.includes(broadcastEmoji.sale[0])&&p.text.includes(broadcastEmoji.clock[0]));
 assert.match(p.text,/1d 0h/);assert.match(p.text,/<code>200<\/code> GRAM/);assert.equal(p.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/username/svip221");
 const q=compactBroadcast({kind:"sale",type:"gift",name:"A < B & C",amount:"1.25",url:"https://freegment.com/product/12345678-1234-1234-1234-123456789abc"});
 assert.match(q.text,/A &lt; B &amp; C/);assert.ok(!q.text.includes("tg-emoji")&&!q.text.includes("⌛"));
 assert.throws(()=>compactBroadcast({kind:"listing",type:"username",name:"@test",amount:"2",url:"https://evil.example"}));
 assert.equal(remainingTime(null),"");assert.throws(()=>remainingTime(1800000000,1800000000000));
 assert.equal(customEmojiRejected(400,{ok:false,description:"custom emoji not allowed"}),true);assert.equal(customEmojiRejected(500,{ok:false,description:"custom emoji"}),false);
});
test("compact dispatch falls back only after explicit custom emoji rejection and fresh authorization",async()=>{
 const env={V4_OPS_CUSTOMER_DISPATCH_ENABLED:"true",V4_OPS_COMPACT_BROADCAST_ENABLED:"true",V4_OPS_BROADCAST_CUSTOM_EMOJI_ENABLED:"true",V4_OPS_TRADE_BROADCAST_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_CUSTOMER_BOT_TOKEN:"2:"+"b".repeat(24)};
 let sends=[],authorizations=0;
 const r=await runCustomerDispatch(env,async(u,o)=>{
 const method=u.split("/").at(-1),api=data=>({status:200,json:async()=>({ok:true,result:data})}),rpc=data=>({ok:true,json:async()=>data});
 if(method==="getMe")return api({id:20001,is_bot:true,username:"FgmtBot"});
 if(method==="getWebhookInfo")return api({url:""});
 if(method==="getChat")return api({id:-1000001,type:"channel"});
 if(method==="getChatMember")return api({user:{id:20001},status:"administrator",can_post_messages:true});
 if(method==="v4_ops_customer_bot_claim")return rpc({id:"fixture",lease:"lease",kind:"official_announcement",chat_id:"-1000001",body_en:"New listing",body_zh:"新商品上架"});
 if(method==="v4_ops_trade_broadcast_content")return rpc({kind:"listing",type:"username",name:"@test",amount:"2",url:"https://freegment.com/username/test",deadline:null});
 if(method==="v4_ops_customer_bot_authorize"){authorizations++;return rpc(true);}
 if(method==="sendMessage"){sends.push(JSON.parse(o.body));return sends.length===1?{status:400,json:async()=>({ok:false,description:"custom emoji not allowed"})}:api({message_id:1});}
 return rpc(true);
 });
 assert.equal(r.sent,true);assert.equal(sends.length,2);assert.equal(authorizations,2);assert.match(sends[0].text,/tg-emoji/);assert.ok(!sends[1].text.includes("tg-emoji"));
});

test("silent custom emoji stripping repairs the same message and preserves countdown and price",async()=>{
 const payload=compactBroadcast({kind:"listing",type:"username",name:"@test",amount:"200",url:"https://freegment.com/username/test",deadline:1800086400},{custom:true,now:1800000000000});
 const chatId="-1000001",message={message_id:4,chat:{id:-1000001},entities:[]};
 assert.equal(customEmojiMissing(payload,message),true);
 assert.equal(customEmojiMissing(payload,{entities:["brand","sale","clock"].map(k=>({type:"custom_emoji",custom_emoji_id:broadcastEmoji[k][0]}))}),false);
 let edits=0;
 const response={status:200,data:{ok:true,result:message}};
 const r=await repairStrippedEmoji({payload,response,chatId,edit:async args=>{edits++;assert.equal(args.message_id,4);assert.equal(args.chat_id,chatId);assert.match(args.text,/^<b><a href="https:\/\/freegment\.com">Freegment\.com<\/a><\/b>\n\n/);assert.ok(!args.text.includes("®")&&!args.text.includes("tg-emoji"));assert.match(args.text,/1d 0h/);assert.match(args.text,/<code>200<\/code> GRAM/);return {status:200,data:{ok:true,result:{...message,text:"Freegment.com\n\nFor Sale"}}};}});
 assert.equal(r,"fallback_edited");assert.equal(edits,1);
 assert.equal(await repairStrippedEmoji({payload,response,chatId,edit:async()=>{throw Error("timeout")}}),"repair_unconfirmed");
 assert.equal(await repairStrippedEmoji({payload,response:{status:500,data:{}},chatId,edit:async()=>{throw Error("must not edit")}}),"unconfirmed");
 assert.equal(await repairStrippedEmoji({payload,response,chatId:"-1000002",edit:async()=>{throw Error("must not edit")}}),"repair_unconfirmed");
});
test("successful silent stripping stays sent even if the same-message repair times out",async()=>{
 const env={V4_OPS_CUSTOMER_DISPATCH_ENABLED:"true",V4_OPS_COMPACT_BROADCAST_ENABLED:"true",V4_OPS_BROADCAST_CUSTOM_EMOJI_ENABLED:"true",V4_OPS_TRADE_BROADCAST_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_CUSTOMER_BOT_TOKEN:"2:"+"b".repeat(24)};
 let sends=0,edits=0,finish;
 const r=await runCustomerDispatch(env,async(u,o)=>{
 const method=u.split("/").at(-1),api=data=>({status:200,json:async()=>({ok:true,result:data})}),rpc=data=>({ok:true,json:async()=>data});
 if(method==="getMe")return api({id:20001,is_bot:true,username:"FgmtBot"});
 if(method==="getWebhookInfo")return api({url:""});
 if(method==="getChat")return api({id:-1000001,type:"channel"});
 if(method==="getChatMember")return api({user:{id:20001},status:"administrator",can_post_messages:true});
 if(method==="v4_ops_customer_bot_claim")return rpc({id:"fixture",lease:"lease",kind:"official_announcement",chat_id:"-1000001",body_en:"New listing",body_zh:"新商品上架"});
 if(method==="v4_ops_trade_broadcast_content")return rpc({kind:"listing",type:"username",name:"@test",amount:"2",url:"https://freegment.com/username/test",deadline:null});
 if(method==="sendMessage"){sends++;return api({message_id:4,chat:{id:-1000001},entities:[]});}
 if(method==="editMessageText"){edits++;assert.equal(JSON.parse(o.body).message_id,4);throw Error("timeout");}
 if(method==="v4_ops_customer_bot_finish"){finish=JSON.parse(o.body);return rpc(true);}
 return rpc(true);
 });
 assert.equal(r.sent,true);assert.equal(r.emoji_rendering,"repair_unconfirmed");assert.equal(sends,1);assert.equal(edits,1);assert.equal(finish.p_result,"sent");assert.equal(finish.p_message,"4");
});
