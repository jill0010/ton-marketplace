import test from "node:test";
import assert from "node:assert/strict";
import {languages,languagePrompt,welcome,smartKeyboard,smartAction,miniAppMenu,miniAppChatMenu,welcomeMessages,publicActionPayload} from "./freegment-smart-menu.mjs";
import {runCustomerPoll} from "./freegment-customer-poll.mjs";
const langKeys=["en","zh","zh-TW","ru","es","ja","fr","ar"];
const app={V4_OPS_CUSTOMER_MINI_APP_APPROVED:"true",V4_OPS_CUSTOMER_MINI_APP_URL:"https://freegment.com/mini-app",V4_OPS_CUSTOMER_MINI_APP_PAGES:"marketplace,assets,orders,auctions,store"};
test("all eight languages, exact 3x2 native layout, two-line clickable welcome",()=>{
 assert.deepEqual(Object.keys(languages),langKeys);
 assert.equal(languagePrompt("en").reply_markup.inline_keyboard.flat().length,8);
 for(const lang of langKeys){
  const p=welcome(lang),k=smartKeyboard(lang);
  assert.equal(p.text.split("\n").length,2);
  assert.equal(p.text.split("\n")[0],"Welcome to Freegment!");
  assert.equal(p.entities[1].url,"https://freegment.com");
  assert.equal(p.entities[1].length,p.text.split("\n")[0].length);
  assert.ok(p.link_preview_options.is_disabled);
  assert.deepEqual(k.keyboard.map(r=>r.length),[2,2,2]);
  assert.deepEqual(k.keyboard.flat().map(b=>smartAction(b.text,lang)),["lookup","market","subscriptions","invite","support","language"]);
  assert.ok(k.keyboard.flat().every(b=>Object.keys(b).length===1));
  assert.equal(welcomeMessages(lang,{}).length,1);
 }
});
test("five Mini App buttons only after exact approved route gates; no Premium or payment",()=>{
 assert.deepEqual(miniAppMenu("en",{}),[]);
 assert.deepEqual(miniAppMenu("en",{...app,V4_OPS_CUSTOMER_MINI_APP_URL:"https://evil.example/mini-app"}),[]);
 assert.deepEqual(miniAppMenu("en",app).map(r=>r.length),[1,2,2]);
 assert.deepEqual(miniAppMenu("en",{...app,V4_OPS_CUSTOMER_MINI_APP_PAGES:"assets"}).flat().map(b=>b.text),["My Assets"]);
 assert.equal(welcomeMessages("en",app).length,2);
 assert.equal(miniAppChatMenu("en",app),null);
 assert.deepEqual(miniAppChatMenu("en",{V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED:"true"}),{type:"default"});
 assert.equal(miniAppChatMenu("zh",{...app,V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED:"true"}).type,"web_app");
 assert.ok(welcome("fr",{slogan_en:"An approved slogan."}).text.endsWith("An approved slogan."));
 assert.ok(!welcome("en",{slogan_en:"https://evil.example/test"}).text.includes("evil.example"));
 assert.ok(!JSON.stringify(welcomeMessages("en",app)).match(/premium|payment|withdraw/i));
 assert.equal(publicActionPayload("orders","en",{}).reply_markup.inline_keyboard[0][0].url,"https://freegment.com/channels/orders");
});
const now=()=>1800000000000;
const base={V4_OPS_CUSTOMER_POLL_ENABLED:"true",V4_OPS_CUSTOMER_SMART_MENU_ENABLED:"true",V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_CUSTOMER_BOT_TOKEN:"1:"+"a".repeat(24)};
const msg=(update_id,id,text)=>({update_id,message:{chat:{type:"private",id},from:{id,is_bot:false},date:now()/1000,text}});
const cb=(update_id,id,chat,message_id,lang)=>({update_id,callback_query:{id:"callback-"+update_id,from:{id},message:{chat:{type:"private",id:chat},message_id},data:"fgml:"+lang}});
function mock(handlers={}){
 let state={},updates=[],n=100,locale={};const calls=[];
 const store={load:async()=>structuredClone(state),save:async s=>{state=structuredClone(s)}};
 const api=result=>({status:200,json:async()=>({ok:true,result})}),rpc=result=>({ok:true,json:async()=>result});
 const fetcher=async(u,o)=>{const name=u.split("/").at(-1),body=JSON.parse(o.body);calls.push({name,body});
  if(Object.hasOwn(handlers,name))return rpc(handlers[name](body));
  if(name==="answerInlineQuery")return api(true);
  if(name==="getMe")return api({is_bot:true,username:"FgmtBot",id:99});
  if(name==="getWebhookInfo")return api({url:""});
  if(name==="getUpdates")return api(updates);
  if(name==="v4_ops_customer_poll_context")return rpc(null);
  if(name==="v4_ops_customer_bot_slogans")return rpc({});
  if(name==="v4_ops_customer_bot_language")return rpc(locale[body.p_id]??null);
  if(name==="v4_ops_customer_bot_language_set"){locale[body.p_id]=body.p_language;return rpc(body.p_language)}
  if(name==="sendMessage")return api({message_id:++n});
  if(name==="editMessageText"||name==="answerCallbackQuery")return api(true);
  throw Error("Unexpected operation: "+name);
 };
 return {calls,locale,async run(u,env=base){updates=u;return runCustomerPoll(env,fetcher,store,now)},get state(){return state}};
}
test("first start, cross-chat/forged callback denial, locale persistence, referral restoration and no repeat prompt",async()=>{
 const f=mock(),id=10001,ref="a".repeat(32);
 await f.run([msg(1,id,"/start ref_"+ref)]);
 assert.equal(f.calls.find(c=>c.name==="sendMessage").body.reply_markup.inline_keyboard.flat().length,8);
 assert.equal(f.state.sessions[id].languagePrompt.ref,ref);
 await f.run([cb(2,10002,id,101,"ar"),cb(3,id,id,101,"xx"),cb(4,id,id,999,"ar")]);
 assert.deepEqual(f.locale,{});
 await f.run([cb(5,id,id,101,"ar")]);
 assert.equal(f.locale[id],"ar");
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_bot_language_set").length,1);
 assert.ok(f.calls.some(c=>JSON.stringify(c.body).includes("/invite?ref="+ref)));
 await f.run([cb(6,id,id,101,"zh"),msg(7,id,"/start")]);
 assert.equal(f.locale[id],"ar");
 const last=f.calls.filter(c=>c.name==="sendMessage").at(-1).body;
 assert.equal(last.reply_markup.keyboard.length,3);
 assert.ok(last.text.includes("أصولك"));
 assert.ok(!f.calls.some(c=>c.name.includes("payment")));
});
test("smart menu does not widen pilot permissions; public lookup stays gated",async()=>{
 const f=mock();await f.run([msg(1,10002,"/start")],{...base,V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED:"false"});
 assert.ok(!f.calls.some(c=>c.name==="sendMessage"||c.name==="v4_ops_customer_bot_language"));
 const g=mock();g.locale["10002"]="fr";await g.run([msg(1,10002,"Recherche NFT")]);
 assert.ok(g.calls.find(c=>c.name==="sendMessage").body.text.includes("Vérifiez"));
 assert.ok(!g.calls.some(c=>c.name==="v4-ops-nft-lookup"));
});

import {marketOptions,marketPanel,inlineArticles,marketQuery} from "./freegment-smart-market.mjs";
import {channelButton,compactBroadcast} from "./freegment-broadcast-template.mjs";
const live={...base,V4_OPS_CUSTOMER_MARKET_ENABLED:"true",V4_OPS_CUSTOMER_WATCH_ENABLED:"true",V4_OPS_CUSTOMER_INLINE_ENABLED:"true"};
const item={id:"a0000000-0000-0000-0000-000000000001",name:"@Sample",amount:"1.000000001",kind:"listing",at:"2026-12-16T11:00:00Z",fingerprint:"d".repeat(64),wallet:"private-field"};
const watch="b0000000-0000-0000-0000-000000000001";
const click=(n,id,chat,message_id,index=0)=>{
 const u=cb(n,id,chat,message_id,"");u.callback_query.data="fgw:"+index;return u;
};
const inline=(n,query)=>({update_id:n,inline_query:{id:"q"+n,from:{id:10001},query,offset:""}});
test("private market and inline results use only public fields and trusted routes across eight languages",async()=>{
 for(const lang of langKeys){
  const options=marketOptions(live),rpc=async()=>[item,{...item,name:"https://evil.invalid"},{...item,amount:"0"}];
  const {payload,offers}=await marketPanel("market","10001",lang,options,rpc);
  assert.equal(offers.length,1);
  assert.equal(payload.reply_markup.inline_keyboard[0][1].callback_data,"fgw:0");
  const results=await inlineArticles("new","10001",lang,options,rpc);
  assert.equal(results.length,1);
  assert.equal(results[0].reply_markup.inline_keyboard[0][1].url,"https://t.me/FgmtBot?start=watch_"+item.id);
  assert.match(payload.text,/1\.000000001 GRAM/);
  for(const value of [payload,results])assert.doesNotMatch(JSON.stringify(value),/private-field|dddddddd|evil\.invalid|Premium|undefined/);
 }
});
test("watch link restores first language choice, requires one fresh private click, denies replay and another sender",async()=>{
 let saved=false;
 const f=mock({
  v4_ops_customer_market:b=>b.p_owner?(saved?[{...item,watch}]:[]):[item],
  v4_ops_customer_watch:b=>{saved=b.p_add;return true}
 });
 await f.run([msg(1,10001,"/start watch_"+item.id),cb(2,10001,10001,101,"zh")],live);
 assert.equal(f.calls.find(c=>c.name==="v4_ops_customer_market").body.p_product,item.id);
 assert.equal(saved,false);
 await f.run([click(3,10002,10001,103),click(4,10001,10002,103),click(5,10001,10001,102),click(6,10001,10001,103,8)],live);
 assert.equal(saved,false);
 await f.run([click(7,10001,10001,103),click(8,10001,10001,103)],live);
 assert.equal(saved,true);
 await f.run([click(9,10001,10001,104)],live);
 assert.equal(saved,false);
 assert.deepEqual(f.calls.filter(c=>c.name==="v4_ops_customer_watch").map(c=>c.body),[
  {p_id:"10001",p_add:true,p_item:item.id,p_fingerprint:item.fingerprint},
  {p_id:"10001",p_add:false,p_item:watch,p_fingerprint:null}
 ]);
});
test("expired panels cannot mutate and rejected saves do not claim success",async()=>{
 const f=mock({v4_ops_customer_market:()=>[item],v4_ops_customer_watch:()=>false});
 f.locale[10001]="en";await f.run([msg(1,10001,"/market")],live);
 f.state.sessions[10001].market.at-=600000;
 await f.run([click(2,10001,10001,101),msg(3,10001,"/market"),click(4,10001,10001,102)],live);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_watch").length,1);
 assert.match(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.text,/Unavailable/);
});
test("inline mode is opt-in, personal and uncached; invite uses only an existing valid code",async()=>{
 const f=mock({v4_ops_customer_market:()=>[item],v4_ops_customer_invite:()=>null});
 await f.run([inline(1,"")]);
 assert.deepEqual(f.calls.find(c=>c.name==="getUpdates").body.allowed_updates,["message","callback_query"]);
 assert.ok(!f.calls.some(c=>c.name==="answerInlineQuery"));
 await f.run([inline(2,"new"),inline(3,"invite"),inline(4,"untrusted")],live);
 const answers=f.calls.filter(c=>c.name==="answerInlineQuery").map(c=>c.body);
 assert.deepEqual(answers.map(a=>a.results.length),[1,0,0]);
 assert.ok(answers.every(a=>a.is_personal&&a.cache_time===0));
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_market").length,1);
 const code="a".repeat(32);
 const result=await inlineArticles("invite","10001","en",marketOptions(live),async()=>code);
 assert.ok(result[0].reply_markup.inline_keyboard[0][0].url.endsWith("ref_"+code));
 assert.ok(!result[0].input_message_content.message_text.includes(code));
 assert.ok(!f.calls.some(c=>c.name==="sendMessage"));
});
test("inline pilot stays private; query normalization and fixed channel CTA",async()=>{
 const f=mock();
 await f.run([inline(1,"sale")],{...live,V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED:"false"});
 assert.deepEqual(f.calls.find(c=>c.name==="answerInlineQuery").body.results,[]);
 assert.ok(!f.calls.some(c=>c.name==="v4_ops_customer_market"));
 assert.equal(marketQuery("https://t.me/Sample").p_filter,"@sample");
 assert.equal(marketQuery("https://freegment.com/product/"+item.id).p_product,item.id);
 for(const bad of ["https://evil.invalid/product/"+item.id,"@x/../","invite","premium","%","_"])assert.equal(marketQuery(bad),null);
 const payload=compactBroadcast({...item,type:"username",url:"https://freegment.com/product/"+item.id});
 assert.deepEqual(payload.reply_markup.inline_keyboard.at(-1),[channelButton()]);
 assert.equal(channelButton().url,"https://t.me/FgmtAlerts");
});
