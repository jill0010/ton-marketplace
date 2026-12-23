import {AssetWatchLink} from "../components/AssetWatchLink"
import {businessLabel,rememberCopy,renderStoredCopy} from "../lib/public-business-copy"
import {MarketCountdown,MarketCounter,useDeadlineNow} from "../components/MarketCountdown"
import {validEnd} from "../lib/market-time"
import {clockFor} from "../lib/market-clock"
import {useEffect,useMemo,useRef,useState} from "react"
import {AuctionPanel,NameFields,Price} from "../components/UsernameDetail"
import {DetailCategories} from "../components/MarketCategories"
import {OffchainMarketFrame} from "../components/OffchainMarketFrame"
import {BackArrow} from "../components/BackArrow"
import {useMarketPhone} from "../hooks/useMarketPhone"
import {formatTelegramNumber} from "../lib/formatTelegramNumber"
import {normalizeListingUsername} from "../lib/username-listing-link"
import {usernameCopy} from "../lib/username-copy"
import {Link,useNavigate,useParams} from "react-router-dom"
import {Address} from "@ton/core"
import {useTonWallet} from "@tonconnect/ui-react"
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet"
import type {ListingNftAsset} from "../hooks/useNftListing"
import {useLanguage} from "../lib/useLanguage"
import {auctionRequest,type AuctionRow,type AuctionSettings,type PublicBid,type AuctionOwnership,type AuctionPreview,auctionKinds,auctionKindLabel} from "../lib/nftAuction"
import {AUCTION_MAX_NANO,auctionNano,auctionTon,auctionTerms,nextAuctionBid} from "../../supabase/functions/_shared/nft-auction-terms.ts"
const panel="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
const input="w-full rounded-xl border border-white/10 bg-[#171d25] px-3 py-3 text-white"
const primary="rounded-xl bg-[#228bdc] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40"
export function AuctionDraftDialog({asset,onClose}:{asset:ListingNftAsset;onClose:()=>void}){
 const {t}=useLanguage(),wallet=useTonWallet(),{isWalletVerified}=useVerifiedTonWallet()
 const [opening,setOpening]=useState(""),[buyNow,setBuyNow]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("")
 const [config,setConfig]=useState<AuctionSettings|null>(null)
 const [pending,setPending]=useState<{id:string;wallet:string}|null>(null),[requestError,setRequestError]=useState(false)
 const [requestsReady,setRequestsReady]=useState(false)
 useEffect(()=>{let live=true;void auctionRequest({action:"terms"}).then(r=>{if(live)setConfig(r.terms)}).catch(()=>{if(live)setConfig(null)});return()=>{live=false}},[])
 const owner=wallet?.account.address
 const verifiedOwner=owner&&isWalletVerified&&wallet?.account.chain==="-239"?Address.parse(owner).toRawString():null
 useEffect(()=>{let live=true;setPending(null);setRequestsReady(false);setRequestError(false);if(verifiedOwner)void auctionRequest({action:"my-listing-requests",wallet:verifiedOwner}).then(r=>{if(!live)return;if(r.wallet!==verifiedOwner||!Array.isArray(r.items))throw Error("Invalid requests");const item=r.items.find((x:{nft_address:string;state:string})=>x.nft_address===Address.parse(asset.address).toRawString()&&x.state==="awaiting_deployment");if(item)setPending({id:item.id,wallet:verifiedOwner});setRequestsReady(true)}).catch(()=>{if(live)setRequestError(true)});return()=>{live=false}},[verifiedOwner,asset.address])
 let valid=false;try{auctionTerms(opening,buyNow);valid=true}catch{}
 async function save(submit=false){
  if(!owner||!isWalletVerified||wallet?.account.chain!=="-239"||!valid||!config?.drafts_enabled||busy||asset.collection_authorized!==true||pending||(submit&&!requestsReady))return
  setBusy(true);setMessage("")
  try{
   const r=await auctionRequest({action:submit?"submit-listing":"save-draft",revision:config.revision,wallet:Address.parse(owner).toRawString(),opening,buy_now:buyNow,asset:{nft_address:Address.parse(asset.address).toRawString(),collection_address:Address.parse(asset.collection_address).toRawString(),item_index:asset.item_index,asset_type:asset.type,title:asset.name}})
   if(r.state!==(submit?"awaiting_deployment":"draft")||r.wallet!==Address.parse(owner).toRawString())throw Error("Unexpected response")
   if(submit){if(typeof r.id!=="string")throw Error("Missing request");setPending({id:r.id,wallet:r.wallet});setMessage(rememberCopy("Listing request saved with fixed terms. Awaiting deployment; no NFT transferred or listed.","上架请求及固定条款已保存，等待部署；NFT 尚未转移或公开上架。"))}
   else setMessage(rememberCopy("Draft saved after checking NFT eligibility. NFT has not been transferred or listed.","NFT 资格核验通过，草稿已保存。NFT 未转移、未公开上架。"))
  }catch{setMessage(rememberCopy("Unable to save draft. Check ownership, collection eligibility or wallet verification.","无法保存草稿，请检查 NFT 所有权、集合资格及钱包验证。"))}finally{setBusy(false)}
 }
 async function cancelRequest(){if(!pending||pending.wallet!==verifiedOwner||busy)return;setBusy(true);setMessage("");try{const r=await auctionRequest({action:"cancel-listing",wallet:pending.wallet,id:pending.id});if(r.wallet!==pending.wallet||r.cancelled!==true)throw Error("Mismatch");setPending(null);setMessage(rememberCopy("Listing request cancelled. No NFT was transferred.","上架请求已取消，NFT 未转移。"))}catch{setMessage(rememberCopy("Unable to cancel request. Reopen the dialog and refresh.","取消失败，请重新打开窗口刷新。"))}finally{setBusy(false)}}
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!busy)onClose()};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[busy,onClose])
 return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
  <section role="dialog" aria-modal="true" aria-label={t("List for Auction","拍卖上架")} className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto min-w-0 space-y-4 rounded-2xl bg-[#222c35] p-6 text-white">
   <div className="flex justify-between gap-4"><h2 className="text-2xl font-semibold">{t("List for Auction","拍卖上架")}</h2><button disabled={busy} onClick={onClose} aria-label={t("Close","关闭")}>×</button></div>
   <p className="break-all text-zinc-300">{asset.name}</p>
   <label className="block space-y-2 text-sm">{t("Opening bid (GRAM)","起拍价 (GRAM)")}<input className={input} inputMode="decimal" value={opening} onChange={e=>setOpening(e.target.value)}/></label>
   <label className="block space-y-2 text-sm">{t("Buy now (optional, GRAM)","一口价（可选，GRAM）")}<input className={input} inputMode="decimal" value={buyNow} onChange={e=>setBuyNow(e.target.value)}/></label>
   <p className="text-sm text-zinc-400">{config?`${t("Current auction defaults","当前拍卖默认规则")}: ${config.duration_seconds/3600}h · ${t("Extension","延时")} ${config.extension_seconds/60}min · ${t("Step","加价")} ${config.step_bps/100}% / ${auctionTon(config.minimum_step_nano)} GRAM · ${t("Fee","手续费")} ${config.fee_bps/100}%`:t("Auction rules unavailable","拍卖规则暂不可用")}</p><p className="text-xs text-zinc-400">{t("First valid bid starts the clock. No cancellation after that bid. Submitting a listing request freezes the displayed terms.","首笔有效出价后计时，此后不可取消。提交上架请求后固定当前展示的条款。")}</p>{config&&!config.drafts_enabled&&<p className="text-amber-200">{t("New auction drafts are paused.","新拍卖草稿已暂停。")}</p>}
   <p className="text-sm text-amber-200">{t("Listing requests only. Auction custody and payments are not released.","仅支持上架准备，拍卖托管与付款尚未开放。")}</p>
   {!isWalletVerified&&<p className="text-sm text-amber-200">{t("Verify your TON wallet first.","请先验证 TON 钱包。")}</p>}
   {pending?<div className="space-y-2"><p className="text-sm text-amber-200">{t("Listing request pending. NFT is not listed yet.","已有待部署上架请求，NFT 尚未上架。")}</p><button className={primary+" w-full"} disabled={busy||pending.wallet!==verifiedOwner} onClick={()=>void cancelRequest()}>{t("Cancel listing request","取消上架请求")}</button></div>:<><button className={primary+" w-full"} disabled={!valid||!config?.drafts_enabled||busy||!verifiedOwner||asset.collection_authorized!==true||!requestsReady} onClick={()=>void save(true)}>{busy?t("Saving…","保存中…"):t("Submit listing request","提交上架请求")}</button><button className="w-full rounded-xl border border-white/10 px-4 py-3 text-sm disabled:opacity-40" disabled={!valid||!config?.drafts_enabled||busy||!verifiedOwner||asset.collection_authorized!==true} onClick={()=>void save()}>{t("Save auction draft","保存拍卖草稿")}</button></>}
   {requestError&&<p className="text-sm text-amber-200">{t("Unable to load pending requests. Reopen this dialog before submitting.","无法读取待部署请求，请重新打开窗口后提交。")}</p>}
   {message&&<p role="status" className="text-sm">{renderStoredCopy(message,t)}</p>}
  </section>
 </div>
}
// Batch simultaneous expirations into one read of the existing catalogue or
// detail resource. A response that still says "active" must not start a loop.
export function useAuctionRecheck(rows:AuctionRow[]){
 const refresh=useRef<(()=>void)|null>(null)
 const next=useRef<number|undefined>(undefined)
 const ends=useMemo(()=>rows.flatMap(row=>row.state==="active"&&validEnd(row.ends_at)?[row.ends_at]:[]),[rows])
 const now=useDeadlineNow(ends)
 useEffect(()=>{
  const due=next.current!==undefined&&next.current<=now
  next.current=ends.filter(end=>end>now).sort((a,b)=>a-b)[0]
  if(due)refresh.current?.()
 },[now,ends])
 return refresh
}

export function AuctionCountdown({row,detail=false}:{row:AuctionRow;detail?:boolean}){
 const {t}=useLanguage()
 const end=row.state==="active"?row.ends_at:null
 const now=useDeadlineNow([end])
 if(row.state==="waiting_bid")return <span>{t("Starts with the first bid","首笔出价后开始")}</span>
 if(!validEnd(end))return <span>{businessLabel("auction",row.state,t)}</span>
 if(now>=end)return <span>{t("Awaiting automatic close","等待自动结拍")}</span>
 return detail?<MarketCounter end={end}/>:<MarketCountdown end={end} badge={row.asset_type==="gift"}/>
}
export function AuctionPage(){
 const phone=useMarketPhone(),go=useNavigate()
 const {language}=useLanguage(),copy=usernameCopy(language)
 const {t}=useLanguage(),{id}=useParams(),[rows,setRows]=useState<AuctionRow[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState(false),[amount,setAmount]=useState(""),[preview,setPreview]=useState<"bid"|"buy"|null>(null)
 const [history,setHistory]=useState<PublicBid[]>([]),[kind,setKind]=useState("all"),[filter,setFilter]=useState("live"),[page,setPage]=useState(0),[more,setMore]=useState(false)
 const wallet=useTonWallet(),{isWalletVerified,connectAndVerifyWallet}=useVerifiedTonWallet()
 const verifiedWallet=isWalletVerified&&wallet?.account.chain==="-239"?Address.parse(wallet.account.address).toRawString():null
 const [ownership,setOwnership]=useState<AuctionOwnership[]>([]),[subscription,setSubscription]=useState<{id:string;wallet:string;enabled:boolean}|null>(null),[actionBusy,setActionBusy]=useState(false),[actionError,setActionError]=useState(""),[quote,setQuote]=useState<{wallet:string;data:AuctionPreview;requestedAmount:string}|null>(null)
 const recheck=useAuctionRecheck(rows)
 useEffect(()=>{let live=true;setSubscription(null);setQuote(null);setActionError("");if(id&&verifiedWallet)void auctionRequest({action:"subscription",id,wallet:verifiedWallet}).then(r=>{if(live&&r.wallet===verifiedWallet)setSubscription({id,wallet:verifiedWallet,enabled:r.subscribed===true})}).catch(()=>{if(live)setActionError(rememberCopy("Unable to load watchlist.","无法读取关注状态。"))});return()=>{live=false}},[id,verifiedWallet,t])
 useEffect(()=>{let active=true,serial=0;setBusy(true);setError(false);setRows([]);setHistory([]);setOwnership([]);setPreview(null);setQuote(null);setAmount("")
  const refresh=async()=>{const request=++serial;try{const r=await auctionRequest(id?{action:"detail",id}:{action:"catalog",kind,filter,page});if(active&&request===serial){setRows(Array.isArray(r.items)?r.items:[]);setHistory(Array.isArray(r.history)?r.history:[]);setOwnership(Array.isArray(r.ownership)?r.ownership:[]);setMore(r.has_more===true);setError(false)}}catch{if(active&&request===serial){setError(true);setRows([])}}finally{if(active&&request===serial)setBusy(false)}}
  recheck.current=refresh;void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{active=false;recheck.current=null;clearInterval(timer)}
 },[id,kind,filter,page,recheck])
 const row=id?rows.find(r=>r.id===id):undefined
 const clock=useDeadlineNow([row?.ends_at,quote?.data.expires_at])
 const minimum=row?nextAuctionBid(row.opening_nano,row.highest_nano,row.minimum_step_nano,row.step_bps):0n
 let bid:bigint|null=null;try{bid=auctionNano(amount)}catch{}
 const own=!!row&&!!wallet?.account.address&&Address.parse(wallet.account.address).toRawString()===row.seller_wallet
 const eligible=!!row&&!own&&["waiting_bid","active"].includes(row.state)&&(row.state==="waiting_bid"&&row.ends_at===null||validEnd(row.ends_at)&&row.ends_at>clock)
 const aboveLimit=minimum>AUCTION_MAX_NANO
 const bidValid=eligible&&!aboveLimit&&bid!==null&&bid>=minimum&&(!row?.buy_now_nano||bid<BigInt(row.buy_now_nano))
 const subscriptionReady=subscription?.id===id&&subscription?.wallet===verifiedWallet
 const subscribed=subscriptionReady&&subscription?.enabled===true
 const currentQuote=quote!==null&&quote.wallet===verifiedWallet&&quote.data.auction_ref===id&&quote.data.observed_at===row?.observed_at&&quote.data.expires_at>clock&&quote.requestedAmount===amount&&eligible?quote.data:null
 async function toggleSubscription(){if(!id||!verifiedWallet||actionBusy||!subscriptionReady)return;setActionBusy(true);setActionError("");try{const r=await auctionRequest({action:"set-subscription",id,wallet:verifiedWallet,enabled:!subscribed});if(r.wallet!==verifiedWallet||typeof r.subscribed!=="boolean")throw Error("Mismatch");setSubscription({id,wallet:verifiedWallet,enabled:r.subscribed})}catch{setActionError(rememberCopy("Unable to update watchlist.","无法更新关注列表。"))}finally{setActionBusy(false)}}
 async function reviewBid(kind:"bid"|"buy"){if(!id||!verifiedWallet||actionBusy||!eligible||row.ends_at!==null&&row.ends_at<=clockFor().read())return;setActionBusy(true);setActionError("");setQuote(null);setPreview(null);try{const r=await auctionRequest({action:"bid-preview",id,wallet:verifiedWallet,kind,amount});if(r.wallet!==verifiedWallet||r.quote?.preview_only!==true||r.quote.auction_ref!==id||r.quote.kind!==kind)throw Error("Mismatch");setQuote({wallet:verifiedWallet,data:r.quote,requestedAmount:amount});setPreview(kind)}catch{setActionError(rememberCopy("Bid unavailable or changed. Refresh and try again.","出价已变化或暂不可用，请刷新后重试。"))}finally{setActionBusy(false)}}
 if(row){
  const gift=row.asset_type==="gift",number=row.asset_type==="phone_number"
  const handle=number?formatTelegramNumber(row.title):row.title.replace(/^@/,"")
  const username=row.asset_type==="username"&&normalizeListingUsername(handle)
  const live=["waiting_bid","active"].includes(row.state)
  const high=BigInt(row.highest_nano??row.opening_nano)
  const step=row.highest_nano===null?BigInt(row.minimum_step_nano):minimum-high
  const title=username?handle+".t.me":number?handle:row.title
  return <>
   {(gift||number||row.asset_type==="username")&&<DetailCategories category={gift?"gift":number?"number":"username"}/>}
   <article data-asset={row.asset_type} className="ud-wrap">
    <OffchainMarketFrame variant="collectible" mobile={phone}
     goBack={()=>window.history.state?.idx>0?go(-1):go("/")} backText={copy("back")}
     title={title} status={<span className="ud-tag" data-state={live?"auction":"expired"}>
       {live?copy("auction"):businessLabel("auction",row.state,t)}</span>}
     subscribe={row.network_global_id===-239&&["waiting_bid","active"].includes(row.state)&&<AssetWatchLink id={row.id} source="auction"/>}
     giftMedia={gift&&<div className="ud-art"><div className="h-full">{copy("missing")}</div></div>}
     fields={<>
      {gift?(["owner","model","backdrop","symbol","issued"] as const).map(key=>
        <div key={key}><dt>{copy(key)}</dt><dd>—</dd></div>):
       number||username?<NameFields handle={handle} number={number}/>:null}
      <div><dt>{copy("ownership")}</dt><dd>{copy("unknown")}</dd></div>
     </>}
     price={<AuctionPanel high={high} step={step} minimum={minimum} percent={row.step_bps/100}
      opening={row.highest_nano===null}
      rules={<>{t("Bid step","最低加价")} {row.step_bps/100}% / {auctionTon(row.minimum_step_nano)} GRAM · {t("Fee","手续费")} {row.fee_bps/100}%</>}/>}
     countdown={live&&<AuctionCountdown row={row} detail/>}
     actions={<div className="ud-actions gap-2 text-sm">
      <p className="text-amber-200">{t("Auction preview. Payments are not available yet.","拍卖预览，付款尚未开放。")}</p>
      {own&&<p className="text-amber-200">{t("Sellers cannot bid on their own auction.","卖家不可参与自己的拍卖。")}</p>}
   <label className="block space-y-2">{t("Your bid (GRAM)","你的出价 (GRAM)")}<input className={input} inputMode="decimal" disabled={aboveLimit} value={amount} onChange={e=>{setAmount(e.target.value);setPreview(null);setQuote(null)}}/></label>
   <div className="flex flex-wrap gap-3"><button className="ud-primary flex-1" disabled={!bidValid||!verifiedWallet||actionBusy} onClick={()=>void reviewBid("bid")}>{t("Preview bid","预览出价")}</button>{row.buy_now_nano&&<button className="ud-primary flex-1" disabled={!eligible||!verifiedWallet||actionBusy} onClick={()=>void reviewBid("buy")}>{t("Preview buy now","预览一口价")} · {auctionTon(row.buy_now_nano)} GRAM</button>}</div>
   {preview&&!currentQuote&&<p className="text-amber-200">{t("Preview expired or changed. Request a new preview.","预览已过期或发生变化，请重新获取。")}</p>}{preview&&currentQuote&&<div className="rounded-xl border border-white/10 p-4 text-sm space-y-2"><p>{t("Bid amount","出价金额")}: {auctionTon(currentQuote.principal_nano)} GRAM</p><p>{t("Refundable reserve","可退预留金")}: 0.2 GRAM</p><p>{t("Total before wallet network fees","不含钱包网络费合计")}: {auctionTon(currentQuote.total_nano)} GRAM</p><button className="ud-primary flex-1" disabled>{t("Payment not released","付款尚未开放")}</button></div>}
</div>}
     auxiliary={<div className="mt-3 text-center text-sm">{verifiedWallet?<button className="rounded-lg border border-sky-500/50 px-3 py-2 text-sky-300 disabled:opacity-40" disabled={actionBusy||!subscriptionReady||(!subscribed&&!["active","waiting_bid"].includes(row.state))} onClick={()=>void toggleSubscription()}>{subscribed?t("Remove from watchlist","取消关注"):t("Add to watchlist","关注拍卖")}</button>:<button className="text-sky-300" onClick={()=>void connectAndVerifyWallet(true)}>{t("Connect and verify wallet","连接并验证钱包")}</button>}{actionError&&<p role="alert" className="text-amber-200">{renderStoredCopy(actionError,t)}</p>}</div>}
     history={<>
      <section className="ud-history"><h2>{copy("bids")}</h2>
       {history.length===0?<div className="ud-no-trades">{t("No verified bids yet.","暂无已核验竞价。")}</div>:
        <div><table><tbody>{history.map(b=><tr key={b.bid_id}>
         <td><Price amount={BigInt(b.principal_nano)}/></td>
         <td>{new Date(b.accepted_at*1000).toLocaleString(language)}</td>
         <td><bdi dir="ltr">#{b.bid_id}</bdi></td>
        </tr>)}</tbody></table></div>}
      </section>
      <section className="ud-history"><h2>{copy("history")}</h2>
       {ownership.length===0?<div className="ud-no-trades">{t("No verified ownership events yet.","暂无已核验所有权事件。")}</div>:
        <div><table><tbody>{ownership.map(o=><tr key={o.transaction_hash}>
         <td>{o.kind==="custody"?t("Auction custody","拍卖托管"):o.kind==="delivery"?t("NFT delivered","NFT 已交付"):t("Returned to seller","退回卖家")}</td>
         <td>{new Date(o.occurred_at*1000).toLocaleString(language)}</td>
         <td className="break-all"><bdi dir="ltr">{o.transaction_hash}</bdi></td>
        </tr>)}</tbody></table></div>}
      </section>
     </>}/>
   </article>
  </>
 }
 return <div className="mx-auto max-w-5xl space-y-5 text-white">
  <Link to="/" className="ud-back"><BackArrow/>{t("Back","返回")}</Link>
  <div className="flex flex-wrap items-center gap-3"><h1 className="text-3xl font-semibold">{t("Top Auctions","热门拍卖")}</h1></div>
  <p className="text-sm text-amber-200">{t("Auction preview. Payments are not available yet.","拍卖预览，付款尚未开放。")}</p>
  {busy?<p>{t("Loading…","加载中…")}</p>:error?<p role="alert">{t("Auction service unavailable.","拍卖服务暂不可用。")}</p>:id&&!row?<p>{t("Auction not found.","未找到拍卖。")}</p>:!id&&!rows.length?<p>{t("No published auctions yet.","暂无已公开拍卖。")}</p>:null}
  {!id&&<div className="flex flex-wrap gap-2"><select value={kind} onChange={e=>{setKind(e.target.value);setPage(0)}} className={input+" !w-auto"}>{auctionKinds.map(k=><option key={k} value={k}>{auctionKindLabel(k,t)}</option>)}</select><select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}} className={input+" !w-auto"}><option value="all">{t("All","全部")}</option><option value="live">{t("On Auction","拍卖中")}</option><option value="sold">{t("Sold","已成交")}</option></select><button disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>{t("Previous","上一页")}</button><button disabled={!more||busy} onClick={()=>setPage(p=>p+1)}>{t("Next","下一页")}</button></div>}
  {!id&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map(r=><Link key={r.id} to={"/auction/"+r.id} className={panel+" space-y-2"}><h2 className="break-all font-semibold">{r.title}</h2><p className="text-sky-300">{auctionTon(r.highest_nano??r.opening_nano)} GRAM</p><p className="text-sm text-zinc-400"><AuctionCountdown row={r}/></p></Link>)}</div>}
 </div>
}
