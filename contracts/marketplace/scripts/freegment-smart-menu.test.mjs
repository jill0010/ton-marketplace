import test from "node:test";
import assert from "node:assert/strict";
import {languages,languagePrompt,welcome,smartKeyboard,smartAction,miniAppMenu,miniAppChatMenu,miniAppRuntimeEnv,welcomeMessages,publicActionPayload} from "./freegment-smart-menu.mjs";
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
  if(name==="answerInlineQuery"||name==="setChatMenuButton")return api(true);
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

import {alertTarget,directWatchPanel,alertSubscriptions,deliverWatchAlert,watchAlertPayload} from "./freegment-watch-alerts.mjs";
const alerts={...live,V4_OPS_CUSTOMER_WATCH_ALERTS_ENABLED:"true"};
const alertRow={key:"test-key",lease:"c0000000-0000-0000-0000-000000000001",chat_id:"10001",kind:"price",
 id:item.id,name:"@Sample",amount:"8",previous:"10"};
test("website deep links require an actual authorized current candidate and an explicit opt-in",async()=>{
 let enabled=false;
 const f=mock({
  v4_ops_customer_watch_target:b=>({...item,source:b.p_source}),
  v4_ops_customer_watch_alert_set:b=>{assert.equal(b.p_id,"10001");enabled=b.p_enable;return true},
  v4_ops_customer_watch_alert_list:()=>[{watch,name:item.name,enabled}],
  v4_ops_customer_market:()=>[{...item,watch}],
  v4_ops_customer_watch_scan:()=>0,v4_ops_customer_watch_claim:()=>null
 });
 const start="/start watch_"+item.id;
 await f.run([msg(1,10001,start),cb(2,10001,10001,101,"zh")],alerts);
 assert.equal(enabled,false);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_watch_target").length,1);
 assert.match(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.text,/私聊接收/);
 await f.run([click(3,10002,10001,103),click(4,10001,10002,103),click(5,10001,10001,103)],alerts);
 assert.equal(enabled,true);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_watch_alert_set").length,1);
 await f.run([click(6,10001,10001,103),click(7,10001,10001,104)],alerts);
 assert.equal(enabled,false);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_watch_alert_set").length,2);
 assert.match(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.text,/提醒已关闭/);
});
test("direct auction route, eight languages and removable watches; malformed targets suppressed",async()=>{
 assert.equal(alertTarget("auction_watch_"+item.id).source,"auction");
 assert.equal(alertTarget("watch_../../"),null);
 for(const lang of langKeys){
  const candidate=await directWatchPanel({source:"auction",id:item.id},lang,async()=>({...item,source:"auction"}));
  assert.equal(candidate.offers.length,1);
  assert.equal(candidate.payload.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/auction/"+item.id);
  const list=await alertSubscriptions("10001",lang,async(name)=>name.includes("alert_list")?
    [{watch,name:item.name,enabled:false}]:[{...item,watch}]);
  assert.equal(list.offers.length,2);
  assert.equal(list.offers[0].p_enable,true);
  assert.equal(list.offers[1].p_add,false);
  const price=watchAlertPayload(alertRow,lang);
  assert.match(price.text,/10 → 8 GRAM/);
  const auction=watchAlertPayload({...alertRow,kind:"ending_soon",ends:1800000000},lang);
  assert.equal(auction.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/auction/"+item.id);
 }
 const bad=await directWatchPanel({source:"product",id:item.id},"en",async()=>({...item,name:"https://evil.invalid",source:"product"}));
 assert.deepEqual(bad.offers,[]);
});
test("alert lease is rechecked after language lookup, consent or pilot denial suppresses, timeouts are uncertain",async()=>{
 for(const mode of ["sent","revoked","pilot","timeout","429"]){
  const calls=[];let attempts=0;
  const rpc=async(name,b)=>{calls.push([name,b]);if(name.endsWith("_scan"))return 1;
   if(name.endsWith("_claim"))return alertRow;if(name.endsWith("_authorize"))return mode!=="revoked";
   if(name.endsWith("_finish"))return true;throw Error(name)};
  const tg=async(method,body)=>{attempts++;assert.equal(method,"sendMessage");assert.equal(body.chat_id,"10001");assert.ok(!JSON.stringify(body).includes("test-key"));
   if(mode==="timeout")throw Error("timeout");if(mode==="429")return {status:429,data:{ok:false}};
   return {status:200,data:{ok:true,result:{message_id:99}}};};
  const delivered=await deliverWatchAlert({rpc,tg,allowed:async()=>mode!=="pilot",langFor:async()=>"fr"});
  const finish=calls.at(-1)[1];
  assert.equal(delivered,mode==="sent");assert.equal(attempts,["revoked","pilot"].includes(mode)?0:1);
  assert.equal(finish.p_result,{sent:"sent",revoked:"suppressed",pilot:"suppressed",timeout:"uncertain",429:"failed"}[mode]);
  assert.equal(finish.p_message,mode==="sent"?"99":null);
 }
});
test("alert scan off by default, one send in existing poll loop, and subscriptions link is read-only",async()=>{
 const f=mock({v4_ops_customer_watch_scan:()=>1,v4_ops_customer_watch_claim:()=>alertRow,
  v4_ops_customer_watch_authorize:()=>true,v4_ops_customer_watch_finish:()=>true,
  v4_ops_customer_watch_alert_list:()=>[],v4_ops_customer_market:()=>[]});
 f.locale[10001]="en";
 await f.run([],live);
 assert.ok(!f.calls.some(c=>c.name==="v4_ops_customer_watch_scan"));
 await f.run([msg(1,10001,"/start subscriptions")],alerts);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_watch_scan").length,1);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_watch_finish").length,1);
 assert.ok(!f.calls.some(c=>c.name==="v4_ops_customer_watch_alert_set"));
});

import {customerMenuConfig,customerActions} from "./freegment-smart-menu.mjs";
import {copy,localizedKeys,localizedLanguages} from "./freegment-customer-copy.mjs";
import {supportPanel} from "./freegment-smart-support.mjs";
import {nftShortcutRows} from "./freegment-nft-shortcuts.mjs";
import {lookupReply,liveLookupReply,portfolioPage,rewardSnapshotPayload} from "./freegment-customer-poll.mjs";
import {customerPayload} from "./freegment-ops-bots.mjs";
import {nativeSelector,nativeImportReply} from "./freegment-native-chat.mjs";
test("every fixed customer copy has eight nonempty translations; exact public and financial values preserved",()=>{
 assert.deepEqual(localizedLanguages,langKeys);
 for(const key of localizedKeys())for(const lang of langKeys)assert.ok(copy(lang,key).trim().length>0,key+"/"+lang);
 const raw="0:"+"a".repeat(64),record={asset_type:"username",normalized_identifier:"example",nft_address:raw,synced_at:new Date(now()).toISOString()};
 const wallet={status:"wallet_observed",source:"TonAPI",observed_at:new Date(now()).toISOString(),wallet:{address:raw,is_wallet:true,gram:"1.123456789",usdt:"3",items:{entries:[],complete:false}}};
 const gift={status:"gift_public",source:"Telegram public page",observed_at:wallet.observed_at,name:"Evil Eye #1",slug:"evileye-1",attributes:[{label:"Model",value:"Cirrus",rarity:"3%"}]};
 const rewards={withdrawal_enabled:true,ton_frozen:false,daily_limit:1,available_nano:"1000000000",locked_nano:"0",ads_credited_nano:"0",min_nano:"1",max_nano:"1000000000",progress:{pending_ton_nano:"0",pending_ads_nano:"0",unposted_ton_nano:"0",unposted_ads_nano:"0"},credits:[{kind:"ton",amount_nano:"1000000000",credited_at:wallet.observed_at,reversed_nano:"1"}],withdrawals:[]};
 for(const lang of langKeys){
  assert.ok(lookupReply([record],lang).includes(raw));
  assert.ok(liveLookupReply(wallet,now(),lang).includes("1.123456789"));
  assert.ok(liveLookupReply(gift,now(),lang).includes("Cirrus (3%)"));
  assert.ok(portfolioPage(wallet,"username",0,lang).text.includes("1.123456789"));
  assert.ok(rewardSnapshotPayload(rewards,lang).text.includes("0.000000001 TON"));
  assert.ok(nativeSelector(lang).reply_markup.keyboard[0][0].request_chat.chat_is_channel===true);
  assert.ok(nativeImportReply({p_type:"channel",p_username:"sample"},"imported",lang).text.includes("@sample"));
  const notice=customerPayload({kind:"growth_status",chat_id:"10001",body_en:"TON reward credited. Open My Rewards.",body_zh:"TON 奖励已入账，请查看我的奖励。"},lang);
  assert.equal(notice.text,copy(lang,"creditedTon"));
 }
});
test("published menu controls order and labels with stable actions even after renaming, rejects collisions or arbitrary URLs",async()=>{
 const config={menu_order:"support,lookup,market,subscriptions,invite,language",menu_support_en:"Help desk",menu_lookup_en:"Find NFT"};
 const keys=smartKeyboard("en",false,config).keyboard.flat().map(b=>b.text);
 assert.deepEqual(keys.slice(0,2),["💬 Help desk","🔎 Find NFT"]);
 assert.deepEqual(keys.map(k=>smartAction(k,"en",config)),config.menu_order.split(","));
 assert.equal(smartAction("💬 Help desk","en",{menu_lookup_en:"Help desk"}),"support");
 assert.equal(smartAction("Support","en",config),"support");
 assert.equal(smartAction("/language","en",config),"language");
 assert.deepEqual(customerMenuConfig("en",{menu_order:"lookup,lookup,lookup"}).order,customerActions);
 assert.equal(customerMenuConfig("en",{menu_support_en:"NFT Lookup"}).labels.support,"Support");
 assert.equal(customerMenuConfig("en",{menu_support_en:"https://evil.invalid"}).labels.support,"Support");
 const f=mock({v4_ops_customer_bot_slogans:()=>config});
 f.locale[10001]="en";await f.run([msg(1,10001,"/start"),msg(2,10001,"💬 Help desk")]);
 assert.deepEqual(f.calls.filter(c=>c.name==="sendMessage")[0].body.reply_markup.keyboard.flat().map(b=>b.text),keys);
 assert.equal(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/support");
});
test("support category and issue selection create no ticket until one fresh private confirmation",async()=>{
 const submitted=[],ticket={id:"a0000000-0000-0000-0000-000000000009",category:"trade",issue:"order",state:"open"};
 const f=mock({v4_ops_support_bot_v2:b=>{submitted.push(b);return ticket}});
 const flags={...base,V4_OPS_CUSTOMER_SUPPORT_ENABLED:"true"};
 f.locale[10001]="zh";
 const supportClick=(n,id,chat,message_id,index=0)=>{const u=cb(n,id,chat,message_id,"");u.callback_query.data="fgs:"+index;return u};
 await f.run([msg(1,10001,"/support"),supportClick(2,10001,10001,101),supportClick(3,10001,10001,102)],flags);
 assert.equal(submitted.length,0);
 assert.match(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.text,/确认提交/);
 await f.run([supportClick(4,10002,10001,103),supportClick(5,10001,10002,103),supportClick(6,10001,10001,103),supportClick(7,10001,10001,103)],flags);
 assert.deepEqual(submitted,[{p_id:"10001",p_category:"trade",p_issue:"order"}]);
 assert.match(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.text,/等待处理/);
 await f.run([supportClick(8,10001,10001,104)],flags);
 assert.deepEqual(submitted.at(-1),{p_id:"10001",p_category:null,p_issue:null});
 const empty=await supportPanel("fr","10001",{kind:"status"},async()=>null);
 assert.equal(empty.payload.text.includes(copy("fr","noTicket")),true);
});
test("NFT shortcuts require an exact observed asset and verified listing; no wallet or private details are shareable",async()=>{
 const raw="0:"+"c".repeat(64),o={status:"observed",asset_type:"username",nft_address:raw,name:"@Sample",owner_address:"0:"+"f".repeat(64),wallet:{gram:"987654321"}};
 const calls=[];const rpc=async(name,params)=>{calls.push([name,params]);return name.endsWith("shortcuts")?{source:"product",id:item.id}:[{id:item.id,kind:"listing"}]};
 const features={alerts:true,inline:true,support:true};
 const rows=await nftShortcutRows(o,{kind:"username",value:"sample"},"ar",features,rpc);
 assert.equal(rows[0].length,3);
 assert.equal(rows[0][1].url,"https://t.me/FgmtBot?start=watch_"+item.id);
 assert.equal(rows[0][2].switch_inline_query,item.id);
 assert.doesNotMatch(JSON.stringify(rows),/987654321|ffffffffff|cccccccccc/);
 assert.deepEqual(await nftShortcutRows(o,{kind:"username",value:"other"},"en",features,rpc),[]);
 assert.deepEqual(await nftShortcutRows({...o,status:"wallet_observed"},{kind:"nft_address",value:raw},"en",features,rpc),[]);
 assert.equal(calls.length,2);
 assert.deepEqual(await nftShortcutRows(o,{kind:"username",value:"sample"},"en",features,async()=>({source:"product",id:"evil"})),[]);
});
import {customerAuctionNotice,runCustomerAuctionAlerts} from "./nft-auction-customer-alerts.mjs";
test("legacy customer auction sender localizes only its private payload and retains exact amount and receipt handling",async()=>{
 const row={kind:"highest_bid",auction_ref:item.id,title:"@Sample",amount_nano:"1000000001",telegram_id:"10001",event_key:"key",lease:"10000000-0000-0000-0000-000000000002",wallet:"0:"+"a".repeat(64),actor:"10000000-0000-0000-0000-000000000003",session_id:"10000000-0000-0000-0000-000000000004",identity_revision:"2026-12-19T00:00:00.123456Z",consent_at:"2026-12-19T00:00:01Z",subscription_created_at:"2026-12-19T00:00:02Z",subscription_generation:"10000000-0000-0000-0000-000000000005",deadline:null,status:"uncertain"};
 for(const lang of langKeys){
  const notice=customerAuctionNotice(row,lang);
  assert.match(notice.text,/1\.000000001 GRAM/);
  assert.ok(notice.text.includes(copy(lang,"auctionBid")));
  assert.equal(notice.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/auction/"+item.id);
 }
 const calls=[],env={V4_AUCTION_CUSTOMER_ALERTS_ENABLED:"true",V4_OPS_CUSTOMER_SMART_MENU_ENABLED:"true",SUPABASE_URL:"https://test.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fake",V4_TELEGRAM_BOT_TOKEN:"123:"+"x".repeat(24),V4_AUCTION_CUSTOMER_BOT_ID:"123"};
 const f=async(u,opt)=>{
  const name=u.split("/").at(-1),body=JSON.parse(opt.body);calls.push({name,body});
  const result=name==="v4_auction_claim_customer_alert"?row:name==="v4_auction_authorize_customer_alert"?{...row,dispatch_authorized_at:"2026-12-19T00:00:03Z"}:name==="v4_ops_customer_bot_language"?"ja":name==="sendMessage"?{ok:true,result:{message_id:21}}:true;
  return new Response(JSON.stringify(result),{status:200});
 };
 assert.equal((await runCustomerAuctionAlerts(env,f)).sent,true);
 assert.ok(calls.find(c=>c.name==="sendMessage").body.text.includes(copy("ja","auctionBid")));
 assert.deepEqual(calls.at(-3),{name:"v4_auction_authorize_customer_alert",body:{p_key:row.event_key,p_lease:row.lease}});
 assert.equal(calls.at(-1).body.p_lease,row.lease);
 assert.equal(calls.at(-1).body.p_result,"sent");
});
test("first support deep link resumes after language choice without submitting a ticket",async()=>{
 const flags={...base,V4_OPS_CUSTOMER_SUPPORT_ENABLED:"true"};
 for(const [start,expected] of [["/start support",/Elige una categoría/],["/support trade",/Elige el problema/]]){
  const f=mock({v4_ops_support_bot_v2:()=>{throw Error("unexpected create")}});
  await f.run([msg(1,10001,start),cb(2,10001,10001,101,"es")],flags);
  assert.equal(f.locale[10001],"es");
  assert.match(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.text,expected);
  assert.ok(!f.calls.some(c=>c.name==="v4_ops_support_bot_v2"));
 }
});
test("live NFT poll sends localized verified shortcuts and keeps continuous lookup mode",async()=>{
 const raw="0:"+"c".repeat(64);
 const v={status:"observed",source:"TonAPI",observed_at:new Date(now()).toISOString(),asset_type:"username",nft_address:raw,name:"@Sample"};
 const f=mock({"v4_ops_customer_poll_context":()=>({lookup_access:"root"}),"v4-ops-nft-lookup":()=>v,
  v4_ops_customer_nft_shortcuts:()=>({source:"product",id:item.id}),v4_ops_customer_market:()=>[{id:item.id,kind:"listing"}]});
 f.locale[10001]="fr";
 await f.run([msg(1,10001,"/lookup"),msg(2,10001,"@Sample")],{
  ...alerts,V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED:"true",V4_OPS_CUSTOMER_NFT_SHORTCUTS_ENABLED:"true"});
 const replies=f.calls.filter(c=>c.name==="sendMessage").map(c=>c.body);
 assert.equal(replies.length,2);
 assert.ok(replies[0].reply_markup.keyboard);
 assert.ok(replies[1].reply_markup.inline_keyboard.flat().some(b=>b.switch_inline_query===item.id));
 assert.equal(f.state.sessions[10001].lookup,true);
 assert.equal(f.calls.filter(c=>c.name==="v4_ops_customer_bot_slogans").length,1);
});

test("live verified bot ID gates five Web App buttons and the per-chat resident menu; withdrawal restores default",async()=>{
 const env={...base,...app,V4_OPS_CUSTOMER_MINI_APP_BOT_ID:"99",V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED:"true"};
 const f=mock();f.locale["10001"]="zh";
 await f.run([msg(1,10001,"/start")],env);
 const welcome=f.calls.find(c=>c.name==="sendMessage");
 assert.deepEqual(welcome.body.reply_markup.inline_keyboard.map(r=>r.length),[1,2,2]);
 assert.deepEqual(f.calls.find(c=>c.name==="setChatMenuButton").body,{chat_id:10001,menu_button:{type:"web_app",text:"打开 Freegment",web_app:{url:"https://freegment.com/mini-app?page=marketplace"}}});
 await f.run([msg(2,10001,"/start")],{...env,V4_OPS_CUSTOMER_MINI_APP_BOT_ID:"100"});
 assert.equal(f.calls.filter(c=>c.name==="setChatMenuButton").at(-1).body.menu_button.type,"default");
 assert.equal(f.calls.filter(c=>c.name==="sendMessage").at(-1).body.reply_markup.keyboard.length,3);
 assert.deepEqual(miniAppMenu("en",miniAppRuntimeEnv(env,undefined)),[]);
});

test("root-only smart trial preserves the existing public menu and never leases global watch notifications",async()=>{
 let active=true;
 const f=mock({v4_ops_customer_poll_context:b=>active&&b.p_id==="10001"?{}:null,
  v4_ops_customer_lookup_context:b=>b.p_id==="10001"?{lookup_access:"pilot"}:null});
 const env={...alerts,...app,V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED:"true",V4_OPS_CUSTOMER_SMART_PILOT_ONLY:"true",
  V4_OPS_CUSTOMER_MINI_APP_BOT_ID:"99",V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED:"true"};
 f.locale[10001]="zh";
 await f.run([msg(1,10002,"/start"),msg(2,10001,"/start")],env);
 const sent=f.calls.filter(c=>c.name==="sendMessage");
 assert.ok(sent.some(c=>c.body.chat_id==="10002"));
 assert.ok(!sent.filter(c=>c.body.chat_id==="10002").some(c=>JSON.stringify(c.body).includes("web_app")));
 assert.equal(sent.filter(c=>c.body.chat_id==="10001")[0].body.reply_markup.inline_keyboard.flat().length,5);
 assert.deepEqual(f.calls.filter(c=>c.name==="setChatMenuButton").map(c=>c.body.chat_id),[10001]);
 assert.ok(!f.calls.some(c=>c.name.includes("watch_alert")||c.name==="v4_ops_customer_bot_language_set"));
 await f.run([msg(3,10002,"/language"),msg(4,10001,"/language")],env);
 const prompt=f.state.sessions[10001].languagePrompt;
 assert.ok(prompt);assert.ok(!f.state.sessions[10002]?.languagePrompt);
 active=false;
 await f.run([cb(5,10001,10001,prompt.messageId,"fr")],env);
 assert.equal(f.locale[10001],"zh");
 assert.ok(!f.calls.some(c=>c.name==="v4_ops_customer_bot_language_set"));
});

test("root trial authorization outage fails closed without disabling legacy public menu",async()=>{
 const f=mock({v4_ops_customer_poll_context:()=>{throw Error("unavailable")},v4_ops_customer_lookup_context:()=>null});
 await f.run([msg(1,10002,"/start")],{...base,...app,V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED:"true",
  V4_OPS_CUSTOMER_SMART_PILOT_ONLY:"true",V4_OPS_CUSTOMER_MINI_APP_BOT_ID:"99",V4_OPS_CUSTOMER_MINI_APP_MENU_MANAGED:"true"});
 assert.equal(f.calls.filter(c=>c.name==="sendMessage").length,1);
 assert.ok(!f.calls.some(c=>c.name==="setChatMenuButton"));
 assert.ok(!f.calls.some(c=>c.name==="v4_ops_customer_bot_language"));
});
