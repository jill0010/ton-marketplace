import test from "node:test";
import assert from "node:assert/strict";
import {normalizeLookup,lookupReply,liveLookupReply,runCustomerPoll,runCustomerContinuous,portfolioPage,giftLink,rewardSnapshotPayload} from "./freegment-customer-poll.mjs";
const env={V4_OPS_CUSTOMER_POLL_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_OPS_CUSTOMER_BOT_TOKEN:"1:"+"a".repeat(24)};
const clock=()=>1800000000000;
const update=(text,id=10001)=>({update_id:123,message:{date:clock()/1000,text,chat:{type:"private",id},from:{id,is_bot:false}}});
const fixture=(options={})=>{
 let state=options.state??{},calls=[];const saved=[];const store={load:async()=>({...state}),save:async s=>{state={...s};saved.push({...s})}};
 const api=result=>({status:200,json:async()=>({ok:true,result})});
 const rpc=result=>({ok:true,json:async()=>result});
 const fetcher=async(u,o)=>{const method=u.split("/").at(-1),body=JSON.parse(o.body);calls.push({method,body});
  if(method==="getMe")return api({is_bot:true,username:"FgmtBot"});
  if(method==="getWebhookInfo")return api({url:options.hook??""});
  if(method==="getUpdates")return options.conflict?{status:409,json:async()=>({ok:false})}:api(options.updates??[update("/start")]);
  if(method==="v4_ops_customer_lookup_context")return rpc(options.customerId===body.p_id?{welcome_en:"Welcome to Freegment",welcome_zh:"欢迎使用 Freegment",lookup_access:"customer"}:null);
  if(method==="v4_ops_customer_poll_context")return rpc((body.p_id==="10001"||options.pilotIds?.includes(body.p_id))?{welcome_en:"Welcome to Freegment",welcome_zh:"欢迎使用 Freegment"}:null);
  if(method==="v4_ops_support_bot")return rpc(options.supportTicket??null);
  if(method==="v4_growth_bot_consent")return rpc(body.p_enabled);
  if(method==="v4_growth_bot_my_rewards")return rpc(options.rewardSnapshot??null);
  if(["answerCallbackQuery","editMessageText","sendChatAction"].includes(method))return api(true);
  if(method==="sendMessage"){assert.ok(saved.some(s=>s.offset>=124));return api({message_id:42})}
  throw Error("Unexpected method");
 };
 return {store,fetcher,calls,saved};
};
test("disabled means no network",async()=>assert.deepEqual(await runCustomerPoll({},()=>{throw Error("network")}),{customer_poll:false}));
test("lookup is exact and historical",()=>{
 assert.deepEqual(normalizeLookup("@Example"),{kind:"username",value:"example"});
 assert.deepEqual(normalizeLookup("+88812345678"),{kind:"phone_number",value:"88812345678"});
 assert.equal(normalizeLookup("please check @example"),null);
 assert.equal(normalizeLookup("EQ"+"a".repeat(46)),null);
 assert.ok(lookupReply([{asset_type:"username",normalized_identifier:"example",nft_address:"0:"+"a".repeat(64),synced_at:"2026-11-10T00:00:00Z"}]).includes("current owner, price and availability are not verified"));
});
test("start replies with existing menu plus separate bottom keyboard",async()=>{
 const f=fixture();const result=await runCustomerPoll(env,f.fetcher,f.store,clock);
 assert.equal(result.sent,2);
 const replies=f.calls.filter(x=>x.method==="sendMessage");
 assert.ok(replies[0].body.reply_markup.inline_keyboard);
 assert.ok(replies[1].body.reply_markup.keyboard[0][0].text.includes("NFT Lookup"));
 assert.equal(replies[0].body.chat_id,"10001");
});
test("non-root updates are acknowledged without reply; webhook not touched",async()=>{
 const f=fixture({updates:[update("/start",10002)]});const result=await runCustomerPoll(env,f.fetcher,f.store,clock);assert.equal(result.sent,0);assert.ok(!f.calls.some(x=>x.method==="sendMessage"));
 const g=fixture({hook:"https://example.com/hook"});const blocked=await runCustomerPoll(env,g.fetcher,g.store,clock);assert.equal(blocked.webhook_blocked,true);assert.ok(!g.calls.some(x=>x.method==="getUpdates"));
});
test("409 conflict latches state and never calls polling again",async()=>{
 const f=fixture({conflict:true});assert.equal((await runCustomerPoll(env,f.fetcher,f.store,clock)).blocked,true);const n=f.calls.length;assert.equal((await runCustomerPoll(env,f.fetcher,f.store,clock)).blocked,true);assert.equal(f.calls.length,n);
});

test("live result must be recent verified provider observation",()=>{
 const now=clock(),r={status:"observed",source:"TonAPI",asset_type:"username",name:"@example",nft_address:"0:"+"a".repeat(64),owner_address:"0:"+"b".repeat(64),observed_at:new Date(now).toISOString()};
 assert.ok(liveLookupReply(r,now).includes("TonAPI"));
 assert.equal(liveLookupReply({...r,status:"unverified"},now),null);
 assert.equal(liveLookupReply({...r,observed_at:"2020-01-01T00:00:00Z"},now),null);
});

test("wallet and gift input and formatted partial sections",()=>{
 assert.deepEqual(normalizeLookup("https://t.me/nft/EvilEye-11014"),{kind:"gift",value:"evileye-11014"});
 assert.deepEqual(normalizeLookup("https://t.me/Example"),{kind:"username",value:"example"});
 assert.equal(normalizeLookup("https://evil.example/nft/EvilEye-11014"),null);
 const ts=new Date(clock()).toISOString(),a="0:"+"a".repeat(64);
 const wallet={address:a,is_wallet:true,gram:"41.97",usdt:null,items:{scanned:100,truncated:true,groups:{username:["@example"],phone_number:[],gift:[]}}};
 const msg=liveLookupReply({status:"wallet_observed",source:"TonAPI",observed_at:ts,wallet},clock());
 assert.ok(msg.includes("41.97")&&msg.includes("Unavailable")&&msg.includes("部分列表"));
 const gift=liveLookupReply({status:"gift_public",name:"Evil Eye #11014",slug:"evileye-11014",attributes:[{label:"Model",value:"Cirrus",rarity:"3%"}],source:"Telegram public page",observed_at:ts},clock());
 assert.ok(gift.includes("Cirrus (3%)")&&gift.includes("链上持有人、成交及赠送时间未核验"));
});

test("portfolio uses 50-item pages and exact native historical totals",()=>{
 const owner="0:"+"b".repeat(64),entries=Array.from({length:115},(_,n)=>({kind:"username",name:"@example"+n,address:"0:"+n.toString(16).padStart(64,"0")}));
 const sale={amount:"103",currency:"GRAM",at:new Date(clock()-1000).toISOString(),event_id:"c".repeat(64)};
 const v={name:"@example0",nft_address:entries[0].address,observed_at:new Date(clock()).toISOString(),history:{sales:[sale]},wallet:{address:owner,gram:"0.729244324",usdt:null,items:{complete:true,entries}}};
 const first=portfolioPage(v),last=portfolioPage(v,"username",2);
 assert.ok(first.text.includes("已取得成交价合计：103 TON"));
 assert.ok(first.text.includes("TON 计价覆盖：1/115"));
 assert.ok(first.text.includes("@example0 — 103 TON"));
 assert.ok(first.text.endsWith("1 / 3")&&last.text.endsWith("3 / 3"));
 assert.ok(!first.reply_markup.inline_keyboard.flat().some(b=>b.callback_data.startsWith("fgprice:")));
 assert.equal(portfolioPage(v,"username",3),null);
 assert.ok(portfolioPage({...v,history:null}).text.includes("已取得成交价合计：未取得"));
});

test("gift portfolio links use exact visible labels and fixed Telegram URLs",()=>{
 const owner="0:"+"b".repeat(64),entries=["Evil Eye #11014","Signet Ring #2359","Unknown gift"].map((name,n)=>({kind:"gift",name,address:"0:"+n.toString(16).padStart(64,"0")}));
 const v={name:"🎁 @example",nft_address:entries[0].address,observed_at:new Date(clock()).toISOString(),wallet:{address:owner,gram:"1",items:{complete:true,entries}}};
 const p=portfolioPage(v,"gift");
 assert.equal(p.entities.length,2);
 assert.deepEqual(p.entities.map(e=>[p.text.slice(e.offset,e.offset+e.length),e.url]),[["Evil Eye #11014","https://t.me/nft/evileye-11014"],["Signet Ring #2359","https://t.me/nft/signetring-2359"]]);
 assert.equal(giftLink("https://evil.example #1"),null);
 assert.equal(giftLink("Evil Eye #0"),null);
 assert.equal(giftLink("Evil Eye #001"),null);
 assert.ok(!p.reply_markup.inline_keyboard.flat().some(b=>b.callback_data.startsWith("fgdetail:")||b.text.includes("NFT 历史成交详情")));
 assert.ok(!p.reply_markup.inline_keyboard.flat().some(b=>b.callback_data.startsWith("fgprice:")));
 assert.ok(p.link_preview_options.is_disabled);
});

test("referral deep link only routes authorized pilot user to identity confirmation",async()=>{
 const code="a".repeat(32),f=fixture({updates:[update("/start ref_"+code)]});
 const res=await runCustomerPoll(env,f.fetcher,f.store,clock);
 assert.equal(res.sent,1);
 const msg=f.calls.find(x=>x.method==="sendMessage").body;
 assert.equal(msg.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/invite?ref="+code);
 assert.ok(msg.text.includes("Verify your wallet and Telegram identity"));
 assert.ok(msg.text.includes("Eligibility depends on active campaigns and review."));
 assert.ok(msg.text.includes("奖励资格以有效活动和审核结果为准"));
 assert.ok(!f.calls.some(x=>x.method==="v4_growth_bot_consent"));
 const g=fixture({updates:[update("/start ref_"+code,10002)]});
 assert.equal((await runCustomerPoll(env,g.fetcher,g.store,clock)).sent,0);
});

test("My Rewards routes only the authorized pilot to verified website",async()=>{
 const f=fixture({updates:[update("/rewards")]});
 assert.equal((await runCustomerPoll(env,f.fetcher,f.store,clock)).sent,1);
 const msg=f.calls.find(x=>x.method==="sendMessage").body;
 assert.equal(msg.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/invite#rewards");
 assert.ok(msg.text.includes("Verify your wallet"));
 const g=fixture({updates:[update("/rewards",10002)]});
 assert.equal((await runCustomerPoll(env,g.fetcher,g.store,clock)).sent,0);
});

test("opt-in reward commands work in customer private chat without root privileges",async()=>{
 const active={...env,V4_OPS_CUSTOMER_REWARD_COMMANDS_ENABLED:"true"};
 for(const [command,enabled] of [["/rewardson",true],["/rewardsoff",false],["/rewards",null]]){
  const f=fixture({updates:[update(command,10002)]});assert.equal((await runCustomerPoll(active,f.fetcher,f.store,clock)).sent,1);
  const c=f.calls.filter(x=>x.method==="v4_growth_bot_consent");if(enabled===null)assert.equal(c.length,0);else assert.deepEqual(c.map(x=>x.body),[{p_id:"10002",p_enabled:enabled}]);
  assert.ok(!f.calls.some(x=>x.method==="v4_ops_customer_poll_context"));assert.ok(f.calls.find(x=>x.method==="sendMessage").body.reply_markup.inline_keyboard[0][0].url==="https://freegment.com/invite#rewards");
 }
 const u=update("/rewardson",10002);u.message.chat.type="group";const f=fixture({updates:[u]});assert.equal((await runCustomerPoll(active,f.fetcher,f.store,clock)).sent,0);assert.ok(!f.calls.some(x=>x.method==="v4_growth_bot_consent"));
 const g=fixture({updates:[update("/rewardson",10002)]});assert.equal((await runCustomerPoll(env,g.fetcher,g.store,clock)).sent,0);assert.ok(!g.calls.some(x=>x.method==="v4_growth_bot_consent"));
});

test("reward snapshot uses integer amounts and never exposes private identifiers",async()=>{
 const v={available_nano:"10000000000",locked_nano:"0",ads_credited_nano:"10000000",min_nano:"10000000000",max_nano:"100000000000",daily_limit:1,withdrawal_enabled:true,ton_frozen:false,progress:{pending_ton_nano:"1",pending_ads_nano:"0",unposted_ton_nano:"0",unposted_ads_nano:"0"},credits:[{kind:"ads_credit",amount_nano:"10000000",credited_at:"2026-12-14T08:35:02Z",claim_id:"private-id",reversed_nano:"0"}],withdrawals:[{amount_nano:"10000000000",state:"approved",created_at:"2026-12-14T08:35:02Z"}]};
 const r=rewardSnapshotPayload(v);assert.ok(r.text.includes("0.01 TON")&&r.text.includes("0.000000001 TON")&&r.text.includes("尚未付款"));assert.ok(!r.text.includes("private-id"));assert.ok(r.reply_markup.inline_keyboard[0][0].text.includes("Withdraw TON"));
 assert.ok(!rewardSnapshotPayload({...v,withdrawal_enabled:false}).reply_markup.inline_keyboard[0][0].text.includes("Withdraw TON"));assert.ok(!rewardSnapshotPayload({...v,ton_frozen:true}).reply_markup.inline_keyboard[0][0].text.includes("Withdraw TON"));assert.ok(!rewardSnapshotPayload({...v,locked_nano:"1"}).reply_markup.inline_keyboard[0][0].text.includes("Withdraw TON"));
 assert.throws(()=>rewardSnapshotPayload({...v,available_nano:0.1}));
 const active={...env,V4_OPS_CUSTOMER_REWARD_COMMANDS_ENABLED:"true",V4_OPS_CUSTOMER_REWARD_READ_ENABLED:"true"};
 const f=fixture({updates:[update("/rewards",10002)],rewardSnapshot:v});assert.equal((await runCustomerPoll(active,f.fetcher,f.store,clock)).sent,1);assert.deepEqual(f.calls.find(x=>x.method==="v4_growth_bot_my_rewards").body,{p_id:"10002"});assert.ok(f.calls.find(x=>x.method==="sendMessage").body.text.includes("0.01 TON"));
 const g=fixture({updates:[update("/rewards",10002)]});await runCustomerPoll(active,g.fetcher,g.store,clock);assert.ok(g.calls.find(x=>x.method==="sendMessage").body.text.includes("15-minute Bot read access"));assert.ok(!g.calls.find(x=>x.method==="sendMessage").body.text.includes("0.01 TON"));
});

test("public navigation opt-in uses only official links and never enables privileged lookup",async()=>{
 const active={...env,V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED:"true"};
 const f=fixture({updates:[update("/start",10002)]});
 assert.equal((await runCustomerPoll(active,f.fetcher,f.store,clock)).sent,1);
 const reply=f.calls.find(x=>x.method==="sendMessage").body;
 assert.equal(reply.chat_id,"10002");
 assert.ok(reply.reply_markup.inline_keyboard.flat().every(b=>b.url.startsWith("https://freegment.com/")));
 assert.ok(!JSON.stringify(reply).includes("/admin"));
 for(const command of ["/lookup","@example","/rewardson"]){
  const g=fixture({updates:[update(command,10002)]});
  assert.equal((await runCustomerPoll(active,g.fetcher,g.store,clock)).sent,0);
 }
 const h=fixture({updates:[update("/start ref_"+"a".repeat(32),10002)]});
 assert.equal((await runCustomerPoll(active,h.fetcher,h.store,clock)).sent,1);
 assert.equal(h.calls.find(x=>x.method==="sendMessage").body.reply_markup.inline_keyboard[0][0].url,"https://freegment.com/invite?ref="+"a".repeat(32));
});
test("pilot lookup mode is isolated by chat and legacy global state discarded",async()=>{
 const a=update("/lookup",10001),b={...update("/menu",10002),update_id:124};
 const f=fixture({updates:[a,b],pilotIds:["10002"]});
 const result=await runCustomerPoll(env,f.fetcher,f.store,clock);
 assert.equal(result.sent,3);
 const s=await f.store.load();
 assert.equal(s.sessions["10001"].lookup,true);
 assert.equal(s.sessions["10002"].lookup,false);
 assert.equal(s.lookup,undefined);
 assert.equal(s.portfolio,undefined);
});

test("verified customer lookup is opt-in and cannot use historical fallback when live service disabled",async()=>{
 const active={...env,V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED:"true"};
 const a=update("/lookup",10002),b={...update("@example",10002),update_id:124};
 const f=fixture({updates:[a],customerId:"10002"});
 assert.equal((await runCustomerPoll(active,f.fetcher,f.store,clock)).sent,1);
 assert.equal((await f.store.load()).sessions["10002"].lookup,true);
 const g=fixture({updates:[a],customerId:"10002"});
 assert.equal((await runCustomerPoll(env,g.fetcher,g.store,clock)).sent,0);
});

test("support command creates only a private sender scoped ticket and does not grant lookup",async()=>{
 const active={...env,V4_OPS_CUSTOMER_SUPPORT_ENABLED:"true"};
 const f=fixture({updates:[update("/support trade",10002)],supportTicket:{id:"ticket-fixture",state:"open"}});
 assert.equal((await runCustomerPoll(active,f.fetcher,f.store,clock)).sent,1);
 assert.deepEqual(f.calls.find(x=>x.method==="v4_ops_support_bot").body,{p_id:"10002",p_category:"trade"});
 assert.ok(!f.calls.some(x=>x.method==="v4_ops_customer_poll_context"));
 const u=update("/support trade",10002);u.message.chat.type="group";const g=fixture({updates:[u]});assert.equal((await runCustomerPoll(active,g.fetcher,g.store,clock)).sent,0);
});

test("old price callback is acknowledged without any provider or privileged RPC request",async()=>{
 const u={update_id:123,callback_query:{id:"legacy",data:"fgprice:username:0",from:{id:10001,is_bot:false},message:{chat:{type:"private",id:10001},message_id:42}}};
 const f=fixture({updates:[u]});await runCustomerPoll(env,f.fetcher,f.store,clock);
 assert.equal(f.calls.find(x=>x.method==="answerCallbackQuery").body.text,"此功能已移除，请重新查询。");
 assert.ok(!f.calls.some(x=>x.method==="v4-ops-nft-lookup"||x.method==="v4_ops_customer_poll_context"));
});
test("immediate exit is not discarded by query throttle",async()=>{
 const f=fixture({state:{sessions:{"10001":{lookup:true,last_action:clock()-100,last_query:clock()-100}}},updates:[update("/exit")]});
 assert.equal((await runCustomerPoll(env,f.fetcher,f.store,clock)).sent,1);
 assert.equal((await f.store.load()).sessions["10001"].lookup,false);
});
test("continuous mode reuses recent health check and keeps one polling consumer",async()=>{
 const f=fixture({updates:[]});let batches=0;
 await runCustomerContinuous(env,f.fetcher,f.store,clock,async()=>{batches++},()=>batches>=3);
 assert.equal(f.calls.filter(x=>x.method==="getUpdates").length,3);
 assert.equal(f.calls.filter(x=>x.method==="getMe").length,1);
 assert.equal(f.calls.filter(x=>x.method==="getWebhookInfo").length,1);
});
test("continuous mode stops on conflict without another poll",async()=>{
 const f=fixture({conflict:true});
 const r=await runCustomerContinuous(env,f.fetcher,f.store,clock,async()=>{},()=>false);
 assert.equal(r.blocked,true);assert.equal(f.calls.filter(x=>x.method==="getUpdates").length,1);
});

test("transient Telegram identity and webhook responses recover without polling unverified or resetting the cursor",async()=>{
 const f=fixture({state:{offset:123,offset_at:clock()},updates:[update("/start")]});
 const retries=[],batches=[],trace=[];let checks=0,hooks=0,stopped=false;
 const fetcher=async(u,o)=>{
  const m=u.split("/").at(-1);trace.push(m);
  if(m==="getMe"&&++checks===1)return {status:502,json:async()=>({ok:false})};
  if(m==="getWebhookInfo"&&++hooks===2)return {status:429,json:async()=>({ok:false,parameters:{retry_after:42}})};
  return f.fetcher(u,o);
 };
 await runCustomerContinuous(env,fetcher,f.store,clock,async ms=>{retries.push(ms)},()=>stopped,r=>{batches.push(r);if(r.sent===2)stopped=true});
 assert.deepEqual(retries,[2000,42000]);
 assert.deepEqual(batches.map(r=>r.health_check??"success"),["getMe","getWebhookInfo","success"]);
 assert.equal(trace.filter(m=>m==="getUpdates").length,1);
 assert.equal(f.calls.find(x=>x.method==="getUpdates").body.offset,123);
 assert.ok(trace.indexOf("getUpdates")>trace.lastIndexOf("getWebhookInfo"));
 assert.equal((await f.store.load()).offset,124);
});
test("malformed health response and Telegram network failure retry with backoff and no polling",async()=>{
 const f=fixture({updates:[]}),waits=[],events=[];let attempts=0,stopped=false;
 const fetcher=async(u,o)=>{
  if(u.endsWith("/getMe")){
   attempts++;
   if(attempts===1)return {status:200,json:async()=>({ok:true,result:{}})};
   if(attempts===2)throw Error("network");
   if(attempts===3)return {status:403,json:async()=>({})};
  }
  return f.fetcher(u,o);
 };
 await runCustomerContinuous(env,fetcher,f.store,clock,async ms=>{waits.push(ms);if(ms===150)stopped=true},()=>stopped,r=>events.push(r));
 assert.deepEqual(waits,[2000,4000,8000,150]);
 assert.ok(events.every(r=>r.transient_failure===true));
 assert.equal(f.calls.filter(x=>x.method==="getUpdates").length,1);
});
test("definitive invalid credentials, wrong bot, or actual webhook still stop without polling",async()=>{
 for(const [check,status,data,expected] of [
  ["getMe",401,{ok:false,error_code:401},"healthy"],
  ["getMe",200,{ok:true,result:{is_bot:true,username:"DifferentBot"}},"healthy"],
  ["getWebhookInfo",403,{ok:false,error_code:403},"healthy"],
  ["getWebhookInfo",200,{ok:true,result:{url:"https://example.com/hook"}},"webhook_blocked"]
 ]){
  const f=fixture(),waits=[];
  const r=await runCustomerContinuous(env,async(u,o)=>u.endsWith("/"+check)?{status,json:async()=>data}:f.fetcher(u,o),f.store,clock,async ms=>{waits.push(ms)});
  assert.equal(r[expected],expected==="healthy"?false:true);
  assert.deepEqual(waits,[]);
  assert.ok(!f.calls.some(x=>x.method==="getUpdates"));
 }
});
