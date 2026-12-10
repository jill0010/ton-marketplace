import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useLanguage} from "../lib/useLanguage";
import {call,readExistingTelegramIdentity,telegramIdentityChanged,type OffchainOrder} from "../lib/telegram-login";
import {tonAmount} from "../lib/offchain-market";
export function OffchainOrdersPage(){
 const {t}=useLanguage();
 const [orders,setOrders]=useState<OffchainOrder[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState("");
 const generation=useRef(0);
 async function load(cancel?:string){
  const seq=++generation.current;setBusy(true);setError("");
  if(!cancel)setOrders([]);
  try{
   if(!await readExistingTelegramIdentity())throw Error("Login required");
   const r=await call(cancel?{action:"cancel-offchain-reservation",order_id:cancel}:{action:"my-offchain-orders"},true);
   if(seq===generation.current){if(!r.available||!r.orders)throw Error("Unavailable");setOrders(r.orders)}
  }catch{if(seq===generation.current)setError(t("Connect Telegram or retry. Orders unavailable.","请连接 Telegram 或重试，暂无法读取订单。"))}
  finally{if(seq===generation.current)setBusy(false)}
 }
 useEffect(()=>{const refresh=()=>void load();refresh();window.addEventListener(telegramIdentityChanged,refresh);return()=>{++generation.current;window.removeEventListener(telegramIdentityChanged,refresh)}},[]);
 return <section className="space-y-4"><h1 className="text-2xl font-semibold">{t("My channel orders","我的频道订单")}</h1><Link className="text-sky-300" to="/channels">{t("Back to channels","返回频道市场")}</Link><p className="text-sm text-amber-200">{t("Unpaid pilot reservations only. No payment, delivery or refund is enabled.","仅展示未付款测试预订，不支持付款、交付或退款。")}</p><button disabled={busy} className="rounded border border-white/20 px-3 py-2" onClick={()=>void load()}>{t("Refresh","刷新")}</button>{error&&<p role="alert">{error}</p>}{busy?<p>{t("Loading…","加载中…")}</p>:orders.length===0?<p>{t("No reservations","暂无预订")}</p>:orders.map(o=><div key={o.id} className="space-y-2 rounded-xl border border-white/10 p-4"><div className="flex justify-between"><strong>@{o.username}</strong><span>{o.side==="buyer"?t("Buyer","买家"):t("Seller","卖家")}</span></div><p>{tonAmount(o.price_nano)} TON · {t("Recipient","接收者")}: @{o.recipient_username} ({o.recipient_verified?t("Verified at reservation","预订时已核验"):t("Unverified","未核验")})</p><div className="rounded-lg bg-white/5 p-3 text-sm"><p>{t("Channel price","频道售价")}: {tonAmount(o.price_nano)} TON</p><p>{t("Processing reserve","交易预留金")}: {tonAmount(o.reserve_nano)} TON</p><p className="font-semibold">{t("Total (preview only)","应付合计（仅预览）")}: {tonAmount((BigInt(o.price_nano)+BigInt(o.reserve_nano)).toString())} TON</p>{!o.recipient_verified&&<p className="text-amber-200">{t("Recipient verification required before payment.","付款前必须核验接收者身份。")}</p>}</div><p className="text-xs text-zinc-400">{t("Expires","到期")}: {new Date(o.expires_at).toLocaleString()}</p><p>{({reserved:t("Reserved, unpaid","已预订，未付款"),cancelled:t("Cancelled","已取消"),expired:t("Expired","已过期"),invalidated:t("Listing changed","商品已变化")})[o.state]}</p>{o.state==="reserved"&&o.side==="buyer"&&<button disabled={busy} className="rounded border border-white/20 px-3 py-2" onClick={()=>void load(o.id)}>{t("Cancel unpaid reservation","取消未付款预订")}</button>}</div>)}</section>
}
