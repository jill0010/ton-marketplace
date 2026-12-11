import {useEffect,useState} from "react"
import {Link,useParams} from "react-router-dom"
import {Address} from "@ton/core"
import {useTonWallet} from "@tonconnect/ui-react"
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet"
import type {ListingNftAsset} from "../hooks/useNftListing"
import {useLanguage} from "../lib/useLanguage"
import {auctionRequest,type AuctionRow} from "../lib/nftAuction"
import {auctionNano,auctionTon,auctionTerms,nextAuctionBid,AUCTION_RESERVE_NANO} from "../../supabase/functions/_shared/nft-auction-terms.ts"
const panel="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
const input="w-full rounded-xl border border-white/10 bg-[#171d25] px-3 py-3 text-white"
const primary="rounded-xl bg-[#228bdc] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40"
export function AuctionDraftDialog({asset,onClose}:{asset:ListingNftAsset;onClose:()=>void}){
 const {t}=useLanguage(),wallet=useTonWallet(),{isWalletVerified}=useVerifiedTonWallet()
 const [opening,setOpening]=useState(""),[buyNow,setBuyNow]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("")
 const owner=wallet?.account.address
 let valid=false;try{auctionTerms(opening,buyNow);valid=true}catch{}
 async function save(){
  if(!owner||!isWalletVerified||wallet?.account.chain!=="-239"||!valid||busy||asset.collection_authorized!==true)return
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
   <p className="text-sm text-zinc-400">{t("7 days from the first valid bid. A valid bid in the final 60 minutes extends the deadline to 60 minutes. No cancellation after the first bid.","首笔有效出价后开始 7 天计时，最后 60 分钟内有效出价将剩余时间延长至 60 分钟，首笔出价后不可取消。")}</p>
   <p className="text-sm text-amber-200">{t("Draft only. Auction custody and payments are not released.","仅保存草稿，拍卖托管与付款尚未开放。")}</p>
   {!isWalletVerified&&<p className="text-sm text-amber-200">{t("Verify your TON wallet first.","请先验证 TON 钱包。")}</p>}
   <button className={primary+" w-full"} disabled={!valid||busy||!isWalletVerified||wallet?.account.chain!=="-239"||asset.collection_authorized!==true} onClick={()=>void save()}>{busy?t("Saving…","保存中…"):t("Save auction draft","保存拍卖草稿")}</button>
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
 useEffect(()=>{let active=true;setBusy(true);setError(false);setRows([]);setPreview(null);setAmount("")
  const refresh=async()=>{try{const r=await auctionRequest(id?{action:"detail",id}:{action:"catalog"});if(active){setRows(Array.isArray(r.items)?r.items:[]);setError(false)}}catch{if(active){setError(true);setRows([])}}finally{if(active)setBusy(false)}}
  void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{active=false;clearInterval(timer)}
 },[id])
 const row=id?rows.find(r=>r.id===id):undefined
 const minimum=row?nextAuctionBid(row.opening_nano,row.highest_nano,row.minimum_step_nano,row.step_bps):0n
 let bid:bigint|null=null;try{bid=auctionNano(amount)}catch{}
 const eligible=!!row&&["waiting_bid","active"].includes(row.state)&&(!row.ends_at||row.ends_at>Math.floor(Date.now()/1000))
 const bidValid=eligible&&bid!==null&&bid>=minimum&&(!row?.buy_now_nano||bid<BigInt(row.buy_now_nano))
 return <div className="mx-auto max-w-5xl space-y-5 text-white">
  <Link to={id?"/top-auctions":"/"} className="text-sm text-sky-400">{t("Back","返回")}</Link>
  <h1 className="text-3xl font-semibold">{row?.title??t("Top Auctions","热门拍卖")}</h1>
  <p className="text-sm text-amber-200">{t("Auction preview. Payments are not available yet.","拍卖预览，付款尚未开放。")}</p>
  {busy?<p>{t("Loading…","加载中…")}</p>:error?<p role="alert">{t("Auction service unavailable.","拍卖服务暂不可用。")}</p>:id&&!row?<p>{t("Auction not found.","未找到拍卖。")}</p>:!id&&!rows.length?<p>{t("No published auctions yet.","暂无已公开拍卖。")}</p>:null}
  {!id&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(r=><Link key={r.id} to={"/auction/"+r.id} className={panel+" space-y-2"}><h2 className="break-all font-semibold">{r.title}</h2><p className="text-sky-300">{auctionTon(r.highest_nano??r.opening_nano)} TON</p><p className="text-sm text-zinc-400"><AuctionCountdown row={r}/></p></Link>)}</div>}
  {row&&<section className={panel+" space-y-4"}><p className="text-zinc-400"><AuctionCountdown row={row}/></p><p>{t("Current bid / opening bid","当前价 / 起拍价")}: {auctionTon(row.highest_nano??row.opening_nano)} TON</p><p>{t("Minimum next bid","最低下次出价")}: {auctionTon(minimum)} TON</p>
   <label className="block space-y-2">{t("Your bid (TON)","你的出价 (TON)")}<input className={input} inputMode="decimal" value={amount} onChange={e=>{setAmount(e.target.value);setPreview(null)}}/></label>
   <div className="flex flex-wrap gap-3"><button className={primary} disabled={!bidValid} onClick={()=>setPreview("bid")}>{t("Preview bid","预览出价")}</button>{row.buy_now_nano&&<button className={primary} disabled={!eligible} onClick={()=>setPreview("buy")}>{t("Preview buy now","预览一口价")} · {auctionTon(row.buy_now_nano)} TON</button>}</div>
   {preview&&<div className="rounded-xl border border-white/10 p-4 text-sm space-y-2"><p>{t("Bid amount","出价金额")}: {auctionTon(preview==="buy"?row.buy_now_nano!:bid??0n)} TON</p><p>{t("Refundable reserve","可退预留金")}: 0.2 TON</p><p>{t("Total before wallet network fees","不含钱包网络费合计")}: {auctionTon(BigInt(preview==="buy"?row.buy_now_nano!:bid??0n)+AUCTION_RESERVE_NANO)} TON</p><button className={primary} disabled>{t("Payment not released","付款尚未开放")}</button></div>}
  </section>}
 </div>
}
