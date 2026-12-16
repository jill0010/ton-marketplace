import {rememberCopy,renderStoredCopy} from "../lib/public-business-copy";
import {useEffect,useState} from "react";
import {Link,useParams} from "react-router-dom";
import {useLanguage} from "../lib/useLanguage";
import {channelCatalog,tonAmount,type ChannelListing} from "../lib/offchain-market";
import {call,failureCode,readExistingTelegramIdentity,type OffchainOrder} from "../lib/telegram-login";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
export function OffchainMarketPage(){
 const {t}=useLanguage(),{chatId}=useParams();
 const wallet=useVerifiedTonWallet();
 const [items,setItems]=useState<ChannelListing[]>([]),[available,setAvailable]=useState(false),[enabled,setEnabled]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const [offset,setOffset]=useState(0),[recipient,setRecipient]=useState(""),[busy,setBusy]=useState(false),[order,setOrder]=useState<OffchainOrder|null>(null);
 useEffect(()=>{let active=true;setLoading(true);setError("");setItems([]);setOrder(null);setRecipient("");void channelCatalog(chatId,offset).then(r=>{if(active){setItems(r.items);setAvailable(r.available);setEnabled(r.reservationsEnabled)}}).catch(()=>{if(active)setError(rememberCopy("Channel market unavailable.","频道市场暂不可用。"))}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[chatId,offset]);
 async function reserve(c:ChannelListing){
  if(busy||!enabled||c.reserved||!wallet.isWalletVerified)return;
  setBusy(true);setError("");
  try{
   const identity=await readExistingTelegramIdentity();
   if(!identity){setError(rememberCopy("Connect Telegram at the top first.","请先使用顶部按钮登录 Telegram。"));return}
   const result=await call({action:"reserve-offchain-order",chat_id:c.chat_id,price_nano:c.price_nano,wallet:wallet.walletVerification?.address,recipient,request_id:crypto.randomUUID()},true);
   const saved=result.orders?.find(o=>o.id===result.order_id);
   if(!saved)throw Error("ORDER_UNAVAILABLE");
   setOrder(saved);setItems(v=>v.map(x=>x.chat_id===c.chat_id?{...x,reserved:true}:x));
  }catch(e){setError(rememberCopy("Reservation rejected. Refresh and retry.","预订未成功，请刷新后重试。")+" ["+failureCode(e)+"]")}finally{setBusy(false)}
 }
 const c=chatId?items[0]:undefined;
 return <section className="space-y-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">{chatId?t("Channel details","频道详情"):t("Telegram Channels","Telegram 频道")}</h1><div className="flex gap-4 text-sm text-sky-300"><Link to="/offchain">{t("My channels","我的频道")}</Link><Link to="/channels/orders">{t("My orders","我的频道订单")}</Link></div></div>
  {chatId&&<Link className="text-sky-300" to="/channels">{t("Back to channels","返回频道市场")}</Link>}
  {error&&<p role="alert" className="text-amber-200">{renderStoredCopy(error,t)}</p>}
  {loading?<p role="status">{t("Loading…","正在加载…")}</p>:!available?<p className="text-zinc-400">{t("Channel marketplace is not released yet.","频道市场暂未开放。")}</p>:chatId?!c?<p>{t("This listing is no longer available.","该频道已下架或暂不可核验。")}</p>:<div className="space-y-4 rounded-xl border border-white/10 p-5">
   <h2 className="text-xl font-semibold">{c.title||"@"+c.username}</h2>{c.chat_type==="supergroup"&&<p className="text-xs text-zinc-400">{t("Public group","公开群组")}</p>}<a href={"https://t.me/"+c.username} target="_blank" rel="noreferrer" className="text-sky-300">@{c.username}</a>
   <p className="text-2xl font-semibold">{tonAmount(c.price_nano)} GRAM</p>
   <p className="text-sm text-zinc-400">{t("Ownership last checked","最近确权时间")}: {new Date(c.checked_at).toLocaleString()}</p>
   <p className="text-sm text-amber-200">{t("Payment and delivery are disabled. Do not transfer funds or channel ownership.","付款和交付暂未开放，请勿转账或转移频道所有权。")}</p>
   {order?<div className="space-y-2"><p>{t("Unpaid pilot reservation created","已创建未付款测试预订")}</p><Link className="text-sky-300" to="/channels/orders">{t("View reservation","查看预订")}</Link></div>:enabled&&!c.reserved?<><label className="block space-y-2"><span>{t("Recipient Telegram username","接收者 Telegram 用户名")}</span><input value={recipient} disabled={busy} maxLength={33} onChange={e=>setRecipient(e.target.value)} placeholder="@username" className="w-full rounded border border-white/10 bg-black/20 p-3"/></label><p className="text-xs text-zinc-400">{t("A different recipient still requires identity verification before payment can be enabled.","其他接收者须进一步完成身份核验，才能开放付款。")}</p>{wallet.isWalletVerified?<button disabled={busy||!/^@?[A-Za-z0-9_]{1,32}$/.test(recipient.trim())} onClick={()=>void reserve(c)} className="rounded bg-sky-600 px-4 py-2 disabled:opacity-50">{t("Reserve (no payment)","预订（不付款）")}</button>:<button disabled={wallet.connecting||wallet.verifying} onClick={()=>void wallet.connectAndVerifyWallet()} className="rounded bg-sky-600 px-4 py-2">{t("Verify TON wallet","验证 TON 钱包")}</button>}</>:<p>{c.reserved?t("Temporarily reserved","暂被预订"):t("Reservations not released","预订暂未开放")}</p>}
  </div>:<>
   {items.length===0?<p className="text-zinc-400">{t("No currently verified listings.","暂无有效确权的在售频道。")}</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map(x=><Link key={x.chat_id} to={"/channels/"+x.chat_id} className="space-y-2 rounded-xl border border-white/10 p-4 hover:border-sky-400/50"><h2 className="break-words font-semibold">{x.title||"@"+x.username}</h2>{x.chat_type==="supergroup"&&<p className="text-xs text-zinc-400">{t("Public group","公开群组")}</p>}<p className="text-sm text-sky-300">@{x.username}</p><p className="font-semibold">{tonAmount(x.price_nano)} GRAM</p><p className="text-xs text-zinc-400">{x.reserved?t("Reserved","已预订"):t("Verified listing","已确权频道")}</p></Link>)}</div>}
   <div className="flex gap-4"><button disabled={offset===0} className="text-sky-300 disabled:opacity-30" onClick={()=>setOffset(v=>Math.max(0,v-50))}>{t("Previous","上一页")}</button><button disabled={items.length<50} className="text-sky-300 disabled:opacity-30" onClick={()=>setOffset(v=>v+50)}>{t("Next","下一页")}</button></div>
  </>}
 </section>
}
