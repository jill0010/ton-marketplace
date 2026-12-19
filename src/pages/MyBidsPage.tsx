import {useEffect,useRef,useState} from "react"
import {anonymousSupabase} from "../lib/supabase"
import {readExistingTelegramIdentity,telegramIdentityChanged,type Identity} from "../lib/telegram-login"
import type {AuctionAlertStatus} from "../lib/auction-alert-scope"
import {Address} from "@ton/core"
import {Link} from "react-router-dom"
import {useTonWallet} from "@tonconnect/ui-react"
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet"
import {useLanguage} from "../lib/useLanguage"
import {useAuctionPageScope} from "../hooks/useAuctionPageScope"
import type {AuctionPageScope} from "../lib/auction-page-scope"
import {auctionPageRequest,auctionAlertRequest,type AuctionBid,type AuctionDraft,type AuctionSubscription,auctionKinds,auctionKindLabel} from "../lib/nftAuction"
import {auctionTon} from "../../supabase/functions/_shared/nft-auction-terms.ts"
export function MyBidsPage(){
 const {t}=useLanguage(),wallet=useTonWallet(),{isWalletVerified,connectAndVerifyWallet,connecting,verifying}=useVerifiedTonWallet()
 const address=isWalletVerified&&wallet?.account.chain==="-239"?Address.parse(wallet.account.address).toRawString():null
 const historyScope=useAuctionPageScope(address,"history")
 const [result,setResult]=useState<{wallet:string;scope:AuctionPageScope;bids:AuctionBid[];drafts:AuctionDraft[];subscriptions:AuctionSubscription[]}|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false)
 useEffect(()=>{
  let live=true,refreshing=false;setResult(null);setError(false);
  if(!address||!historyScope){setBusy(false);return}
  const current=()=>live&&historyScope.live();
  const refresh=async()=>{
   if(!current()||refreshing)return;refreshing=true;setBusy(true);
   try{const [b,d,s]=await Promise.all([auctionPageRequest(historyScope,{action:"my-bids",wallet:address},current),auctionPageRequest(historyScope,{action:"my-drafts",wallet:address},current),auctionPageRequest(historyScope,{action:"my-subscriptions",wallet:address},current)]);
    if(b.wallet!==address||d.wallet!==address||s.wallet!==address||![b.items,d.items,s.items].every(Array.isArray))throw Error("Wallet mismatch");
    if(current()){setResult({wallet:address,scope:historyScope,bids:b.items,drafts:d.items,subscriptions:s.items});setError(false)}
   }catch{if(current()){setError(true);setResult(null)}}finally{refreshing=false;if(current())setBusy(false)}
  };
  void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{live=false;clearInterval(timer)}
 },[address,historyScope])
 const [alert,setAlert]=useState<(AuctionAlertStatus&{identity:Identity|null})|null>(null),[alertBusy,setAlertBusy]=useState(false),[alertError,setAlertError]=useState("")
 const alertGeneration=useRef(0),alertInFlight=useRef(false)
 useEffect(()=>{
  let mounted=true,scheduled:number|undefined,expiry:number|undefined
  const invalidate=()=>{++alertGeneration.current;alertInFlight.current=false;setAlert(null);setAlertBusy(false);if(expiry!==undefined)window.clearTimeout(expiry)}
  const refresh=()=>{
   invalidate();setAlertError("");if(!address)return
   const generation=alertGeneration.current,live=()=>mounted&&generation===alertGeneration.current
   void (async()=>{
    try{
     const identity=await readExistingTelegramIdentity();if(!live())return
     if(!identity){setAlert({wallet:address,identity:null,telegram_verified:false,enabled:false,can_disable:false,delivery_enabled:false});return}
     const value=await auctionAlertRequest(address,identity,live);if(!live())return
     setAlert({...value,identity})
     expiry=window.setTimeout(invalidate,Math.max(0,Date.parse(identity.expires_at)-Date.now()))
    }catch{if(live())setAlertError(t("Unable to load Telegram preferences.","无法读取 Telegram 通知设置。"))}
   })()
  }
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange(()=>{
   invalidate();if(scheduled!==undefined)window.clearTimeout(scheduled);scheduled=window.setTimeout(refresh,0)
  })
  window.addEventListener(telegramIdentityChanged,refresh);window.addEventListener("focus",refresh)
  refresh()
  return()=>{mounted=false;++alertGeneration.current;alertInFlight.current=false;subscription.unsubscribe();if(scheduled!==undefined)window.clearTimeout(scheduled);if(expiry!==undefined)window.clearTimeout(expiry);window.removeEventListener(telegramIdentityChanged,refresh);window.removeEventListener("focus",refresh)}
 },[address,t])
 const activeAlert=alert?.wallet===address&&(!alert.identity||Date.parse(alert.identity.expires_at)>Date.now())?alert:null
 async function setAlerts(enabled:boolean){
  if(!address||!activeAlert?.identity||!activeAlert.telegram_verified||alertInFlight.current||alertBusy||(!enabled&&!activeAlert.can_disable))return
  const identity=activeAlert.identity,generation=alertGeneration.current,live=()=>generation===alertGeneration.current
  alertInFlight.current=true;setAlertBusy(true);setAlertError("")
  try{const r=await auctionAlertRequest(address,identity,live,enabled);if(live())setAlert({...r,identity})}
  catch{if(live()){setAlert(null);setAlertError(t("Verify Telegram login and retry.","请确认 Telegram 登录状态后重试。"))}}
  finally{if(live()){alertInFlight.current=false;setAlertBusy(false)}}
 }
 const [kind,setKind]=useState("all"),[order,setOrder]=useState("newest")
 const own=historyScope?.live()&&result?.scope===historyScope&&result.wallet===address?result:null
 const visible=(own?.bids??[]).filter(b=>kind==="all"||b.v4_nft_auctions.asset_type===kind).sort((a,b)=>order==="newest"?b.accepted_at-a.accepted_at:a.accepted_at-b.accepted_at)
 const status=(s:string)=>({leading:t("Leading","领先"),outbid:t("Outbid","已被超价"),refund_pending:t("Refund pending","等待退款"),refund_dispatched:t("Refund sent — verifying","退款已发送，等待核验"),refunded:t("Refund verified","退款已核验"),won:t("Won","竞拍成功"),settlement_pending:t("Settlement pending","等待结算"),settled:t("Settlement verified","结算已核验"),quarantined:t("Needs review","需要复核")}[s]??s)
 return <div className="mx-auto max-w-4xl space-y-5 text-white"><h1 className="text-3xl font-semibold">{t("My Bids","我的出价")}</h1><p className="text-sm text-zinc-400">{t("Only records linked to your verified TON wallet.","仅展示已验证 TON 钱包关联的记录。")}</p>
 {!address&&<button disabled={connecting||verifying} onClick={()=>void connectAndVerifyWallet(true)} className="rounded-xl bg-sky-600 px-4 py-3">{t("Connect and verify wallet","连接并验证钱包")}</button>}
 {address&&busy&&<p>{t("Loading…","加载中…")}</p>}{address&&error&&<p role="alert">{t("Auction service unavailable.","拍卖服务暂不可用。")}</p>}
 {own&&<><section className="space-y-3"><h2 className="text-lg font-semibold">{t("Bidding history","出价记录")}</h2><div className="flex flex-wrap gap-2"><select value={kind} onChange={e=>setKind(e.target.value)} className="rounded-lg bg-[#202734] p-2">{auctionKinds.map(k=><option key={k} value={k}>{auctionKindLabel(k,t)}</option>)}</select><select value={order} onChange={e=>setOrder(e.target.value)} className="rounded-lg bg-[#202734] p-2"><option value="newest">{t("Newest first","最新优先")}</option><option value="oldest">{t("Oldest first","最早优先")}</option></select></div>{visible.length===0&&<p className="text-zinc-400">{t("No bids yet.","暂无出价。")}</p>}{visible.map(b=><article key={b.auction_ref+":"+b.bid_id} className="rounded-xl border border-white/10 p-4"><Link to={"/auction/"+b.auction_ref} className="text-sky-300">{b.v4_nft_auctions.title}</Link><p>{auctionTon(b.principal_nano)} TON · {status(b.state)}</p><p className="text-xs text-zinc-400">{t("Reserve","预留金")}: {auctionTon(b.reserve_nano)} TON · {new Date(b.accepted_at*1000).toLocaleString()}</p>{b.receipt_hash&&<p className="break-all text-xs text-zinc-400">{t("Verified receipt","到账凭证")}: {b.receipt_hash}</p>}</article>)}</section><section className="space-y-3"><h2 className="text-lg font-semibold">{t("My auction drafts","我的拍卖草稿")}</h2>{!own.drafts.length&&<p className="text-zinc-400">{t("No drafts yet.","暂无草稿。")}</p>}{own.drafts.map(d=><article key={d.id} className="rounded-xl border border-white/10 p-4"><p>{d.title} · {t("Draft only","仅草稿")}</p><p>{auctionTon(d.opening_nano)} TON{d.buy_now_nano?" / "+auctionTon(d.buy_now_nano)+" TON":""}</p></article>)}</section><section className="space-y-3"><h2 className="text-lg font-semibold">{t("Auction watchlist","关注的拍卖")}</h2><p className="text-xs text-zinc-400">{t("Opt in to bilingual alerts for watched auctions. Consent is tied to the current verified Telegram session. Delivery is not released yet.","可订阅关注拍卖的英中双语提醒。授权仅绑定当前已验证的 Telegram 会话；通知发送尚未开放。")}</p><div className="flex flex-wrap items-center gap-3">{activeAlert?.telegram_verified&& !activeAlert.enabled&&<button className="rounded-lg bg-sky-700 px-3 py-2" disabled={alertBusy} onClick={()=>void setAlerts(true)}>{t("Enable Telegram alerts","订阅 Telegram 提醒")}</button>}{activeAlert?.can_disable&&<button className="rounded-lg border border-white/20 px-3 py-2" disabled={alertBusy} onClick={()=>void setAlerts(false)}>{t("Disable Telegram alerts","取消 Telegram 提醒")}</button>}{activeAlert&&!activeAlert.telegram_verified&&<span className="text-xs text-zinc-400">{t("Sign in with Telegram in the header first.","请先使用页顶 Telegram 登录。")}</span>}{activeAlert?.enabled&&<span className="text-sky-300">{t("Subscribed — delivery pending release","已订阅，待开放发送")}</span>}</div><p role="status" className="text-xs text-zinc-400">{alertError}</p>{own.subscriptions.length===0&&<p className="text-zinc-400">{t("No watched auctions.","暂无关注拍卖。")}</p>}{own.subscriptions.map(s=><article key={s.auction_ref} className="rounded-xl border border-white/10 p-4"><Link to={"/auction/"+s.auction_ref} className="text-sky-300">{s.v4_nft_auctions.title}</Link><p>{auctionTon(s.v4_nft_auctions.highest_nano??s.v4_nft_auctions.opening_nano)} TON · {s.v4_nft_auctions.state}</p></article>)}</section></>}
 <Link to="/assets" className="text-sky-400">{t("Go to My Assets","前往我的资产")}</Link>
 </div>
}
