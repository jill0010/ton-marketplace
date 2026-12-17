// Separate opt-in, single-consumer polling pilot. Does not alter webhooks or send financial actions.
import {supportPanel} from "./freegment-smart-support.mjs";
import {nftShortcutRows} from "./freegment-nft-shortcuts.mjs";
import {copy} from "./freegment-customer-copy.mjs";
import {readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {alertTarget,directWatchPanel,alertSubscriptions,deliverWatchAlert} from "./freegment-watch-alerts.mjs";
import {marketOptions,marketPanel,watchTarget,inlineArticles} from "./freegment-smart-market.mjs";
import {customerPayload} from "./freegment-ops-bots.mjs";
import {nativeSelector,verifyNativeChat,nativeImportReply} from "./freegment-native-chat.mjs";
import {validLanguage,languagePrompt,welcome,menuWords,smartKeyboard,smartAction,miniAppMenu,miniAppChatMenu,miniAppRuntimeEnv,welcomeMessages,publicActionPayload} from "./freegment-smart-menu.mjs";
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
export function lookupReply(rows,lang){
 const c=(key,legacy)=>copy(lang,key,legacy);
 if(!Array.isArray(rows))return c("lookupUnavailable","Lookup unavailable / 暂无法查询。");
 if(rows.length===0)return c("noMatch","No match in the current index. This does not prove the asset is absent on-chain. / 当前索引未找到，不代表链上不存在。");
 if(rows.length!==1)return c("multiple","Multiple indexed matches; live verification required. / 索引存在多条匹配，需实时核验。");
 const r=rows[0],id=r.normalized_identifier,addr=r.nft_address,ts=Date.parse(r.synced_at);
 if(!/^(0:[0-9a-f]{64})$/.test(addr??"")||!Number.isFinite(ts)||!((r.asset_type==="username"&&/^[a-z0-9_]{4,32}$/.test(id))||(r.asset_type==="phone_number"&&/^888[0-9]{8}$/.test(id))))return c("lookupUnavailable","Lookup unavailable / 暂无法查询。");
 return c("indexed","Indexed Telegram NFT / Telegram NFT 索引记录")+"\n"+(r.asset_type==="username"?"@":"+")+id+"\nNFT: "+addr+"\n"+c("indexedAt","Indexed at / 索引时间")+": "+new Date(ts).toISOString()+"\n"+c("indexWarning","Historical index only; current owner, price and availability are not verified. / 仅历史索引，未核验当前持有人、价格及可售状态。");
}
const safeLine=(s,max=120)=>typeof s==="string"&&s.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)?s:null;
const amount=s=>typeof s==="string"&&/^\d{1,40}(?:\.\d{1,9})?$/.test(s)?s:null;
const addr=s=>typeof s==="string"&&/^0:[0-9a-f]{64}$/.test(s)?s:null;
const friendly=s=>typeof s==="string"&&/^UQ[A-Za-z0-9_-]{46}$/.test(s)?s:null;
const time=s=>Number.isFinite(Date.parse(s))?new Date(s).toISOString().replace("T"," ").replace(/\.\d+Z$/," UTC"):null;
function sectionWallet(w,lang){
 const c=(key,legacy)=>copy(lang,key,legacy),missing=c("unavailable","Unavailable / 未取得");
 if(!w||!addr(w.address))return ["💎 "+c("wallet","Wallet / 持有账户"),missing];
 const lines=["💎 "+(w.is_wallet?c("wallet","Wallet assets / 钱包资产"):c("holding","Holding account / 持有合约账户")),friendly(w.display_address)??w.address,"GRAM (TON): "+(amount(w.gram)??missing),"USDT: "+(amount(w.usdt)??missing)];
 if(w.items&&Number.isSafeInteger(w.items.scanned)&&w.items.scanned>=0&&w.items.scanned<=100){
  const g=w.items.groups??{};
  lines.push(validLanguage(lang)?c("sample")+" "+w.items.scanned:"Direct approved NFT sample / 已核验直接持有资产（抽样 "+w.items.scanned+" 项）");
  for(const [k,label] of [["username","🔗 "+c("usernames","Usernames / 用户名")],["phone_number","☎ "+c("numbers","Anonymous numbers / 匿名号码")],["gift","🎁 "+c("gifts","Gifts / 收藏礼物")]]){
   const v=Array.isArray(g[k])?g[k].slice(0,100).map(s=>safeLine(s,64)).filter(Boolean):[];
   const show=v.slice(0,8);
   lines.push(label+" · "+v.length+(w.items.truncated&&!validLanguage(lang)?" (sample / 抽样)":"")+"："+(show.length?show.join(", "):"—")+(v.length>show.length?" … +"+(v.length-show.length):""));
  }
  if(w.items.truncated||w.items.omitted)lines.push(c("partial","Partial list / 部分列表，非完整持有量。"));
 }else lines.push(c("nftList","NFT list / NFT 列表")+"："+missing);
 return lines;
}
function attrLines(attributes,lang){
 if(!Array.isArray(attributes))return [];
 const names={Model:"款式",Backdrop:"背景",Symbol:"图案",Quantity:"发行量"};
 return attributes.slice(0,8).flatMap(x=>{
  const v=safeLine(x?.value,120),label=names[x?.label];if(!v||!label)return [];
  const rarity=typeof x.rarity==="string"&&/^\d{1,3}(?:\.\d+)?%$/.test(x.rarity)?" ("+x.rarity+")":"";
  return [(validLanguage(lang)?copy(lang,{Model:"model",Backdrop:"backdrop",Symbol:"symbol",Quantity:"quantity"}[x.label]):x.label+" / "+label)+": "+v+rarity];
 });
}
export function liveLookupReply(result,now=Date.now(),lang){
 const c=(key,legacy)=>copy(lang,key,legacy),missing=c("unavailable","Unavailable / 未取得");
 const ts=Date.parse(result?.observed_at);
 if(!Number.isFinite(ts)||Math.abs(now-ts)>120000)return null;
 let lines=[];
 if(result.status==="gift_public"){
  const name=safeLine(result.name),slug=result.slug;
  if(result.source!=="Telegram public page"||!name||typeof slug!=="string"||!/^[a-z0-9]{1,64}-[1-9][0-9]{0,11}$/.test(slug))return null;
  lines=["🎁 Freegment · "+c("gifts","Gift details / 收藏礼物"),name,"https://t.me/nft/"+slug,"",...attrLines(result.attributes,lang),"",c("source","Source / 来源")+": "+c("giftPage","Telegram 公开礼物页"),c("giftWarning","On-chain ownership, sale and gift date not verified. / 链上持有人、成交及赠送时间未核验。")];
 }else if(result.status==="wallet_observed"){
  if(result.source!=="TonAPI"||!addr(result.wallet?.address)||result.wallet?.is_wallet!==true)return null;
  lines=["🔎 Freegment · "+c("wallet","Wallet Lookup / 钱包查询"),"",...sectionWallet(result.wallet,lang),"",c("source","Source / 来源")+": TonAPI",c("providerWarning","Provider observation / 服务商查询；非独立最终性证明。")];
 }else if(result.status==="observed"){
  const address=addr(result.nft_address),owner=addr(result.owner_address),name=safeLine(result.name);
  if(result.source!=="TonAPI"||!address||!["username","phone_number","gift"].includes(result.asset_type)||!name)return null;
  lines=["🔎 Freegment · "+(validLanguage(lang)?menuWords(lang)[0]:"NFT Lookup / NFT 查询"),name,"NFT: "+(friendly(result.nft_display_address)??address),c("owner","Owner / 持有地址")+": "+(owner?(friendly(result.owner_display_address)??owner):missing)];
  if(result.asset_type==="gift")lines.push(...attrLines(result.gift_attributes,lang));
  lines.push("",...sectionWallet(result.wallet,lang),"",c("source","Source / 来源")+": TonAPI",c("providerWarning","Provider observation, not independent finality proof. / 服务商查询，非独立最终性证明；不代表当前可售。"));
 }else return null;
 lines.push(c("observed","Observed / 查询时间")+": "+time(result.observed_at));
 const text=lines.join("\n");
 return text.length<=3900?text:text.slice(0,3700)+"\n… "+c("partial","Partial display / 展示已截断")+"\n"+c("observed","Observed / 查询时间")+": "+time(result.observed_at);
}
const portfolioKeys=["username","phone_number","gift"],portfolioLabels=["用户名","手机号","礼物"];
function portfolioEntries(v,kind){
 const items=v?.wallet?.items;
 if(!items||!portfolioKeys.includes(kind))return [];
 if(Array.isArray(items.entries))return items.entries.filter(x=>x?.kind===kind&&addr(x.address)&&safeLine(x.name,64)).slice(0,1000);
 return (Array.isArray(items.groups?.[kind])?items.groups[kind]:[]).map(name=>({name:safeLine(name,64),kind})).filter(x=>x.name).slice(0,1000);
}
function portfolioPages(v,kind,lang){
 const pages=[[]];let size=0;
 for(const item of portfolioEntries(v,kind)){const cost=item.name.length+52;if(pages.at(-1).length>=50||size+cost>(validLanguage(lang)?2400:3000)){pages.push([]);size=0}pages.at(-1).push(item);size+=cost}
 return pages;
}
export function giftLink(name){
 const m=typeof name==="string"?name.match(/^([A-Za-z0-9][A-Za-z0-9 ._'’&-]{0,60})\s+#([1-9][0-9]{0,11})$/):null;
 if(!m)return null;
 const slug=m[1].replace(/[^A-Za-z0-9]/g,"").toLowerCase();
 return slug&&slug.length<=64?"https://t.me/nft/"+slug+"-"+m[2]:null;
}
function latestSale(h){
 return Array.isArray(h?.sales)?h.sales.find(s=>amount(s?.amount)&&s.amount!=="0"&&["GRAM","USDT"].includes(s.currency)&&time(s.at)&&/^[a-f0-9]{64}$/.test(s.event_id??"")):null;
}
function itemHistory(v,a){return a&&a===v.nft_address?v.history:null}
function sumNative(items,v){
 let total=0n,count=0;
 for(const item of items){const sale=latestSale(itemHistory(v,item.address));if(sale?.currency!=="GRAM")continue;
 const [whole,frac=""]=sale.amount.split(".");total+=BigInt(whole)*1000000000n+BigInt(frac.padEnd(9,"0"));count++}
 const f=(total%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");
 return {count,total:(total/1000000000n).toString()+(f?"."+f:"")};
}
export function portfolioPage(v,kind="username",page=0,lang){
 const c=(key,legacy)=>copy(lang,key,legacy),labels=validLanguage(lang)?["usernames","numbers","gifts"].map(k=>c(k)):portfolioLabels;
 const w=v?.wallet;if(!w?.items||!addr(w.address)||!portfolioKeys.includes(kind))return null;
 const groups=portfolioKeys.map(k=>portfolioEntries(v,k)),n=portfolioKeys.indexOf(kind),items=groups[n],pages=portfolioPages(v,kind,lang);
 if(!Number.isSafeInteger(page)||page<0||page>=pages.length)return null;
 const partial=w.items.complete!==true,tot=sumNative(groups.flat(),v);
 const title=safeLine(v.name)??c("wallet","钱包查询");
 const listed=pages[page].map(x=>{const sale=latestSale(itemHistory(v,x.address));return {name:x.name,text:x.name+(sale?" — "+sale.amount+" "+(sale.currency==="GRAM"?"TON":sale.currency):"")}});
 const lines=["Freegment · "+(validLanguage(lang)?menuWords(lang)[0]:"NFT 查询"),(validLanguage(lang)?menuWords(lang)[0]:"查询")+"："+title,c("address","地址")+"："+(friendly(w.display_address)??w.address),c("gramBalance","GRAM (TON) 余额（不计入 NFT 总计）")+"："+(amount(w.gram)??c("unavailable","未取得")),c("usdtBalance","USDT 余额")+"："+(amount(w.usdt)??c("unavailable","未取得")),c("saleTotal","已取得成交价合计")+"："+(tot.count?tot.total+" TON":c("unavailable","未取得")),...portfolioKeys.map((k,i)=>{const s=sumNative(groups[i],v);return labels[i]+"："+c("countKnown","数量 / 已知成交价")+"："+groups[i].length+" / "+(s.count?s.total+" TON":"—")+" ("+s.count+"/"+groups[i].length+")"}),c("coverage","TON 计价覆盖")+"："+tot.count+"/"+groups.flat().length,c("observed","快照时间")+"："+time(v.observed_at),"",c("historical","仅限已核验直接持有资产；成交价为服务商识别的历史参考，不是市场现价或独立最终性证明。合计仅计 TON。")+(partial?" "+c("partial","查询范围可能不完整。"):""),"",labels[n]+" ("+items.length+")",listed.map(x=>x.text).join("  ")||"—","",(page+1)+" / "+pages.length];
 const nav=[];if(page>0)nav.push({text:c("previous","上一页"),callback_data:"fgp:"+kind+":"+(page-1)});if(page+1<pages.length)nav.push({text:c("next","下一页"),callback_data:"fgp:"+kind+":"+(page+1)});
 const entities=[];
 if(kind==="gift"){
  let offset=lines.slice(0,-3).join("\n").length+1;
  for(const item of listed){
   const url=giftLink(item.name);
   if(url)entities.push({type:"text_link",offset,length:item.name.length,url});
   offset+=item.text.length+2;
  }
 }
 return {text:lines.join("\n"),...(entities.length?{entities}:{}),link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[portfolioKeys.map((k,i)=>({text:labels[i]+"("+groups[i].length+")",callback_data:"fgp:"+k+":0"})),...(nav.length?[nav]:[])]}};
}
export function keyboard(mode,lang,config){if(validLanguage(lang))return smartKeyboard(lang,mode,config);return {keyboard:[[{"text":mode?EXIT:LOOKUP},{"text":MENU}]],resize_keyboard:true,is_persistent:true}}
function diskStore(dir){
 if(!dir||!dir.startsWith("/")||dir.includes(":"))throw Error("State directory missing");
 const path=join(dir,"customer-poll.json");
 return {
 async load(){try{return JSON.parse(await readFile(path,"utf8"))}catch(e){if(e.code==="ENOENT")return {};throw Error("Invalid polling state")}},
 async save(s){const temp=path+".tmp";await writeFile(temp,JSON.stringify(s),{mode:0o600});await rename(temp,path)}
 };
}

export function rewardSnapshotPayload(v,lang){
 const c=(key,legacy)=>copy(lang,key,legacy);
 const nano=n=>{if(typeof n!=="string"||!/^\d{1,40}$/.test(n))throw Error("Invalid reward amount");const x=BigInt(n),f=(x%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");return (x/1000000000n).toString()+(f?"."+f:"")+" TON"};
 if(!v||!v.progress||typeof v.withdrawal_enabled!=="boolean"||typeof v.ton_frozen!=="boolean"||!Number.isSafeInteger(v.daily_limit)||v.daily_limit<1||!Array.isArray(v.credits)||!Array.isArray(v.withdrawals))throw Error("Invalid reward snapshot");
 const p=v.progress;
 const lines=["Freegment · "+c("rewards","My Rewards / 我的奖励"),
 c("rewardAvailable","Available TON / 可申请 TON")+"："+nano(v.available_nano),
 c("locked","Locked / 提现锁定")+"："+nano(v.locked_nano),
 c("lifetimeAds","Lifetime Ads credit / 累计已入账广告金")+"："+nano(v.ads_credited_nano),
 c("pendingTon","Pending TON / 待审核 TON")+"："+nano(p.pending_ton_nano),
 c("pendingAds","Pending Ads / 待审核广告金")+"："+nano(p.pending_ads_nano),
 c("approvedTon","Approved TON awaiting credit / 已审核待入账 TON")+"："+nano(p.unposted_ton_nano),
 c("approvedAds","Approved Ads awaiting credit / 已审核待入账广告金")+"："+nano(p.unposted_ads_nano),
 c("range","Withdrawal range / 提现范围")+"："+nano(v.min_nano)+" – "+nano(v.max_nano),
 c("daily","Daily limit / 每日次数")+"："+v.daily_limit,
 c("adsNoWithdraw","Ads credits cannot be withdrawn. / 广告金不可提现。")];
 const states={requested:c("requested","Awaiting review / 待审核"),approved:c("approved","Approved, not paid / 已审核，尚未付款"),paid:c("paid","Payment verified / 到账已核验"),rejected:c("rejected","Rejected, unlocked / 已拒绝，已解锁")};
 const date=s=>{const t=Date.parse(s);if(!Number.isFinite(t))throw Error("Invalid reward date");return new Date(t).toISOString().slice(0,10)};
 lines.push(c("credits","Recent credits / 最近入账"));
 if(!v.credits.length)lines.push(c("none","None / 暂无"));
 for(const credit of v.credits.slice(0,5)){if(!["ton","ads_credit"].includes(credit.kind))throw Error("Invalid credit");lines.push((credit.kind==="ton"?"TON":"Ads")+" · "+nano(credit.amount_nano)+" · "+date(credit.credited_at)+(credit.reversed_nano&&credit.reversed_nano!=="0"?" · "+c("reversed","Reversed / 已撤销")+" "+nano(credit.reversed_nano):""))}
 lines.push(c("withdrawals","Recent withdrawals / 最近提现"));
 if(!v.withdrawals.length)lines.push(c("none","None / 暂无"));
 for(const w of v.withdrawals.slice(0,5)){if(!Object.hasOwn(states,w.state))throw Error("Invalid withdrawal state");lines.push(nano(w.amount_nano)+" · "+states[w.state]+" · "+date(w.created_at))}
 const eligible=v.withdrawal_enabled&&!v.ton_frozen&&BigInt(v.available_nano)>=BigInt(v.min_nano)&&BigInt(v.locked_nano)===0n;
 if(v.ton_frozen)lines.push(c("frozen","Withdrawals frozen / 提现已冻结"));
 else if(!v.withdrawal_enabled)lines.push(c("disabled","Withdrawals disabled / 提现尚未开放"));
 else if(BigInt(v.available_nano)<BigInt(v.min_nano))lines.push(c("minimum","Continue promoting to reach the minimum. / 继续推广，达到最低提现金额后即可申请。"));
 else if(BigInt(v.locked_nano)>0n)lines.push(c("withdrawPending","Existing withdrawal under review / 已有提现待处理"));
 lines.push(c("rewardsWeb","For full records and current eligibility, use the website. / 完整记录与实际申请资格以网站核验为准。"));
 return {text:lines.join("\n"),link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:eligible?c("withdraw","Withdraw TON / 申请提现"):c("rewards","My Rewards / 我的奖励"),url:"https://freegment.com/invite#rewards"}],[{text:validLanguage(lang)?menuWords(lang)[3]:"Invite & Earn / 邀请推广",url:"https://freegment.com/invite"}]]}};
}

// Public navigation is deliberately separate from privileged lookup and reward data.
export function publicMenuPayload(id,text){
 if(!/^[1-9][0-9]{0,19}$/.test(id))return null;
 const ref=text.match(/^\/start(?:@FgmtBot)? ref_([a-f0-9]{32})$/i);
 const button=(text,path)=>({text,url:"https://freegment.com"+path});
 if(ref)return {text:"Review your invitation on Freegment. Verify your wallet and Telegram identity before confirming. / 请在网站核验钱包及 Telegram 身份后确认邀请。",reply_markup:{inline_keyboard:[[button("Review invitation / 查看邀请","/invite?ref="+ref[1].toLowerCase())]]},link_preview_options:{is_disabled:true}};
 if(text==="/support")return {text:"Open Freegment support. / 打开 Freegment 客服页面。",reply_markup:{inline_keyboard:[[button("Support / 客服","/support")]]},link_preview_options:{is_disabled:true}};
 if(!(/^\/start(?:@FgmtBot)?(?: [A-Za-z0-9_-]{1,64})?$/i.test(text)||text===MENU||text==="/menu"))return null;
 const p=customerPayload({kind:"menu_preview",chat_id:id,body_en:"Welcome to Freegment",body_zh:"欢迎使用 Freegment"});
 delete p.chat_id;
 p.reply_markup.inline_keyboard.push([button("Invite & Earn / 邀请推广","/invite"),button("Support / 客服","/support")]);
 return p;
}
export async function runCustomerPoll(env=process.env,fetcher=fetch,store,now=Date.now,health={}){
 if(env.V4_OPS_CUSTOMER_POLL_ENABLED!=="true")return {customer_poll:false};
 const token=env.V4_OPS_CUSTOMER_BOT_TOKEN,url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token??"")||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")||!key)throw Error("Missing polling configuration");
 store??=diskStore(env.STATE_DIRECTORY);
 const state=await store.load();
 if(!state||typeof state!=="object"||Array.isArray(state))throw Error("Invalid polling state");
 if(state.blocked===true)return {customer_poll:true,blocked:true};
 // Drop the legacy single-chat snapshot; never migrate it into another chat.
 delete state.chat_id;delete state.lookup;delete state.last_action;delete state.portfolio;
 const sessions=Object.create(null);
 for(const [id,s] of Object.entries(state.sessions??{}))if(/^[1-9][0-9]{0,19}$/.test(id)&&s&&Number.isFinite(s.last_action)&&now()-s.last_action>=0&&now()-s.last_action<600000)sessions[id]=s;
 state.sessions=sessions;
 const lookupContext=id=>rpc(env.V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED==="true"?"v4_ops_customer_lookup_context":"v4_ops_customer_poll_context",{p_id:id});
 const sessionFor=id=>{
  if(!sessions[id]){
   const ids=Object.keys(sessions).sort((a,b)=>sessions[a].last_action-sessions[b].last_action);
   while(ids.length>=8)delete sessions[ids.shift()];
   sessions[id]={lookup:false,last_action:0,portfolio:null};
  }
  return sessions[id];
 };
 const rpc=async(name,body={})=>{const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+key}),"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("Polling RPC failed");return r.json()};
 const tg=async(method,body={})=>{const r=await fetcher("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(method==="getUpdates"?25000:10000)});return {status:r.status,data:await r.json()}};
 const smartConfigured=env.V4_OPS_CUSTOMER_SMART_MENU_ENABLED==="true";
 const smartPilotOnly=env.V4_OPS_CUSTOMER_SMART_PILOT_ONLY==="true";
 // The already-live public menu/lookup switches must not be narrowed to trial new UX.
 // During the trial only the existing current-root, stable-ID authorization can enter it.
 const smartAllowed=async actor=>{
  if(!smartConfigured)return false;
  if(!smartPilotOnly)return true;
  if(!isId(actor?.id)||actor.is_bot===true)return false;
  try{return Boolean(await rpc("v4_ops_customer_poll_context",{p_id:String(actor.id)}))}catch{return false}
 };
 const publicMenu=env.V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED==="true";
 const sendSmart=async(id,payload)=>{try{const r=await tg("sendMessage",{chat_id:id,link_preview_options:{is_disabled:true},...payload});return r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id)?r.data.result.message_id:null}catch{return null}};
 const smartReferral=(code,lang)=>({text:menuWords(lang)[20],reply_markup:{inline_keyboard:[[{text:menuWords(lang)[3],url:"https://freegment.com/invite?ref="+code}]]}});
 const publishedSlogans=async()=>{
  if(Number.isFinite(health.menuCheckedAt)&&now()>=health.menuCheckedAt&&now()-health.menuCheckedAt<30000)return health.menuConfig??{};
  try{health.menuConfig=await rpc("v4_ops_customer_bot_slogans")??{}}catch{health.menuConfig={}}
  health.menuCheckedAt=now();return health.menuConfig;
 };
 const localeFor=async id=>{try{const l=await rpc("v4_ops_customer_bot_language",{p_id:id});return validLanguage(l)?l:null}catch{return null}};
 const showSupport=async(id,lang,action)=>{
  const session=sessionFor(id);
  session.lookup=false;session.portfolio=null;session.last_action=now();delete session.support;delete session.market;delete session.languagePrompt;delete session.support;
  await store.save(state);
  const {payload,offers}=await supportPanel(lang,id,action,rpc);
  const messageId=await sendSmart(id,payload);
  if(messageId&&offers.length){session.support={messageId,lang,at:now(),offers};await store.save(state)}
  return messageId?1:0;
 };
 const miniEnv=()=>miniAppRuntimeEnv(env,health.botId);
 let menuSyncFailed=false;
 const configureSmartMenu=async(id,lang)=>{
  const menu_button=miniAppChatMenu(lang,miniEnv());if(!menu_button)return;
  try{const r=await tg("setChatMenuButton",{chat_id:Number(id),menu_button});if(r.status!==200||r.data?.ok!==true||r.data.result!==true)menuSyncFailed=true}catch{menuSyncFailed=true}
 };
 const showSmartWelcome=async(id,lang)=>{let count=0;for(const p of welcomeMessages(lang,miniEnv(),await publishedSlogans()))if(await sendSmart(id,p))count++;await configureSmartMenu(id,lang);return count};
 const features=marketOptions(env);
 const showMarket=async(uid,lang,action,product=null,notice=null)=>{
  const session=sessionFor(uid);
  session.lookup=false;session.portfolio=null;session.last_action=now();
  delete session.market;delete session.languagePrompt;delete session.support;
  await store.save(state);
  const {payload,offers}=action==="alert_target"?await directWatchPanel(product,lang,rpc):
   action==="subscriptions"&&features.alerts?await alertSubscriptions(uid,lang,rpc,notice):await marketPanel(action,uid,lang,features,rpc,product,notice);
  const messageId=await sendSmart(uid,payload);
  if(messageId&&offers.length){
   session.market={messageId,at:now(),lang,offers};await store.save(state);
  }
  return messageId?1:0;
 };
 const checked=health.checkedAt;
 if(!Number.isFinite(checked)||now()<checked||now()-checked>=30000){
  const [me,hook]=await Promise.all([tg("getMe"),tg("getWebhookInfo")]);
  // An unavailable Telegram health endpoint is not evidence of a different bot
  // or an installed webhook. Do not poll until BOTH checks succeed, but retry
  // transient HTTP/API failures rather than exiting the continuous service.
  const healthFailure=(reply,check)=>{
   const code=Number.isInteger(reply.status)?reply.status:0;
   if([401,403,404].includes(code)&&reply.data?.ok===false&&reply.data.error_code===code)return {customer_poll:true,healthy:false,health_check:check,http_status:code};
   const retry=reply.data?.parameters?.retry_after;
   return {customer_poll:true,transient_failure:true,health_check:check,http_status:code,...(code===429&&Number.isSafeInteger(retry)&&retry>0?{retry_after_s:Math.min(retry,300)}:{})};
  };
  if(me.status!==200||me.data?.ok!==true||typeof me.data.result?.is_bot!=="boolean"||typeof me.data.result?.username!=="string")return healthFailure(me,"getMe");
  if(me.data.result.is_bot!==true||me.data.result.username.toLowerCase()!=="fgmtbot")return {customer_poll:true,healthy:false,health_check:"getMe",identity_mismatch:true};
  if(hook.status!==200||hook.data?.ok!==true||typeof hook.data.result?.url!=="string")return healthFailure(hook,"getWebhookInfo");
  if(hook.data.result.url!=="")return {customer_poll:true,webhook_blocked:true};
  health.checkedAt=now();health.botId=me.data.result.id;
 }
 // Telegram can randomize update IDs after inactivity. Old offsets are not reused after 24h.
 const offset=isId(state.offset)&&Number.isFinite(state.offset_at)&&now()-state.offset_at<86400000?state.offset:undefined;
 const batch=await tg("getUpdates",{...(offset?{offset}:{}),timeout:15,limit:5,allowed_updates:["message","callback_query",...(features.inline?["inline_query"]:[])]});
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
  const smartEnabled=await smartAllowed(u.inline_query?.from??u.callback_query?.from??m?.from);
  const features=smartEnabled?marketOptions(env):marketOptions({});
  const supportEnabled=smartEnabled&&env.V4_OPS_CUSTOMER_SUPPORT_ENABLED==="true";
  if(u.inline_query){
   const q=u.inline_query;
   if(!features.inline||typeof q.id!=="string"||!isId(q.from?.id)||q.from.is_bot===true)continue;
   const uid=String(q.from.id);
   let results=[];
   try{
    if(!q.offset&&(publicMenu||await lookupContext(uid))){
     const lang=await rpc("v4_ops_customer_bot_language",{p_id:uid});
     results=await inlineArticles(q.query,uid,lang,features,rpc);
    }
   }catch{}
   try{await tg("answerInlineQuery",{inline_query_id:q.id,results,is_personal:true,cache_time:0,next_offset:""})}catch{}
   handled++;continue;
  }
  if(u.callback_query){
   const c=u.callback_query;
   if(supportEnabled&&typeof c.data==="string"&&c.data.startsWith("fgs:")){
    const uid=String(c.from?.id),session=sessions[uid],panel=session?.support;
    const offer=/^fgs:[0-9]$/.test(c.data)?panel?.offers?.[Number(c.data.slice(4))]:null;
    const own=offer&&validLanguage(panel.lang)&&isId(c.from?.id)&&c.from.is_bot!==true&&c.message?.chat?.type==="private"&&c.message.chat.id===c.from.id&&c.message.message_id===panel.messageId&&now()>=panel.at&&now()-panel.at<600000;
    if(typeof c.id!=="string")continue;
    try{await tg("answerCallbackQuery",{callback_query_id:c.id,...(!own?{text:copy(panel?.lang,"expired","Panel expired / 面板已过期")}:{})})}catch{}
    if(!own||(!publicMenu&&!await lookupContext(uid)))continue;
    delete session.support;await store.save(state);
    sent+=await showSupport(uid,panel.lang,offer);handled++;continue;
   }
   if(features.watch&&typeof c.data==="string"&&c.data.startsWith("fgw:")){
    const uid=String(c.from?.id),session=sessions[uid],panel=session?.market;
    const offer=/^fgw:(?:[0-9]|1[0-9])$/.test(c.data)?panel?.offers?.[Number(c.data.slice(4))]:null;
    const own=offer&&isId(c.from?.id)&&c.from.is_bot!==true&&c.message?.chat?.type==="private"&&
     c.message.chat.id===c.from.id&&c.message.message_id===panel.messageId&&now()>=panel.at&&now()-panel.at<600000;
    if(typeof c.id!=="string")continue;
    try{await tg("answerCallbackQuery",{callback_query_id:c.id,...(!own?{text:"/market · /subscriptions"}:{})})}catch{}
    if(!own||offer.alert&&!features.alerts||(!publicMenu&&!await lookupContext(uid)))continue;
    delete session.market;
    await store.save(state);
    let saved=false;
    try{
     const {alert,...params}=offer;
     saved=await rpc(alert?"v4_ops_customer_watch_alert_set":"v4_ops_customer_watch",{p_id:uid,...params})===true;
    }catch{}
    const notice=features.alerts?(saved?(offer.alert?(offer.p_enable?true:"muted"):(offer.p_add?"saved":"removed")):false):(saved?(offer.p_add?9:10):11);
    sent+=await showMarket(uid,panel.lang,"subscriptions",null,notice);
    handled++;continue;
   }
   if(smartEnabled&&typeof c.data==="string"&&c.data.startsWith("fgml:")){
    const uid=String(c.from?.id),lang=c.data.slice(5),session=sessions[uid],pending=session?.languagePrompt;
    const own=validLanguage(lang)&&isId(c.from?.id)&&c.from.is_bot!==true&&c.message?.chat?.type==="private"&&String(c.message.chat.id)===uid&&pending&&c.message.message_id===pending.messageId&&now()>=pending.at&&now()-pending.at<600000;
    if(typeof c.id==="string")try{await tg("answerCallbackQuery",{callback_query_id:c.id})}catch{}
    if(!own||(!publicMenu&&!await lookupContext(uid)))continue;
    // Consume before side effects. No invitation acceptance or transaction is triggered.
    delete session.languagePrompt;session.lookup=false;session.portfolio=null;session.last_action=now();await store.save(state);
    let saved=false;try{saved=await rpc("v4_ops_customer_bot_language_set",{p_id:uid,p_language:lang})===lang}catch{}
    if(!saved){if(await sendSmart(uid,{text:menuWords(lang)[23]}))sent++;continue}
    const rows=miniAppMenu(lang,miniEnv());
    try{await tg("editMessageText",{chat_id:uid,message_id:pending.messageId,...welcome(lang,await publishedSlogans()),reply_markup:{inline_keyboard:rows}})}catch{}
    if(await sendSmart(uid,{text:menuWords(lang)[15],reply_markup:smartKeyboard(lang,false,await publishedSlogans())}))sent++;await configureSmartMenu(uid,lang);
    if(pending.ref&&/^[a-f0-9]{32}$/.test(pending.ref)&&await sendSmart(uid,smartReferral(pending.ref,lang)))sent++;
    if(features.alerts&&alertTarget(pending.watch))sent+=await showMarket(uid,lang,"alert_target",alertTarget(pending.watch));
    else if(features.watch&&watchTarget(pending.watch))sent+=await showMarket(uid,lang,"market",watchTarget(pending.watch));
    if(features.alerts&&pending.subscriptions)sent+=await showMarket(uid,lang,"subscriptions");
    if(supportEnabled&&pending.support)sent+=await showSupport(uid,lang,pending.support===true?{kind:"home"}:pending.support);
    if(pending.import&&env.V4_OFFCHAIN_NATIVE_IMPORT_ENABLED==="true"){
     try{if(await rpc("v4_offchain_native_import_allowed",{p_id:uid})===true){if(await sendSmart(uid,nativeSelector(lang)))sent++}
      else if(await sendSmart(uid,publicActionPayload("assets",lang,{})))sent++;
     }catch{}
    }
    handled++;continue;
   }
   const session=sessions[String(c.from?.id)],p=session?.portfolio,match=typeof c.data==="string"?c.data.match(/^fgp:(username|phone_number|gift):([0-9]{1,3})$/):null;
   const uid=String(c.from?.id);
   const own=p&&isId(c.from?.id)&&c.from.is_bot!==true&&session?.lookup===true&&p.id===uid&&c.message?.chat?.type==="private"&&String(c.message.chat.id)===uid&&c.message.message_id===p.message_id&&now()-p.saved_at<600000&&now()>=p.saved_at;
   if(typeof c.id==="string"){
    // Stop Telegram's spinner before database or edit-message I/O. No sensitive data in the acknowledgement.
    try{await tg("answerCallbackQuery",{callback_query_id:c.id,...(typeof c.data==="string"&&c.data.startsWith("fgprice:")?{text:copy(p?.lang,"expired","此功能已移除，请重新查询。")}:!match||!own?{text:copy(p?.lang,"expired","查询已过期，请重新查询。")}:{})})}catch{}
   }
   if(match&&own&&await lookupContext(uid)){
    const payload=portfolioPage(p.result,match[1],Number(match[2]),p.lang);
    if(payload&&smartEnabled&&env.V4_OPS_CUSTOMER_NFT_SHORTCUTS_ENABLED==="true"&&Array.isArray(p.shortcuts))payload.reply_markup.inline_keyboard.push(...p.shortcuts.map(r=>r.filter(b=>!b.switch_inline_query||features.inline).filter(b=>!b.url?.includes("start=watch_")&&!b.url?.includes("start=auction_watch_")||features.alerts).filter(b=>!b.url?.endsWith("start=support")||supportEnabled)).filter(r=>r.length));
    if(payload){await tg("editMessageText",{chat_id:uid,message_id:p.message_id,...payload});handled++}
   }
   continue;
  }
  let smartLang=null,smartContext,menuConfig={};
  if(smartEnabled&&valid){
   const uid=String(m.from.id),text=m.text.trim(),start=/^\/start(?:@FgmtBot)?(?: ([A-Za-z0-9_-]{1,64}))?$/i.exec(text);
   // Keep the root/public menu boundary. Public navigation never authorizes private lookup.
   smartContext=await lookupContext(uid);
   if(smartContext||publicMenu){
    smartLang=await localeFor(uid);menuConfig=await publishedSlogans();
    const action=smartAction(text,smartLang,menuConfig),session=sessionFor(uid);
    const ref=start?.[1]?.match(/^ref_([a-f0-9]{32})$/i)?.[1]?.toLowerCase();
    const target=features.alerts&&alertTarget(start?.[1]);
    const product=features.watch&&watchTarget(start?.[1]);
    const subscriptions=features.alerts&&start?.[1]==="subscriptions";
    const supportStart=supportEnabled&&start?.[1]==="support";
    const supportCommand=supportEnabled&&text.match(/^\/support(?:@FgmtBot)?(?: (trade|premium|ads|account|other))?$/i);
    const ticketCommand=supportEnabled&&/^\/ticket(?:@FgmtBot)?$/i.test(text);
    const supportIntent=supportStart||action==="support"&&supportEnabled||supportCommand||ticketCommand?
     ticketCommand?{kind:"status"}:supportCommand?.[1]?{kind:"category",category:supportCommand[1].toLowerCase()}:{kind:"home"}:null;
    if(action||start){delete session.market;delete session.support;}
    const needsLanguage=((start||supportIntent)&&!smartLang)||action==="language";
    if(needsLanguage){
     session.lookup=false;session.portfolio=null;session.last_action=now();delete session.languagePrompt;await store.save(state);
     const messageId=await sendSmart(uid,languagePrompt(smartLang,await publishedSlogans()));
     if(messageId){session.languagePrompt={messageId,at:now(),...(ref?{ref}:{}),...(product||target?{watch:start[1]}:{}),...(subscriptions?{subscriptions:true}:{}),...(supportIntent?{support:supportIntent}:{}),...(start?.[1]==="import_assets"?{import:true}:{})};await store.save(state);sent++}
     handled++;continue;
    }
    if(smartLang&&(action==="menu"||start&&start[1]!=="import_assets")){
     session.lookup=false;session.portfolio=null;session.last_action=now();delete session.languagePrompt;await store.save(state);
     sent+=await showSmartWelcome(uid,smartLang);
     if(ref&&await sendSmart(uid,smartReferral(ref,smartLang)))sent++;
     if(target)sent+=await showMarket(uid,smartLang,"alert_target",target);
     else if(product)sent+=await showMarket(uid,smartLang,"market",product);
     if(subscriptions)sent+=await showMarket(uid,smartLang,"subscriptions");
     if(supportStart)sent+=await showSupport(uid,smartLang,{kind:"home"});
     handled++;continue;
    }
    if(smartLang&&features.market&&(action==="market"||action==="subscriptions"&&features.watch||action==="invite"&&features.inline)){
     sent+=await showMarket(uid,smartLang,action);handled++;continue;
    }
    if(smartLang&&action==="lookup"){
     if(!smartContext){if(await sendSmart(uid,{text:menuWords(smartLang)[22],reply_markup:{inline_keyboard:[[{text:menuWords(smartLang)[9],url:"https://freegment.com/"}]]}}))sent++;handled++;continue;}
     m.text="/lookup";
    }else if(smartLang&&action==="exit"){m.text="/exit";}
    else if(smartLang&&action==="support"&&supportEnabled){sent+=await showSupport(uid,smartLang,{kind:"home"});handled++;continue;}
    else if(smartLang&&action){
     const payload=publicActionPayload(action,smartLang,miniEnv(),menuConfig);
     if(payload){session.lookup=false;session.portfolio=null;session.last_action=now();await store.save(state);if(await sendSmart(uid,payload))sent++;handled++;continue}
    }
   }
  }
  const nativeEnabled=env.V4_OFFCHAIN_NATIVE_IMPORT_ENABLED==="true";
  const privateFresh=m?.chat?.type==="private"&&isId(m.from?.id)&&m.from.is_bot!==true&&m.chat.id===m.from.id&&Number.isFinite(m.date)&&m.date*1000>=now()-600000&&m.date*1000<=now()+30000;
  if(nativeEnabled&&privateFresh&&(m.chat_shared||/^\/start(?:@FgmtBot)? import_assets$|^\/import(?:@FgmtBot)?$/i.test(m.text??""))){
   const id=String(m.from.id);let payload;const lang=smartEnabled?(smartLang??await localeFor(id)):null;
   try{
    const allowed=await rpc("v4_offchain_native_import_allowed",{p_id:id});
    if(allowed!==true)payload={text:copy(lang,"importDenied","Connect and link your Telegram account on Freegment first. / 请先在网站连接钱包并关联当前 Telegram 账号。"),reply_markup:{inline_keyboard:[[{text:copy(lang,"usernames","My Usernames / 我的用户名"),url:"https://freegment.com/my-usernames"}]]}};
    else if(!m.chat_shared)payload=nativeSelector(lang);
    else{
     const read=async(method,params)=>{const r=await tg(method,params);return r.status===200&&r.data?.ok===true?r.data.result:null};
     const verified=await verifyNativeChat(m,health.botId,read);
     const result=verified?await rpc("v4_offchain_native_import",verified):null;
     payload=nativeImportReply(verified,result,lang);
    }
   }catch{payload={text:copy(lang,"unavailable","Import temporarily unavailable. / 导入暂不可用。")}}
   handled++;try{const r=await tg("sendMessage",{chat_id:id,...payload});if(r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id))sent++}catch{}continue;
  }
  if(!valid)continue;
  const id=String(m.from.id),rewardCommand=m.text.trim().match(/^\/(rewards|rewardson|rewardsoff)(?:@FgmtBot)?$/i);
  if(env.V4_OPS_CUSTOMER_REWARD_COMMANDS_ENABLED==="true"&&rewardCommand){
   if(smartEnabled&&!smartLang)smartLang=await localeFor(id);
   const c=(key,legacy)=>copy(smartLang,key,legacy);
   // No wallet or recipient supplied by chat. Only the authenticated update's private sender.
   const command=rewardCommand[1].toLowerCase();
   try{
    let response="Freegment · My Rewards / 我的奖励\nView your current reward balance, history and withdrawal eligibility on the verified website. / 请在已验证身份的网站查看奖励余额、历史及提现资格。\n/rewardson — Enable reward notices / 开启奖励通知\n/rewardsoff — Disable reward notices / 关闭奖励通知";
    if(validLanguage(smartLang))response="Freegment · "+c("rewards")+"\n"+c("rewardsWeb")+"\n/rewardson — "+c("rewardsOn")+"\n/rewardsoff — "+c("rewardsOff");
    if(command!=="rewards"){
     const enabled=command==="rewardson";
     if(await rpc("v4_growth_bot_consent",{p_id:id,p_enabled:enabled})!==enabled)throw Error("Consent not confirmed");
     response=enabled?c("rewardsOn","Reward notification preference saved. Future eligible events may be sent when enabled. / 已保存奖励通知授权，通知服务启用后可接收符合条件的新事件。"):c("rewardsOff","Reward notifications disabled. / 奖励通知已关闭。");
    }
    let payload={text:response,link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:c("rewards","My Rewards / 我的奖励"),url:"https://freegment.com/invite#rewards"}]]}};
    if(command==="rewards"&&env.V4_OPS_CUSTOMER_REWARD_READ_ENABLED==="true"){
     try{
      const snapshot=await rpc("v4_growth_bot_my_rewards",{p_id:id});
      if(snapshot)payload=rewardSnapshotPayload(snapshot,smartLang);
      else payload.text+="\n"+c("readGrant","To view amounts here, authorize 15-minute Bot read access on My Rewards. / 如需在 Bot 查看金额，请在我的奖励页面授权15分钟只读查询。");
     }catch{payload.text+="\n"+c("unavailable","Reward details unavailable; use the verified website. / 奖励详情暂不可用，请在已验证身份的网站查看。");}
    }
    const result=await tg("sendMessage",{chat_id:id,...payload});
    handled++;if(result.status===200&&result.data?.ok===true&&isId(result.data.result?.message_id))sent++;
   }catch{}
   continue;
  }
  const support=m.text.trim().match(/^\/support(?:@FgmtBot)?(?: (trade|premium|ads|account|other))?$/i),ticket=/^\/ticket(?:@FgmtBot)?$/i.test(m.text.trim());
  if(supportEnabled&&(support||ticket)&&validLanguage(smartLang)&&(publicMenu||smartContext)){
   sent+=await showSupport(id,smartLang,ticket?{kind:"status"}:support[1]?{kind:"category",category:support[1].toLowerCase()}:{kind:"home"});handled++;continue;
  }
  if(env.V4_OPS_CUSTOMER_SUPPORT_ENABLED==="true"&&(support||ticket)){
   let msg="Support / 客服\nChoose a category / 请选择类别：\n/support trade — 交易\n/support premium — 会员\n/support ads — 广告\n/support account — 账户\n/support other — 其他\n/ticket — 查看最新工单\nNever send seed phrases or payment credentials. / 请勿发送助记词或支付凭证。";
   try{if(ticket||support?.[1]){const v=await rpc("v4_ops_support_bot",{p_id:id,p_category:support?.[1]?.toLowerCase()??null});
    if(v?.state==="rate_limited")msg="Support limit reached. Try later. / 工单额度已用完，请稍后再试。";
    else if(v&&typeof v.id==="string"&&["open","claimed","reviewed"].includes(v.state)){const labels={open:"Awaiting staff / 等待处理",claimed:"In progress / 处理中",reviewed:"Reviewed / 已审核"};msg="Ticket / 工单: "+v.id+"\n"+labels[v.state]+(typeof v.response==="string"?"\n"+v.response:"")+"\n/ticket — Check status / 查看进度";}
    else if(ticket)msg="No ticket found. / 暂无工单。 /support";
   }}catch{msg="Support temporarily unavailable. / 客服暂不可用，请稍后再试。";}
   handled++;try{const r=await tg("sendMessage",{chat_id:id,text:msg,link_preview_options:{is_disabled:true}});if(r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id))sent++}catch{}continue;
  }
  const ctx=smartContext===undefined?await lookupContext(id):smartContext;
  if(!ctx){
   if(env.V4_OPS_CUSTOMER_PUBLIC_MENU_ENABLED!=="true")continue;
   const payload=publicMenuPayload(id,m.text.trim())??(m.text.trim()==="/lookup"&&env.V4_OPS_CUSTOMER_PUBLIC_LOOKUP_ENABLED==="true"?{text:"Connect Telegram on Freegment, then return to /lookup. / 请先在 Freegment 完成 Telegram 登录，再返回 /lookup。",reply_markup:{inline_keyboard:[[{text:"Connect Telegram / 登录 Telegram",url:"https://freegment.com/"}]]}}:null);if(!payload)continue;
   // Only public navigation; no lookup, account records or reward authorization.
   handled++;try{const r=await tg("sendMessage",{chat_id:id,...payload});if(r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id))sent++}catch{}
   continue;
  }
  const session=sessionFor(id);
  const text=m.text.trim(),isStart=/^\/start(?:@FgmtBot)?(?: [A-Za-z0-9_-]{1,64})?$/i.test(text),isMenu=text===MENU||text==="/menu",isLookup=text===LOOKUP||text==="/lookup",isExit=text===EXIT||text==="/exit",isRewards=/^\/rewards(?:@FgmtBot)?$/i.test(text);
  if(!isStart&&!isMenu&&!isLookup&&!isExit&&!isRewards&&!session.lookup)continue;
  // Mode changes are immediate; throttle only provider-bound queries, not /exit or /lookup.
  const command=isStart||isMenu||isLookup||isExit||isRewards;
  if(!command&&now()-(session.last_query??0)<2000)continue;
  if(!command)session.last_query=now();
  session.last_action=now();if(isStart||isMenu||isExit||isRewards){session.lookup=false;session.portfolio=null;}if(isLookup)session.lookup=true;
  await store.save(state);handled++;
  const send=async(payload)=>{
   // Check root's binding again immediately before send.
   if(!await lookupContext(id))return false;
   try{const r=await tg("sendMessage",{chat_id:id,...payload});return r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id)}catch{return false}
  };
  const referral=text.match(/^\/start(?:@FgmtBot)? ref_([a-f0-9]{32})$/);
  if(isRewards){
   if(await send({text:validLanguage(smartLang)?"Freegment · "+copy(smartLang,"rewards")+"\n"+copy(smartLang,"rewardsWeb"):"Freegment · My Rewards / 我的奖励\nVerify your wallet and Telegram identity on the website. / 请在网站完成钱包与 Telegram 验证后查看。",link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:copy(smartLang,"rewards","My Rewards / 我的奖励"),url:"https://freegment.com/invite#rewards"}]]}}))sent++;
  }else if(referral){
   if(await send({text:"Freegment · Invitation / 邀请推广\nVerify your wallet and Telegram identity on the website before confirming. Eligibility depends on active campaigns and review. / 请在网站核验钱包和 Telegram 身份后确认邀请，奖励资格以有效活动和审核结果为准。",link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:[[{text:"Review invitation / 查看邀请",url:"https://freegment.com/invite?ref="+referral[1]}]]}}))sent++;
  }else if(isStart||isMenu){
   const p=customerPayload({kind:"menu_preview",chat_id:id,body_en:ctx.welcome_en,body_zh:ctx.welcome_zh});
   if(await send(p))sent++;
   if(await send({text:"Use the bottom keyboard to switch modes. / 使用底部键盘切换查询模式。\nInvite & Earn / 邀请推广: https://freegment.com/invite\nMy Rewards / 我的奖励: /rewards",reply_markup:keyboard(false)}))sent++;
  }else if(isLookup||isExit){
   if(await send({text:smartLang?menuWords(smartLang)[isLookup?16:17]:isLookup?"NFT Lookup enabled. Send @username, +888, TON address or t.me/nft link. / 查询模式已启用。发送 @用户名、+888、TON 地址或礼物链接。":"Lookup disabled. / 已退出查询模式。",reply_markup:keyboard(session.lookup,smartLang,menuConfig)}))sent++;
  }else{
   const q=normalizeLookup(text);
   let observed=null,liveStatus="unavailable",liveResult=null;
   if(ctx.lookup_access==="customer"&&env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED!=="true"){if(await send({text:copy(smartLang,"lookupUnavailable","Live lookup temporarily unavailable / 实时查询暂未开放。"),reply_markup:keyboard(true,smartLang,menuConfig)}))sent++;continue;}
   if(q&&env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED==="true"){
    // Immediate typing feedback while the rate-limited live provider is working.
    void tg("sendChatAction",{chat_id:id,action:"typing"}).catch(()=>{});
    try{const r=await fetcher(url+"/functions/v1/v4-ops-nft-lookup",{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({id,query:q}),signal:AbortSignal.timeout(45000)});if(r.ok){const v=await r.json();liveStatus=v.status;observed=liveLookupReply(v,now(),smartLang);if(observed)liveResult=v}}catch{}
   }
   if(ctx.lookup_access==="customer"&&q&&!observed){if(await send({text:liveStatus==="rate_limited"?copy(smartLang,"rate","Hourly lookup limit reached. Try later. / 查询额度已用完，请稍后再试。"):copy(smartLang,"lookupUnavailable","Live lookup unavailable or not verified. / 实时查询暂不可用或未获核验。"),reply_markup:keyboard(true,smartLang,menuConfig)}))sent++;continue;}
   const result=q?(observed??((env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED==="true"?copy(smartLang,"lookupUnavailable","Live lookup not verified / 实时查询未获核验")+"\n":"")+(q.kind==="gift"?copy(smartLang,"lookupUnavailable","Gift data not verified / 礼物公开资料未获核验。"):lookupReply(await rpc("v4_ops_customer_index_lookup",{p_id:id,p_kind:q.kind,p_value:q.value}),smartLang)))):validLanguage(smartLang)?menuWords(smartLang)[16]:"Supported: @username, +888 anonymous number, TON address or t.me/nft gift link. / 支持 @用户名、+888 匿名号码、TON 地址或礼物链接。";
   const shortcuts=validLanguage(smartLang)&&env.V4_OPS_CUSTOMER_NFT_SHORTCUTS_ENABLED==="true"&&liveResult?
    await nftShortcutRows(liveResult,q,smartLang,{...features,support:supportEnabled},rpc):[];
   const portfolio=liveResult&&portfolioPage(liveResult,"username",0,smartLang);
   if(portfolio&&shortcuts.length)portfolio.reply_markup.inline_keyboard.push(...shortcuts);
   if(portfolio&&await lookupContext(id)){
    session.portfolio=null;await store.save(state);
    const r=await tg("sendMessage",{chat_id:id,...portfolio});
    if(r.status===200&&r.data?.ok===true&&isId(r.data.result?.message_id)){session.portfolio={id,message_id:r.data.result.message_id,saved_at:now(),lang:smartLang,shortcuts,result:liveResult};await store.save(state);sent++}
    continue;
   }
   if(await send({text:result,link_preview_options:{is_disabled:q?.kind!=="gift"||!observed},reply_markup:shortcuts.length?{inline_keyboard:shortcuts}:keyboard(true,smartLang,menuConfig)}))sent++;
  }
 }
 // Do not create a second polling worker or delay every update with an alert scan.
 // Never lease global production notification events in a root-only UI trial.
 if(!smartPilotOnly&&features.alerts&&(!Number.isFinite(health.alertCheckedAt)||now()-health.alertCheckedAt>=30000||now()<health.alertCheckedAt)){
  health.alertCheckedAt=now();
  try{if(await deliverWatchAlert({rpc,tg,allowed:async id=>publicMenu||Boolean(await lookupContext(id)),langFor:id=>rpc("v4_ops_customer_bot_language",{p_id:id})}))sent++}
  catch{/* Retry the next scan; a leased send is never replayed. */}
 }
 return {customer_poll:true,received:batch.data.result.length,handled,sent,...(menuSyncFailed?{menu_sync_failed:true}:{})};
}
// One long-lived consumer, not a second poller. The original one-shot mode remains available.
export async function runCustomerContinuous(env=process.env,fetcher=fetch,store,now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms)),shouldStop=()=>false,onBatch=()=>{}){
 const health={};let failures=0;
 const retry=async result=>{
  delete health.checkedAt;delete health.botId;onBatch(result);
  const delay=Math.min(30000,2000*2**Math.min(failures++,4));
  if(!shouldStop())await wait(Math.max(delay,(result.retry_after_s??0)*1000,result.http_status===429?30000:0));
 };
 while(!shouldStop()){
  try{
   const result=await runCustomerPoll(env,fetcher,store,now,health);
   if(!result.customer_poll||result.blocked||result.webhook_blocked||result.healthy===false){onBatch(result);return result;}
   if(result.transient_failure){await retry(result);continue;}
   failures=0;
   if(result.received)onBatch(result);
   // Avoid a hot loop if an upstream proxy returns empty long polls immediately.
   if(!result.received)await wait(150);
  }catch{await retry({customer_poll:true,transient_failure:true});}
 }
 return {customer_poll:true,stopped:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.env.V4_OPS_CUSTOMER_CONTINUOUS_ENABLED==="true"){
   let stopping=false;process.once("SIGTERM",()=>{stopping=true});process.once("SIGINT",()=>{stopping=true});
   console.log(JSON.stringify(await runCustomerContinuous(process.env,fetch,undefined,Date.now,undefined,()=>stopping,r=>console.log(JSON.stringify(r)))));
  }else console.log(JSON.stringify(await runCustomerPoll()));
 }catch{console.error("Freegment customer polling unavailable");process.exitCode=1}
}
