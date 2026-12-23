import {DetailEntry,type StorefrontRead} from "../components/StorefrontRead"
import {BackArrow} from "../components/BackArrow"
import { useEffect, useState } from "react"
import { useLocation, useNavigate, useParams } from "react-router-dom"
import {DetailCategories} from "../components/MarketCategories"
import {AuxiliaryIcon,PeerFields,SalePanel} from "../components/UsernameDetail"
import {usernameCopy} from "../lib/username-copy"
import {publicPeerHandle,type PeerDetail} from "../lib/username-view"
import {useMarketPhone} from "../hooks/useMarketPhone"
import {OffchainMarketFrame} from "../components/OffchainMarketFrame"
import { OffchainPurchaseIntent } from "../components/OffchainPurchaseIntent"
import { offchainDetail, type OffchainDetailListing } from "../lib/offchain-market"
import { useLanguage } from "../lib/useLanguage"

const marketPath = "/?category=offchain"

export function OffchainMarketPage({read}:{read?:StorefrontRead}={}) {
  return <DetailEntry read={read} peer><LegacyOffchainMarket/></DetailEntry>
}
function LegacyOffchainMarket() {
  const { t,language } = useLanguage()
  const copy=usernameCopy(language)
  const phone=useMarketPhone()
  const { chatId, manualUsername } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [listing, setListing] = useState<OffchainDetailListing | null>(null)
  const [catalog, setCatalog] = useState<"loading" | "ready" | "closed" | "failed">("loading")
  const [revision, setRevision] = useState(0)
  const [copied, setCopied] = useState(false)
  const [intentEnabled, setIntentEnabled] = useState(false)

  useEffect(() => {
    let active = true
    setCatalog("loading")
    setIntentEnabled(false)
    setListing(null)
    void offchainDetail(chatId, manualUsername).then(result => {
      if (!active) return
      if (!result.available) {
        setCatalog("closed")
        return
      }
      setListing(result.listing)
      setIntentEnabled(result.purchaseIntentsEnabled)
      setCatalog("ready")
    }).catch(() => {
      if (active) setCatalog("failed")
    })
    return () => { active = false }
  }, [chatId, manualUsername, revision])

  useEffect(() => {
    setCopied(false)
  }, [chatId, manualUsername])

  // Only navigate back when the listing was opened from our marketplace.
  // Direct entry, external referrals, and stale tabs use an in-site fallback.
  function goBack() {
    if (location.state?.fromOffchainMarket === true && window.history.state?.idx > 0) {
      navigate(-1)
    } else {
      navigate(marketPath)
    }
  }

  const c = listing && (listing.source==="customer" ? listing.chat_id===chatId && manualUsername===undefined : listing.username===manualUsername?.toLowerCase()) ? listing : null
  // Read only: recheck locks and listing eligibility while this detail is open.
  useEffect(()=>{
    if((!chatId&&!manualUsername)||catalog!=="ready")return
    let active=true,running=false
    const refresh=async()=>{
      if(!active||running||document.hidden)return
      running=true
      try{
        const r=await offchainDetail(chatId, manualUsername)
        if(!active)return
        setListing(r.listing)
        setIntentEnabled(r.purchaseIntentsEnabled)
        if(!r.available)setCatalog("closed")
      }catch{if(active)setCatalog("failed")}
      finally{running=false}
    }
    const timer=window.setInterval(()=>void refresh(),15000)
    const visible=()=>{if(!document.hidden)void refresh()}
    document.addEventListener("visibilitychange",visible)
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",visible)}
  },[chatId,manualUsername,catalog,revision])
  const info = c?.source==="customer" ? c.public_info : undefined
  const memberCount = typeof info?.member_count === "number" && Number.isSafeInteger(info.member_count) && info.member_count >= 0 ? info.member_count : null
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.origin + window.location.pathname)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const outlineButton = "inline-flex min-h-11 items-center justify-center rounded-xl border border-white/15 px-4 py-2.5 text-sm font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
  const panel = "min-w-0 rounded-xl border border-white/10 bg-[#191e25] p-3 sm:p-4"

  const empty = catalog === "loading" ? <div role="status" className={panel}>{t("Loading listings…", "正在加载商品……")}</div>
    : catalog === "failed" ? <div role="alert" className={panel + " space-y-3"}>
      <p className="text-amber-200">{t("Channel market unavailable. Please retry.", "频道市场暂不可用，请重试。")}</p>
      <button type="button" onClick={() => setRevision(v => v + 1)} className={outlineButton}>{t("Retry", "重试")}</button>
    </div>
    : catalog === "closed" ? <div role="status" className={panel + " space-y-3"}>
      <p className="text-zinc-400">{t("Off-chain marketplace is not released yet.", "未上链资产市场暂未开放。")}</p>
      <button type="button" onClick={() => setRevision(v => v + 1)} className={outlineButton}>{t("Refresh", "刷新")}</button>
    </div>
    : !c ? <div role="status" className={panel}>{t("This listing is unavailable or no longer verified.", "该商品已下架或所有权核验已失效。")}</div>
    : null
  const kind=c?.chat_type==="bot"?"bot":c?.chat_type==="supergroup"?"group":"channel"
  const handle=publicPeerHandle(kind,c?.username)
  const valid=!!handle&&handle!=="—"&&!!c&&
    (c.chat_type===undefined||["channel","supergroup","bot"].includes(c.chat_type))&&/^[1-9][0-9]{0,18}$/.test(c.price_nano)
  if(empty||!valid||!c)return <section className="user-detail space-y-3">
    <button type="button" className="ud-back" onClick={goBack}><BackArrow/>{copy("back")}</button>
    {empty??<p role="alert">{t("This listing is unavailable or no longer verified.","该商品已下架或所有权核验已失效。")}</p>}
  </section>
  const held=kind==="bot"
  const peer:PeerDetail={kind,memberCount:memberCount??undefined,plainShare:true,
    ownership:c.ownership_verified===true?"verified":"unknown",status:held?"held":"sale"}
  return <>
    <DetailCategories category="offchain"/>
    <article className="ud-wrap" data-asset={kind}>
      <OffchainMarketFrame variant="offchain" mobile={phone} goBack={goBack} backText={copy("back")}
        title={handle} status={<span className="ud-tag" data-state={held||c.reserved?"held":"sale"}>
          {held?copy("displayOnly"):c.reserved?t("Reserved","已预订"):copy("sale")}</span>}
        price={<SalePanel amount={BigInt(c.price_nano)} fixed last={held}/>}
        fields={<PeerFields peer={peer} handle={handle}/>}
        subscribe={null} countdown={null}
        actions={c.source==="customer"&&intentEnabled&&!c.reserved&&!held?
            <details><summary className="ud-primary">{t("Prepare purchase","准备购买")}</summary>
              <p className="my-2 text-sm">{copy("peerTerms")}</p>
              <OffchainPurchaseIntent key={c.chat_id+":"+c.price_nano} listing={c}/>
            </details>:
            <button type="button" disabled className="ud-primary">{held?copy("held"):c.reserved?t("Reserved","已预订"):copy("unavailable")}</button>}
        auxiliary={<div className="ud-aux"><button type="button" onClick={()=>void copyLink()}>
          <AuxiliaryIcon name="share"/>
          {copied?t("Link copied","链接已复制"):copy("plainShare")}</button></div>}
        history={<section className="ud-history"><h2>{copy("marketHistory")}</h2>
          <div className="ud-no-trades">{copy("noMarketHistory")}</div></section>}
      />
    </article>
  </>
}
