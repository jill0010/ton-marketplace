import test from "node:test";import assert from "node:assert/strict";import {runTranslation} from "./freegment-translation.mjs";
const rid="/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/ci/providers/Microsoft.CognitiveServices/accounts/freegment-ci";
const env={V4_TRANSLATION_WORKER_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_AZURE_RESOURCE_ID:rid,V4_AZURE_ARM_TOKEN:"fixture",V4_AZURE_TRANSLATOR_KEY:"fixture",V4_AZURE_RESOURCE_REGION:"global"};
const resource={id:rid,kind:"TextTranslation",sku:{name:"F0"},location:"global",properties:{provisioningState:"Succeeded",customSubDomainName:"freegment-ci"}};
test("default disabled",async()=>assert.deepEqual(await runTranslation({},()=>{throw Error("unexpected")}),{enabled:false}));
test("paid SKU never claims or translates",async()=>{let n=0;const out=await runTranslation(env,async()=>{n++;return {ok:true,json:async()=>({...resource,sku:{name:"S1"}})}});assert.equal(n,1);assert.equal(out.verified,false)});
test("F0 checks, reserved job, one request and review result",async()=>{let paths=[];const out=await runTranslation(env,async(u,o)=>{paths.push(u);if(u.startsWith("https://management.azure.com"))return {ok:true,json:async()=>resource};if(u.endsWith("ads_queue_reviewed_copy"))return {ok:true,json:async()=>0};if(u.endsWith("v4_translation_claim"))return {ok:true,json:async()=>({id:"job",lease:"lease",lang:"zh",title:"Gifts",description:"Explore"})};if(u.includes("cognitiveservices.azure.com")){assert.ok(u.endsWith("to=zh-Hans"));return {ok:true,json:async()=>[{translations:[{to:"zh-Hans",text:"礼物"}]},{translations:[{to:"zh-Hans",text:"探索"}]}]}};assert.ok(u.endsWith("v4_translation_finish"));assert.equal(JSON.parse(o.body).p_title,"礼物");return {ok:true,json:async()=>true}});assert.equal(paths.length,5);assert.equal(out.received,true)});

import {detectSource,freeSubscriptions,runCloudflareTranslation} from "./freegment-translation-cloudflare.mjs";
const cfEnv={V4_TRANSLATION_WORKER_ENABLED:"true",V4_TRANSLATION_PROVIDER:"cloudflare_free",V4_CF_FREE_CONFIRMED:"true",V4_CF_ACCOUNT_ID:"a".repeat(32),V4_CF_AI_TOKEN:"ai-fixture",V4_CF_BILLING_READ_TOKEN:"billing-fixture",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture"};
test("Cloudflare denies paid or unreadable account before claiming",async()=>{
 for(const data of [{success:false},{success:true,result:[{state:"Paid",price:5,rate_plan:{id:"WORKERS_PAID"}}]},{success:true,result:[{state:"Provisioned",price:0,rate_plan:{id:"WORKERS_UNKNOWN"}}]}]){
  let count=0;const out=await runTranslation(cfEnv,async()=>{count++;return {ok:true,json:async()=>data}});
  assert.equal(out.verified,false);assert.equal(count,1);
 }
 assert.equal(freeSubscriptions({success:true,result:[],result_info:{total_pages:2}}),false);
});
test("Cloudflare exact source and Chinese variant, paid fallback impossible",async()=>{
 const paths=[];const out=await runCloudflareTranslation(cfEnv,async(u,o)=>{
  paths.push(u);
  if(u.endsWith("/subscriptions"))return {ok:true,json:async()=>({success:true,result:[]})};
  if(u.endsWith("ads_queue_reviewed_copy"))return {ok:true,json:async()=>0};
  if(u.endsWith("v4_translation_claim_cloudflare"))return {ok:true,json:async()=>({id:"job",lease:"lease",lang:"zh-TW",title:"Beautiful gifts",description:"Explore our collection"})};
  if(u.includes("/ai/run/")){const b=JSON.parse(o.body);assert.equal(b.source_lang,"en");assert.equal(b.target_lang,"zh");assert.equal(o.headers.Authorization,"Bearer ai-fixture");return {ok:true,json:async()=>({success:true,result:{translated_text:"礼物",usage:{neurons:0.5}}})}};
  assert.ok(u.endsWith("v4_translation_finish"));const b=JSON.parse(o.body);assert.equal(b.p_title,"禮物");assert.equal(b.p_failed,false);return {ok:true,json:async()=>true};
 },(text,target)=>{assert.equal(target,"zh-TW");return text.replace("礼","禮")});
 assert.equal(paths.length,6);assert.equal(out.received,true);assert.equal(out.neurons,1);
});
test("ambiguous text never sent to Cloudflare and failed job is not retried",async()=>{
 assert.equal(detectSource("ABC"),null);assert.equal(detectSource("欢迎购买礼物"),"zh");assert.equal(detectSource("美しいギフト"),"ja");
 const out=await runCloudflareTranslation(cfEnv,async(u,o)=>{
  if(u.endsWith("/subscriptions"))return {ok:true,json:async()=>({success:true,result:[]})};
  if(u.endsWith("ads_queue_reviewed_copy"))return {ok:true,json:async()=>0};
  if(u.endsWith("v4_translation_claim_cloudflare"))return {ok:true,json:async()=>({id:"job",lease:"lease",lang:"fr",title:"ABC",description:""})};
  assert.ok(u.endsWith("v4_translation_finish"));assert.equal(JSON.parse(o.body).p_failed,true);return {ok:true,json:async()=>true};
 });
 assert.equal(out.received,false);
});
