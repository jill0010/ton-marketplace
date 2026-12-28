import { walletText } from "../lib/walletAttempt"
import {AssetsIntro} from "../components/AssetsIntro"
import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { useTonConnectUI, useTonWallet } from "@tonconnect/ui-react"
import { Address } from "@ton/core"
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet"
import { useNftListing, type ListingNftAsset, type CompletedListing } from "../hooks/useNftListing"
import { anonymousSupabase, ensureAnonymousSession } from "../lib/supabase"
import { useLanguage } from "../lib/useLanguage"
import { AuctionDraftDialog } from "./AuctionPage"
import { GramTokenMark } from "../components/GramTokenMark"
import {getV4MainnetBinding} from "../../supabase/functions/_shared/marketplace-v4-release.ts"
import {usdtMicros,quoteAnchorNano,nanoToTon,SALE_DURATION_OPTIONS,saleExpiryFromDuration,type UnifiedSaleTerms} from "../../supabase/functions/_shared/marketplace-v4-sale-terms.ts"
import { invalidateListedProductsCache } from "../services/products"

type AssetType = "username" | "phone_number" | "gift"
type NftAsset = ListingNftAsset


const ASSET_CACHE_TTL_MS = 10 * 60_000
const ASSET_CACHE_FRESH_MS = 30_000

type CachedAssets = { savedAt: number; items: NftAsset[]; truncated: boolean }

function readAssetCache(walletAddress: string): CachedAssets | null {
  try {
    const raw = sessionStorage.getItem(`ton-marketplace:wallet-assets:v2:${walletAddress.toLowerCase()}`)
    if (!raw) return null
    const cached = JSON.parse(raw) as CachedAssets
    if (!Array.isArray(cached.items) || typeof cached.savedAt !== "number") return null
    if (Date.now() - cached.savedAt > ASSET_CACHE_TTL_MS) return null
    return cached
  } catch {
    return null
  }
}

function writeAssetCache(walletAddress: string, items: NftAsset[], truncated: boolean) {
  try {
    sessionStorage.setItem(
      `ton-marketplace:wallet-assets:v2:${walletAddress.toLowerCase()}`,
      JSON.stringify({ savedAt: Date.now(), items, truncated } satisfies CachedAssets),
    )
  } catch {
    // Storage can be unavailable or full; live wallet reads must still work.
  }
}

export function AssetsPage() {
  const { t, language } = useLanguage()
  const navigate = useNavigate()
  const { walletAddress, isWalletVerified, connecting, verifying, connectAndVerifyWallet, proofMessage } = useVerifiedTonWallet()
  const wallet = useTonWallet()
  const [tonConnectUI] = useTonConnectUI()
  const [searchParams, setSearchParams] = useSearchParams()
  const [assets, setAssets] = useState<NftAsset[]>([])
  const assetReadRef = useRef(0)
  const activeReadRef = useRef<{ key: string; id: number } | null>(null)
  const [assetsRefreshing, setAssetsRefreshing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [truncated, setTruncated] = useState(false)
  const [partial, setPartial] = useState(false)
  const [authorizationUnavailable, setAuthorizationUnavailable] = useState(false)
  const [mode, setMode] = useState<"sale" | null>(null)
  const [selected, setSelected] = useState<NftAsset | null>(null)
  const [auctionAsset,setAuctionAsset]=useState<NftAsset|null>(null)
  useEffect(()=>{setAuctionAsset(null)},[wallet?.account.address,wallet?.account.chain])
  const [salePrice, setSalePrice] = useState("")
  const unifiedEnabled=!!getV4MainnetBinding()
  const [denomination,setDenomination]=useState<"TON"|"USDT">("TON")
  const [duration,setDuration]=useState("0")
  const [negotiate,setNegotiate]=useState(false),[telegramContact,setTelegramContact]=useState("")
  const consentRef=useRef<{asset:string;seller:string;contact:string}|null>(null)
  const [rate,setRate]=useState<{micros:string;expiry:number}|null>(null)
  const [clock,setClock]=useState(Date.now())
  const [registeredPrice, setRegisteredPrice] = useState<string | null>(null)
  const [notice, setNotice] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [checkingSession, setCheckingSession] = useState(false)
  const intentRef = useRef<{ asset: NftAsset; price: string; seller: string; expires: number; awaitingProof: boolean; sawUnverified: boolean; terms?:UnifiedSaleTerms } | null>(null)
  const { feedback, title, publishing, walletConfirmation, publishError, listingMessage, registrationStatus, pendingListing: activeListing, getPendingListing, getRecoverableAssets, handlePublish, continueListing, resetListingFeedback, retryCustodyAvailable, stopListing } = useNftListing(finishListing)

  const resumedWallet = useRef<string | null>(null)
  // Restore one interrupted custody/sync attempt automatically after a reload.
  // This path is read-only with respect to wallets: never request a signature.
  useEffect(() => {
    if (!walletAddress || !isWalletVerified || !wallet || wallet.account.chain !== "-239") return
    const seller = wallet.account.address
    if (resumedWallet.current === seller) return
    const timer = window.setTimeout(() => {
      if (publishing || confirming || mode) return
      resumedWallet.current = seller
      try {
        const unresolved = getRecoverableAssets(seller).map(asset => getPendingListing(seller, asset.address))
          .filter(pending => pending && (pending.transferAttemptedAt || pending.step === "sync"))
        if (unresolved.length !== 1 || !unresolved[0]) return
        const pending = unresolved[0]
        setSelected(pending.asset)
        setSalePrice(pending.price)
        setMode("sale")
        setConfirming(true)
        void continueListing(pending, false, true)
      } catch { /* malformed local records never authorize a wallet request */ }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [walletAddress, isWalletVerified, wallet?.account.address, wallet?.account.chain, publishing, confirming, mode])

  async function finishListing(listing: CompletedListing) {
    const consent=consentRef.current;consentRef.current=null;
    let contactUnsaved=false;
    if(consent){try{
      if(!Address.parse(consent.asset).equals(Address.parse(listing.assetAddress))||!Address.parse(consent.seller).equals(Address.parse(listing.sellerWallet))||!tonConnectUI.wallet||!Address.parse(tonConnectUI.wallet.account.address).equals(Address.parse(consent.seller)))throw Error("Consent identity changed");
      const {data,error}=await anonymousSupabase.functions.invoke("v4-negotiation",{body:{action:"seller-set",product_id:listing.productId,enabled:true,contact:consent.contact}});
      if(error||data?.success!==true)throw Error("Contact not saved");
    }catch{contactUnsaved=true;}}
    // Do not wait for the wallet inventory API after a verified publication.
    // Prevent a stale inventory response from restoring the sold/listed NFT.
    assetReadRef.current++
    activeReadRef.current = null
    try {
      if (walletAddress) sessionStorage.removeItem(`ton-marketplace:wallet-assets:v2:${walletAddress.toLowerCase()}`)
    } catch { /* optional cache */ }
    invalidateListedProductsCache()
    setAssets(items => items.filter(item => !Address.parse(item.address).equals(Address.parse(listing.assetAddress))))
    intentRef.current = null
    setCheckingSession(false)
    setConfirming(false)
    setMode(null)
    setSelected(null)
    navigate("/product/" + listing.productId+(contactUnsaved?"?negotiation=unsaved":""))
  }

  const selectedType = searchParams.get("type")
  const filteredAssets = useMemo(
    () => {
      const visible = [...assets]
      if (wallet?.account.address) for (const asset of getRecoverableAssets(wallet.account.address)) {
        if (!visible.some(a => Address.parse(a.address).equals(Address.parse(asset.address)))) visible.push(asset)
      }
      return visible.filter((asset) =>
      selectedType === "phone_number" || selectedType === "gift" || selectedType === "username"
        ? asset.type === selectedType
        : true
      )
    },
    [assets, selectedType, wallet?.account.address, activeListing],
  )

  async function loadAssets(force = false) {
    const connected = tonConnectUI.wallet;
    if (!walletAddress || !connected || connected.account.chain !== "-239") {
      assetReadRef.current++;
      activeReadRef.current = null;
      setAssets([]);
      setTruncated(false);
      setPartial(false);
      setAuthorizationUnavailable(false);
      setLoading(false);
      setAssetsRefreshing(false);
      return;
    }
    const address = walletAddress;
    const rawAddress = connected.account.address;
    const key = rawAddress + ":" + connected.account.chain;
    if (activeReadRef.current?.key === key && !force) return;
    const id = ++assetReadRef.current;
    activeReadRef.current = { key, id };
    const current = () => id === assetReadRef.current &&
      tonConnectUI.wallet?.account.address === rawAddress &&
      tonConnectUI.wallet?.account.chain === "-239";
    const cached = readAssetCache(address);
    if (cached) {
      setAssets(cached.items);
      setTruncated(cached.truncated);
      setPartial(false);
      setAuthorizationUnavailable(false);
    } else if (!force) {
      setAssets([]);
      setTruncated(false);
      setPartial(false);
      setAuthorizationUnavailable(false);
    }
    setError("");
    if (!force && cached && Date.now() - cached.savedAt <= ASSET_CACHE_FRESH_MS) {
      setLoading(false);
      setAssetsRefreshing(false);
      activeReadRef.current = null;
      return;
    }
    setLoading(!cached && !force);
    setAssetsRefreshing(true);
    try {
      await ensureAnonymousSession();
      if (!current()) return;
      const { data, error: invokeError } = await anonymousSupabase.functions.invoke(
        "nft-wallet-assets",
        { body: { wallet_address: address } },
      );
      if (!current()) return;
      if (invokeError) throw new Error(invokeError.message || "读取钱包资产失败");
      if (data?.success !== true || !Array.isArray(data.items)) {
        throw new Error(typeof data?.error === "string" ? data.error : "钱包资产返回格式错误");
      }
      const valid = data.items.filter((item: NftAsset) =>
        typeof item.address === "string" &&
        typeof item.collection_address === "string" &&
        typeof item.item_index === "string" && /^\d+$/.test(item.item_index) &&
        ["username", "phone_number", "gift"].includes(item.type)
      );
      // Distinguish actual pagination limits from temporary upstream failures.
      // Never cache incomplete or authorization-unavailable snapshots.
      setAssets(valid);
      setTruncated(data.truncated === true);
      setPartial(data.partial === true);
      setAuthorizationUnavailable(data.authorization_unavailable === true);
      if(data.partial!==true && data.truncated!==true && data.authorization_unavailable!==true)
        writeAssetCache(address, valid, false);
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : "读取钱包资产失败");
    } finally {
      if (current()) {
        setLoading(false);
        setAssetsRefreshing(false);
        activeReadRef.current = null;
      }
    }
  }

  useEffect(() => {
    void loadAssets();
    return () => { assetReadRef.current++; activeReadRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, wallet?.account.chain]);

  function openListing(asset: NftAsset) {
    if (publishing || confirming) return
    setSelected(asset)
    setMode("sale")
    setNotice("")
    setRegisteredPrice(null)
    setDenomination("TON");setDuration("0");setRate(null)
    setNegotiate(false);setTelegramContact("");consentRef.current=null
    resetListingFeedback()
    try {
      const pending = wallet?.account.address ? getPendingListing(wallet.account.address, asset.address) : null
      setRegisteredPrice(pending?.price ?? null)
      setSalePrice(pending?.price ?? "")
    } catch (cause) { setSalePrice(""); setNotice(cause instanceof Error ? cause.message : "Unable to read listing state.") }
  }

  const validAmount = (value: string) => /^\d+(\.\d{1,9})?$/.test(value) && Number(value) > 0

  const canListSelected = selected?.collection_authorized === true
  useEffect(()=>{
    if(!mode||!unifiedEnabled||denomination!=="USDT"||registeredPrice!==null)return;
    let cancelled=false;
    async function refresh(){try{
      const binding=getV4MainnetBinding();
      const {data,error}=await anonymousSupabase.functions.invoke("marketplace-v2-state",{body:{action:"v4-unified-rate"}});
      if(!binding||error||data?.success!==true||data.unified_protocol!==1||data.network_global_id!==-239||!Address.parse(data.marketplace_address).equals(Address.parse(binding.marketplace))||typeof data.rate_micros!=="string"||!Number.isSafeInteger(data.expires_at))throw Error("Rate unavailable");
      if(!cancelled)setRate({micros:data.rate_micros,expiry:data.expires_at});
    }catch{if(!cancelled)setRate(null)}}
    setClock(Date.now());void refresh();
    const poll=setInterval(()=>void refresh(),30000),tick=setInterval(()=>setClock(Date.now()),1000);
    return()=>{cancelled=true;clearInterval(poll);clearInterval(tick)};
  },[mode,unifiedEnabled,denomination,registeredPrice])
  let tonPrice=salePrice
  if(denomination==="USDT"){try{tonPrice=rate&&rate.expiry>clock/1000+30?nanoToTon(quoteAnchorNano(usdtMicros(salePrice),rate.micros)):""}catch{tonPrice=""}}
  const salePriceValid = validAmount(tonPrice) && Number(tonPrice) <= 1000000000

  function closeSale() {
    resumedWallet.current = wallet?.account.address ?? null
    if (publishing) stopListing()
    intentRef.current = null
    setConfirming(false)
    setCheckingSession(false)
    setMode(null)
  }

  useEffect(() => {
    if (!mode) return
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") closeSale()
    }
    document.addEventListener("keydown", handleEscape)
    return () => document.removeEventListener("keydown", handleEscape)
  }, [mode, publishing])

  function submitListingIntent() {
    if (!selected || !mode) return
    if (!salePriceValid) {
      setNotice(t("Enter a valid sale price.", "请输入有效的出售价格。"))
      return
    }
    // Do not send an NFT to a manually entered address. The production
    // listing page obtains the live Marketplace/Escrow binding and requires
    // an authenticated on-chain escrow registration before any transfer.
    if (selected.collection_authorized !== true) {
      setNotice(t(
        "Only approved official Telegram collectible collections may be listed.",
        "仅允许已授权的官方 Telegram 收藏品集合上架。",
      ))
      return
    }
    if (!walletAddress || wallet?.account.chain !== "-239") {
      setNotice(t("Connect a TON Mainnet wallet before publishing.", "请先连接 TON 主网钱包后再上架。"))
      return
    }
    const terms=unifiedEnabled&&registeredPrice===null?{expiresAt:saleExpiryFromDuration(Number(duration),Math.floor(Date.now()/1000)),anchorMicros:denomination==="USDT"?usdtMicros(salePrice):"0"}:undefined
    if(unifiedEnabled&&negotiate&&!/^@?[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/.test(telegramContact.trim())){setNotice(t("Enter a valid Telegram username.","请输入有效的 Telegram 用户名。"));return;}
    consentRef.current=unifiedEnabled&&negotiate?{asset:selected.address,seller:wallet.account.address,contact:telegramContact.trim()}:null;
    void beginListing(selected, tonPrice.trim(), wallet.account.address,terms)
  }

  async function beginListing(asset: NftAsset, price: string, seller: string,terms?:UnifiedSaleTerms) {
    if (publishing || confirming || connecting || verifying || intentRef.current) return
    setNotice("")
    resetListingFeedback()
    setConfirming(true)
    setCheckingSession(true)
    const intent = { asset, price, seller, terms, expires: Date.now() + 300000, awaitingProof: false, sawUnverified: false }
    intentRef.current = intent
    try {
      // Check the authoritative session before opening any funded wallet request.
      await ensureAnonymousSession()
      const { data, error } = await anonymousSupabase.functions.invoke("ton-proof-status", { body: {} })
      if (intentRef.current !== intent) return
      if (error || data?.success !== true) throw new Error(t("Unable to restore wallet session. No transaction was sent.", "无法恢复钱包会话，未发送交易。"))
      if (tonConnectUI.wallet?.account.address !== seller || tonConnectUI.wallet?.account.chain !== "-239") {
        throw new Error(t("Wallet changed. No transaction was sent.", "钱包已变化，未发送交易。"))
      }
      if (isWalletVerified && data.verified === true && data.address === seller && data.network === "-239") {
        intentRef.current = null
        setCheckingSession(false)
        void handlePublish(asset, price,"",terms)
        return
      }
      intent.awaitingProof = true
      intent.sawUnverified = !isWalletVerified
      setCheckingSession(false)
      await connectAndVerifyWallet(true)
    } catch (cause) {
      if (intentRef.current !== intent) return
      intentRef.current = null
      setNotice(cause instanceof Error ? cause.message : t("Unable to prepare listing.", "无法准备上架。"))
      setCheckingSession(false)
    }
  }

  useEffect(() => {
    const intent = intentRef.current
    if (!intent || !intent.awaitingProof) return
    if (!isWalletVerified) { intent.sawUnverified = true; return }
    if (!intent.sawUnverified || !wallet) return
    intentRef.current = null
    if (Date.now() > intent.expires || wallet.account.address !== intent.seller || wallet.account.chain !== "-239") {
      setNotice(t("Wallet or listing authorization changed. Start again.", "钱包或上架授权已变化，请重新操作。"))
      return
    }
    try {
      void handlePublish(intent.asset, intent.price,"",intent.terms)
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Unable to read listing state.") }
  }, [isWalletVerified, wallet, activeListing])

  function typeLabel(type: AssetType) {
    if (type === "username") return t("Usernames", "用户名")
    if (type === "phone_number") return t("Collectible Numbers", "收藏号码")
    return t("Gifts", "礼物")
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <AssetsIntro connected={!!walletAddress} connect={()=>void connectAndVerifyWallet()} busy={connecting||verifying}>
        {walletAddress && (
          <button type="button" onClick={() => void loadAssets(true)} disabled={assetsRefreshing} className="rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 hover:bg-white/5 disabled:opacity-50">
            {assetsRefreshing ? t("Refreshing…", "正在刷新…") : t("Refresh assets", "刷新资产")}
          </button>
        )}
      </AssetsIntro>

      {walletAddress && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:max-w-xl">
            {([
              ["username", t("Usernames", "用户名")],
              ["phone_number", t("Collectible Numbers", "收藏号码")],
              ["gift", t("Gifts", "礼物")],
            ] as const).map(([type, label]) => (
              <button key={type} type="button" onClick={() => setSearchParams(type === selectedType ? {} : { type })} className={`rounded-xl border px-3 py-3 text-sm transition ${selectedType === type ? "border-sky-400 bg-sky-400/10 text-white" : "border-white/10 bg-white/[0.02] text-zinc-400 hover:border-white/25"}`}>
                {label}
                <span className="ml-2 text-xs text-zinc-500">{(partial || truncated) && assets.filter((asset) => asset.type === type).length === 0 ? "—" : assets.filter((asset) => asset.type === type).length}</span>
              </button>
            ))}
          </div>

          {truncated && <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-200">{t("The wallet asset list reached the retrieval limit and may be incomplete.", "钱包资产数量达到读取上限，当前列表可能不完整。")}</p>}
          {partial && <p role="status" className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-200">{t("Some assets could not be verified temporarily. Refresh assets to retry.", "部分资产暂时无法核验，请刷新资产重试。")}</p>}
          {authorizationUnavailable && <p role="status" className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-200">{t("Mainnet authorization is temporarily unavailable. Refresh before selling.", "主网授权状态暂时无法读取，请刷新后再出售。")}</p>}
          {loading && <p className="text-sm text-zinc-400">{t("Loading wallet assets…", "正在读取钱包资产…")}</p>}
          {error && <p className="rounded-xl border border-red-500/20 p-4 text-sm text-red-300">{error}</p>}
          {!loading && !error && !partial && !truncated && filteredAssets.length === 0 && (
            <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-zinc-400">
              {t("No eligible assets found in this category.", "此分类中没有找到符合条件的资产。")}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredAssets.map((asset) => (
              <article key={asset.address} className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
                <div className="aspect-square bg-black/20">
                  {asset.image_url ? <img src={asset.image_url} alt={asset.name} loading="lazy" decoding="async" className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center text-sm text-zinc-500">TON NFT</div>}
                </div>
                <div className="space-y-3 p-4">
                  <div>
                    <p className="text-xs text-sky-300">{typeLabel(asset.type)}</p>
                    <h2 className="mt-1 break-words font-semibold text-white">{asset.name}</h2>
                    {asset.verification_status === "authorization_unavailable" && <p className="text-xs text-amber-300">{t("Authorization temporarily unavailable.", "授权状态暂时无法读取。")}</p>}
                    {asset.verification_status === "collection_pending" && <p className="text-xs text-amber-300">{t("Mainnet collection authorization is pending.", "主网集合托管授权待完成。")}</p>}
                    {asset.verification_status === "discovered_unverified" && <p className="text-xs text-amber-300">{t("Discovered gift — collection verification pending; not eligible for custody.", "已发现礼物 — 集合真实性待核验，暂不可托管。")}</p>}
                    <p className="mt-1 break-all text-[11px] text-zinc-500">{asset.address}</p>
                  </div>
                  <button type="button" onClick={() => openListing(asset)} className="w-full rounded-xl border border-[#228bdc] bg-[#228bdc] px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1978c2] hover:border-[#1978c2]">
                    {(asset.collection_authorized === true) ? t("Sell", "出售") : t("View listing availability", "查看上架支持情况")}
                  </button>
                  {asset.collection_authorized===true&&<button type="button" disabled={publishing||confirming||!!mode} onClick={()=>setAuctionAsset(asset)} className="w-full rounded-xl border border-sky-500/40 px-3 py-2.5 text-sm font-semibold text-sky-300 disabled:opacity-40">{t("List for Auction","拍卖上架")}</button>}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <p className="text-xs text-zinc-500">{t("Wallet discovery is separate from custody authorization. Discovered gifts may require further verification.", "钱包资产发现与托管授权独立，自动发现的礼物可能仍需真实性核验。")} <Link to="/" className="text-sky-400 hover:underline">{t("Back to marketplace", "返回商城")}</Link></p>

      {auctionAsset&&<AuctionDraftDialog asset={auctionAsset} onClose={()=>setAuctionAsset(null)}/>}
      {selected && mode && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeSale() }}>
          {confirming ? (
            <section role="dialog" aria-modal="true" aria-labelledby="wallet-confirmation-title" className="relative flex max-h-[92dvh] overflow-y-auto min-h-[278px] w-full max-w-[416px] flex-col items-center justify-center rounded-2xl border border-white/[0.04] bg-[#222c35] px-8 pb-8 pt-14 text-center shadow-2xl">
              <button type="button" onClick={closeSale} aria-label={t("Close", "关闭")} className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-[#35414c] text-[23px] font-normal leading-none text-white hover:bg-[#46535e]">×</button>
              {title && !walletConfirmation ? <div aria-hidden="true" className="mb-5 grid h-14 w-14 place-items-center rounded-full bg-[#314456] text-[#83ceff]">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {feedback==="cancelled"||feedback==="stopped"?<path d="M5 8h9a6 6 0 0 1 0 12h-2M9 3 4 8l5 5"/>:feedback==="expired"?<path d="M4 13l5 5L20 6"/>:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>}
                </svg>
              </div> : <div className="relative mb-5 flex h-[86px] w-[86px] shrink-0 items-center justify-center rounded-[23px] bg-[#18242e] p-[5px]">
                {(publishing || checkingSession || connecting || verifying) && <span aria-hidden="true" className="absolute inset-0 animate-spin rounded-[23px] border-[3px] border-[#344c62] border-r-[#60a5fa] motion-reduce:animate-none" />}
                {wallet && "imageUrl" in wallet && typeof wallet.imageUrl === "string" && wallet.imageUrl.startsWith("https://") ? (
                  <img alt="" src={wallet.imageUrl} className="relative h-[76px] w-[76px] rounded-[19px] object-cover" />
                ) : (
                  <div className="relative flex h-[76px] w-[76px] items-center justify-center rounded-[19px] bg-gradient-to-b from-[#101822] to-[#2449a5]"><svg viewBox="0 0 48 48" className="h-12 w-12" aria-hidden="true"><path d="M4 15 24 5l20 10-20 29z" fill="white"/><path d="m4 15 20 10 20-10M24 25v19" stroke="#101822" strokeWidth="2" fill="none"/></svg></div>
                )}
              </div>}
              <h2 aria-live="polite" id="wallet-confirmation-title" className="max-w-[300px] text-[22px] font-bold leading-[1.25] tracking-[-0.025em] text-white">{walletConfirmation ? t("Confirm the transaction in your wallet", "请在钱包中确认交易") : checkingSession ? t("Preparing listing", "正在准备上架") : intentRef.current ? t("Confirm wallet connection", "请在钱包中确认连接") : title ? title : publishing ? (activeListing?.step==="sync"?t("Synchronizing your listing","正在同步商品"):walletText(language,"review")) : publishError || notice ? (activeListing?.step==="sync"?t("Product synchronization pending","商品同步待完成"):t("Listing needs attention", "上架需要处理")) : activeListing && selected && Address.parse(activeListing.asset.address).equals(Address.parse(selected.address)) ? t("Listing pending", "等待上架") : listingMessage ? t("NFT listed", "NFT 已上架") : t("Preparing listing", "正在准备上架")}</h2>
              <p className="mt-2 text-[15px] leading-5 text-[#8e9aa6]">{walletConfirmation ? t("It will only take a moment.", "请在钱包完成确认。") : selected.name + " · " + salePrice + " TON"}</p>
              {(feedback==="cancelled"||feedback==="expired")&&<button type="button" onClick={closeSale} className="mt-5 min-h-11 w-full rounded-lg bg-[#4488cd] font-semibold text-white">{walletText(language,"done")}</button>}
              {!title && !walletConfirmation && <p role="status" className="mt-2 max-w-[340px] text-sm leading-5 text-[#9da9b4]">{publishError || notice || (checkingSession ? t("Restoring wallet session…", "正在恢复钱包会话……") : intentRef.current ? proofMessage : registrationStatus || listingMessage)}</p>}
              {!publishing && !checkingSession && !connecting && !verifying && activeListing && activeListing.sellerWallet===wallet?.account.address && selected && (activeListing.chainVersion==="v4-mainnet"||activeListing.price === salePrice.trim()) && Address.parse(activeListing.asset.address).equals(Address.parse(selected.address)) && (
                <div className="mt-5 w-full space-y-2">
                  {retryCustodyAvailable && <p className="text-xs leading-4 text-[#9da9b4]">{t("A new custody request may incur network fees. The listing registration will not be repeated.", "重新发起托管可能产生网络费用，不会重复支付上架登记款。")}</p>}
                  {retryCustodyAvailable && <button type="button" onClick={()=>void continueListing(activeListing,true,false)} className="min-h-11 w-full rounded-lg bg-[#4488cd] p-2 text-sm font-semibold text-white">{walletText(language,"resume")}</button>}
                  {feedback==="ready" && <button type="button" onClick={()=>void continueListing(activeListing,false,false)} className="min-h-11 w-full rounded-lg bg-[#4488cd] p-2 text-sm font-semibold text-white">{walletText(language,"sync")}</button>}
                  <button type="button" onClick={() => void continueListing(activeListing,false,true)} className="min-h-11 w-full rounded-lg bg-[#314456] p-2 text-sm font-semibold text-sky-200">{walletText(language,"query")}</button>
                </div>
              )}
            </section>
          ) : (
          <section role="dialog" aria-modal="true" aria-labelledby="asset-listing-title" className="w-full max-w-[400px] rounded-xl bg-[#1c2025] px-6 pb-6 pt-7 shadow-2xl sm:px-6">
            <button type="button" onClick={() => setMode(null)} aria-label={t("Close", "关闭")} className="sr-only focus:not-sr-only focus:mb-2 focus:rounded-md focus:px-2 focus:py-1 focus:text-white">{t("Close", "关闭")}</button>
            <div className="text-center">
              <h2 id="asset-listing-title" className="break-words text-[28px] font-bold leading-tight tracking-[-0.025em] text-white">{selected.name}</h2>
              <p className="mt-2 text-sm text-[#8e99a5]">{canListSelected
                ? selected.type === "username"
                  ? t("Sell username on Freegment", "在 Freegment 出售用户名")
                  : selected.type === "phone_number" ? t("Sell collectible number", "出售收藏号码") : t("Sell collectible gift", "出售收藏礼物")
                : t("Listing not supported yet", "当前尚不支持上架")}</p>
            </div>

            {canListSelected ? (
              <form className="mt-8" onSubmit={(event) => { event.preventDefault(); submitListingIntent() }}>
                {unifiedEnabled&&registeredPrice===null&&<div className="mb-4 space-y-3">
                  <label className="block text-sm text-white">{t("Pricing currency","定价方式")}<select value={denomination} onChange={e=>{setDenomination(e.target.value==="USDT"?"USDT":"TON");setSalePrice("");setRate(null)}} className="mt-1 w-full rounded-lg bg-[#262e36] p-3 text-white"><option value="TON">TON</option><option value="USDT">{t("USDT anchor","锚定 USDT")}</option></select></label>
                  <label className="block text-sm text-white">{t("Sale duration","出售期限")}<select value={duration} onChange={e=>setDuration(e.target.value)} className="mt-1 w-full rounded-lg bg-[#262e36] p-3 text-white">{SALE_DURATION_OPTIONS.map(o=><option key={o.seconds} value={String(o.seconds)}>{t(o.en,o.zh)}</option>)}</select></label>
                  {denomination==="USDT"&&<p className="text-sm text-zinc-300">{tonPrice?tonPrice+" TON":t("Waiting for live on-chain rate","等待有效链上汇率")}</p>}
                </div>}
                <label htmlFor="asset-sale-price" className="mb-2 block px-2 text-sm font-semibold text-white">{t("Sell price", "出售价格")}</label>
                <div className="flex min-h-[46px] items-center gap-3 rounded-lg bg-[#262e36] px-4 focus-within:ring-1 focus-within:ring-[#448bce]">
                  {denomination==="USDT"?<span className="text-emerald-300">USDT</span>:<GramTokenMark className="h-4 w-4" />}
                  <input id="asset-sale-price" autoFocus inputMode="decimal" aria-label={t("Sell price", "出售价格")+" ("+denomination+")"} value={salePrice} onChange={(event) => { setSalePrice(event.target.value); setNotice("") }} placeholder="0" className="min-w-0 flex-1 bg-transparent py-3 text-base font-medium text-white outline-none placeholder:text-[#75808d]" />
                </div>
                {unifiedEnabled&&registeredPrice===null&&<div className="mt-4 space-y-2 border-t border-white/10 pt-4">
                  <label className="flex items-center gap-2 text-sm text-white"><input type="checkbox" checked={negotiate} onChange={e=>setNegotiate(e.target.checked)}/>{t("Allow price negotiation","允许买家商议价格")}</label>
                  {negotiate&&<><label className="block text-sm text-white">{t("Telegram contact","Telegram 联系方式")}<input value={telegramContact} onChange={e=>setTelegramContact(e.target.value)} placeholder="@username" maxLength={33} className="mt-1 w-full rounded-lg bg-[#262e36] p-3"/></label><p className="text-xs text-zinc-400">{t("Saved privately after listing. The 1 TON unlock fee belongs to the platform. If the page closes before saving, set it on the listing detail page.","上架完成后私有保存，1 TON 解锁费用归平台。若保存前关闭页面，可在商品详情中重新设置。")}</p></>}
                </div>}
                {registeredPrice !== null && <p className="mt-3 text-xs leading-5 text-[#a4b0bc]">{t("An earlier request exists. Selling checks it automatically; if it can be safely replaced, a new listing fee may apply. A confirmed listing retains its original price.", "存在旧上架请求，出售时将自动核验。若可安全替换，重新上架可能产生新费用；已确认登记保留原售价。")}</p>}
                {notice && <p role="alert" className="mt-3 text-sm text-red-300">{notice}</p>}
                <button type="submit" disabled={!salePriceValid || connecting || verifying || publishing} className="mt-10 flex min-h-[50px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#4488cd] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#5197dc] disabled:cursor-not-allowed disabled:opacity-50">
                  <span>{salePriceValid ? t("Sell for", "出售") : t("Sell", "出售")}</span>
                  {salePriceValid && <><GramTokenMark className="h-4 w-4" /><span className="break-all">{tonPrice}</span><span className="sr-only">TON</span></>}
                </button>
              </form>
            ) : (
              <div className="mt-6 space-y-4">
                <p role="status" className="rounded-lg bg-[#262e36] p-3 text-sm leading-6 text-amber-100">{t("This asset type or collection is not currently authorized for custody. Do not manually transfer this NFT to the marketplace escrow.", "该资产类型或集合暂未获得托管授权，请勿手动将 NFT 转入商城托管地址。")}</p>
                <button type="button" onClick={() => setMode(null)} className="w-full rounded-lg bg-[#262e36] px-4 py-3 text-sm font-semibold text-white">{t("Close", "关闭")}</button>
              </div>
            )}
          </section>
          )}
        </div>
      )}
    </div>
  )
}
