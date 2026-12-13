import test from "node:test";import assert from "node:assert/strict";import {noticePayload,runOpsBots} from "./freegment-ops-bots.mjs";
test("disabled does not contact services",async()=>assert.deepEqual(await runOpsBots({},()=>{throw Error("unexpected")}),{enabled:false}));
test("private notice has no business or customer details",()=>{const p=noticePayload({kind:"urgent",chat_id:"10001",title:"secret",order_id:"secret"});assert.ok(!JSON.stringify(p).includes("secret"));assert.throws(()=>noticePayload({kind:"urgent",chat_id:"-1001"}))});
test("customer token is health only and wrong internal bot fails closed",async()=>{
 const env={V4_OPS_BOT_WORKER_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_INTERNAL_BOT_TOKEN:"1:"+"a".repeat(24),V4_OPS_CUSTOMER_BOT_TOKEN:"2:"+"b".repeat(24)};
 let calls=[];const r=await runOpsBots(env,async(u,o)=>{calls.push(u);if(u.endsWith("/getMe"))return {status:200,json:async()=>({ok:true,result:{is_bot:true,username:"FgmtBot"}})};return {ok:true,json:async()=>true}});
 assert.equal(r.health.internal,false);assert.equal(r.health.customer,true);assert.ok(!calls.some(x=>x.endsWith("v4_ops_bot_claim")||x.endsWith("sendMessage")));
});

test("published bilingual template retains fixed operations URL",()=>{const p=noticePayload({kind:"urgent",chat_id:"10001",template:{urgent_en:"Freegment urgent review",urgent_zh:"Freegment 紧急核查"}});assert.ok(p.text.includes("Freegment urgent review / Freegment 紧急核查"));assert.ok(p.text.endsWith("https://ton-marketplace-cvj.pages.dev/admin/tasks"));assert.throws(()=>noticePayload({kind:"urgent",chat_id:"10001",template:{urgent_en:"Freegment https://example.com",urgent_zh:"Freegment 紧急核查"}}))});

test("revoked notice is rejected immediately before send",async()=>{
 const env={V4_OPS_BOT_WORKER_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_INTERNAL_BOT_TOKEN:"1:"+"a".repeat(24)};
 const calls=[];const result=await runOpsBots(env,async(u,o)=>{const method=u.split("/").at(-1);calls.push(method);if(method==="getMe")return {status:200,json:async()=>({ok:true,result:{is_bot:true,username:"NFTtzbot"}})};if(method==="getChat")return {status:200,json:async()=>({ok:true,result:{type:"private",id:10001}})};if(method==="v4_ops_bot_claim")return {ok:true,json:async()=>({id:"fixture",lease:"lease",kind:"urgent",chat_id:"10001"})};return {ok:true,json:async()=>method!=="v4_ops_bot_authorize_send"}});
 assert.equal(result.sent,false);assert.ok(calls.includes("v4_ops_bot_authorize_send"));assert.ok(!calls.includes("sendMessage"));
});
