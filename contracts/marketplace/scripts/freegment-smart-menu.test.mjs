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
function mock(){
 let state={},updates=[],n=100,locale={};const calls=[];
 const store={load:async()=>structuredClone(state),save:async s=>{state=structuredClone(s)}};
 const api=result=>({status:200,json:async()=>({ok:true,result})}),rpc=result=>({ok:true,json:async()=>result});
 const fetcher=async(u,o)=>{const name=u.split("/").at(-1),body=JSON.parse(o.body);calls.push({name,body});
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
