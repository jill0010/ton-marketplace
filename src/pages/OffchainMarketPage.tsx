import { useEffect, useState } from "react"
import { useLocation, useNavigate, useParams } from "react-router-dom"
import {OffchainMarketFrame} from "../components/OffchainMarketFrame"
import { OffchainPurchaseIntent } from "../components/OffchainPurchaseIntent"
import { offchainDetail, tonAmount, type OffchainDetailListing } from "../lib/offchain-market"
import { useLanguage } from "../lib/useLanguage"

const marketPath = "/?category=offchain"

export function OffchainMarketPage() {
  const { t } = useLanguage()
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
  const typeName = c?.chat_type === "bot" ? "Bot" : c?.chat_type === "supergroup" ? t("Public group", "公开群组") : t("Public channel", "公开频道")
  const publicUsername = c && /^[A-Za-z0-9_]{1,32}$/.test(c.username) ? c.username : null
  const telegramUrl = publicUsername ? "https://t.me/" + publicUsername : null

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
  return <OffchainMarketFrame goBack={goBack} copyLink={copyLink} copied={copied} empty={empty}
    title={c?"@"+c.username:""} typeName={typeName} reserved={!!c?.reserved}
    amount={c?tonAmount(c.price_nano)+" GRAM":""} pricing={t("Fixed price","固定价格")}
    verification={c&&<span className={c.ownership_verified?"text-emerald-300":"text-amber-200"}>{c.ownership_verified?t("Ownership verified", "所有权已验证"):t("Listing approved", "挂牌已核准")}</span>}
    fields={c&&<>
            <div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{t("Asset type", "资产类型")}</dt><dd className="font-semibold text-white">{typeName}</dd></div>
            <div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{t("Telegram username", "Telegram 用户名")}</dt><dd className="max-w-full break-all font-semibold text-white" dir="ltr">@{c.username}</dd></div>
            {telegramUrl && <div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{t("Public page", "公开网页")}</dt><dd className="min-w-0 break-all"><a href={telegramUrl} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline" dir="ltr">{telegramUrl}</a></dd></div>}
            {c.chat_type!=="bot"&&<div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{c.chat_type==="channel"?t("Subscribers","订阅人数"):t("Members","成员数")}</dt><dd className="tabular-nums">{memberCount===null?t("Unknown","未知"):memberCount.toLocaleString()}</dd></div>}
    </>}
    actions={c&&(c.source==="customer" && intentEnabled && !c.reserved ? <OffchainPurchaseIntent key={c.chat_id+":"+c.price_nano} listing={c}/> : <button type="button" disabled className="min-h-11 cursor-not-allowed rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white opacity-50">
            {c.reserved ? t("Reserved", "已预订") : t("Buy now — unavailable", "立即购买 · 暂未开放")}
          </button>)}
    history={t("Verified transaction history is not currently available for this off-chain asset. No on-chain NFT ownership history is implied.", "此未上链资产目前没有可供展示的本站可信成交历史，不代表存在 NFT 链上持有历史。")}/>
}
