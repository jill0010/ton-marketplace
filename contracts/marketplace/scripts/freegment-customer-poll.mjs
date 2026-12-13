// Separate opt-in, single-consumer polling pilot. Does not alter webhooks or send financial actions.
import {readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {customerPayload} from "./freegment-ops-bots.mjs";
const LOOKUP="NFT Lookup / NFT 查询",EXIT="Exit Lookup / 退出查询",MENU="Menu / 主菜单";
const isId=n=>Number.isSafeInteger(n)&&n>0;
export function normalizeLookup(text){
 if(typeof text!=="string"||text.length>160)return null;
 const t=text.trim();
 const gift=t.match(/^(?:https:\/\/)?t\.me\/nft\/([a-zA-Z0-9]{1,64}-[1-9][0-9]{0,11})\/?$/i);
 if(gift)return {kind:"gift",value:gift[1].toLowerCase()};
 const user=t.match(/^(?:https:\/\/)?t\.me\/([a-zA-Z][a-zA-Z0-9_]{3,31})\/?$/i);
 if(user)return {kind:"username",value:user[1].toLowerCase()};
 if(/^@[a-zA-Z0-9_]{4,32}$/.test(t))return {kind:"username",value:t.slice(1).toLowerCase()};
 if(/^\+888[0-9]{8}$/.test(t))return {kind:"phone_number",value:t.slice(1)};
 if(/^0:[0-9a-fA-F]{64}$/.test(t))return {kind:"nft_address",value:t.toLowerCase()};
 // TON friendly addresses: verify mainnet tag, workchain and CRC16 before converting.
 if(/^[EU]Q[A-Za-z0-9_-]{46}$/.test(t)){
  const b=Buffer.from(t,"base64url");if(b.length!==36||(b[0]!==0x11&&b[0]!==0x51)||b[1]!==0)return null;
  let crc=0;for(const v of b.subarray(0,34)){crc^=v<<8;for(let j=0;j<8;j++)crc=((crc&0x8000)?((crc<<1)^0x1021):(crc<<1))&65535}
  if(b.readUInt16BE(34)!==crc)return null;
  return {kind:"nft_address",value:"0:"+b.subarray(2,34).toString("hex")};
 }
 return null;
}
export function lookupReply(rows){
 if(!Array.isArray(rows))return "Lookup unavailable / 暂无法查询。";
 if(rows.length===0)return "No match in the current index. This does not prove the asset is absent on-chain. / 当前索引未找到，不代表链上不存在。";
 if(rows.length!==1)return "Multiple indexed matches; live verification required. / 索引存在多条匹配，需实时核验。";
 const r=rows[0],id=r.normalized_identifier,addr=r.nft_address,ts=Date.parse(r.synced_at);
 if(!/^(0:[0-9a-f]{64})$/.test(addr??"")||!Number.isFinite(ts)||!((r.asset_type==="username"&&/^[a-z0-9_]{4,32}$/.test(id))||(r.asset_type==="phone_number"&&/^888[0-9]{8}$/.test(id))))return "Lookup unavailable / 暂无法查询。";
 return "Indexed Telegram NFT / Telegram NFT 索引记录\n"+(r.asset_type==="username"?"@":"+")+id+"\nNFT: "+addr+"\nIndexed at / 索引时间: "+new Date(ts).toISOString()+"\nHistorical index only; current owner, price and availability are not verified. / 仅历史索引，未核验当前持有人、价格及可售状态。";
}
const safeLine=(s,max=120)=>typeof s==="string"&&s.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)?s:null;
const amount=s=>typeof s==="string"&&/^\d{1,40}(?:\.\d{1,9})?$/.test(s)?s:null;
const addr=s=>typeof s==="string"&&/^0:[0-9a-f]{64}$/.test(s)?s:null;
const friendly=s=>typeof s==="string"&&/^UQ[A-Za-z0-9_-]{46}$/.test(s)?s:null;
const missing="Unavailable / 未取得";
const time=s=>Number.isFinite(Date.parse(s))?new Date(s).toISOString().replace("T"," ").replace(/\.\d+Z$/," UTC"):null;
function sectionWallet(w){
 if(!w||!addr(w.address))return ["💎 Wallet / 持有账户",missing];
 const lines=["💎 "+(w.is_wallet?"Wallet assets / 钱包资产":"Holding account / 持有合约账户"),friendly(w.display_address)??w.address,"GRAM (TON): "+(amount(w.gram)??missing),"USDT: "+(amount(w.usdt)??missing)];
 if(w.items&&Number.isSafeInteger(w.items.scanned)&&w.items.scanned>=0&&w.items.scanned<=100){
  const g=w.items.groups??{};
  lines.push("Direct approved NFT sample / 已核验直接持有资产（抽样 "+w.items.scanned+" 项）");
  for(const [k,label] of [["username","🔗 Usernames / 用户名"],["phone_number","☎ Anonymous numbers / 匿名号码"],["gift","🎁 Gifts / 收藏礼物"]]){
   const v=Array.isArray(g[k])?g[k].slice(0,100).map(s=>safeLine(s,64)).filter(Boolean):[];
   const show=v.slice(0,8);
   lines.push(label+" · "+v.length+(w.items.truncated?" (sample / 抽样)":"")+"："+(show.length?show.join(", "):"—")+(v.length>show.length?" … +"+(v.length-show.length):""));
  }
  if(w.items.truncated||w.items.omitted)lines.push("Partial list / 部分列表，非完整持有量。");
 }else lines.push("NFT list / NFT 列表："+missing);
 return lines;
}
function attrLines(attributes){
 if(!Array.isArray(attributes))return [];
 const names={Model:"款式",Backdrop:"背景",Symbol:"图案",Quantity:"发行量"};
 return attributes.slice(0,8).flatMap(x=>{
  const v=safeLine(x?.value,120),label=names[x?.label];if(!v||!label)return [];
  const rarity=typeof x.rarity==="string"&&/^\d{1,3}(?:\.\d+)?%$/.test(x.rarity)?" ("+x.rarity+")":"";
  return [x.label+" / "+label+": "+v+rarity];
 });
}
export function liveLookupReply(result,now=Date.now()){
 const ts=Date.parse(result?.observed_at);
 if(!Number.isFinite(ts)||Math.abs(now-ts)>120000)return null;
 let lines=[];
 if(result.status==="gift_public"){
  const name=safeLine(result.name),slug=result.slug;
  if(result.source!=="Telegram public page"||!name||typeof slug!=="string"||!/^[a-z0-9]{1,64}-[1-9][0-9]{0,11}$/.test(slug))return null;
  lines=["🎁 Freegment · Gift details / 收藏礼物",name,"https://t.me/nft/"+slug,"",...attrLines(result.attributes),"","Source / 来源: Telegram 公开礼物页","On-chain ownership, sale and gift date not verified. / 链上持有人、成交及赠送时间未核验。"];
 }else if(result.status==="wallet_observed"){
  if(result.source!=="TonAPI"||!addr(result.wallet?.address)||result.wallet?.is_wallet!==true)return null;
  lines=["🔎 Freegment · Wallet Lookup / 钱包查询","",...sectionWallet(result.wallet),"","Source / 来源: TonAPI","Provider observation / 服务商查询；非独立最终性证明。"];
 }else if(result.status==="observed"){
  const address=addr(result.nft_address),owner=addr(result.owner_address),name=safeLine(result.name);
  if(result.source!=="TonAPI"||!address||!["username","phone_number","gift"].includes(result.asset_type)||!name)return null;
  lines=["🔎 Freegment · NFT Lookup / NFT 查询",name,"NFT: "+(friendly(result.nft_display_address)??address),"Owner / 持有地址: "+(owner?(friendly(result.owner_display_address)??owner):missing)];
  if(result.asset_type==="gift")lines.push(...attrLines(result.gift_attributes));
  lines.push("","🏷 Sale history / 历史成交（服务商识别）");
  const h=result.history;
  if(h&&Array.isArray(h.sales)){
   const sales=h.sales.slice(0,5).flatMap(s=>amount(s?.amount)&&["GRAM","USDT"].includes(s.currency)&&time(s.at)&&/^[a-f0-9]{64}$/.test(s.event_id??"")?[s.amount+" "+s.currency+" · "+time(s.at),"https://tonviewer.com/transaction/"+s.event_id]:[]);
   lines.push(...(sales.length?sales:["No recognized sales in sample / 样本内未识别到成交"]),h.truncated?"Partial event history / 仅部分事件历史":"Queried event sample / 已查询事件样本");
  }else lines.push(missing);
  lines.push("",...sectionWallet(result.wallet),"","Source / 来源: TonAPI","Provider observation, not independent finality proof. / 服务商查询，非独立最终性证明；不代表当前可售。");
 }else return null;
 lines.push("Observed / 查询时间: "+time(result.observed_at));
 const text=lines.join("\n");
 return text.length<=3900?text:text.slice(0,3700)+"\n… Partial display / 展示已截断\nObserved / 查询时间: "+time(result.observed_at);
}
export function portfolioPage(v,kind="username",page=0){
 const w=v?.wallet;if(!w?.items||!addr(w.address))return null;
 const keys=["username","phone_number","gift"],labels=["用户名","手机号","礼物"];
 if(!keys.includes(kind))return null;
 const groups=keys.map(k=>Array.isArray(w.items.groups?.[k])?w.items.groups[k].map(x=>safeLine(x,64)).filter(Boolean):[]);
 const n=keys.indexOf(kind),items=groups[n],pages=Math.max(1,Math.ceil(items.length/50));
 if(!Number.isSafeInteger(page)||page<0||page>=pages)return null;
 const partial=w.items.complete!==true;
 const title= safeLine(v.name)??"钱包查询";
 const lines=["Freegment · NFT 查询","查询："+title,"地址："+(friendly(w.display_address)??w.address),"GRAM (TON) 余额："+(amount(w.gram)??"未取得"),"USDT 余额："+(amount(w.usdt)??"未取得"),...keys.map((k,i)=>labels[i]+"： "+groups[i].length+(partial?"（已查）":"")),"快照时间："+time(v.observed_at),"","仅显示已核验直接持有资产；成交价不等于市场现价。"+(partial?" 查询范围可能不完整。":""),"",labels[n]+" ("+items.length+")",items.slice(page*50,(page+1)*50).join("  ")||"—","",""+(page+1)+" / "+pages];
 const nav=[];if(page>0)nav.push({text:"上一页",callback_data:"fgp:"+kind+":"+(page-1)});if(page+1<pages)nav.push({text:"下一页",callback_data:"fgp:"+kind+":"+(page+1)});
 return {text:lines.join("\n"),link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[keys.map((k,i)=>({text:labels[i]+"("+groups[i].length+")",callback_data:"fgp:"+k+":0"})),...(nav.length?[nav]:[])]}};
}
export function keyboard(mode){return {keyboard:[[{"text":mode?EXIT:LOOKUP},{"text":MENU}]],resize_keyboard:true,is_persistent:true}}
function diskStore(dir){
 if(!dir||!dir.startsWith("/")||dir.includes(":"))throw Error("State directory missing");
 const path=join(dir,"customer-poll.json");
 return {
 async load(){try{return JSON.parse(await readFile(path,"utf8"))}catch(e){if(e.code==="ENOENT")return {};throw Error("Invalid polling state")}},
 async save(s){const temp=path+".tmp";await writeFile(temp,JSON.stringify(s),{mode:0o600});await rename(temp,path)}
 };
}
export async function runCustomerPoll(env=process.env,fetcher=fetch,store,now=Date.now){
 if(env.V4_OPS_CUSTOMER_POLL_ENABLED!=="true")return {customer_poll:false};
 const token=env.V4_OPS_CUSTOMER_BOT_TOKEN,url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token??"")||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)throw Error("Missing polling configuration");
 store??=diskStore(env.STATE_DIRECTORY);
 const state=await store.load();
 if(!state||typeof state!=="object"||Array.isArray(state))throw Error("Invalid polling state");
 if(state.blocked===true)return {customer_poll:true,blocked:true};
 const rpc=async(name,body)=>{const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("Polling RPC failed");return r.json()};
 const tg=async(method,body={})=>{const r=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(method==="getUpdates"?25000:10000)});return {status:r.status,data:await r.json()}};
 const me=await tg("getMe");
 if(me.status!==200||me.data?.ok!==true||me.data.result?.is_bot!==true||me.data.result?.username?.toLowerCase()!=="fgmtbot")return {customer_poll:true,healthy:false};
 const hook=await tg("getWebhookInfo");
 if(hook.status!==200||hook.data?.ok!==true||hook.data.result?.url!=="")return {customer_poll:true,webhook_blocked:true};
 // Telegram can randomize update IDs after inactivity. Old offsets are not reused after 24h.
 const offset=isId(state.offset)&&Number.isFinite(state.offset_at)&&now()-state.offset_at<86400000?state.offset:undefined;
 const batch=await tg("getUpdates",{...(offset?{offset}:{}),timeout:15,limit:5,allowed_updates:["message","callback_query"]});
 if(batch.status===409){state.blocked=true;await store.save(state);return {customer_poll:true,conflict:true,blocked:true}}
 if(batch.status!==200||batch.data?.ok!==true||!Array.isArray(batch.data.result))throw Error("Polling unavailable");
 let handled=0,sent=0;
 for(const u of batch.data.result){
  if(!isId(u?.update_id))throw Error("Invalid update id");
  if(offset&&u.update_id<offset)continue;
  const m=u.message;
  const valid=m?.chat?.type==="private"&&isId(m.from?.id)&&m.from.is_bot!==true&&m.chat.id===m.from.id&&typeof m.text==="string"&&m.text.length<=256&&Number.isFinite(m.date)&&m.date*1000>=now()-600000&&m.date*1000<=now()+30000;
  // Persist the cursor before sending any reply. Ambiguous sends are never replayed.
  state.offset=u.update_id+1;state.offset_at=now();
  await store.save(state);
  if(u.callback_query){
   const c=u.callback_query,p=state.portfolio,match=typeof c.data==="string"?c.data.match(/^fgp:(username|phone_number|gift):([0-9]{1,3})$/):null;
   const uid=String(c.from?.id);
   const ok=match&&p&&state.lookup===true&&state.chat_id===uid&&p.id===uid&&c.message?.chat?.type==="private"&&String(c.message.chat.id)===uid&&c.message.message_id===p.message_id&&now()-p.saved_at<600000&&now()>=p.saved_at&&await rpc("v4_ops_customer_poll_context",{p_id:uid});
   if(ok){const payload=portfolioPage(p.result,match[1],Number(match[2]));if(payload){await tg("editMessageText",{chat_id:uid,message_id:p.message_id,...payload});handled++}}
   if(typeof c.id==="string")await tg("answerCallbackQuery",{callback_query_id:c.id,...(!ok?{text:"查询已过期，请重新查询。"}:{})});
   continue;
  }
  if(!valid)continue;
  const id=String(m.from.id),ctx=await rpc("v4_ops_customer_poll_context",{p_id:id});if(!ctx)continue;
  if(state.chat_id!==id){state.chat_id=id;state.lookup=false;state.last_action=0}
  const text=m.text.trim(),isStart=/^\/start(?:@FgmtBot)?(?: [A-Za-z0-9_-]{1,64})?$/i.test(text),isMenu=text===MENU||text==="/menu",isLookup=text===LOOKUP||text==="/lookup",isExit=text===EXIT||text==="/exit";
  if(!isStart&&!isMenu&&!isLookup&&!isExit&&!state.lookup)continue;
  if(now()-(state.last_action??0)<2000)continue;
  state.last_action=now();if(isStart||isMenu||isExit)state.lookup=false;if(isLookup)state.lookup=true;
  await store.save(state);handled++;
  const send=async(payload)=>{
   // Check root's binding again immediately before send.
   if(!await rpc("v4_ops_customer_poll_context",{p_id:id}))return false;
   try{const r=await tg("sendMessage",{chat_id:id,...payload});return r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id)}catch{return false}
  };
  if(isStart||isMenu){
   const p=customerPayload({kind:"menu_preview",chat_id:id,body_en:ctx.welcome_en,body_zh:ctx.welcome_zh});
   if(await send(p))sent++;
   if(await send({text:"Use the bottom keyboard to switch modes. / 使用底部键盘切换查询模式。",reply_markup:keyboard(false)}))sent++;
  }else if(isLookup||isExit){
   if(await send({text:isLookup?"NFT Lookup enabled. Send @username, +888, TON address or t.me/nft link. / 查询模式已启用。发送 @用户名、+888、TON 地址或礼物链接。":"Lookup disabled. / 已退出查询模式。",reply_markup:keyboard(state.lookup)}))sent++;
  }else{
   const q=normalizeLookup(text);
   let observed=null,liveStatus="unavailable",liveResult=null;
   if(q&&env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED==="true"){
    try{const r=await fetcher(url+"/functions/v1/v4-ops-nft-lookup",{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({id,query:q}),signal:AbortSignal.timeout(45000)});if(r.ok){const v=await r.json();liveStatus=v.status;observed=liveLookupReply(v,now());if(observed)liveResult=v}}catch{}
   }
   const result=q?(observed??((env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED==="true"?"Live lookup not verified / 实时查询未获核验 ("+(["no_match","ambiguous","unverified"].includes(liveStatus)?liveStatus:"unavailable")+")\n":"")+(q.kind==="gift"?"Gift data not verified / 礼物公开资料未获核验。":lookupReply(await rpc("v4_ops_customer_index_lookup",{p_id:id,p_kind:q.kind,p_value:q.value}))))):"Supported: @username, +888 anonymous number, TON address or t.me/nft gift link. / 支持 @用户名、+888 匿名号码、TON 地址或礼物链接。";
   const portfolio=liveResult&&portfolioPage(liveResult);
   if(portfolio&&await rpc("v4_ops_customer_poll_context",{p_id:id})){
    state.portfolio=null;await store.save(state);
    const r=await tg("sendMessage",{chat_id:id,...portfolio});
    if(r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id)){state.portfolio={id,message_id:r.data.result.message_id,saved_at:now(),result:liveResult};await store.save(state);sent++}
    continue;
   }
   if(await send({text:result,link_preview_options:{is_disabled:q?.kind!=="gift"||!observed},reply_markup:keyboard(true)}))sent++;
  }
 }
 return {customer_poll:true,received:batch.data.result.length,handled,sent};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runCustomerPoll()))}catch{console.error("Freegment customer polling unavailable");process.exitCode=1}
}
