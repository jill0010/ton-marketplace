// Separate opt-in, single-consumer polling pilot. Does not alter webhooks or send financial actions.
import {readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {customerPayload} from "./freegment-ops-bots.mjs";
const LOOKUP="NFT Lookup / NFT 查询",EXIT="Exit Lookup / 退出查询",MENU="Menu / 主菜单";
const isId=n=>Number.isSafeInteger(n)&&n>0;
export function normalizeLookup(text){
 if(typeof text!=="string"||text.length>100)return null;
 const t=text.trim();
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
export function liveLookupReply(result,now=Date.now()){
 if(result?.status!=="observed")return null;
 const ts=Date.parse(result.observed_at),address=result.nft_address,owner=result.owner_address,name=result.name;
 if(result.source!=="TonAPI"||!Number.isFinite(ts)||Math.abs(now-ts)>120000||!/^0:[0-9a-f]{64}$/.test(address??"")||!["username","phone_number","gift"].includes(result.asset_type)||typeof name!=="string"||name.length>120||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name))return null;
 return "TON NFT provider observation / TON NFT 链上服务查询\n"+name+"\nNFT: "+address+"\nOwner address / 持有地址: "+(/^0:[0-9a-f]{64}$/.test(owner??"")?owner:"Not available / 未返回")+"\nSource / 来源: TonAPI\nObserved / 查询时间: "+new Date(ts).toISOString()+"\nProvider observation, not independent finality proof. Sale price and availability not verified. / 服务商查询结果，非独立最终性证明；未核验售价及可售状态。";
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
 const batch=await tg("getUpdates",{...(offset?{offset}:{}),timeout:15,limit:5,allowed_updates:["message"]});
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
   if(await send({text:isLookup?"NFT Lookup enabled. Send an @username, +888 anonymous number or TON NFT address. / 查询模式已启用。发送 @用户名、+888 匿名号码或 TON NFT 地址。":"Lookup disabled. / 已退出查询模式。",reply_markup:keyboard(state.lookup)}))sent++;
  }else{
   const q=normalizeLookup(text);
   let observed=null,liveStatus="unavailable";
   if(q&&env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED==="true"){
    try{const r=await fetcher(url+"/functions/v1/v4-ops-nft-lookup",{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({id,query:q}),signal:AbortSignal.timeout(45000)});if(r.ok){const v=await r.json();liveStatus=v.status;observed=liveLookupReply(v,now())}}catch{}
   }
   const result=q?(observed??((env.V4_OPS_CUSTOMER_LIVE_LOOKUP_ENABLED==="true"?"Live lookup not verified / 实时查询未获核验 ("+(["no_match","ambiguous","unverified"].includes(liveStatus)?liveStatus:"unavailable")+")\n":"")+lookupReply(await rpc("v4_ops_customer_index_lookup",{p_id:id,p_kind:q.kind,p_value:q.value})))):"Supported: @username, +888 anonymous number or TON NFT address. / 支持 @用户名、+888 匿名号码或 TON NFT 地址；礼物和钱包资产列表尚未接入。";
   if(await send({text:result,link_preview_options:{is_disabled:true},reply_markup:keyboard(true)}))sent++;
  }
 }
 return {customer_poll:true,received:batch.data.result.length,handled,sent};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await runCustomerPoll()))}catch{console.error("Freegment customer polling unavailable");process.exitCode=1}
}
