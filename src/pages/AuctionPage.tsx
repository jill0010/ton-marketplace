import {useEffect,useState} from "react"
import {Link,useParams} from "react-router-dom"
import {Address} from "@ton/core"
import {useTonWallet} from "@tonconnect/ui-react"
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet"
import type {ListingNftAsset} from "../hooks/useNftListing"
import {useLanguage} from "../lib/useLanguage"
import {auctionRequest,type AuctionRow,type AuctionSettings,type PublicBid,auctionKinds,auctionKindLabel} from "../lib/nftAuction"
import {auctionNano,auctionTon,auctionTerms,nextAuctionBid,AUCTION_RESERVE_NANO} from "../../supabase/functions/_shared/nft-auction-terms.ts"
const panel="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
const input="w-full rounded-xl border border-white/10 bg-[#171d25] px-3 py-3 text-white"
const primary="rounded-xl bg-[#228bdc] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40"
export function AuctionDraftDialog({asset,onClose}:{asset:ListingNftAsset;onClose:()=>void}){
 const {t}=useLanguage(),wallet=useTonWallet(),{isWalletVerified}=useVerifiedTonWallet()
 const [opening,setOpening]=useState(""),[buyNow,setBuyNow]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("")
 const [config,setConfig]=useState<AuctionSettings|null>(null)
 useEffect(()=>{let live=true;void auctionRequest({action:"terms"}).then(r=>{if(live)setConfig(r.terms)}).catch(()=>{if(live)setConfig(null)});return()=>{live=false}},[])
 const owner=wallet?.account.address
 let valid=false;try{auctionTerms(opening,buyNow);valid=true}catch{}
 async function save(){
  if(!owner||!isWalletVerified||wallet?.account.chain!=="-239"||!valid||!config?.drafts_enabled||busy||asset.collection_authorized!==true)return
  setBusy(true);setMessage("")
  try{
   const r=await auctionRequest({action:"save-draft",wallet:Address.parse(owner).toRawString(),opening,buy_now:buyNow,asset:{nft_address:Address.parse(asset.address).toRawString(),collection_address:Address.parse(asset.collection_address).toRawString(),item_index:asset.item_index,asset_type:asset.type,title:asset.name}})
   if(r.state!=="draft"||r.wallet!==Address.parse(owner).toRawString())throw Error("Unexpected response")
   setMessage(t("Draft saved. NFT has not been transferred or listed.","草稿已保存，NFT 未转移、未公开上架。"))
  }catch{setMessage(t("Unable to save draft. Refresh or verify your wallet.","无法保存草稿，请刷新或验证钱包。"))}finally{setBusy(false)}
 }
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!busy)onClose()};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[busy,onClose])
 return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
  <section role="dialog" aria-modal="true" aria-label={t("List for Auction","拍卖上架")} className="w-full max-w-md space-y-4 rounded-2xl bg-[#222c35] p-6 text-white">
   <div className="flex justify-between gap-4"><h2 className="text-2xl font-semibold">{t("List for Auction","拍卖上架")}</h2><button disabled={busy} onClick={onClose} aria-label={t("Close","关闭")}>×</button></div>
   <p className="break-all text-zinc-300">{asset.name}</p>
   <label className="block space-y-2 text-sm">{t("Opening bid (TON)","起拍价 (TON)")}<input className={input} inputMode="decimal" value={opening} onChange={e=>setOpening(e.target.value)}/></label>
   <label className="block space-y-2 text-sm">{t("Buy now (optional, TON)","一口价（可选，TON）")}<input className={input} inputMode="decimal" value={buyNow} onChange={e=>setBuyNow(e.target.value)}/></label>
   <p className="text-sm text-zinc-400">{config?`${t("Current auction defaults","当前拍卖默认规则")}: ${config.duration_seconds/3600}h · ${t("Extension","延时")} ${config.extension_seconds/60}min · ${t("Step","加价")} ${config.step_bps/100}% / ${auctionTon(config.minimum_step_nano)} TON · ${t("Fee","手续费")} ${config.fee_bps/100}%`:t("Auction rules unavailable","拍卖规则暂不可用")}</p><p className="text-xs text-zinc-400">{t("First valid bid starts the clock. No cancellation after that bid. Final terms will be fixed at listing.","首笔有效出价后计时，此后不可取消。最终条款将在正式上架时固定。")}</p>{config&&!config.drafts_enabled&&<p className="text-amber-200">{t("New auction drafts are paused.","新拍卖草稿已暂停。")}</p>}
   <p className="text-sm text-amber-200">{t("Draft only. Auction custody and payments are not released.","仅保存草稿，拍卖托管与付款尚未开放。")}</p>
   {!isWalletVerified&&<p className="text-sm text-amber-200">{t("Verify your TON wallet first.","请先验证 TON 钱包。")}</p>}
   <button className={primary+" w-full"} disabled={!valid||!config?.drafts_enabled||busy||!isWalletVerified||wallet?.account.chain!=="-239"||asset.collection_authorized!==true} onClick={()=>void save()}>{busy?t("Saving…","保存中…"):t("Save auction draft","保存拍卖草稿")}</button>
   {message&&<p role="status" className="text-sm">{message}</p>}
  </section>
 </div>
}
export function AuctionCountdown({row}:{row:AuctionRow}){
 const {t}=useLanguage(),[now,setNow]=useState(()=>Math.floor(Date.now()/1000))
 useEffect(()=>{const i=setInterval(()=>setNow(Math.floor(Date.now()/1000)),1000);return()=>clearInterval(i)},[])
 if(row.state==="waiting_bid")return <span>{t("Starts with the first bid","首笔出价后开始")}</span>
 if(row.state!=="active"||!row.ends_at)return <span>{row.state.replaceAll("_"," ")}</span>
 const left=Math.max(0,row.ends_at-now),days=Math.floor(left/86400),h=Math.floor(left%86400/3600),m=Math.floor(left%3600/60),s=left%60
 return <span className="tabular-nums">{left===0?t("Awaiting automatic close","等待自动结拍"):`${days}d ${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`}</span>
}
export function AuctionPage(){
 const {t}=useLanguage(),{id}=useParams(),[rows,setRows]=useState<AuctionRow[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState(false),[amount,setAmount]=useState(""),[preview,setPreview]=useState<"bid"|"buy"|null>(null)
 const [history,setHistory]=useState<PublicBid[]>([]),[kind,setKind]=useState("all"),[filter,setFilter]=useState("live"),[page,setPage]=useState(0),[more,setMore]=useState(false)
 const wallet=useTonWallet()
 useEffect(()=>{let active=true;setBusy(true);setError(false);setRows([]);setHistory([]);setPreview(null);setAmount("")
  const refresh=async()=>{try{const r=await auctionRequest(id?{action:"detail",id}:{action:"catalog",kind,filter,page});if(active){setRows(Array.isArray(r.items)?r.items:[]);setHistory(Array.isArray(r.history)?r.history:[]);setMore(r.has_more===true);setError(false)}}catch{if(active){setError(true);setRows([])}}finally{if(active)setBusy(false)}}
  void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{active=false;clearInterval(timer)}
 },[id,kind,filter,page])
 const row=id?rows.find(r=>r.id===id):undefined
 const minimum=row?nextAuctionBid(row.opening_nano,row.highest_nano,row.minimum_step_nano,row.step_bps):0n
 let bid:bigint|null=null;try{bid=auctionNano(amount)}catch{}
 const own=!!row&&!!wallet?.account.address&&Address.parse(wallet.account.address).toRawString()===row.seller_wallet
 const eligible=!!row&&!own&&["waiting_bid","active"].includes(row.state)&&(!row.ends_at||row.ends_at>Math.floor(Date.now()/1000))
 const bidValid=eligible&&bid!==null&&bid>=minimum&&(!row?.buy_now_nano||bid<BigInt(row.buy_now_nano))
 return <div className="mx-auto max-w-5xl space-y-5 text-white">
  <Link to="/" className="text-sm text-sky-400">{t("Back","返回")}</Link>
  <h1 className="text-3xl font-semibold">{row?.title??t("Top Auctions","热门拍卖")}</h1>
  <p className="text-sm text-amber-200">{t("Auction preview. Payments are not available yet.","拍卖预览，付款尚未开放。")}</p>
  {busy?<p>{t("Loading…","加载中…")}</p>:error?<p role="alert">{t("Auction service unavailable.","拍卖服务暂不可用。")}</p>:id&&!row?<p>{t("Auction not found.","未找到拍卖。")}</p>:!id&&!rows.length?<p>{t("No published auctions yet.","暂无已公开拍卖。")}</p>:null}
  {!id&&<div className="flex flex-wrap gap-2"><select value={kind} onChange={e=>{setKind(e.target.value);setPage(0)}} className={input+" !w-auto"}>{auctionKinds.map(k=><option key={k} value={k}>{auctionKindLabel(k,t)}</option>)}</select><select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}} className={input+" !w-auto"}><option value="all">{t("All","全部")}</option><option value="live">{t("On Auction","拍卖中")}</option><option value="sold">{t("Sold","已成交")}</option></select><button disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>{t("Previous","上一页")}</button><button disabled={!more||busy} onClick={()=>setPage(p=>p+1)}>{t("Next","下一页")}</button></div>}
  {!id&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(r=><Link key={r.id} to={"/auction/"+r.id} className={panel+" space-y-2"}><h2 className="break-all font-semibold">{r.title}</h2><p className="text-sky-300">{auctionTon(r.highest_nano??r.opening_nano)} TON</p><p className="text-sm text-zinc-400"><AuctionCountdown row={r}/></p></Link>)}</div>}
  {row&&<section className={panel+" space-y-4"}><p className="text-zinc-400"><AuctionCountdown row={row}/></p><p>{t("Current bid / opening bid","当前价 / 起拍价")}: {auctionTon(row.highest_nano??row.opening_nano)} TON</p><p>{t("Minimum next bid","最低下次出价")}: {auctionTon(minimum)} TON</p><p>{t("Bid step","最低加价")}: {row.step_bps/100}% / {auctionTon(row.minimum_step_nano)} TON · {t("Fee","手续费")}: {row.fee_bps/100}%</p>{own&&<p className="text-amber-200">{t("Sellers cannot bid on their own auction.","卖家不可参与自己的拍卖。")}</p>}
   <label className="block space-y-2">{t("Your bid (TON)","你的出价 (TON)")}<input className={input} inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);setPreview(null)}}/></label>
   <div className="flex flex-wrap gap-3"><button className={primary} disabled={!bidValid} onClick={()=>setPreview("bid")}>{t("Preview bid","预览出价")}</button>{row.buy_now_nano&&<button className={primary} disabled={!eligible} onClick={()=>setPreview("buy")}>{t("Preview buy now","预览一口价")} · {auctionTon(row.buy_now_nano)} TON</button>}</div>
   {preview&&<div className="rounded-xl border border-white/10 p-4 text-sm space-y-2"><p>{t("Bid amount","出价金额")}: {auctionTon(preview==="buy"?row.buy_now_nano!:bid??0n)} TON</p><p>{t("Refundable reserve","可退预留金")}: 0.2 TON</p><p>{t("Total before wallet network fees","不含钱包网络费合计")}: {auctionTon(BigInt(preview==="buy"?row.buy_now_nano!:bid??0n)+AUCTION_RESERVE_NANO)} TON</p><button className={primary} disabled>{t("Payment not released","付款尚未开放")}</button></div>}
  </section>}
 {row&&<section className={panel+" space-y-3"}><h2 className="text-xl font-semibold">{t("Bid History","竞价历史")}</h2>{history.length===0?<p className="text-zinc-400">{t("No verified bids yet.","暂无已核验竞价。")}</p>:history.map(b=><div key={b.bid_id} className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-2"><span>#{b.bid_id} · {auctionTon(b.principal_nano)} TON</span><span className="text-sm text-zinc-400">{new Date(b.accepted_at*1000).toLocaleString()}</span></div>)}</section>}
 </div>
}
