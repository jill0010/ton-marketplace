import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router-dom"
import { GramTokenMark } from "../components/GramTokenMark"
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet"
import { channelCatalog, tonAmount, type ChannelListing } from "../lib/offchain-market"
import { call, failureCode, readExistingTelegramIdentity, type OffchainOrder } from "../lib/telegram-login"
import { useLanguage } from "../lib/useLanguage"

const marketPath = "/?category=offchain"

export function OffchainMarketPage() {
  const { t } = useLanguage()
  const { chatId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const wallet = useVerifiedTonWallet()
  const [items, setItems] = useState<ChannelListing[]>([])
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState("")
  const [catalog, setCatalog] = useState<"loading" | "ready" | "closed" | "failed">("loading")
  const [revision, setRevision] = useState(0)
  const [recipient, setRecipient] = useState("")
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const pendingRequest = useRef<{key:string;id:string}|null>(null)
  const [order, setOrder] = useState<OffchainOrder | null>(null)
  const [copied, setCopied] = useState(false)
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setCatalog("loading")
    setEnabled(false)
    setError("")
    setItems([])
    setOrder(null)
    void channelCatalog(chatId).then(result => {
      if (!active) return
      if (!result.available) {
        setCatalog("closed")
        return
      }
      setItems(result.items)
      setEnabled(result.reservationsEnabled)
      setCatalog("ready")
    }).catch(() => {
      if (active) setCatalog("failed")
    })
    return () => { active = false }
  }, [chatId, revision])

  useEffect(() => {
    setRecipient("")
    pendingRequest.current = null
    setCopied(false)
  }, [chatId])

  // Only navigate back when the listing was opened from our marketplace.
  // Direct entry, external referrals, and stale tabs use an in-site fallback.
  function goBack() {
    if (location.state?.fromOffchainMarket === true && window.history.state?.idx > 0) {
      navigate(-1)
    } else {
      navigate(marketPath)
    }
  }

  async function reserve(c: ChannelListing) {
    if (inFlight.current || busy || !enabled || c.reserved || !wallet.isWalletVerified) return
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      const identity = await readExistingTelegramIdentity()
      if (!identity) {
        setError(t("Connect Telegram first.", "请先登录 Telegram。"))
        return
      }
      const key = JSON.stringify([identity.telegram_id,c.chat_id,c.price_nano,wallet.walletVerification?.address,recipient.trim().replace(/^@/,"").toLowerCase()])
      if(pendingRequest.current?.key!==key)pendingRequest.current={key,id:crypto.randomUUID()}
      const result = await call({
        action: "reserve-offchain-order",
        chat_id: c.chat_id,
        price_nano: c.price_nano,
        wallet: wallet.walletVerification?.address,
        recipient,
        request_id: pendingRequest.current.id,
      }, true)
      const saved = result.orders?.find(o => o.id === result.order_id)
      if (!saved || saved.side !== "buyer" || saved.chat_id !== c.chat_id) throw Error("ORDER_UNAVAILABLE")
      pendingRequest.current = null
      if(saved.state !== "reserved" || Date.parse(saved.expires_at)<=Date.now()) {setRevision(v=>v+1);return}
      setOrder(saved)
      setItems(current => current.map(item => item.chat_id === c.chat_id ? { ...item, reserved: true } : item))
    } catch (cause) {
      setError(t("Reservation rejected. Refresh and retry.", "预订未成功，请刷新后重试。") + " [" + failureCode(cause) + "]")
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const c = chatId ? items.find(item => item.chat_id === chatId) : undefined
  // Read only: recheck locks and listing eligibility while this detail is open.
  useEffect(()=>{
    if(!chatId||catalog!=="ready"||busy)return
    let active=true,running=false
    const refresh=async()=>{
      if(!active||running||document.hidden||inFlight.current)return
      running=true
      try{
        const r=await channelCatalog(chatId)
        if(!active||inFlight.current)return
        setItems(r.items);setEnabled(r.available&&r.reservationsEnabled)
        if(!r.available)setCatalog("closed")
        if(!r.items.some(item=>item.chat_id===chatId&&item.reserved))setOrder(null)
      }catch{if(active&&!inFlight.current){setEnabled(false);setCatalog("failed")}}
      finally{running=false}
    }
    const timer=window.setInterval(()=>void refresh(),15000)
    const visible=()=>{if(!document.hidden)void refresh()}
    document.addEventListener("visibilitychange",visible)
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",visible)}
  },[chatId,catalog,busy,revision])
  const info = c?.public_info
  const avatar = typeof info?.avatar_data === "string" && info.avatar_data.length <= 87410 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(info.avatar_data) && failedAvatar !== info.avatar_data ? info.avatar_data : null
  const memberCount = typeof info?.member_count === "number" && Number.isSafeInteger(info.member_count) && info.member_count >= 0 ? info.member_count : null
  const typeName = c?.chat_type === "supergroup" ? t("Public supergroup", "公开超级群组") : t("Public channel", "公开频道")
  const publicUsername = c && /^[A-Za-z0-9_]{5,32}$/.test(c.username) ? c.username : null
  const telegramUrl = publicUsername ? "https://t.me/" + publicUsername : null
  const checkedAt = c && Number.isFinite(Date.parse(c.checked_at))
    ? new Date(c.checked_at).toLocaleString()
    : null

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

  return <section className="mx-auto w-full max-w-3xl space-y-4 text-zinc-100">
    <header className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={goBack} aria-label={t("Back to marketplace", "返回商品市场")} title={t("Back to marketplace", "返回商品市场")} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 rtl:rotate-180" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>
      </button>
      {c && (avatar ? <img src={avatar} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" onError={()=>setFailedAvatar(avatar)}/> : <span role="img" aria-label={t("Generic channel icon (no verified photo)", "频道通用图标（暂无已核验头像）")} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-500/10 text-sky-300">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true"><path d="M4 5.5h16v11H9l-5 3v-14Z"/><path d="M8 10h8M8 13h5"/></svg>
        </span>)}
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-2xl font-bold tracking-tight text-white sm:text-3xl">{c?.title || t("Asset details", "资产详情")}</h1>
        {c && <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">{telegramUrl?<a href={telegramUrl} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline" dir="ltr">@{publicUsername}</a>:<span dir="ltr">@{c.username}</span>}<span>· {typeName}</span></p>}
      </div>
      {c && <span className={c.reserved ? "rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200" : "rounded-lg bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300"}>
        {c.reserved ? t("Reserved", "已预订") : t("For sale", "出售中")}
      </span>}
    </header>

    {error && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-sm text-amber-200">
      <span>{error}</span><button type="button" onClick={() => setRevision(v => v + 1)} className={outlineButton}>{t("Retry", "重试")}</button>
    </div>}

    {catalog === "loading" ? <div role="status" className={panel}>{t("Loading listings…", "正在加载商品……")}</div>
    : catalog === "failed" ? <div role="alert" className={panel + " space-y-3"}>
      <p className="text-amber-200">{t("Channel market unavailable. Please retry.", "频道市场暂不可用，请重试。")}</p>
      <button type="button" onClick={() => setRevision(v => v + 1)} className={outlineButton}>{t("Retry", "重试")}</button>
    </div>
    : catalog === "closed" ? <div role="status" className={panel + " space-y-3"}>
      <p className="text-zinc-400">{t("Off-chain marketplace is not released yet.", "未上链资产市场暂未开放。")}</p>
      <button type="button" onClick={() => setRevision(v => v + 1)} className={outlineButton}>{t("Refresh", "刷新")}</button>
    </div>
    : !c ? <div role="status" className={panel}>{t("This listing is unavailable or no longer verified.", "该商品已下架或所有权核验已失效。")}</div>
    : <>
      {/* Shared grid rows stretch naturally to the height of the taller panel. */}
      <div className="grid min-w-0 grid-cols-1 items-stretch gap-3 md:grid-cols-2">
        <section aria-label={t("Price", "价格")} className={panel + " order-1 flex h-full flex-col md:col-start-1 md:row-start-1"}>
          <h2 className="text-sm font-semibold text-[#9aabba]">{t("Sale price", "出售价格")}</h2>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 text-xl font-bold text-white sm:text-2xl">
            <GramTokenMark className="h-7 w-7 shrink-0"/>
            <span className="break-all" dir="ltr">{tonAmount(c.price_nano)} GRAM</span>
          </div>
          <p className="mt-2 text-xs text-zinc-400">{t("Fixed price", "固定价格")}</p>
          <div className="mt-auto pt-3 text-xs leading-5 text-zinc-400"><span className="text-emerald-300">{t("Ownership verified", "所有权已核验")}</span><p>{t("Last verified", "最近核验")}: {checkedAt ?? t("Unknown", "未知")}</p></div>
        </section>

        <section aria-label={t("Asset information", "资产资料")} className={panel + " order-3 h-full md:col-start-2 md:row-start-1"}>
          <h2 className="mb-2 text-sm font-semibold text-white">{t("Asset information", "资产资料")}</h2>
          <dl className="divide-y divide-white/10 text-sm">
            <div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{t("Asset type", "资产类型")}</dt><dd className="font-semibold text-white">{typeName}</dd></div>
            <div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{t("Telegram username", "Telegram 用户名")}</dt><dd className="max-w-full break-all font-semibold text-white" dir="ltr">@{c.username}</dd></div>
            {telegramUrl && <div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{t("Public page", "公开网页")}</dt><dd className="min-w-0 break-all"><a href={telegramUrl} target="_blank" rel="noopener noreferrer" className="text-sky-300 hover:underline" dir="ltr">{telegramUrl}</a></dd></div>}
            {memberCount!==null&&<div className="flex flex-wrap justify-between gap-2 py-2"><dt className="text-zinc-400">{c.chat_type==="channel"?t("Subscribers","订阅人数"):t("Members","成员数")}</dt><dd className="tabular-nums">{memberCount.toLocaleString()}</dd></div>}
          </dl>
        </section>

        <section aria-label={t("Trade actions", "交易操作")} className="order-2 flex min-w-0 flex-col gap-2 md:col-start-1 md:row-start-2">
          {order ? <div role="status" className="space-y-2 text-sm text-zinc-300">
            <p>{t("Unpaid reservation created.", "已创建未付款预订。")}</p>
            <Link to="/channels/orders" className="text-sky-300 hover:underline">{t("View order", "查看订单")}</Link>
          </div> : enabled && !c.reserved ? <>
            <label className="block space-y-2 text-sm">
              <span className="text-zinc-300">{t("Recipient Telegram username", "接收者 Telegram 用户名")}</span>
              <input value={recipient} disabled={busy} maxLength={33} onChange={event => setRecipient(event.target.value)}
                placeholder="@username" className="w-full rounded-xl border border-white/15 bg-black/20 px-3 py-2.5 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"/>
            </label>
            {wallet.isWalletVerified ? <button type="button" disabled={busy || !/^@?[A-Za-z0-9_]{1,32}$/.test(recipient.trim())} onClick={() => void reserve(c)}
              className="min-h-11 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{t("Reserve (no payment)", "预订（不付款）")}</button>
            : <button type="button" disabled={wallet.connecting || wallet.verifying} onClick={() => void wallet.connectAndVerifyWallet()}
              className="min-h-11 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{t("Verify TON wallet", "验证 TON 钱包")}</button>}
          </> : <button type="button" disabled className="min-h-11 cursor-not-allowed rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white opacity-50">
            {c.reserved ? t("Reserved", "已预订") : t("Buy now — unavailable", "立即购买 · 暂未开放")}
          </button>}
          <p role="status" className="text-xs leading-5 text-amber-200">{t("Payment and delivery are disabled. Do not transfer funds or ownership.", "付款和交付暂未开放，请勿转账或转移所有权。")}</p>
          <button type="button" onClick={() => void copyLink()} className="self-center text-xs text-zinc-400 hover:text-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">{copied ? t("Link copied", "链接已复制") : t("Share", "分享")}</button>
        </section>

        <div className="order-4 min-w-0 space-y-1 px-1 text-xs leading-5 text-zinc-400 md:col-start-2 md:row-start-2">
          <p>{t("The observer may suspend this listing if chat ownership or required Bot permissions are lost. Verification is not a payment guarantee.", "失去频道所有权或必要的 Bot 权限时，观察器可能暂停挂牌。确权核验不等于付款担保。")}</p>
          {info?.fetched_at&&Number.isFinite(Date.parse(info.fetched_at))&&<p>{t("Public information updated","公开资料更新时间")}: {new Date(info.fetched_at).toLocaleString()}</p>}
        </div>
      </div>

      {typeof info?.description==="string"&&info.description.trim()&&<section className={panel}><h2 className="mb-2 text-sm font-semibold">{t("Description","简介")}</h2><p dir="auto" className="whitespace-pre-wrap break-words text-sm text-zinc-300">{info.description}</p></section>}
      <section aria-label={t("Ownership history", "所有权历史")} className="space-y-2">
        <h2 className="text-base font-semibold text-white">{t("Verified marketplace history", "本站可信交易历史")}</h2>
        <p className={panel + " text-xs leading-5 text-zinc-400"}>{t("Verified transaction history is not currently available for this off-chain asset. No on-chain NFT ownership history is implied.", "此未上链资产目前没有可供展示的本站可信成交历史，不代表存在 NFT 链上持有历史。")}</p>
      </section>
    </>}
  </section>
}
