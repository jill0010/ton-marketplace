import {useEffect,useState} from "react";
import {Link,useParams} from "react-router-dom";
import {useLanguage} from "../lib/useLanguage";
import {channelCatalog,tonAmount,type ChannelListing} from "../lib/offchain-market";
import {call,failureCode,readExistingTelegramIdentity,type OffchainOrder} from "../lib/telegram-login";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";

export function OffchainMarketPage(){
 const {t}=useLanguage(),{chatId}=useParams(),wallet=useVerifiedTonWallet();
 const [items,setItems]=useState<ChannelListing[]>([]),[enabled,setEnabled]=useState(false),[error,setError]=useState("");
 const [catalog,setCatalog]=useState<"loading"|"ready"|"closed"|"failed">("loading");
 const [revision,setRevision]=useState(0);
 const [recipient,setRecipient]=useState(""),[busy,setBusy]=useState(false),[order,setOrder]=useState<OffchainOrder|null>(null);
 useEffect(()=>{
  let active=true;
  setCatalog("loading");setEnabled(false);setError("");setItems([]);setOrder(null);
  void channelCatalog(chatId).then(r=>{
   if(!active)return;
   if(!r.available){setCatalog("closed");return}
   setItems(r.items);setEnabled(r.reservationsEnabled);setCatalog("ready");
  }).catch(()=>{if(active)setCatalog("failed")});
  return()=>{active=false};
 },[chatId,revision]);
 useEffect(()=>{setRecipient("")},[chatId]);
 async function reserve(c:ChannelListing){
  if(busy||!enabled||c.reserved||!wallet.isWalletVerified)return;
  setBusy(true);setError("");
  try{const identity=await readExistingTelegramIdentity();if(!identity){setError(t("Connect Telegram first.","请先登录 Telegram。"));return}
   const result=await call({action:"reserve-offchain-order",chat_id:c.chat_id,price_nano:c.price_nano,wallet:wallet.walletVerification?.address,recipient,request_id:crypto.randomUUID()},true);
   const saved=result.orders?.find(o=>o.id===result.order_id);if(!saved)throw Error("ORDER_UNAVAILABLE");
   setOrder(saved);setItems(v=>v.map(x=>x.chat_id===c.chat_id?{...x,reserved:true}:x));
  }catch(e){setError(t("Reservation rejected. Refresh and retry.","预订未成功，请刷新后重试。")+" ["+failureCode(e)+"]")}finally{setBusy(false)}
 }
 const c=chatId?items.find(x=>x.chat_id===chatId):undefined;
 return <section className="space-y-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-semibold">{t("Asset details","资产详情")}</h1><div className="flex flex-wrap gap-4 text-sm text-sky-300"><Link to="/my-usernames">{t("My Usernames","我的用户名")}</Link><Link to="/channels/orders">{t("My orders","我的订单")}</Link></div></div>
  <Link className="text-sky-300" to="/?category=offchain">{t("Back to marketplace","返回商品市场")}</Link>
  {error&&<div role="alert" className="flex flex-wrap items-center gap-3 text-amber-200"><span>{error}</span><button className="rounded border border-white/20 px-3 py-1" onClick={()=>setRevision(v=>v+1)}>{t("Retry","重试")}</button></div>}
  {catalog==="loading"?<p role="status">{t("Loading listings…","正在加载商品……")}</p>
   :catalog==="failed"?<div role="alert" className="flex flex-wrap items-center gap-3 text-amber-200">
    <span>{t("Channel market unavailable. Please retry.","频道市场暂不可用，请重试。")}</span>
    <button className="rounded border border-white/20 px-3 py-1" onClick={()=>setRevision(v=>v+1)}>{t("Retry","重试")}</button>
   </div>
   :catalog==="closed"?<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-5">
    <p role="status" className="text-zinc-400">{t("Off-chain marketplace is not released yet.","未上链资产市场暂未开放。")}</p>
    <button className="rounded border border-white/20 px-3 py-1" onClick={()=>setRevision(v=>v+1)}>{t("Refresh","刷新")}</button>
   </div>
   :!c?<p className="rounded-xl border border-white/10 p-5">{t("This listing is unavailable or no longer verified.","该商品已下架或所有权核验已失效。")}</p>:<article className="space-y-4 rounded-xl border border-white/10 p-5">
   <p className="text-xs text-sky-300">{c.chat_type==="supergroup"?t("Public group","公开群组"):t("Public channel","公开频道")}</p>
   <h2 className="break-words text-xl font-semibold">{c.title||"@"+c.username}</h2><a href={"https://t.me/"+c.username} target="_blank" rel="noreferrer" className="text-sky-300">@{c.username}</a>
   <p className="text-2xl font-semibold">{tonAmount(c.price_nano)} GRAM</p>
   <p className="text-sm text-zinc-400">{t("Last ownership verification","最近所有权核验")}: {Number.isFinite(Date.parse(c.checked_at))?new Date(c.checked_at).toLocaleString():"—"}</p>
   <p className="text-sm text-amber-200">{t("Payment and delivery are disabled. Do not transfer funds or ownership.","付款和交付暂未开放，请勿转账或转移所有权。")}</p>
   {order?<div><p>{t("Unpaid reservation created.","已创建未付款预订。")}</p><Link to="/channels/orders" className="text-sky-300">{t("View order","查看订单")}</Link></div>:enabled&&!c.reserved?<><label className="block space-y-2"><span>{t("Recipient Telegram username","接收者 Telegram 用户名")}</span><input value={recipient} disabled={busy} maxLength={33} onChange={e=>setRecipient(e.target.value)} placeholder="@username" className="w-full rounded border border-white/10 bg-black/20 p-3"/></label>{wallet.isWalletVerified?<button disabled={busy||!/^@?[A-Za-z0-9_]{1,32}$/.test(recipient.trim())} onClick={()=>void reserve(c)} className="rounded bg-sky-600 px-4 py-2 disabled:opacity-50">{t("Reserve (no payment)","预订（不付款）")}</button>:<button disabled={wallet.connecting||wallet.verifying} onClick={()=>void wallet.connectAndVerifyWallet()} className="rounded bg-sky-600 px-4 py-2">{t("Verify TON wallet","验证 TON 钱包")}</button>}</>:<p className="text-zinc-400">{c.reserved?t("Reserved","已预订"):t("Reservations not released","预订暂未开放")}</p>}
  </article>}
 </section>;
}
