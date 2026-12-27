import {SnapshotOrders,type StorefrontRead} from "../components/StorefrontRead"
import {rememberCopy,renderStoredCopy} from "../lib/public-business-copy";
import {useCallback,useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useLanguage} from "../lib/useLanguage";
import {callTelegramPage,LoginFailure,telegramIdentityChanged,type OffchainOrder,type OffchainPilotOffer} from "../lib/telegram-login";
import {ChannelCustomerAppeals} from "../components/ChannelAppeals";
import {ChannelCustomerAgreements} from "../components/ChannelAgreements";
import {tonAmount} from "../lib/offchain-market";
import {anonymousSupabase} from "../lib/supabase";
export function OffchainOrdersPage({read}:{read?:StorefrontRead}={}){
 return read?<SnapshotOrders read={read}/>:<LegacyOffchainOrders/>
}
function LegacyOffchainOrders(){
 const {t}=useLanguage();
 const [orders,setOrders]=useState<OffchainOrder[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState("");
 const [offers,setOffers]=useState<OffchainPilotOffer[]>([]);
 const [scopeKey,setScopeKey]=useState<string|null>(null);
 const generation=useRef(0),snapshot=useRef<string|null>(null),flight=useRef(false);
 const isScopeCurrent=useCallback((key:string)=>snapshot.current===key,[]);
 function clearSnapshot(){snapshot.current=null;setScopeKey(null);setOrders([]);setOffers([])}
 async function lockPilot(o:OffchainPilotOffer){
  const expected=snapshot.current;if(!expected||flight.current)return;
  const seq=++generation.current;flight.current=true;setBusy(true);setError("");
  let reload=false;
  try{await callTelegramPage({action:"lock-offchain-testnet-pilot",chat_id:o.chat_id,recipient:o.recipient_username},expected,()=>seq===generation.current);reload=true;}
  catch{if(seq===generation.current){clearSnapshot();setError(rememberCopy("Pilot order rejected. Check recipient login and channel ownership.","受控订单未建立，请确认接收者已登录及频道确权。"))}}
  finally{if(seq===generation.current){flight.current=false;setBusy(false)}}
  if(reload&&seq===generation.current)await load();
 }
 async function load(cancel?:string,paid=false,silent=false){
  const expected=cancel||silent?snapshot.current:null;
  if(flight.current||((cancel||silent)&&!expected))return;
  const seq=++generation.current,live=()=>seq===generation.current;flight.current=true;
  if(!silent){setBusy(true);setError("");}
  if(!cancel&&!silent)clearSnapshot();
  try{
   const {value:r,scope}=await callTelegramPage(cancel?{action:paid?"request-offchain-delivery-cancel":"cancel-offchain-reservation",order_id:cancel}:{action:"my-offchain-orders"},expected,live);
   if(!live())return;
   if(!r.available||!r.orders)throw Error("Unavailable");
   let nextOffers:OffchainPilotOffer[]=[];
   if(!cancel){
    try{const p=await callTelegramPage({action:"offchain-testnet-offers"},scope.key,live);nextOffers=p.value.pilot_offers??[]}
    catch(e){if(!live()||!(e instanceof LoginFailure))throw e;/* private pilot unavailable; confirm scope again below */}
    // Do not publish an order snapshot after an optional request loses continuity.
    const fresh=await callTelegramPage({action:"my-offchain-orders"},scope.key,live);
    if(!live()||!fresh.value.available||!fresh.value.orders)throw Error("Unavailable");
    snapshot.current=scope.key;setScopeKey(scope.key);setOrders(fresh.value.orders);setOffers(nextOffers);
   }else{snapshot.current=scope.key;setScopeKey(scope.key);setOrders(r.orders);setOffers([])}
  }catch{if(live()){clearSnapshot();setError(rememberCopy("Connect Telegram or retry. Orders unavailable.","请连接 Telegram 或重试，暂无法读取订单。"))}}
  finally{if(live()){flight.current=false;setBusy(false)}}
 }
 useEffect(()=>{
  let timer:number|undefined;
  const refresh=()=>{const seq=++generation.current;flight.current=false;clearSnapshot();setBusy(true);window.clearTimeout(timer);timer=window.setTimeout(()=>{if(seq===generation.current)void load()},0)};
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"||event==="SIGNED_IN"||event==="USER_UPDATED")refresh()});
  refresh();window.addEventListener(telegramIdentityChanged,refresh);
  return()=>{window.clearTimeout(timer);++generation.current;snapshot.current=null;subscription.unsubscribe();window.removeEventListener(telegramIdentityChanged,refresh)};
 },[]);
 // Keep funded pilot orders in sync with independently verified server state.
 // The refresh only reads order snapshots; it never signs or submits a transaction.
 useEffect(()=>{
  if(!orders.some(o=>o.state==="reserved"||(o.funded_at&&!["settled","refunded","split_settled"].includes(o.state)))||busy)return;
  const refresh=()=>{if(!document.hidden)void load(undefined,false,true)};
  const timer=window.setInterval(refresh,30000);
  document.addEventListener("visibilitychange",refresh);
  return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
 },[orders,busy]);
 return <section className="space-y-4"><h1 className="text-2xl font-semibold">{t("My channel orders","我的频道订单")}</h1><Link className="text-sky-300" to="/?category=offchain">{t("Back to channels","返回频道市场")}</Link><p className="text-sm text-amber-200">{t("Private Testnet pilot only. Public payments and automatic payouts are not enabled.","仅限受控测试网订单，公开付款与自动资金结算尚未开放。")}</p><button disabled={busy} className="rounded border border-white/20 px-3 py-2" onClick={()=>void load()}>{t("Refresh","刷新")}</button>{error&&<p role="alert">{renderStoredCopy(error,t)}</p>}{!busy&&offers.map(p=><div key={p.chat_id} className="space-y-2 rounded-xl border border-amber-500/30 p-4"><strong>{t("Private Testnet pilot","私有测试网验收")} · @{p.username}</strong><p>{tonAmount(p.price_nano)} GRAM · {t("Recipient","接收者")}: @{p.recipient_username}</p><p className="text-sm text-amber-200">{t("Prepare order only. Do not send funds or transfer the channel.","仅准备订单，请勿付款或转移频道。")}</p><button className="rounded border border-white/20 px-3 py-2" onClick={()=>void lockPilot(p)}>{t("Prepare Testnet order","准备测试网订单")}</button></div>)}{busy?<p>{t("Loading…","加载中…")}</p>:orders.length===0?<p>{t("No reservations","暂无预订")}</p>:orders.map(o=><div key={o.id} className="space-y-2 rounded-xl border border-white/10 p-4"><div className="flex justify-between"><strong>@{o.username}</strong><span>{o.side==="buyer"?t("Buyer","买家"):t("Seller","卖家")}</span></div><p>{tonAmount(o.price_nano)} GRAM · {t("Recipient","接收者")}: @{o.recipient_username} ({o.recipient_verified?t("Verified at reservation","预订时已核验"):t("Unverified","未核验")})</p><div className="rounded-lg bg-white/5 p-3 text-sm"><p>{t("Channel price","频道售价")}: {tonAmount(o.price_nano)} GRAM</p><p>{t("Processing reserve","交易预留金")}: {tonAmount(o.reserve_nano)} GRAM</p><p className="font-semibold">{t("Total (preview only)","应付合计（仅预览）")}: {tonAmount((BigInt(o.price_nano)+BigInt(o.reserve_nano)).toString())} GRAM</p>{!o.recipient_verified&&<p className="text-amber-200">{t("Recipient verification required before payment.","付款前必须核验接收者身份。")}</p>}</div>{o.state!=="pilot_locked"&&o.state!=="settled"&&o.state!=="refunded"&&o.state!=="split_settled"&&<p className="text-xs text-zinc-400">{t("Expires","到期")}: {new Date(o.expires_at).toLocaleString()}</p>}<p className={o.state==="refunded"?"rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 font-semibold text-emerald-200":""}>{({pilot_locked:t("Testnet order locked, payment unavailable","测试网订单已锁定，暂不可付款"),reserved:t("Reserved, unpaid","已预订，未付款"),cancelled:t("Cancelled","已取消"),expired:t("Expired","已过期"),invalidated:t("Listing changed","商品已变化"),awaiting_delivery:t("Awaiting delivery (testnet)","等待交付（测试网）"),cancel_review:t("Cancellation review","取消复核中"),delivery_review:t("Delivery evidence review","交付证据复核中"),refund_review:t("Refund evidence review","退款证据复核中"),disputed:t("Ownership requires review","所有权异常待复核"),settled:t("Completed · Testnet payout verified","交易完成 · 测试网到账已认证"),refunded:t("Refunded · Testnet receipt verified","已退款 · 测试网到账已认证"),split_settled:t("Agreed split completed · Testnet receipts verified","协商分配完成 · 测试网到账已认证")})[o.state]}</p>{o.state==="refunded"&&o.side==="buyer"&&<p className="text-sm text-emerald-200">{t("Refund verified by the Testnet receipt. Amount: ","测试网链上退款凭证已认证，金额：")}{tonAmount((BigInt(o.price_nano)+BigInt(o.reserve_nano)).toString())} GRAM</p>}{o.funded_at&&o.side==="buyer"&&<p className="text-xs text-zinc-400">{t("Telegram updates require you to start a private chat with the bot. Order status here does not depend on bot delivery.","如需 Telegram 私聊通知，请先启动机器人。网页订单状态不依赖机器人通知。")} <a className="text-sky-300 underline" href="https://t.me/FgmtBot?start=channel_updates" target="_blank" rel="noopener noreferrer">{t("Open @FgmtBot","打开 @FgmtBot")}</a></p>}{o.state==="reserved"&&o.side==="buyer"&&!o.recipient_verified&&<div className="space-y-2 text-sm"><p>{t("Share this private verification link with the intended recipient.","请将此私密核验链接发给指定接收者。")}</p><input readOnly value={window.location.origin+"/channels/recipient/"+o.id} onFocus={e=>e.target.select()} className="w-full rounded bg-black/20 p-2"/></div>}{o.state==="awaiting_delivery"&&o.side==="buyer"&&o.funded_at&&Date.now()-Date.parse(o.funded_at)>=86400000&&<button disabled={busy} className="rounded border border-white/20 px-3 py-2" onClick={()=>void load(o.id,true)}>{t("Request cancellation review","申请取消复核")}</button>}{o.funded_at&&scopeKey&&<ChannelCustomerAppeals key={scopeKey+":"+o.id} orderId={o.id} scopeKey={scopeKey} isScopeCurrent={isScopeCurrent}/>} {o.funded_at&&scopeKey&&<ChannelCustomerAgreements key={scopeKey+":agreement-"+o.id} order={o} scopeKey={scopeKey} isScopeCurrent={isScopeCurrent}/>}{o.state==="reserved"&&o.side==="buyer"&&<button disabled={busy} className="rounded border border-white/20 px-3 py-2" onClick={()=>void load(o.id)}>{t("Cancel unpaid reservation","取消未付款预订")}</button>}</div>)}</section>
}
