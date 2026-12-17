import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash,createHmac,generateKeyPairSync,sign} from "node:crypto";
import {verifyMiniApp,customerBotId,miniAppPages,miniAppOrigin} from "./verify.mjs";
import {handleMiniApp} from "./handler.mjs";
import copyData from "../../../src/mini-app/copy-data.json" with {type:"json"};
const {dictionary,keys}=copyData,pages=Object.keys(copyData.pages);
import {miniAppMenu,menuWords} from "../../../contracts/marketplace/scripts/freegment-smart-menu.mjs";
const now=1800000000,bot=customerBotId,token=bot+":"+"f".repeat(30),uid=4321098765432;
const approved={V4_OPS_CUSTOMER_MINI_APP_APPROVED:"true",V4_OPS_CUSTOMER_MINI_APP_URL:miniAppOrigin+"/mini-app",V4_OPS_CUSTOMER_MINI_APP_PAGES:"marketplace, assets,orders,auctions,store",V4_OPS_CUSTOMER_MINI_APP_BOT_ID:bot,V4_OPS_CUSTOMER_BOT_TOKEN:token,V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fake-fixture"};
const payload=(over={})=>({auth_date:String(now),query_id:"fixture",user:JSON.stringify({id:uid,first_name:"A&B + 中",is_bot:false}),...over});
const sorted=(x,exclude=[])=>Object.entries(x).filter(([k])=>!exclude.includes(k)).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+"="+v).join("\n");
function signedHmac(over={},t=token){
 const fields=payload(over),secret=createHmac("sha256","WebAppData").update(t).digest();
 return new URLSearchParams({...fields,hash:createHmac("sha256",secret).update(sorted(fields)).digest("hex")}).toString();
}
function signedEd(over={},id=bot){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const fields=payload(over),value=sign(null,Buffer.from(id+":WebAppData\n"+sorted(fields)),privateKey).toString("base64url");
 return {data:new URLSearchParams({...fields,signature:value,hash:"a".repeat(64)}).toString(),key:publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex")};
}
test("production algorithm Ed25519 verifies canonical fields with injected offline key, rejects tamper and wrong Bot",async()=>{
 const x=signedEd();
 assert.deepEqual(await verifyMiniApp(x.data,bot,undefined,now,x.key),{id:String(uid),expiresAt:now+900,profile:{displayName:"A&B + 中",username:null}});
 assert.equal(await verifyMiniApp(x.data,"987654",undefined,now,x.key),null);
 const mutated=new URLSearchParams(x.data);mutated.set("user",JSON.stringify({id:42}));
 assert.equal(await verifyMiniApp(mutated.toString(),bot,undefined,now,x.key),null);
 assert.equal(await verifyMiniApp(x.data,bot,undefined,now),null);
});
test("legacy Telegram WebAppData HMAC accepts exact signed user and rejects alternate Bot, unsigned or modified fields",async()=>{
 const raw=signedHmac();
 assert.deepEqual(await verifyMiniApp(raw,bot,token,now),{id:String(uid),expiresAt:now+900,profile:{displayName:"A&B + 中",username:null}});
 assert.equal(await verifyMiniApp(raw,"987654",token,now),null);
 assert.equal(await verifyMiniApp(raw,bot,undefined,now),null);
 assert.equal(await verifyMiniApp(raw,bot,bot+":"+"x".repeat(30),now),null);
 assert.equal(await verifyMiniApp(raw.replace("fixture","edited"),bot,token,now),null);
 assert.equal(await verifyMiniApp(signedHmac({signature:"a".repeat(86)}),bot,token,now),null);
});
test("reject stale/future auth, duplicate keys, malformed encoding, bot and unsafe user IDs",async()=>{
 for(const raw of [signedHmac({auth_date:String(now-900)}),signedHmac({auth_date:String(now+31)}),signedHmac()+"&user=x",signedHmac()+"&query_id=x",signedHmac()+"&%ZZ=x",signedHmac({user:JSON.stringify({id:uid,is_bot:true})}),signedHmac({user:JSON.stringify({id:Number.MAX_SAFE_INTEGER+1})}),signedHmac({user:JSON.stringify({id:"123"})}),signedHmac({query_id:"x\nuser=42"})]){
  assert.equal(await verifyMiniApp(raw,bot,token,now),null);
 }
});
const req=(body,origin=miniAppOrigin,method="POST",url="https://example.supabase.co/functions/v1/v4-customer-mini-app")=>new Request(url,{method,headers:{origin,"content-type":"application/json"},...(method==="POST"?{body:JSON.stringify(body)}:{})});
const body=(page="assets",offset=0)=>({page,offset,initData:signedHmac()});
const noNetwork=()=>{throw Error("unexpected upstream")};
test("origin, method, input shape and invalid identity fail before any RPC",async()=>{
 const cases=[[req(body()),{},401],[req(body(),"https://other.example"),approved,403],[req(body(),miniAppOrigin,"GET"),approved,405],
 [req({...body(),telegram_id:"99"}),approved,400],[req(body("private")),approved,400],[req(body("assets",1)),approved,400],
 [req({...body(),initData:"forged"}),approved,401],[req(body("assets")),{V4_OPS_CUSTOMER_BOT_TOKEN:token},503]];
 for(const [request,env,status] of cases){let n=0;const r=await handleMiniApp(request,env,()=>{n++;return noNetwork()},()=>now);assert.equal(r.status,status);assert.equal(n,0)}
 const opt=await handleMiniApp(req(null,miniAppOrigin,"OPTIONS"),approved,noNetwork,()=>now);assert.equal(opt.status,204);assert.equal(opt.headers.get("access-control-allow-origin"),miniAppOrigin);
});
test("every view RPC is bound to verified identity and only documented rows are returned; no caching",async()=>{
 for(const page of miniAppPages){
  const r=await handleMiniApp(req(body(page,20)),approved,async(url,options)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_release"));assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_page:page,p_offset:20});
   return Response.json({ready:true,pages,language:"zh-TW",more:true,rows:[{id:"synthetic",name:"@mine",status:"listed",amount:"2.5",category:"username",wallet:"hidden",private_owner:"hidden"}]});
  },()=>now);
  assert.equal(r.status,200);assert.match(r.headers.get("cache-control"),/no-store/);
  const result=await r.json();assert.equal(result.language,"zh-TW");assert.equal(result.page,page);assert.deepEqual(result.rows,[{id:"synthetic",name:"@mine",status:"listed",amount:"2.5",category:"username"}]);assert.equal(result.expiresAt,now+900);
 }
});
test("invalid projection, throttling, and expiry during fetch fail closed",async()=>{
 for(const [value,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{ready:false},503],[{ready:true,pages,rows:[{name:"x"}],more:false},503]])assert.equal((await handleMiniApp(req(body()),approved,async()=>Response.json(value),()=>now)).status,status);
 let clock=now;const expired=await handleMiniApp(req(body()),approved,async()=>{clock=now+900;return Response.json({ready:true,pages,more:false,rows:[]})},()=>clock);
 assert.equal(expired.status,401);
});
test("database release policy cannot inherit or be overridden by obsolete environment flags",async()=>{
 const env={...approved,V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED:"true",V4_OPS_CUSTOMER_SMART_PILOT_ONLY:"false",V4_OPS_CUSTOMER_MINI_APP_BOT_ID:"123456"};
 const r=await handleMiniApp(req(body()),env,async(_url,options)=>{
  assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_page:"assets",p_offset:0});
  return Response.json({denied:true});
 },()=>now);
 assert.equal(r.status,403);assert.equal((await r.json()).error,"page_disabled");
});
test("signed requests honor database disable and page allowlist; invalid policy fails closed",async()=>{
 const env={SUPABASE_URL:approved.SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY:approved.SUPABASE_SERVICE_ROLE_KEY,V4_OPS_CUSTOMER_BOT_TOKEN:token};
 const disabled=await handleMiniApp(req(body()),env,async()=>Response.json({disabled:true}),()=>now);
 assert.equal(disabled.status,503);assert.deepEqual(await disabled.json(),{error:"disabled"});
 const ok=await handleMiniApp(req(body()),env,async()=>Response.json({ready:true,pages:["assets"],rows:[],more:false}),()=>now);
 assert.equal(ok.status,200);assert.deepEqual((await ok.json()).pages,["assets"]);
 for(const invalid of [undefined,[],["marketplace"],["assets","assets"],["assets","unknown"]]){
  const r=await handleMiniApp(req(body()),env,async()=>Response.json({ready:true,pages:invalid,rows:[],more:false}),()=>now);
  assert.equal(r.status,503);
 }
});
test("page allowlists and five navigation destinations agree across Edge, frontend and Bot; eight complete language packs",()=>{
 assert.deepEqual(pages,miniAppPages);assert.equal(customerBotId,"9247468922");
 for(const locale of Object.keys(dictionary)){
  assert.equal(dictionary[locale].length,Object.keys(keys).length);
  assert.ok(dictionary[locale].every(s=>typeof s==="string"&&s.trim()));
  const buttons=miniAppMenu(locale,approved).flat();
  assert.deepEqual(buttons.map(b=>new URL(b.web_app.url).searchParams.get("page")),pages);
  assert.deepEqual(buttons.map(b=>b.text),menuWords(locale).slice(9,14));
  for(const page of pages)assert.ok(dictionary[locale][keys[page]]);
 }
});
test("discovery only accepts an explicit public page, bounded literal query and enumerated category",async()=>{
 const malformed=[
  {...body("assets"),filters:{query:"private",category:"all"}},
  {...body("orders"),filters:{query:"",category:"all"}},
  {...body("marketplace"),filters:{query:"visible",category:"all",owner:"42"}},
  {...body("marketplace"),filters:{query:"visible",category:"channel"}},
  {...body("marketplace"),filters:{query:"a".repeat(101),category:"all"}},
  {...body("marketplace"),filters:{query:" x ",category:"all"}},
  {...body("marketplace"),filters:{query:"foo\nbar",category:"all"}},
  {...body("marketplace"),filters:{query:"x",category:"all"},telegram_id:"42"},
  {...body("auctions"),filters:null},
  {...body("auctions"),filters:{query:"x",category:"gift"},initData:"forged"}
 ];
 for(const b of malformed){let calls=0;const r=await handleMiniApp(req(b),approved,()=>{calls++;return noNetwork()},()=>now);assert.equal(r.status,b.initData==="forged"?401:400);assert.equal(calls,0)}
});
test("verified discovery delegates shared policy and exact filters; keeps old clients compatible",async()=>{
 for(const page of ["marketplace","auctions"]){
  const r=await handleMiniApp(req({...body(page,20),filters:{query:"%_@名",category:"number"}}),approved,async(url,options)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_discover"));
   assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_page:page,p_offset:20,p_query:"%_@名",p_category:"number"});
   return Response.json({ready:true,pages,language:"zh",more:false,discovery:true,rows:[{id:"fixture",name:"%_@名",status:"listed",category:"phone_number",private_wallet:"hidden"}]});
  },()=>now);
  assert.equal(r.status,200);const result=await r.json();assert.equal(result.discovery,true);assert.equal(result.rows[0].category,"phone_number");assert.equal(Object.hasOwn(result.rows[0],"private_wallet"),false);
 }
 const old=await handleMiniApp(req(body("marketplace")),approved,async(url,options)=>{
  assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_release"));assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_page:"marketplace",p_offset:0});
  return Response.json({ready:true,pages,language:"en",more:false,rows:[]});
 },()=>now);
 assert.equal(old.status,200);assert.equal(Object.hasOwn(await old.json(),"discovery"),false);
 const newDb=await handleMiniApp(req(body("marketplace")),approved,async()=>Response.json({ready:true,pages,rows:[],more:false,discovery:true}),()=>now);
 assert.equal((await newDb.json()).discovery,true);
 const privatePage=await handleMiniApp(req(body("assets")),approved,async()=>Response.json({ready:true,pages,rows:[],more:false,discovery:true}),()=>now);
 assert.equal(Object.hasOwn(await privatePage.json(),"discovery"),false);
});
test("discovery fails closed on unavailable capability, denial, quota and expired identity",async()=>{
 const b={...body("marketplace"),filters:{query:"x",category:"all"}};
 for(const [data,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{ready:true,pages,rows:[],more:false},503]]){
  const r=await handleMiniApp(req(b),approved,async()=>Response.json(data),()=>now);assert.equal(r.status,status);
 }
 let clock=now;const expired=await handleMiniApp(req(b),approved,async()=>{clock=now+900;return Response.json({ready:true,pages,rows:[],more:false,discovery:true})},()=>clock);assert.equal(expired.status,401);
});
test("category catalog checks four exact public categories, query, listing and sort before RPC",async()=>{
 const catalog={category:"username",query:"",listing:"all",sort:"popular"};
 for(const b of [
  {...body("assets"),catalog},
  {...body("marketplace"),catalog:{...catalog,category:"all"}},
  {...body("marketplace"),catalog:{...catalog,query:"a".repeat(101)}},
  {...body("marketplace"),catalog:{...catalog,query:" trim "}},
  {...body("marketplace"),catalog:{...catalog,listing:"channel"}},
  {...body("marketplace"),catalog:{...catalog,sort:"fake"}},
  {...body("marketplace"),catalog:{...catalog,category:"offchain",listing:"auction"}},
  {...body("marketplace"),catalog:{...catalog,category:"offchain",sort:"ending"}},
  {...body("marketplace"),catalog:{...catalog,p_offchain_enabled:true}},
  {...body("marketplace"),catalog,filters:{query:"",category:"all"}},
  {...body("marketplace"),catalog,initData:"forged"}
 ]){
  let calls=0;const r=await handleMiniApp(req(b),approved,()=>{calls++;return noNetwork()},()=>now);
  assert.equal(r.status,b.initData==="forged"?401:400);assert.equal(calls,0);
 }
});
test("category catalog passes exact signed identity and server-owned offchain gates",async()=>{
 for(const category of ["username","number","gift","offchain"]){
  const catalog={category,query:"%_名",listing:"all",sort:"popular"};
  for(const gates of [{},{V4_OFFCHAIN_CATALOG_ENABLED:"true"},{V4_OFFCHAIN_CATALOG_ENABLED:"true",V4_OFFCHAIN_OBSERVER_ENABLED:"true"}]){
   const enabled=gates.V4_OFFCHAIN_OBSERVER_ENABLED==="true";
   const closed=category==="offchain"&&!enabled;
   const r=await handleMiniApp(req({...body("marketplace",20),catalog}),{...approved,...gates},async(url,options)=>{
    assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_browse"));
    assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_category:category,p_query:"%_名",p_listing:"all",p_sort:"popular",p_offset:20,p_offchain_enabled:enabled});
    return Response.json({ready:true,pages,rows:closed?[]:[{id:"row",name:"Fixture",status:"listed",amount:"2",private_wallet:"SECRET"}],more:false,catalogNavigation:true,catalogClosed:closed});
   },()=>now);
   assert.equal(r.status,200);const result=await r.json();assert.deepEqual(result.catalog,catalog);assert.equal(result.catalogClosed,closed);assert.equal(result.catalogNavigation,true);assert.ok(!JSON.stringify(result).includes("SECRET"));
  }
 }
});
test("category capability is backward compatible and rejected on missing release, closure or quota",async()=>{
 const old=await handleMiniApp(req(body("assets")),approved,async()=>Response.json({ready:true,pages,rows:[],more:false,catalogNavigation:true}),()=>now);
 assert.equal((await old.json()).catalogNavigation,true);
 const catalog={category:"username",query:"",listing:"all",sort:"popular"};
 for(const [data,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{ready:true,pages,rows:[],more:false},503],[{ready:true,pages,rows:[],more:false,catalogNavigation:true,catalogClosed:true},503]]){
  const r=await handleMiniApp(req({...body("marketplace"),catalog}),approved,async()=>Response.json(data),()=>now);assert.equal(r.status,status);
 }
});
const detailId="20000000-0000-0000-0000-000000000001";
const detailAction=(kind="read",source="product",item=detailId)=>({kind,source,item});
test("detail request accepts only explicit safe actions, exact IDs and page/source combinations",async()=>{
 for(const b of [
  {...body("assets"),action:detailAction()},
  {...body("marketplace",20),action:detailAction()},
  {...body("orders"),action:detailAction()},
  {...body("marketplace"),action:detailAction("read","order")},
  {...body("orders"),action:detailAction("watch_on","order")},
  {...body("auctions"),action:detailAction("read","product")},
  {...body("marketplace"),action:detailAction("watch_on","offchain","-1001")},
  {...body("marketplace"),action:detailAction("pay")},
  {...body("marketplace"),action:detailAction("read","product","not-a-uuid")},
  {...body("marketplace"),action:{...detailAction(),fingerprint:"fake"}},
  {...body("marketplace"),action:{...detailAction(),owner:"1"}},
  {...body("marketplace"),action:detailAction(),catalog:{category:"username",query:"",listing:"all",sort:"popular"}},
  {...body("marketplace"),action:detailAction(),initData:"forged"}
 ]){
  let calls=0;const r=await handleMiniApp(req(b),approved,()=>{calls++;return noNetwork()},()=>now);
  assert.equal(r.status,b.initData==="forged"?401:400);assert.equal(calls,0);
 }
});
test("detail RPC uses verified identity, server gates and explicit watch consent; no private projection",async()=>{
 for(const [page,action,state,watchEnabled,watchResult] of [
  ["marketplace",detailAction(),"available",false,null],
  ["marketplace",detailAction("precheck"),"available",false,null],
  ["marketplace",detailAction("watch_on"),"available",true,true],
  ["marketplace",detailAction("watch_off"),"available",false,true],
  ["auctions",detailAction("read","auction"),"available",false,null],
  ["marketplace",detailAction("precheck","offchain","-1001"),"self",null,null],
  ["orders",detailAction("read","order"),"order",null,null]
 ]){
  const r=await handleMiniApp(req({...body(page),action}),{...approved,V4_OFFCHAIN_CATALOG_ENABLED:"true",V4_OFFCHAIN_OBSERVER_ENABLED:"true"},async(url,options)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_detail"));
   assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_page:page,p_source:action.source,p_item:action.item,p_action:action.kind,p_offchain_enabled:true});
   return Response.json({ready:true,pages,rows:[{id:action.item,name:"Fixture",status:action.source==="auction"?"waiting_bid":action.source==="order"?"delivery_review":"listed",category:action.source==="offchain"?"channel":action.source==="order"?"offchain_order":"username",side:action.source==="order"?"buyer":undefined,amount:"2",recipient:"PRIVATE",seller_wallet:"SECRET"}],more:false,detailActions:true,detailState:state,watchEnabled,watchResult,rawProof:"PROOF"});
  },()=>now);
  assert.equal(r.status,200);const result=await r.json();assert.deepEqual(result.action,action);assert.equal(result.detailState,state);assert.equal(result.watchEnabled,watchEnabled);assert.equal(result.watchResult,watchResult);assert.ok(!/SECRET|PRIVATE|PROOF/.test(JSON.stringify(result)));
 }
});
test("detail fails closed on identity, permissions, wrong item and forged capabilities",async()=>{
 const action=detailAction();const b={...body("marketplace"),action};
 const base={ready:true,pages,rows:[{id:detailId,name:"Fixture",status:"listed",category:"username",amount:"2"}],more:false,detailActions:true,detailState:"available",watchEnabled:false,watchResult:null};
 for(const [data,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{...base,detailActions:false},503],[{...base,rows:[{id:"other",name:"Fixture",status:"listed"}]},503],[{...base,detailState:"order"},503],[{...base,watchEnabled:null},503],[{...base,watchResult:true},503],[{...base,detailState:"missing"},503]]){
  const r=await handleMiniApp(req(b),approved,async()=>Response.json(data),()=>now);assert.equal(r.status,status);
 }
 const offchain=detailAction("read","offchain","-1001");
 const r=await handleMiniApp(req({...body("marketplace"),action:offchain}),approved,async(_url,opts)=>{
  assert.equal(JSON.parse(opts.body).p_offchain_enabled,false);
  return Response.json({...base,rows:[],detailState:"closed",watchEnabled:null,watchResult:null});
 },()=>now);
 assert.equal(r.status,200);assert.equal((await r.json()).detailState,"closed");
 const legacy=await handleMiniApp(req(body("marketplace")),approved,async()=>Response.json({ready:true,pages,rows:[],more:false,detailActions:true}),()=>now);
 assert.equal((await legacy.json()).detailActions,true);
 let clock=now;const expired=await handleMiniApp(req(b),approved,async()=>{clock=now+900;return Response.json(base)},()=>clock);assert.equal(expired.status,401);
});

test("account requests bind signed sender, reject injected identities and project only safe data",async()=>{
 const input={...body("assets"),account:{view:"summary",item:null}};
 for(const bad of [{...input,account:{...input.account,telegram_id:"99"}},{...input,offset:20},{...input,account:{view:"summary",item:"-1001"}},{...body("marketplace"),account:{view:"asset",item:"-1001"}},{...input,account:{view:"asset",item:"999"}}]){
  assert.equal((await handleMiniApp(req(bad),approved,noNetwork,()=>now)).status,400);
 }
 const r=await handleMiniApp(req(input),approved,async(url,o)=>{
  assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_account"));
  assert.deepEqual(JSON.parse(o.body),{p_id:String(uid),p_page:"assets",p_view:"summary",p_item:null});
  return Response.json({ready:true,pages,language:"en",more:false,rows:[],accountActions:true,account:{registered:2,priced:1,wallet:"SECRET",profile:{displayName:"spoof"}}});
 },()=>now);
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).account,{registered:2,priced:1,profile:{displayName:"A&B + 中",username:null}});
});
test("account earnings remain closed without explicit permission and only project string aggregates",async()=>{
 const input={...body("assets"),account:{view:"earnings",item:null}};
 const result=async account=>handleMiniApp(req(input),approved,async()=>Response.json({ready:true,pages,more:false,rows:[],accountActions:true,account}),()=>now);
 const closed=await result({authorized:false,availableNano:"123",wallet:"SECRET"});assert.deepEqual((await closed.json()).account,{authorized:false});
 const open=await result({authorized:true,availableNano:"1000000001",lockedNano:"0",adsCreditedNano:"200",wallet:"SECRET",withdrawals:[{id:"SECRET"}]});
 assert.deepEqual((await open.json()).account,{authorized:true,availableNano:"1000000001",lockedNano:"0",adsCreditedNano:"200"});
 assert.equal((await result({authorized:true,availableNano:1,lockedNano:"0",adsCreditedNano:"0"})).status,503);
});
test("owned asset is exact, missing is private, and account gating stays fail closed",async()=>{
 const input={...body("assets"),account:{view:"asset",item:"-1001"}};
 const invoke=async result=>handleMiniApp(req(input),approved,async()=>Response.json(result),()=>now);
 const envelope={ready:true,pages,more:false,accountActions:true,account:null};
 const row={id:"-1001",name:"@mine",category:"channel",status:"listed",amount:"2",payout_wallet:"SECRET"};
 const correct=await invoke({...envelope,rows:[row]});assert.equal(correct.status,200);assert.deepEqual((await correct.json()).rows,[{id:"-1001",name:"@mine",category:"channel",status:"listed",amount:"2"}]);
 assert.equal((await invoke({...envelope,rows:[{...row,id:"-1002"}]})).status,503);
 assert.equal((await invoke({...envelope,rows:[]})).status,200);
 assert.equal((await invoke({denied:true})).status,403);
 assert.equal((await invoke({limited:true})).status,429);
 assert.equal((await invoke({...envelope,rows:[],accountActions:false})).status,503);
});

test("native wallet uses isolated non-restoring transport, explicit proof only and no payment authority",()=>{
 const source=readFileSync(new URL("../../../src/mini-app/wallet-view.tsx",import.meta.url),"utf8");
 assert.match(source,/new Map<string,string>/);
 assert.match(source,/restoreConnection=\{false\}/);
 assert.match(source,/analytics:\{mode:"off"\}/);
 assert.doesNotMatch(source,/\b(?:sendTransaction|signData|localStorage|sessionStorage)\s*[.(]/);
 assert.match(source,/setConnectRequestParameters\(\{state:"ready",value:\{tonProof:p.payload\}\}\)/);
});

test("Mini App CSP permits the pinned official wallet registry, wallet icons and both SSE transport routes without broadening script or frame policy",()=>{
 const html=readFileSync(new URL("../../../mini-app.html",import.meta.url),"utf8");
 const walletSource=readFileSync(new URL("../../../src/mini-app/wallet-view.tsx",import.meta.url),"utf8");
 const registry=JSON.parse(readFileSync(new URL("../../../public/mini-app-wallets-v2.json",import.meta.url),"utf8"));
 const policy=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
 assert.ok(policy);
 const directives=Object.fromEntries(policy.split(";").map(s=>s.trim().split(/\s+/)).filter(([key])=>key).map(([key,...sources])=>[key,sources]));
 assert.deepEqual(directives["default-src"],["'none'"]);
 assert.deepEqual(directives["script-src"],["'self'","https://telegram.org"]);
 assert.deepEqual(directives["object-src"],["'none'"]);
 assert.deepEqual(directives["base-uri"],["'none'"]);
 assert.deepEqual(directives["form-action"],["'none'"]);
 assert.deepEqual(directives["font-src"],["'self'"]);
 assert.equal(directives["frame-src"],undefined);
 assert.match(walletSource,/walletsListSource:"https:\/\/freegment\.com\/mini-app-wallets-v2\.json\?icons=local2"/);
 const connection=new Set(["https://qmvvlkierfiogituccbo.supabase.co","https://freegment.com/mini-app-wallets-v2.json","https://config.ton.org/wallets-v2.json"]);
 const pictures=new Set(["'self'","data:","https://config.ton.org"]);
 const provenance=JSON.parse(readFileSync(new URL("../../../docs/operations/V4_MINI_APP_WALLET_ICON_SOURCES.json",import.meta.url),"utf8"));
 for(const wallet of registry){
  const icon=new URL(wallet.image);assert.equal(icon.origin,"https://freegment.com");assert.equal(icon.username+icon.password,"");
  // The previous reviewed image origins remain allowed only for SDK bundled-registry fallback.
  pictures.add(new URL(provenance.icons[wallet.app_name].original_image).origin);
  for(const bridge of wallet.bridge??[]){
   if(bridge.type!=="sse")continue;
   const location=new URL(bridge.url);assert.equal(location.protocol,"https:");assert.equal(location.username+location.password+location.search+location.hash,"");
   const base=location.href.replace(/\/+$/,"");
   connection.add(base+"/events");connection.add(base+"/message");
  }
 }
 assert.deepEqual([...new Set(directives["connect-src"])].sort(),[...connection].sort());
 assert.deepEqual([...new Set(directives["img-src"])].sort(),[...pictures].sort());
 for(const name of ["telegram","gramwallet","telegram-wallet","tonkeeper"])assert.ok(registry.some(w=>w.app_name===name),"missing supported wallet "+name);
 assert.ok(!directives["connect-src"].includes("https:"));
 assert.ok(!directives["img-src"].includes("https:"));
});
test("wallet page preserves native confirmation, explains the external link and avoids cancellation or picker false alarms",()=>{
 const source=readFileSync(new URL("../../../src/mini-app/wallet-view.tsx",import.meta.url),"utf8");
 assert.match(source,/connector\.onStatusChange\(updateWallet/);
 assert.doesNotMatch(source,/useTonWallet|ui\.onStatusChange\s*\(/);
 assert.match(source,/connector\.wallet/);
 assert.match(source,/telegram\?\.onEvent\?\.\("activated",activated\)/);
 assert.match(source,/connector\.unPauseConnection\(\)/);
 assert.match(source,/clearInterval\(timer\)/);
 assert.match(source,/ui\.onModalStateChange\(/);
 assert.match(source,/closeReason==="action-cancelled"/);
 assert.match(source,/failed&&!active&&!modalOpen/);
 assert.match(source,/walletLinkHint/);
 assert.match(source,/walletRetryHint/);
 assert.doesNotMatch(source,/securitypolicyviolation|window\.open|openLink\(/);
 assert.match(source,/returnStrategy:"back"/);
 assert.match(source,/walletUnverified/);
 assert.match(source,/analytics:\{mode:"off"\}/);
 assert.match(source,/restoreConnection=\{false\}/);
});

test("all 37 wallet tiles use local verified raster assets and only image metadata changed",()=>{
 const registry=JSON.parse(readFileSync(new URL("../../../public/mini-app-wallets-v2.json",import.meta.url),"utf8"));
 const provenance=JSON.parse(readFileSync(new URL("../../../docs/operations/V4_MINI_APP_WALLET_ICON_SOURCES.json",import.meta.url),"utf8"));
 assert.equal(registry.length,37);
 assert.equal(Object.keys(provenance.icons).length,registry.length);
 assert.equal(provenance.upstream_blob,"c2c9cedbaf12f61aaf3b50347fb7710642009fad");
 const transport=registry.map(({image,...rest})=>rest);
 assert.equal(createHash("sha256").update(JSON.stringify(transport)).digest("hex"),provenance.non_image_sha256);
 const names=new Set();
 for(const w of registry){
  assert.match(w.app_name,/^[A-Za-z0-9.-]+$/);
  assert.ok(!names.has(w.app_name));names.add(w.app_name);
  const item=provenance.icons[w.app_name];
  assert.equal(item.path,"mini-app-wallet-icons/"+w.app_name+".webp");
  assert.equal(w.image,"https://freegment.com/"+item.path+(w.app_name==="miraiapp-tg"?"?v="+item.version:""));
  assert.equal(new URL(item.original_image).protocol,"https:");
  if(w.app_name==="miraiapp-tg"){assert.equal(item.kind,"user-provided");assert.equal(item.source,null);assert.match(item.source_sha256,/^[a-f0-9]{64}$/);assert.equal(item.version,item.sha256.slice(0,12))}
  else{assert.equal(item.kind,"official");assert.equal(new URL(item.source).protocol,"https:")}
  const bytes=readFileSync(new URL("../../../public/"+item.path,import.meta.url));
  assert.equal(bytes.subarray(0,4).toString(),"RIFF");
  assert.equal(bytes.subarray(8,12).toString(),"WEBP");
  assert.ok(bytes.length>100&&bytes.length<100000);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),item.sha256);
 }
});


test("wallet issue is bound to signed Telegram launch; arbitrary owners and actions never reach the database",async()=>{
 let calls=0;
 const fetcher=async(url,opts)=>{calls++;assert.match(url,/v4_ops_customer_mini_app_wallet$/);const a=JSON.parse(opts.body);assert.equal(a.p_id,String(uid));assert.equal(a.p_page,"assets");assert.equal(a.p_session,createHash("sha256").update(body().initData).digest("hex"));assert.equal(a.p_expires,now+900);assert.equal(a.p_action,"issue");assert.match(a.p_payload,/^mini-app-v1:[0-9a-f]{64}$/);assert.equal(a.p_wallet,null);return Response.json({ready:true,verified:false,adsAuthorized:false,payload:a.p_payload,private:"SECRET"})};
 const ok=await handleMiniApp(req({...body(),wallet:{action:"issue"}}),approved,fetcher,()=>now);assert.equal(ok.status,200);assert.equal((await ok.json()).private,undefined);
 for(const wallet of [{action:"ads_read",wallet:"0:"+"a".repeat(64)},{action:"payment"},{action:"issue",telegram_id:"42"},{action:"preverify"},{action:"status",session:"x"}]){
  assert.equal((await handleMiniApp(req({...body(),wallet}),approved,fetcher,()=>now)).status,400);
 }
 assert.equal((await handleMiniApp(req({...body(),initData:"forged",wallet:{action:"issue"}}),approved,fetcher,()=>now)).status,401);assert.equal(calls,1);
});
test("wallet proof is pre-authorized before crypto, and only verified address and challenge reach consumption",async()=>{
 const w="0:"+"b".repeat(64),payload="mini-app-v1:"+"a".repeat(64),proof={action:"verify",network:"-239",address:w,state_init:"fixture",public_key:null,proof:{timestamp:now,domain:{value:"freegment.com",lengthBytes:13},payload,signature:"fixture"}};
 let verified=0,calls=[];
 const verifier=async()=>{verified++;return {wallet:w,payload,timestamp:now}};
 const fetcher=async(url,o)=>{const a=JSON.parse(o.body);calls.push(a.p_action);if(a.p_action==="preverify"){assert.equal(a.p_wallet,null);return Response.json({proofAllowed:true})}assert.equal(a.p_wallet,w);assert.equal(a.p_payload,payload);return Response.json({ready:true,verified:true,adsAuthorized:false,wallet:w,proofExpiresAt:now+600})};
 const blocked=await handleMiniApp(req({...body(),wallet:proof}),approved,async()=>Response.json({denied:true}),()=>now,verifier);
 assert.equal(blocked.status,403);assert.equal(verified,0);
 const ok=await handleMiniApp(req({...body(),wallet:proof}),approved,fetcher,()=>now,verifier);
 assert.equal(ok.status,200);assert.deepEqual(calls,["preverify","verify"]);assert.equal(verified,1);
 calls=[];const bad=await handleMiniApp(req({...body(),wallet:proof}),approved,fetcher,()=>now,async()=>{throw Error("Bad proof")});
 assert.equal(bad.status,409);assert.deepEqual(calls,["preverify"]);
});
test("Ads requires independent consent and projects only the bounded authorized metrics",async()=>{
 const w="0:"+"b".repeat(64),data={ready:true,verified:true,wallet:w,proofExpiresAt:now+600,adsAuthorized:true,ads:{paidNano:"1",giftNano:"2",couponNano:"3",impressions:"4",clicks:"5",spendNano:"6",campaigns:[{title:"Mine",status:"approved",target_url:"SECRET"}],more:false,ledger:"SECRET"}};
 const read=async result=>handleMiniApp(req({...body(),wallet:{action:"ads_read"}}),approved,async(url,o)=>{const a=JSON.parse(o.body);assert.equal(a.p_wallet,null);assert.equal(a.p_payload,null);assert.equal(a.p_action,"ads_read");return Response.json(result)},()=>now);
 const ok=await read(data);assert.equal(ok.status,200);assert.doesNotMatch(JSON.stringify(await ok.json()),/SECRET/);
 const no=await read({...data,adsAuthorized:false});assert.equal(no.status,200);assert.equal((await no.json()).ads,undefined);
 assert.equal((await read({...data,proofExpiresAt:now})).status,503);
 assert.equal((await read({...data,ads:{...data.ads,campaigns:Array(21).fill(data.ads.campaigns[0])}})).status,503);
 assert.equal((await read({disabled:true})).status,503);
 assert.equal((await read({limited:true})).status,429);
});

test("linked asset RPC uses signed subject/session only and projects bounded owned data",async()=>{
 const raw=body(),request={...raw,assetManagement:"read"};
 const fixture={ready:true,state:"ready",proofExpiresAt:now+60,importAllowed:true,moreAssets:false,moreAccounts:false,accounts:[{key:1,current:true,username:"own",name:"Own",telegram_id:"hidden"},{key:2,current:false,username:"second",name:null}],assets:[{key:2,name:"@own_channel",category:"channel",status:"draft",priceNano:null,payout_wallet:"hidden"}],secret:"hidden"};
 const r=await handleMiniApp(req(request),approved,async(url,options)=>{
  assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_assets"));
  assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_session:createHash("sha256").update(raw.initData).digest("hex"),p_expires:now+900});
  return Response.json(fixture);
 },()=>now);
 assert.equal(r.status,200);const data=await r.json();assert.equal(data.state,"ready");assert.equal(data.importAllowed,true);assert.equal(data.assets[0].key,2);assert.ok(!JSON.stringify(data).includes("hidden"));
 for(const bad of [{...request,page:"store"},{...request,offset:20},{...request,assetManagement:{wallet:"0:forged"}},{...request,telegram_id:"forged"},{...request,initData:"forged"}]){
  const res=await handleMiniApp(req(bad),approved,noNetwork,()=>now);assert.ok([400,401].includes(res.status));
 }
 for(const [v,expected] of [[{ready:true,state:"verify",assets:fixture.assets},200],[{ready:true,state:"link"},200],[{disabled:true},503],[{denied:true},403],[{...fixture,proofExpiresAt:now},503],[{...fixture,assets:[{...fixture.assets[0],key:49}]},503],[{...fixture,accounts:[fixture.accounts[1]]},503]]){
  const res=await handleMiniApp(req(request),approved,()=>Response.json(v),()=>now);assert.equal(res.status,expected);
  if(expected===200)assert.equal((await res.json()).assets,undefined);
 }
});

test("Mini App subscription management uses the signed sender only, rejects foreign IDs and projects no private fields",async()=>{
 const watch="a0000000-0000-0000-0000-000000000001",items=[{watch,name:"@example",enabled:true,telegram_id:"other",wallet:"secret"}];
 for(const action of ["status","read","enable","disable","remove"]){
  const read=["status","read"].includes(action),item=read?null:watch;
  const r=await handleMiniApp(req({...body(),subscriptions:{action,item}}),approved,async(url,options)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_subscriptions"));
   assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_page:"assets",p_action:action,p_item:item,p_expires:now+900});
   return Response.json({ready:true,items:action==="status"?[]:items,changed:read?null:true});
  },()=>now);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{subscription:{action,item},items:action==="status"?[]:[{watch,name:"@example",enabled:true}],changed:read?null:true,expiresAt:now+900});
 }
 for(const subscriptions of [{action:"remove",item:null},{action:"read",item:watch},{action:"enable",item:watch,owner:"123"},{action:"pay",item:watch},{action:"read",item:null,telegram_id:"123"}]){
  assert.equal((await handleMiniApp(req({...body(),subscriptions}),approved,noNetwork,()=>now)).status,400);
 }
 assert.equal((await handleMiniApp(req({...body(),initData:"forged",subscriptions:{action:"read",item:null}}),approved,noNetwork,()=>now)).status,401);
 for(const [value,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{rejected:true},401],[{ready:true,items:[items[0],items[0]],changed:null},503]]){
  assert.equal((await handleMiniApp(req({...body(),subscriptions:{action:"read",item:null}}),approved,async()=>Response.json(value),()=>now)).status,status);
 }
 let clock=now;
 assert.equal((await handleMiniApp(req({...body(),subscriptions:{action:"read",item:null}}),approved,async()=>{clock=now+900;return Response.json({ready:true,items,changed:null})},()=>clock)).status,401);
});

test("Mini App support uses signed sender and shared ticket; restricts scope, choice and projection",async()=>{
 const id="a0000000-0000-0000-0000-000000000011",ticket={id,category:"trade",issue:"delivery",state:"claimed",response:"Staff reply",telegram_id:"SECRET",wallet:"SECRET"};
 for(const action of ["status","read","submit"]){
  const support={action,category:action==="submit"?"trade":null,issue:action==="submit"?"delivery":null};
  const r=await handleMiniApp(req({...body(),support}),approved,async(url,o)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_support"));
   assert.deepEqual(JSON.parse(o.body),{p_id:String(uid),p_page:"assets",p_action:action,p_category:support.category,p_issue:support.issue,p_expires:now+900});
   return Response.json({ready:true,ticket:action==="status"?null:ticket});
  },()=>now);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{support,ticket:action==="status"?null:{id,category:"trade",issue:"delivery",state:"claimed",response:"Staff reply"},expiresAt:now+900});
 }
 const read={action:"read",category:null,issue:null};
 for(const support of [{action:"submit",category:"ads",issue:"refund"},{action:"read",category:"account",issue:null},{...read,telegram_id:"123"},{action:"submit",category:"account",issue:"private key"},{action:"pay",category:null,issue:null}]){
  assert.equal((await handleMiniApp(req({...body(),support}),approved,noNetwork,()=>now)).status,400);
 }
 assert.equal((await handleMiniApp(req({...body(),initData:"forged",support:read}),approved,noNetwork,()=>now)).status,401);
 for(const [value,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{rejected:true},401],[{ready:true,ticket:{...ticket,issue:"malicious"}},503],[{ready:true,ticket:null},200]]){
  assert.equal((await handleMiniApp(req({...body(),support:read}),approved,async()=>Response.json(value),()=>now)).status,status);
 }
 const unsafe=await handleMiniApp(req({...body(),support:read}),approved,async()=>Response.json({ready:true,ticket:{...ticket,response:"https://example.org"}}),()=>now);
 assert.equal((await unsafe.json()).ticket.response,null);
 let clock=now;assert.equal((await handleMiniApp(req({...body(),support:read}),approved,async()=>{clock=now+900;return Response.json({ready:true,ticket})},()=>clock)).status,401);
});

test("Mini App language preference is signed, bounded and shared without projecting private fields",async()=>{
 for(const [action,value,language] of [["language_read",null,"zh"],["language_set","ar","ar"]]){
  const experience={action,value};
  const r=await handleMiniApp(req({...body(),experience}),approved,async(url,o)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_experience"));
   assert.deepEqual(JSON.parse(o.body),{p_id:String(uid),p_page:"assets",p_action:action,p_value:value,p_expires:now+900});
   return Response.json({ready:true,language,telegram_id:"SECRET",wallet:"SECRET"});
  },()=>now);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{experience,language,expiresAt:now+900});
 }
 for(const experience of [{action:"language_read",value:"en"},{action:"language_set",value:"de"},{action:"language_set",value:"zh",telegram_id:"123"},{action:"language_set",value:null},{action:"submit",value:"ar"}]){
  assert.equal((await handleMiniApp(req({...body(),experience}),approved,noNetwork,()=>now)).status,400);
 }
 const experience={action:"language_set",value:"ar"};
 assert.equal((await handleMiniApp(req({...body(),initData:"forged",experience}),approved,noNetwork,()=>now)).status,401);
 for(const [result,status] of [[{disabled:true},503],[{denied:true},403],[{limited:true},429],[{rejected:true},401],[{ready:true,language:"en"},503]]){
  assert.equal((await handleMiniApp(req({...body(),experience}),approved,async()=>Response.json(result),()=>now)).status,status);
 }
 let clock=now;assert.equal((await handleMiniApp(req({...body(),experience}),approved,async()=>{clock=now+900;return Response.json({ready:true,language:"ar"})},()=>clock)).status,401);
});
test("Mini App sharing checks an exact marketplace product only and returns no URL or private metadata",async()=>{
 const item="a0000000-0000-0000-0000-000000000031",experience={action:"share_check",value:item};
 for(const shareable of [true,false]){
  const r=await handleMiniApp(req({...body(),page:"marketplace",experience}),approved,async(url,o)=>{
   assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_experience"));
   assert.deepEqual(JSON.parse(o.body),{p_id:String(uid),p_page:"marketplace",p_action:"share_check",p_value:item,p_expires:now+900});
   return Response.json({ready:true,shareable,url:"https://evil.example",owner:"SECRET",amount:123});
  },()=>now);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{experience,shareable,expiresAt:now+900});
 }
 for(const bad of [{...body(),page:"orders",experience},{...body(),page:"marketplace",experience:{...experience,value:"https://evil.example"}},{...body(),page:"marketplace",experience:{...experience,value:"-123456"}},{...body(),page:"marketplace",experience:{...experience,source:"order"}},{...body(),page:"marketplace",offset:20,experience}]){
  assert.equal((await handleMiniApp(req(bad),approved,noNetwork,()=>now)).status,400);
 }
 const r=await handleMiniApp(req({...body(),page:"marketplace",experience}),approved,async()=>Response.json({ready:true,shareable:"true"}),()=>now);
 assert.equal(r.status,503);
});

test("Mini App invitation reads only signed sender, redacts foreign metadata, and bounds the lease",async()=>{
 const code="a".repeat(32),invite={code,captured:"1",validUntil:now+30};
 const request={...body(),invite:"read"};
 const r=await handleMiniApp(req(request),approved,async(url,o)=>{
  assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_invite"));
  assert.deepEqual(JSON.parse(o.body),{p_id:String(uid),p_page:"assets",p_expires:now+900});
  return Response.json({ready:true,invite:{...invite,wallet:"SECRET",telegram_id:"SECRET",url:"https://evil.example"},private:"SECRET"});
 },()=>now);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{invite,expiresAt:now+900});
 assert.equal((await handleMiniApp(req({...request,initData:"forged"}),approved,noNetwork,()=>now)).status,401);
 for(const x of [{...request,invite:{action:"read",owner:"123"}},{...request,invite:"create"},{...request,invite:"capture"},{...request,offset:20},{...request,code},{...request,experience:{action:"language_read",value:null}}]){
  assert.equal((await handleMiniApp(req(x),approved,noNetwork,()=>now)).status,400);
 }
 for(const [data,status] of [[{disabled:true},503],[{denied:true},403],[{rejected:true},401],[{limited:true},429],[{ready:true,invite:null},200],[{ready:true},503],[{ready:true,invite:{...invite,code:"https://evil.example"}},503],[{ready:true,invite:{...invite,captured:"-1"}},503],[{ready:true,invite:{...invite,validUntil:now+31}},503],[{ready:true,invite:{...invite,validUntil:now}},503]]){
  const res=await handleMiniApp(req(request),approved,async()=>Response.json(data),()=>now);
  assert.equal(res.status,status);
  if(status===200)assert.deepEqual(await res.json(),{invite:null,expiresAt:now+900});
 }
 let clock=now;
 assert.equal((await handleMiniApp(req(request),approved,async()=>{clock=now+900;return Response.json({ready:true,invite})},()=>clock)).status,401);
});
test("Mini App invitation text and links remain bounded to customer Bot and no payment action",()=>{
 const source=readFileSync(new URL("../../../src/mini-app/invite.tsx",import.meta.url),"utf8");
 assert.match(source,/https:\/\/t\.me\/FgmtBot\?start=ref_/);
 assert.match(source,/https:\/\/t\.me\/share\/url\?url=/);
 assert.match(source,/visibilitychange/);
 assert.match(source,/validUntil\*1000/);
 assert.doesNotMatch(source,/startapp|sendMessage|sendTransaction|localStorage|sessionStorage|growth_capture|withdraw/);
 for(const locale of Object.keys(dictionary))for(const key of ["inviteHeading","inviteCaptured","inviteHint","inviteShare","inviteCopy","inviteUnavailable","inviteExpired"])assert.ok(dictionary[locale][keys[key]]);
});

test("operational observer receives only fixed labels after verified successful responses; failures and private payloads are not recorded",async()=>{
 const events=[],observe=event=>events.push(event);
 const reply=()=>Response.json({ready:true,pages,language:"en",rows:[],more:false});
 const ok=await handleMiniApp(req(body("assets")),approved,reply,()=>now,null,observe);
 assert.equal(ok.status,200);assert.deepEqual(events,["page_read"]);
 const denied=await handleMiniApp(req(body("assets")),approved,()=>Response.json({denied:true}),()=>now,null,observe);
 assert.equal(denied.status,403);
 const forged=await handleMiniApp(req({...body("assets"),initData:"forged"}),approved,noNetwork,()=>now,null,observe);
 assert.equal(forged.status,401);assert.deepEqual(events,["page_read"]);
 const unavail=await handleMiniApp(req({...body("assets"),invite:"read"}),approved,()=>Response.json({ready:true,invite:null}),()=>now,null,observe);
 assert.equal(unavail.status,200);
 const share=await handleMiniApp(req({...body("marketplace"),experience:{action:"share_check",value:"11111111-1111-1111-1111-111111111111"}}),approved,()=>Response.json({ready:true,shareable:true}),()=>now,null,observe);
 assert.equal(share.status,200);
 assert.deepEqual(events,["page_read","invite_unavailable","share_eligible"]);
 const isolated=await handleMiniApp(req(body("assets")),approved,reply,()=>now,null,()=>{throw Error("metric failure")});
 assert.equal(isolated.status,200);assert.deepEqual(await isolated.json(),await ok.json());
});

test("signed Mini App start_param binds exact public product and admitted version, never request/GET",async()=>{
 const item="a0000000-0000-0000-0000-000000000031",param="p_"+item+"_v2";
 const raw=signedHmac({start_param:param}),ed=signedEd({start_param:param});
 assert.equal((await verifyMiniApp(ed.data,bot,undefined,now,ed.key)).startParam,param);
 const tampered=new URLSearchParams(raw);tampered.set("start_param",param.replace("_v2","_v3"));
 assert.equal(await verifyMiniApp(tampered.toString(),bot,token,now),null);
 const args={page:"marketplace",offset:0,launch:"read",initData:raw};
 let calls=0;
 const row={id:item,version:"2",name:"@fixture",category:"username",status:"listed",amount:"5",updated:"2026-12-17T00:00:00Z"};
 const response=await handleMiniApp(req(args),approved,async(url,options)=>{
  calls++;assert.ok(url.endsWith("/rpc/v4_ops_customer_mini_app_launch"));
  assert.deepEqual(JSON.parse(options.body),{p_id:String(uid),p_item:item,p_version:"2",p_expires:now+900});
  return Response.json({ready:true,launch:{...row,private:"NEVER",owner:"NEVER"}});
 },()=>now,null,()=>assert.fail("must not fabricate a normal detail/share count"));
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{launch:row,expiresAt:now+900});assert.equal(calls,1);
 for(const invalid of [signedHmac(),signedHmac({start_param:"p_https://bad.example"}),signedHmac({start_param:"p_"+item+"_v0"}),signedHmac({start_param:"p_"+item+"_v02"})]){
  const fallback=await handleMiniApp(req({...args,initData:invalid}),approved,noNetwork,()=>now);
  assert.equal(fallback.status,200);assert.deepEqual(await fallback.json(),{launch:null,expiresAt:now+900});
 }
 for(const [request,status] of [[req({...args,initData:tampered.toString()}),401],[req({...args,start_param:param}),400],[req({...args,page:"orders"}),400],[req({...args,launch:"purchase"}),400],[req({...args,offset:20}),400],[req(args,miniAppOrigin,"POST","https://example.supabase.co/functions/v1/v4-customer-mini-app?start_param="+param),400]])assert.equal((await handleMiniApp(request,approved,noNetwork,()=>now)).status,status);
 for(const [result,status] of [[{ready:true,launch:null},200],[{disabled:true},403],[{denied:true},403],[{limited:true},429],[{ready:true,launch:{...row,version:"3"}},503],[{ready:true,launch:{...row,id:"a0000000-0000-0000-0000-000000000032"}},503],[{ready:true,launch:{...row,category:"offchain_order"}},503]]){
  const r=await handleMiniApp(req(args),approved,async()=>Response.json(result),()=>now);assert.equal(r.status,status);
 }
 let clock=now;const expired=await handleMiniApp(req(args),approved,async()=>{clock=now+900;return Response.json({ready:true,launch:row})},()=>clock);assert.equal(expired.status,401);
 for(const locale of Object.keys(dictionary))for(const key of ["deepLinkPreview","deepLinkUnavailable"])assert.ok(dictionary[locale][keys[key]]);
});
