import {AssetWatchLink} from "../components/AssetWatchLink"
import {useV4DisplayRate,productAnchor,displayProductPrice,anchorLabel} from "../hooks/useV4DisplayRate";
import {V4NegotiationBuyer} from "../components/V4NegotiationBuyer"
import {V4NegotiationSeller} from "../components/V4NegotiationSeller"
﻿import { useEffect, useRef, useState } from "react"
import { Address, Cell, beginCell, toNano } from "@ton/core"
import { readMarketplaceV3TestnetGetter, readV3TestnetMarketplaceEscrow, inspectV3TestnetNftCustody, inspectV3TestnetAssetProductBinding } from "../lib/marketplaceV3TestnetReadonly"
import { inspectMarketplaceV3TestnetProduct } from "../lib/marketplaceV3TestnetDiagnostics"
import { preflightMarketplaceV3TestnetPurchase } from "../lib/marketplaceV3Preflight"
import { buildMarketplaceV3TestnetWalletRequest } from "../lib/marketplaceV3TestnetPurchaseSubmit"
import { readV3MainnetProductOrder } from "../lib/marketplaceV3MainnetReadonly"
import { readMarketplaceV3MainnetGetter, readV3MainnetMarketplaceEscrow, readV3MainnetNftOwner } from "../lib/marketplaceV3MainnetListing"
import { buildMarketplaceV3MainnetWalletRequest, prepareMarketplaceV3MainnetQuote, buildMarketplaceV4MainnetWalletRequest } from "../lib/marketplaceV3MainnetPurchaseSubmit"
import { useTonAddress, useTonConnectUI } from "@tonconnect/ui-react"
import { useNavigate, useParams } from "react-router-dom"
import { getListedProductById, invalidateListedProductsCache, getCurrentUsernameListingId } from "../services/products"
import { normalizeListingUsername } from "../lib/username-listing-link"
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet"
import {useAuctionPageScope} from "../hooks/useAuctionPageScope"
import {fixedBuyerTarget,runFixedBuyerRequest,verifyBuyerPage,type BuyerListing} from "../lib/fixed-buyer-scope"
import { useLanguage } from "../lib/useLanguage"
import { formatTelegramNumber } from "../lib/formatTelegramNumber"
import { GramTokenMark } from "../components/GramTokenMark"
import {AdminSaleCountdown} from "../components/AdminSaleCountdown"
import { GiftDetailMedia, giftAnimationUrl } from "../components/GiftDetailMedia"
import { useGiftPublicDetails } from "../hooks/useGiftPublicDetails"
import { anonymousSupabase, ensureAnonymousSession, supabase } from "../lib/supabase"
import {
  PRODUCT_TYPE_LABELS,
  PRODUCT_TYPE_LABELS_ZH,
} from "../types/product"
import type { Product } from "../types/product"

type ManualCheckout = {
  orderId: string
  orderNo: string
  amount: string
  amountNano: string
  currency: string
  paymentAddress: string
  expiresAt: string
}

// Display helper only. Transaction amounts remain exact nanotons in the
// original TON Connect envelope and are never rounded for wallet submission.
function formatMainnetTon(nanotons: string): string {
  if (!/^(0|[1-9][0-9]*)$/.test(nanotons)) return "—"
  const amount = BigInt(nanotons)
  const fractional = (amount % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "")
  return (amount / 1_000_000_000n).toString() + (fractional ? "." + fractional : "")
}

// Native HTML dialog uses the page's theme and top layer, not a browser
// confirm prompt. Confirmation itself never submits a wallet transaction.
function DelistConfirmation({name,t,onCancel,onConfirm}:{name:string;t:(english:string,chinese:string)=>string;onCancel:()=>void;onConfirm:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const element=dialog.current
    if(!element)return
    element.showModal()
    return ()=>{if(element.open)element.close()}
  },[])
  return (
    <dialog ref={dialog} aria-labelledby="delist-dialog-title" aria-describedby="delist-dialog-description"
      onCancel={event=>{event.preventDefault();onCancel()}}
      onClick={event=>{if(event.target===event.currentTarget)onCancel()}}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[400px] rounded-2xl border border-white/10 bg-[#202930] p-0 text-white shadow-2xl backdrop:bg-black/75">
      <div className="space-y-5 p-6">
        <div className="space-y-2 text-center">
          <h2 id="delist-dialog-title" className="text-xl font-bold">{t("Delist NFT","下架 NFT")}</h2>
          <p className="break-words text-sm font-medium text-zinc-200">{name}</p>
          <p id="delist-dialog-description" className="text-sm leading-6 text-zinc-400">{t("Remove this listing and return the NFT to your wallet.","下架该商品并将 NFT 退回你的钱包。")}</p>
        </div>
        <div className="space-y-2 rounded-xl bg-black/20 p-4">
          <div className="flex items-center justify-between gap-3 text-sm"><span className="text-zinc-400">{t("Execution amount","附带执行金额")}</span><span className="flex items-center gap-1 font-semibold"><GramTokenMark className="h-4 w-4"/>0.2 GRAM</span></div>
          <p className="text-xs leading-5 text-zinc-400">{t("Paid by the seller. Network fees may apply. Unused execution funds are not automatically returned to the seller by the current contract.","由卖家承担，可能产生网络费用。当前合约不会自动向卖家退回未使用的执行资金。")}</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" autoFocus onClick={onCancel} className="rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold hover:bg-white/15">{t("Cancel","取消")}</button>
          <button type="button" onClick={onConfirm} className="rounded-xl bg-[#b74747] px-4 py-3 text-sm font-semibold text-white hover:bg-red-500">{t("Confirm delist","确认下架")}</button>
        </div>
      </div>
    </dialog>
  )
}

function AnchorPurchaseConfirmation({total,t,onCancel,onConfirm}:{total:string;t:(en:string,zh:string)=>string;onCancel:()=>void;onConfirm:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const element=dialog.current;if(!element)return;element.showModal();return()=>{if(element.open)element.close();};},[]);
 return <dialog ref={dialog} aria-labelledby="anchor-purchase-title" onCancel={e=>{e.preventDefault();onCancel();}} onClick={e=>{if(e.target===e.currentTarget)onCancel();}} className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-[400px] rounded-2xl border border-white/10 bg-[#202930] p-6 text-white shadow-2xl backdrop:bg-black/75">
 <h2 id="anchor-purchase-title" className="text-xl font-bold">{t("Confirm purchase quote","确认购买报价")}</h2>
 <p className="my-3 text-2xl font-bold">{total} GRAM</p>
 <p className="mb-4 text-sm text-zinc-300">{t("Includes 0.2 GRAM processing reserve. Wallet network fees may apply. Expired quotes cannot be paid.","包含 0.2 GRAM 执行预留金，钱包可能额外收取网络费。报价过期后无法付款。")}</p>
 <div className="grid grid-cols-2 gap-3"><button autoFocus type="button" onClick={onCancel} className="rounded-xl bg-white/10 p-3">{t("Cancel","取消")}</button><button type="button" onClick={onConfirm} className="rounded-xl bg-sky-600 p-3">{t("Confirm in wallet","前往钱包确认")}</button></div>
 </dialog>;
}
export function UsernameProductPage(){
 const {username}=useParams();
 const {t}=useLanguage();
 const navigate=useNavigate();
 const slug=normalizeListingUsername(username??"");
 const [result,setResult]=useState<{slug:string;id:string|null;error:boolean}|null>(null);
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  let alive=true;
  if(slug)void getCurrentUsernameListingId(slug).then(id=>{if(alive)setResult({slug,id,error:false})}).catch(()=>{if(alive)setResult({slug,id:null,error:true})});
  return()=>{alive=false};
 },[slug,retry]);
 if(slug&&result?.slug===slug&&result.id)return <ProductPage key={result.id} resolvedId={result.id}/>;
 if(slug&&result?.slug!==slug)return <div role="status" className="rounded-3xl border border-white/10 p-6 text-zinc-400">{t("Loading product details…","正在加载商品详情…")}</div>;
 return <section className="space-y-4 rounded-3xl border border-white/10 p-6">
  <h1 className="text-xl text-white">{result?.error?t("Unable to load product","读取商品失败"):t("No unique active listing","暂无唯一在售商品")}</h1>
  <p className="text-zinc-400">{t("This username may no longer be listed. Browse the marketplace for available products.","该用户名可能已下架或暂未出售，请返回商城查看在售商品。")}</p>
  {result?.error&&<button type="button" className="text-sky-300" onClick={()=>{setResult(null);setRetry(n=>n+1)}}>{t("Retry","重试")}</button>}
  <button type="button" className="block text-sky-300" onClick={()=>navigate("/")}>{t("Back to marketplace","返回商城")}</button>
 </section>;
}
export function ProductPage({resolvedId}:{resolvedId?:string}) {
  const { language, t } = useLanguage()
  // Translation refreshes must not restart the product data request.
  const productTranslation = useRef(t)
  productTranslation.current = t
  const [tonConnectUI] = useTonConnectUI()
  const walletAddress = useTonAddress()
  const { isWalletVerified, connectAndVerifyWallet } = useVerifiedTonWallet()
  const [anchorConfirmation,setAnchorConfirmation]=useState<{total:string}|null>(null)
  const anchorDecision=useRef<((accepted:boolean)=>void)|null>(null)
  function resolveAnchorConfirmation(accepted:boolean){const resolve=anchorDecision.current;anchorDecision.current=null;setAnchorConfirmation(null);resolve?.(accepted)}
  const [delistBusy,setDelistBusy] = useState(false)
  const [delistPending,setDelistPending] = useState(false)
  const [delistMessage,setDelistMessage] = useState("")
  const [delistConfirmation,setDelistConfirmation] = useState<{productId:string; seller:string}|null>(null)
  const delistInFlight = useRef(false)
  const delistWatchRef = useRef<() => Promise<void>>(async()=>{})
  const { id:routeId } = useParams()
  const id=resolvedId??routeId
  const navigate = useNavigate()
  const [product, setProduct] = useState<Product | null>(null)
  const normalizeBuyer=(address:string)=>Address.parse(address).toRawString();
  let buyerListing:BuyerListing|null=null,buyerWallet:string|null=null;
  try{
    if(product&&product.id===id&&product.deliveryMode==="escrow"&&isWalletVerified&&walletAddress&&tonConnectUI.wallet?.account.chain==="-239"){
      const m=product.productMetadata??{},v4=m.chain_version==="v4-mainnet"||m.v4_mainnet_product_id!=null;
      const chainId=m[v4?"v4_mainnet_product_id":"v3_mainnet_product_id"],contract=m[v4?"v4_mainnet_marketplace_address":"v3_mainnet_marketplace_address"];
      if((typeof chainId==="string"||typeof chainId==="number"&&Number.isSafeInteger(chainId))&&typeof contract==="string"&&product.nftItemAddress&&product.sellerWalletRaw&&product.marketplaceContractAddress&&normalizeBuyer(contract)===normalizeBuyer(product.marketplaceContractAddress)){
        buyerListing={uuid:product.id,version:v4?"v4-mainnet":"v3-mainnet",productId:String(chainId),marketplace:normalizeBuyer(contract),item:normalizeBuyer(product.nftItemAddress),seller:normalizeBuyer(product.sellerWalletRaw),kind:product.type,price:toNano(product.priceTonExact).toString(),anchor:String(m.v4_anchor_micros??"0")};
        buyerWallet=normalizeBuyer(walletAddress);
      }
    }
  }catch{/* invalid catalog binding remains closed */}
  const buyerPage=useAuctionPageScope(buyerWallet,buyerListing?fixedBuyerTarget(buyerListing):null);
  const readBuyerNative=async()=>{const r=await anonymousSupabase.auth.getSession();if(r.error)throw Error("Buyer session unavailable");return r.data.session};
  async function buyerRequest(epoch:number,endpoint:string,options:{body:Record<string,unknown>}){
    if(!buyerPage||!buyerListing)throw Error("Reopen verified buyer page");
    return runFixedBuyerRequest(buyerPage,buyerListing,endpoint,options.body,normalizeBuyer,readBuyerNative,()=>epoch===v3ObservationEpoch.current,Date.now,(body,token)=>anonymousSupabase.functions.invoke(endpoint,{body,headers:{Authorization:"Bearer "+token}}));
  }
  async function checkBuyerPage(epoch:number){
    if(!buyerPage||!buyerListing)throw Error("Reopen verified buyer page");
    await verifyBuyerPage(buyerPage,buyerListing,readBuyerNative,()=>epoch===v3ObservationEpoch.current,Date.now,async()=>undefined);
  }
  const anchor=productAnchor(product),displayRate=useV4DisplayRate(anchor!==null),displayPrice=product?displayProductPrice(product,displayRate):null
  const isSeller = (()=>{try{return Boolean(product?.sellerWalletRaw && walletAddress && tonConnectUI.wallet?.account.chain==="-239" && Address.parse(product.sellerWalletRaw).equals(Address.parse(walletAddress)))}catch{return false}})()
  const giftDetails = useGiftPublicDetails(product?.type === "gift" && product.id === id ? product.id : null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  function goBack() {
    // BrowserRouter stores its history index; a direct-entry page has no
    // earlier in-app entry. Do not redirect normal Back to /catalog.
    const index = window.history.state?.idx
    if (typeof index === "number" && index > 0) navigate(-1)
    else navigate(product ? `/?category=${product.type}` : "/", { replace: true })
  }

  useEffect(() => { window.scrollTo(0, 0) }, [id])
  const [checkout, setCheckout] = useState<ManualCheckout | null>(null)
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutMessage, setCheckoutMessage] = useState("")
  const [paymentVerified, setPaymentVerified] = useState(false)
  const [v3ReadBusy, setV3ReadBusy] = useState(false)
  const [v3ReadMessage, setV3ReadMessage] = useState("")
  const [v3PreflightBusy, setV3PreflightBusy] = useState(false)
  const [v3PreflightMessage, setV3PreflightMessage] = useState("")
  const [, setV3MainnetOrderBusy] = useState(false)
  const [v3MainnetOrderMessage, setV3MainnetOrderMessage] = useState("")
  const [v3MainnetOrderPhase, setV3MainnetOrderPhase] = useState<
    "waiting" | "payment" | "delivery" | "settlement" | "completed" | "attention" | null
  >(null)
  const [v3MainnetOrderWatching, setV3MainnetOrderWatching] = useState(false)
  const v3MainnetOrderInFlight = useRef(false)
  const v3MainnetRefresh = useRef<() => Promise<void>>(async () => {})
  const [v3MainnetQuoteBusy, setV3MainnetQuoteBusy] = useState(false)
  const [v3MainnetQuoteMessage, setV3MainnetQuoteMessage] = useState("")
  const [v3MainnetPrepared, setV3MainnetPrepared] = useState<{
    productId: string
    buyerAddress: string
    contractAddress: string
    priceNano: string
    reserveNano: string
    totalNano: string
    queryId: string
    expiresAt: number
  } | null>(null)
  const [v3OrderBusy, setV3OrderBusy] = useState(false)
  const [v3OrderMessage, setV3OrderMessage] = useState("")
  const v3ObservationEpoch = useRef(0)
  const v3PurchaseBusyRef = useRef(false)
  // Start disabled until the operator-controlled backend release gate confirms
  // production readiness. A browser-only setting can never authorize payment.
  const [v3MainnetCheckoutEnabled, setV3MainnetCheckoutEnabled] = useState(false)
  const [, setV3MainnetAcceptanceOnly] = useState(false)
  const [v3MainnetReleaseStatus, setV3MainnetReleaseStatus] = useState<"checking" | "available" | "disabled" | "unavailable">("checking")
  const [v3MainnetReleaseRefresh] = useState(0)
  const v3MainnetReleaseRef = useRef(false)
  // Staging-only. Even if the Vite flag is accidentally set in production,
  // the production hostname is not eligible for a wallet transaction.
  const v3TestnetCheckoutEnabled =
    import.meta.env.VITE_V3_TESTNET_CHECKOUT_ENABLED === "true" &&
    (window.location.hostname === "localhost" ||
     window.location.hostname === "127.0.0.1" ||
     (window.location.hostname.endsWith(".ton-marketplace-cvj.pages.dev") &&
      window.location.hostname !== "ton-marketplace-cvj.pages.dev"))


  useEffect(() => {
    let cancelled = false

    async function loadProduct() {
      setLoading(true)
      setError("")
      setProduct(null)

      try {
        if (!id) {
          setProduct(null)
          return
        }

        const result = await getListedProductById(id)

        if (!cancelled) {
          setProduct(result)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : productTranslation.current("Failed to load product details.", "读取商品详情失败，请稍后重试。")
          )
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadProduct()

    return () => {
      cancelled = true
    }
  }, [id])

  // S06: never carry a read-only Testnet preflight or order observation
  // across products or connected-wallet changes. A prior observation is
  // never permission to pay for a different listing or with another wallet.
  useEffect(() => {
    v3ObservationEpoch.current += 1
    setCheckout(null)
    setCheckoutMessage("")
    setPaymentVerified(false)
    setV3ReadMessage("")
    setV3PreflightMessage("")
    setV3OrderMessage("")
    setV3MainnetOrderMessage("")
    setV3MainnetOrderPhase(null)
    setV3MainnetOrderWatching(false)
    setV3MainnetQuoteMessage("")
    setV3MainnetPrepared(null)
    setDelistPending(false)
    setDelistMessage("")
    setDelistConfirmation(null)
    resolveAnchorConfirmation(false)
    return ()=>{const resolve=anchorDecision.current;anchorDecision.current=null;resolve?.(false)}
  }, [id, walletAddress, tonConnectUI.wallet?.account.chain,buyerPage])

  const isV4Listing = product?.productMetadata?.chain_version === "v4-mainnet" ||
    product?.productMetadata?.v4_mainnet_product_id != null

  // Re-read the server-controlled release when the operator approves Product 1.
  // The first response is not permanent: a currently open product page must
  // see a later scoped S09 release without requiring a wallet reconnect.
  // Refreshes are read-only; they never authorize payment on their own.
  useEffect(() => {
    let cancelled = false
    let inFlight = false
    v3MainnetReleaseRef.current = false
    setV3MainnetCheckoutEnabled(false)
    setV3MainnetAcceptanceOnly(false)
    setV3MainnetReleaseStatus("checking")

    async function checkMainnetRelease() {
      if (inFlight || cancelled) return
      if (isV4Listing) {
        setV3MainnetReleaseStatus("disabled")
        return
      }
      inFlight = true
      try {
        const chainProductId = String(product?.productMetadata?.v3_mainnet_product_id ?? "")
        const {data,error} = await supabase.functions.invoke("marketplace-v3-mainnet-readonly",{
          body:{method:"checkoutReleaseStatus",
            ...(chainProductId ? {product_id:chainProductId} : {})},
        })
        if (cancelled) return
        const validResponse = !error && data?.success === true &&
          data.network === "mainnet" && data.maySign === false && data.mayBroadcast === false
        const acceptanceOnly = validResponse && data.checkout_enabled === true &&
          data.release_scope === "s09_single_order" && chainProductId === "1"
        const publicRelease = validResponse && data.checkout_enabled === true &&
          data.release_scope === "public"
        const enabled = acceptanceOnly || publicRelease
        v3MainnetReleaseRef.current = enabled
        setV3MainnetCheckoutEnabled(enabled)
        setV3MainnetAcceptanceOnly(acceptanceOnly)
        setV3MainnetReleaseStatus(!validResponse ? "unavailable" :
          enabled ? "available" : "disabled")
      } catch {
        if (!cancelled) {
          v3MainnetReleaseRef.current = false
          setV3MainnetCheckoutEnabled(false)
          setV3MainnetAcceptanceOnly(false)
          setV3MainnetReleaseStatus("unavailable")
        }
      } finally {
        inFlight = false
      }
    }
    void checkMainnetRelease()
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void checkMainnetRelease()
    }, 30000)
    return () => {
      cancelled = true
      v3MainnetReleaseRef.current = false
      window.clearInterval(interval)
    }
  }, [id, walletAddress, tonConnectUI.wallet?.account.chain,
    product?.productMetadata?.v3_mainnet_product_id, v3MainnetReleaseRefresh, isV4Listing])

  async function startManualCheckout() {
    if (!product || product.status !== "listed" || checkoutBusy || checkout) return
    if (!walletAddress) {
      setCheckoutMessage("请先连接 TON 主网钱包。")
      await tonConnectUI.openModal()
      return
    }
    if (tonConnectUI.wallet?.account.chain !== "-239") {
      setCheckoutMessage("请将钱包切换到 TON 主网后再购买。")
      return
    }

    setCheckoutBusy(true)
    setCheckoutMessage("正在创建订单……")
    try {
      await ensureAnonymousSession()
      const { data, error } = await supabase.functions.invoke("create-manual-product-order", {
        body: { product_id: product.id },
      })
      if (error) throw new Error(error.message || "创建订单失败")
      if (data?.success !== true || typeof data.orderId !== "string" ||
          typeof data.orderNo !== "string" || typeof data.amountNano !== "string" ||
          typeof data.paymentAddress !== "string" || typeof data.expiresAt !== "string") {
        throw new Error(typeof data?.error === "string" ? data.error : "订单返回信息无效")
      }
      setCheckout({
        orderId: data.orderId,
        orderNo: data.orderNo,
        amount: String(data.amount),
        amountNano: data.amountNano,
        currency: String(data.currency),
        paymentAddress: data.paymentAddress,
        expiresAt: data.expiresAt,
      })
      setPaymentVerified(data.paymentVerified === true)
      setCheckoutMessage(data.paymentVerified === true
        ? "该订单已确认收款，正在等待管理员人工交付。"
        : "订单已创建，请在有效期内完成付款。")
    } catch (cause) {
      setCheckoutMessage(cause instanceof Error ? cause.message : "创建订单失败。")
    } finally {
      setCheckoutBusy(false)
    }
  }

  async function verifyManualPayment(orderId: string) {
    if (checkoutBusy) return
    setCheckoutBusy(true)
    setCheckoutMessage("正在 TON 主网核实付款……")
    try {
      await ensureAnonymousSession()
      const { data, error } = await supabase.functions.invoke("verify-manual-product-payment", {
        body: { order_id: orderId },
      })
      if (error) throw new Error(error.message || "付款核实请求失败")
      if (data?.success === true && data?.paymentVerified === true) {
        setPaymentVerified(true)
        setCheckoutMessage("付款已在 TON 主网确认。订单已进入管理员人工交付队列。")
      } else {
        throw new Error(typeof data?.error === "string" ? data.error : "暂未找到对应的链上付款，请稍后重试。")
      }
    } catch (cause) {
      setCheckoutMessage(cause instanceof Error ? cause.message : "付款核实失败。")
    } finally {
      setCheckoutBusy(false)
    }
  }

  async function payManualOrder() {
    if (!checkout || checkoutBusy || paymentVerified) return
    const wallet = tonConnectUI.wallet
    if (!wallet || wallet.account.chain !== "-239") {
      setCheckoutMessage("请先连接 TON 主网钱包。")
      return
    }
    setCheckoutBusy(true)
    setCheckoutMessage("请在钱包中确认付款……")
    try {
      const payload = beginCell().storeUint(0, 32).storeStringTail(checkout.orderNo).endCell().toBoc().toString("base64")
      await tonConnectUI.sendTransaction({
        validUntil: Math.floor(new Date(checkout.expiresAt).getTime() / 1000),
        network: "-239",
        from: wallet.account.address,
        messages: [{
          address: checkout.paymentAddress,
          amount: checkout.amountNano,
          payload,
        }],
      })
      setCheckoutMessage("钱包已提交付款，正在等待链上确认……")
      await new Promise((resolve) => window.setTimeout(resolve, 2500))
      setCheckoutBusy(false)
      await verifyManualPayment(checkout.orderId)
    } catch (cause) {
      setCheckoutMessage(cause instanceof Error ? cause.message : "无法提交付款。")
      setCheckoutBusy(false)
    }
  }

  async function readV3TestnetCustodyBinding() {
    if (v3ReadBusy || !product) return
    setV3ReadBusy(true)
    setV3ReadMessage("正在读取 V3 测试网链上商品及 NFT 托管状态……")
    try {
      const binding = await readV3TestnetMarketplaceEscrow()
      if (product.marketplaceContractAddress &&
          !Address.parse(product.marketplaceContractAddress).equals(Address.parse(binding.marketplaceAddress))) {
        throw new Error("数据库商品关联的合约与 V3 测试网合约不一致。")
      }
      const metadata = product.productMetadata ?? {}
      const nftAddress = typeof metadata.nft_item_address === "string"
        ? metadata.nft_item_address : null
      const chainProductId = metadata.v3_testnet_product_id
      if (!nftAddress || (typeof chainProductId !== "string" && typeof chainProductId !== "number")) {
        setV3ReadMessage(`已读取测试网 Marketplace 与 Escrow：${binding.marketplaceAddress} / ${binding.escrowAddress}。该商品尚未配置 V3 测试网 NFT 地址和链上商品编号，不能购买。`)
        return
      }
      if ((typeof chainProductId === "number" && !Number.isSafeInteger(chainProductId)) ||
          !/^[1-9][0-9]*$/.test(String(chainProductId))) {
        setV3ReadMessage("V3 链上商品编号无效，禁止付款。")
        return
      }
      const productId = BigInt(chainProductId)
      if (productId > 0xffff_ffff_ffff_ffffn) {
        setV3ReadMessage("V3 链上商品编号超出 uint64 范围，禁止付款。")
        return
      }
      const [custody, asset] = await Promise.all([
        inspectV3TestnetNftCustody(nftAddress, binding.escrowAddress),
        inspectV3TestnetAssetProductBinding(nftAddress, productId),
      ])
      if (!custody.custodyMatches || !asset.bindingMatches) {
        setV3ReadMessage("测试网 NFT 托管或 Marketplace 商品绑定不匹配，禁止付款。")
        return
      }
      const listing = await inspectMarketplaceV3TestnetProduct(productId)
      if (!Address.parse(listing.marketplaceAddress).equals(Address.parse(binding.marketplaceAddress)) ||
          listing.status !== 2n || listing.existingOrderId !== null ||
          listing.escrowId === null || listing.escrowId <= 0n ||
          !listing.escrowConfigured || !listing.treasuryConfigured ||
          !listing.coordinatorConfigured) {
        setV3ReadMessage("测试网商品未处于可售状态，或合约绑定不完整，禁止付款。")
        return
      }
      const productGetter = await readMarketplaceV3TestnetGetter("productV2", productId)
      if (!Address.parse(productGetter.contract_address).equals(Address.parse(listing.marketplaceAddress))) {
        setV3ReadMessage("链上商品详情合约地址不一致，禁止付款。")
        return
      }
      // TON Center may flatten a Tolk struct into ten TVM stack entries.
      // Preserve the same field order for flattened and nested representations.
      const productStack = productGetter.stack
      const nested = productStack.length === 1 ? productStack[0] as { type?: unknown; items?: unknown } : null
      const productFields = productStack.length === 11 && (productStack[10] as { type?: unknown } | undefined)?.type === "num" ? productStack.slice(0, 10) :
        productStack.length === 10 ? productStack :
        nested?.type === "tuple" && Array.isArray(nested.items) ? nested.items : null
      if (!productFields || productFields.length !== 10) {
        setV3ReadMessage("链上商品结构尚不支持可信解码，禁止付款。")
        return
      }
      const entry = { items: productFields }
      const nftEntry = entry.items[2] as { type?: unknown; cell?: unknown; value?: unknown } | null
      const nftBoc = typeof nftEntry?.cell === "string" ? nftEntry.cell :
        typeof nftEntry?.value === "string" ? nftEntry.value : null
      if (nftEntry?.type !== "slice" || !nftBoc ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(nftBoc) || nftBoc.length > 4096) {
        setV3ReadMessage("链上商品 NFT 地址编码不受支持，禁止付款。")
        return
      }
      const nftSlice = Cell.fromBase64(nftBoc).beginParse()
      const listedNft = nftSlice.loadAddress()
      if (nftSlice.remainingBits !== 0 || nftSlice.remainingRefs !== 0 ||
          !listedNft.equals(Address.parse(nftAddress))) {
        setV3ReadMessage("链上商品 NFT 地址与商城商品不一致，禁止付款。")
        return
      }
      const priceEntry = entry.items[3] as { type?: unknown; value?: unknown } | null
      if (!priceEntry || priceEntry.type !== "num" || typeof priceEntry.value !== "string" ||
          !/^(0|[1-9][0-9]*)$/.test(priceEntry.value)) {
        setV3ReadMessage("无法可靠读取链上售价，禁止付款。")
        return
      }
      const readNumber = (index: number): bigint | null => {
        const item = (entry.items as unknown[])[index] as { type?: unknown; value?: unknown } | null
        if (!item || item.type !== "num" || typeof item.value !== "string" ||
            !(/^(0|[1-9][0-9]*)$/.test(item.value) || /^0x[0-9a-fA-F]+$/.test(item.value))) return null
        return BigInt(item.value)
      }
      // Cross-check the immutable product ID, escrow ID, query ID and listing
      // status from the SAME product tuple as the price.
      if (readNumber(0) !== productId ||
          readNumber(4) !== listing.escrowId ||
          readNumber(5) !== listing.productQueryId ||
          readNumber(7) !== listing.status) {
        setV3ReadMessage("链上商品详情与商品状态不一致，禁止付款。")
        return
      }
      const chainPrice = BigInt(priceEntry.value)
      if (chainPrice <= 0n || chainPrice !== toNano(product.priceTonExact)) {
        setV3ReadMessage("链上售价与商城展示价格不一致，禁止付款。")
        return
      }
      // Re-read mutable state after the price observation. This detects
      // intervening sales or cancellations, but is NOT an atomic snapshot.
      const [statusAfter, orderAfter] = await Promise.all([
        readMarketplaceV3TestnetGetter("productStatusV2", productId),
        readMarketplaceV3TestnetGetter("orderIdForProductV2", productId),
      ])
      const isListed = statusAfter.stack.length === 1 &&
        (statusAfter.stack[0] as { type?: unknown; value?: unknown })?.type === "num" &&
        ["2", "0x2"].includes(String((statusAfter.stack[0] as { value?: unknown }).value))
      const orderEntry = orderAfter.stack[0] as { type?: unknown } | undefined
      const noOrder = orderAfter.stack.length === 1 && orderEntry?.type === "null"
      if (!Address.parse(statusAfter.contract_address).equals(Address.parse(listing.marketplaceAddress)) ||
          !Address.parse(orderAfter.contract_address).equals(Address.parse(listing.marketplaceAddress)) ||
          !isListed || !noOrder) {
        setV3ReadMessage("价格读取后商品状态或订单占用已发生变化，禁止付款。")
        return
      }
      // Reject observations that drift too far apart; these checks remain
      // diagnostic and never authorize a transaction.
      const observations = [
        binding.observedAt, custody.observedAt, asset.observedAt,
        listing.observedAt, productGetter.observed_at,
        statusAfter.observed_at, orderAfter.observed_at,
      ].map((value) => Date.parse(value))
      const observedNow = Date.now()
      if (observations.some((value) => !Number.isFinite(value) ||
          value > observedNow + 5000 || observedNow - value > 15000) ||
          Math.max(...observations) - Math.min(...observations) > 5000) {
        setV3ReadMessage("链上查询跨越时间过长，商品或订单状态可能已变化，禁止付款。")
        return
      }
      setV3ReadMessage("测试网托管、商品绑定、售价及二次订单状态检查通过。RPC 读取不是同一区块原子快照，仍禁止付款。")
    } catch (cause) {
      setV3ReadMessage(cause instanceof Error ? cause.message : "测试网链上读取失败，禁止付款。")
    } finally {
      setV3ReadBusy(false)
    }
  }

  async function checkV3TestnetPurchasePrerequisites(submitTestnetPurchase = false) {
    if (v3PreflightBusy || v3PurchaseBusyRef.current || !product) return
    if (submitTestnetPurchase && !v3TestnetCheckoutEnabled) {
      setV3PreflightMessage("V3 交易提交只对测试网预览环境开放，主网购买保持禁用。")
      return
    }
    const observationEpoch = v3ObservationEpoch.current
    v3PurchaseBusyRef.current = true
    setV3PreflightBusy(true)
    setV3PreflightMessage(submitTestnetPurchase
      ? "正在重新核对测试网商品、NFT 托管及链上订单，检查通过后才会请求钱包确认……"
      : "正在检查测试网购买条件……")
    try {
      const wallet = tonConnectUI.wallet
      if (!wallet || wallet.account.chain !== "-3") {
        throw new Error("请连接 TON 测试网钱包。主网钱包不能用于 V3 测试网购买。")
      }
      const metadata = product.productMetadata ?? {}
      const rawId = metadata.v3_testnet_product_id ?? product.marketplaceProductId
      const nft = metadata.nft_item_address ?? product.nftItemAddress
      if (metadata.v3_testnet_product_id == null && !product.marketplaceContractAddress) {
        throw new Error("商品没有明确的 V3 测试网合约绑定，不能复用其他网络的商品编号。")
      }
      if ((typeof rawId !== "string" && typeof rawId !== "number") ||
          (typeof rawId === "number" && !Number.isSafeInteger(rawId)) ||
          !/^[1-9][0-9]*$/.test(String(rawId)) || typeof nft !== "string") {
        throw new Error("商品缺少可信的 V3 测试网 NFT 与商品编号绑定。")
      }
      const chainId = BigInt(rawId)
      if (chainId > 0xffff_ffff_ffff_ffffn) throw new Error("V3 商品编号无效。")
      const binding = await readV3TestnetMarketplaceEscrow()
      if (product.marketplaceContractAddress &&
          !Address.parse(product.marketplaceContractAddress).equals(Address.parse(binding.marketplaceAddress))) {
        throw new Error("数据库商品关联的合约不是当前 V3 测试网 Marketplace。")
      }
      if (typeof metadata.v3_testnet_marketplace_address === "string" &&
          !Address.parse(metadata.v3_testnet_marketplace_address).equals(Address.parse(binding.marketplaceAddress))) {
        throw new Error("商品测试网元数据的合约地址与实际 V3 合约不一致。")
      }
      const [custody, asset, listing] = await Promise.all([
        inspectV3TestnetNftCustody(nft, binding.escrowAddress),
        inspectV3TestnetAssetProductBinding(nft, chainId),
        inspectMarketplaceV3TestnetProduct(chainId),
      ])
      if (!custody.custodyMatches || !asset.bindingMatches ||
          listing.marketplaceAddress !== binding.marketplaceAddress ||
          listing.status !== 2n || listing.existingOrderId !== null ||
          listing.escrowId === null || listing.escrowId <= 0n ||
          !listing.escrowConfigured || !listing.treasuryConfigured || !listing.coordinatorConfigured) {
        throw new Error("NFT 托管、链上绑定或商品可售状态不符合购买条件。")
      }
      // The displayed Supabase price is not payment authority. Require a
      // fresh on-chain product tuple and an exact NFT/price match before
      // even reporting that purchase prerequisites are satisfied.
      const productGetter = await readMarketplaceV3TestnetGetter("productV2", chainId)
      if (!Address.parse(productGetter.contract_address).equals(Address.parse(listing.marketplaceAddress))) {
        throw new Error("链上商品详情来自不同的 Marketplace 合约。")
      }
      const stack = productGetter.stack
      const nested = stack.length === 1 ? stack[0] as { type?: unknown; items?: unknown } : null
      const fields = stack.length === 11 && (stack[10] as { type?: unknown } | undefined)?.type === "num" ? stack.slice(0, 10) :
        stack.length === 10 ? stack :
        nested?.type === "tuple" && Array.isArray(nested.items) ? nested.items : null
      if (!fields || fields.length !== 10) throw new Error("链上商品详情结构无法可信解码。")
      const numberAt = (index: number): bigint | null => {
        const entry = fields[index] as { type?: unknown; value?: unknown } | null
        if (entry?.type !== "num" || typeof entry.value !== "string" ||
            !(/^(0|[1-9][0-9]*)$/.test(entry.value) || /^0x[0-9a-fA-F]+$/.test(entry.value))) return null
        return BigInt(entry.value)
      }
      const nftEntry = fields[2] as { type?: unknown; cell?: unknown; value?: unknown } | null
      const encoded = typeof nftEntry?.cell === "string" ? nftEntry.cell :
        typeof nftEntry?.value === "string" ? nftEntry.value : null
      if (nftEntry?.type !== "slice" || !encoded ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length > 4096) {
        throw new Error("链上 NFT 地址编码不受支持。")
      }
      const nftSlice = Cell.fromBase64(encoded).beginParse()
      const listedNft = nftSlice.loadAddress()
      if (nftSlice.remainingBits !== 0 || nftSlice.remainingRefs !== 0 ||
          !listedNft.equals(Address.parse(nft))) throw new Error("链上 NFT 与商品绑定不一致。")
      // A seller address must come from the verified chain tuple, not
      // the browser product row or a caller-provided field.
      const sellerEntry = fields[1] as { type?: unknown; cell?: unknown; value?: unknown } | null
      const sellerBoc = typeof sellerEntry?.cell === "string" ? sellerEntry.cell :
        typeof sellerEntry?.value === "string" ? sellerEntry.value : null
      if (sellerEntry?.type !== "slice" || !sellerBoc ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(sellerBoc) || sellerBoc.length > 4096) {
        throw new Error("链上卖家钱包地址编码不受支持。")
      }
      const sellerSlice = Cell.fromBase64(sellerBoc).beginParse()
      const seller = sellerSlice.loadAddress()
      if (sellerSlice.remainingBits !== 0 || sellerSlice.remainingRefs !== 0 ||
          seller.workChain !== 0 || seller.equals(Address.parse(wallet.account.address)) ||
          seller.equals(Address.parse(binding.escrowAddress))) {
        throw new Error("链上卖家地址无效，或买家不能购买自己的商品。")
      }
      const chainPrice = numberAt(3)
      if (numberAt(0) !== chainId || numberAt(4) !== listing.escrowId ||
          numberAt(5) !== listing.productQueryId || numberAt(7) !== listing.status ||
          chainPrice === null || chainPrice <= 0n ||
          chainPrice !== toNano(product.priceTonExact)) {
        throw new Error("链上商品编号、价格、Escrow 或上架状态与页面不一致。")
      }
      const observations = [binding.observedAt, custody.observedAt, asset.observedAt, listing.observedAt, productGetter.observed_at]
        .map((value) => Date.parse(value))
      const observedNow = Date.now()
      if (observations.some((value) => !Number.isFinite(value) ||
          value > observedNow + 5000 || observedNow - value > 15000) ||
          Math.max(...observations) - Math.min(...observations) > 5000) {
        throw new Error("链上读取结果已过期或时间跨度过大，请重新检查。")
      }
      // Recheck mutable order/listing state after the custody observations.
      // This still is not an atomic snapshot and cannot authorize a purchase.
      const [statusAfter, orderAfter] = await Promise.all([
        readMarketplaceV3TestnetGetter("productStatusV2", chainId),
        readMarketplaceV3TestnetGetter("orderIdForProductV2", chainId),
      ])
      const latestStatus = statusAfter.stack[0] as { type?: unknown; value?: unknown } | undefined
      const latestOrder = orderAfter.stack[0] as { type?: unknown } | undefined
      if (statusAfter.stack.length !== 1 || orderAfter.stack.length !== 1 ||
          !Address.parse(statusAfter.contract_address).equals(Address.parse(listing.marketplaceAddress)) ||
          !Address.parse(orderAfter.contract_address).equals(Address.parse(listing.marketplaceAddress)) ||
          latestStatus?.type !== "num" || !["2", "0x2"].includes(String(latestStatus.value)) ||
          latestOrder?.type !== "null") {
        throw new Error("商品在检查期间发生出售、取消或订单占用，禁止付款。")
      }
      const latestTimes = [statusAfter.observed_at, orderAfter.observed_at].map((value) => Date.parse(value))
      const finalNow = Date.now()
      if (latestTimes.some((value) => !Number.isFinite(value) ||
          value > finalNow + 5000 || finalNow - value > 15000) ||
          Math.max(...observations, ...latestTimes) - Math.min(...observations, ...latestTimes) > 5000) {
        throw new Error("订单二次检查与此前的 NFT / 价格读取时间不一致，禁止付款。")
      }
      if (tonConnectUI.wallet?.account.chain !== "-3" ||
          !tonConnectUI.wallet.account.address ||
          !Address.parse(tonConnectUI.wallet.account.address).equals(Address.parse(wallet.account.address))) {
        throw new Error("检查期间连接的钱包已发生变化，请重新检查。")
      }
      // Prepare and validate the canonical V3 wire quote without signing or
      // submitting it. The RPC observations are not atomic; this is a
      // diagnostic dry run, never a payment authorization.
      // The wallet can disconnect or switch networks while multiple RPC
      // requests are in flight. Recheck it immediately before quoting.
      const activeWallet = tonConnectUI.wallet
      if (!activeWallet || activeWallet.account.chain !== "-3" ||
          !Address.parse(activeWallet.account.address).equals(Address.parse(wallet.account.address))) {
        throw new Error("钱包连接已改变，请重新执行购买预检。")
      }
      const nowSeconds = Math.floor(Date.now() / 1000)
      const quote = preflightMarketplaceV3TestnetPurchase({
        snapshot: {
          chain: "-3",
          marketplaceAddress: listing.marketplaceAddress,
          productId: chainId,
          nftItemAddress: nft,
          escrowAddress: binding.escrowAddress,
          sellerAddress: seller.toRawString(),
          buyerAddress: wallet.account.address,
          priceNano: chainPrice,
          productStatus: 2,
          existingOrderId: null,
          coordinatorConfigured: listing.coordinatorConfigured,
          treasuryConfigured: listing.treasuryConfigured,
          escrowConfigured: listing.escrowConfigured,
          nftOwnerAddress: custody.ownerAddress,
          escrowId: listing.escrowId,
          fetchedAtSeconds: Math.floor(Math.min(...observations, ...latestTimes) / 1000),
        },
        connectedWalletChain: activeWallet.account.chain,
        connectedBuyerAddress: activeWallet.account.address,
        expectedMarketplaceAddress: listing.marketplaceAddress,
        expectedProductId: chainId,
        expectedNftItemAddress: nft,
        expectedPriceNano: toNano(product.priceTonExact),
        nowSeconds,
      })
      // Never use a previously displayed quote for payment. The Testnet
      // checkout path always reruns every chain getter and price comparison.
      if (quote.network !== "-3" || quote.productId !== chainId ||
          quote.priceNano !== chainPrice || quote.reserveNano !== toNano("0.2") ||
          !Address.parse(quote.address).equals(Address.parse(listing.marketplaceAddress)) ||
          quote.deadline <= Math.floor(Date.now() / 1000) ||
          quote.totalNano !== quote.priceNano + quote.reserveNano) {
        throw new Error("V3 交易报价与链上验证结果不一致，禁止付款。")
      }
      if (observationEpoch !== v3ObservationEpoch.current) {
        throw new Error("商品或钱包已切换，禁止使用旧报价。")
      }
      if (!submitTestnetPurchase) {
      setV3PreflightMessage(`V3 测试网购买参数校验通过：商品 #${quote.productId.toString()}，售价 ${product.priceTonExact} TON，预留金 0.2 TON，报价总发送金额 ${(quote.totalNano / 1_000_000_000n).toString()}.${(quote.totalNano % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "") || "0"} TON（售价与 0.2 TON 执行预留金合计）。当前仅模拟预检，不签名、不发送；RPC 读取非原子快照，不能据此付款。`)
      } else {
        // The host+environment flag gate is independent of the quote checks.
        if (!v3TestnetCheckoutEnabled) throw new Error("测试网交易提交未启用。")
        const currentWallet = tonConnectUI.wallet
        if (!currentWallet || currentWallet.account.chain !== "-3" ||
            !Address.parse(currentWallet.account.address).equals(Address.parse(wallet.account.address))) {
          throw new Error("钱包已发生变化，禁止付款。")
        }
        const request = buildMarketplaceV3TestnetWalletRequest({
          quote,
          walletChain: currentWallet.account.chain,
          buyerAddress: currentWallet.account.address,
          nowSeconds: Math.floor(Date.now() / 1000),
        })
        // Browser-side persistent one-attempt guard. The chain, not this
        // marker, determines payment and delivery. Unknown send results
        // MUST NOT cause an automatic retry.
        const attemptKey = [
          "v3-testnet-purchase-v1",
          Address.parse(quote.address).toRawString(),
          quote.productId.toString(10),
          Address.parse(currentWallet.account.address).toRawString(),
        ].join(":")
        if (window.localStorage.getItem(attemptKey) !== null) {
          throw new Error("此钱包已尝试购买该测试网商品。请先查询链上状态，不要重复付款。")
        }
        window.localStorage.setItem(attemptKey, JSON.stringify({
          network: "-3",
          queryId: quote.queryId.toString(10),
          buyer: Address.parse(currentWallet.account.address).toRawString(),
          createdAt: new Date().toISOString(),
        }))
        setV3PreflightMessage("请在测试网钱包中核对金额后确认。已锁定该商品的单次尝试；取消或未知结果也不会自动重试。")
        await tonConnectUI.sendTransaction(request)
        if (observationEpoch === v3ObservationEpoch.current) {
          setV3PreflightMessage("测试网 TON Connect 已提交钱包请求，但不等于链上付款成功、NFT 已交付或预留金已结算。请查询下方链上订单状态，不要重复付款。")
        }
      }
    } catch (cause) {
      setV3PreflightMessage(cause instanceof Error ? cause.message : "测试网购买条件检查失败。")
    } finally {
      v3PurchaseBusyRef.current = false
      setV3PreflightBusy(false)
    }
  }

  async function previewV3MainnetPurchase() {
    // Sold listings remain available for read-only buyer order tracking,
    // but neither a new quote nor a wallet request may be created for them.
    if (v3MainnetQuoteBusy || !product || product.status !== "listed") return
    if (isV4Listing) return
    const observationEpoch = v3ObservationEpoch.current
    setV3MainnetQuoteBusy(true)
    setV3MainnetPrepared(null)
    setV3MainnetQuoteMessage(t("Checking Mainnet purchase quote without payment…", "正在只读验证主网购买报价，不会付款……"))
    try {
      const wallet = tonConnectUI.wallet
      if (!wallet) {
        setV3MainnetQuoteMessage(t("Connect your TON wallet, then preview the purchase again.", "请连接 TON 钱包，然后重新预览购买。"))
        await tonConnectUI.openModal()
        return
      }
      if (wallet.account.chain !== "-239") {
        throw new Error(t("Switch your wallet to TON Mainnet to preview the transaction.", "请将钱包切换到 TON 主网后预览交易。"))
      }
      // A pending wallet request must not be presented with a fresh purchase
      // quote while the chain transaction or buyer index is still uncertain.
      // Resume read-only order tracking instead of inviting another payment.
      const pendingAttemptKey = pendingMainnetPurchaseKey()
      if (pendingAttemptKey && window.localStorage.getItem(pendingAttemptKey) !== null) {
        setV3MainnetOrderWatching(true)
        setV3MainnetQuoteMessage(t(
          "This wallet already attempted this purchase. Do not pay again; review the existing Mainnet order status below.",
          "当前钱包已有此商品的购买尝试。请勿重复付款，请在下方查看原主网订单状态。"
        ))
        return
      }
      await checkBuyerPage(observationEpoch);
      const metadata = product.productMetadata ?? {}
      const rawId = metadata.v3_mainnet_product_id
      const rawAddress = metadata.v3_mainnet_marketplace_address
      if ((typeof rawId !== "string" && typeof rawId !== "number") ||
          (typeof rawId === "number" && !Number.isSafeInteger(rawId)) ||
          !/^[1-9][0-9]*$/.test(String(rawId)) ||
          typeof rawAddress !== "string" || !rawAddress.trim()) {
        throw new Error(t("This listing is not bound to a Mainnet V3 contract.", "商品尚未绑定 V3 主网合约。"))
      }
      const productId = BigInt(rawId)
      if (productId > 0xffff_ffff_ffff_ffffn) throw new Error("Invalid Mainnet listing ID")
      const marketplace = Address.parseFriendly(rawAddress)
      if (marketplace.isTestOnly || marketplace.address.workChain !== 0 ||
          (product.marketplaceContractAddress &&
           !marketplace.address.equals(Address.parse(product.marketplaceContractAddress)))) {
        throw new Error("Invalid Mainnet V3 listing contract binding")
      }
      const observation = await readV3MainnetProductOrder(productId, rawAddress)
      if (observation.productStatus !== 2n || observation.orderId !== null) {
        throw new Error(t("The Mainnet product is not available for purchase.", "主网商品不是可购买状态，或已经存在订单。"))
      }
      const nft = product.nftItemAddress ?? metadata.nft_item_address
      if (typeof nft !== "string") throw new Error("Missing NFT binding")
      const [binding, tuple, owner, asset, schema, escrowFlag, treasuryFlag, coordinatorFlag] = await Promise.all([
        readV3MainnetMarketplaceEscrow(),
        readMarketplaceV3MainnetGetter("productV2", productId),
        readV3MainnetNftOwner(nft),
        readMarketplaceV3MainnetGetter("assetProductIdV2", undefined, undefined, nft),
        readMarketplaceV3MainnetGetter("purchaseSchemaVersionV3"),
        readMarketplaceV3MainnetGetter("escrowConfiguredV2"),
        readMarketplaceV3MainnetGetter("treasuryConfiguredV2"),
        readMarketplaceV3MainnetGetter("marketplaceReserveCoordinatorConfiguredV3"),
      ])
      const same = (a: string, b: string) => Address.parse(a).equals(Address.parse(b))
      const number = (entry: unknown): bigint => {
        const v = entry as { type?: unknown; value?: unknown } | null
        if (v?.type !== "num" || typeof v.value !== "string" ||
            !/^(?:-?[0-9]+|-?0x[0-9a-fA-F]+)$/.test(v.value)) throw new Error("Invalid getter number")
        return v.value.startsWith("-0x") ? -BigInt(v.value.slice(1)) : BigInt(v.value)
      }
      const one = (stack: unknown[]) => {
        if (stack.length !== 1) throw new Error("Invalid getter stack")
        return number(stack[0])
      }
      const addressAt = (entry: unknown) => {
        const v = entry as { type?: unknown; cell?: unknown; value?: unknown } | null
        const boc = v?.cell ?? v?.value
        if (!v || (v.type !== "slice" && v.type !== "cell") || typeof boc !== "string" || boc.length > 4096 || !/^[A-Za-z0-9+/]+={0,2}$/.test(boc)) throw new Error("Invalid address cell or slice")
        const slice = Cell.fromBase64(boc).beginParse()
        const address = slice.loadAddress()
        if (slice.remainingBits || slice.remainingRefs || address.workChain !== 0) throw new Error("Invalid chain address")
        return address
      }
      const nested = tuple.stack[0] as { type?: unknown; items?: unknown }
      const fields = tuple.stack.length === 10 || tuple.stack.length === 11 ? tuple.stack.slice(0, 10) :
        nested?.type === "tuple" && Array.isArray(nested.items) ? nested.items : []
      if (fields.length !== 10 ||
          !same(binding.marketplaceAddress, rawAddress) ||
          [tuple, asset, schema, escrowFlag, treasuryFlag, coordinatorFlag].some(r => !same(r.contract_address, rawAddress)) ||
          !same(owner.ownerAddress, binding.escrowAddress) ||
          one(asset.stack) !== productId || one(schema.stack) !== 3n ||
          [escrowFlag, treasuryFlag, coordinatorFlag].some(r => one(r.stack) !== -1n) ||
          number(fields[0]) !== productId || number(fields[7]) !== 2n ||
          number(fields[4]) <= 0n || number(fields[5]) <= 0n ||
          !addressAt(fields[2]).equals(Address.parse(nft)) ||
          addressAt(fields[1]).equals(Address.parse(wallet.account.address)) ||
          addressAt(fields[1]).equals(Address.parse(binding.escrowAddress)) ||
          number(fields[3]) !== toNano(product.priceTonExact)) {
        throw new Error("Mainnet listing, price, seller or NFT custody mismatch")
      }
      const latest = await readV3MainnetProductOrder(productId, rawAddress)
      const times = [observation.observedAt, latest.observedAt, binding.observedAt, owner.observedAt,
        ...[tuple, asset, schema, escrowFlag, treasuryFlag, coordinatorFlag].map(r => r.observed_at)].map(v => Date.parse(v))
      if (latest.productStatus !== 2n || latest.orderId !== null ||
          times.some(v => !Number.isFinite(v) || Date.now() - v > 15000 || v > Date.now() + 5000) ||
          Math.max(...times) - Math.min(...times) > 5000) throw new Error("Mainnet listing observation changed or expired")
      const nowSeconds = Math.floor(Date.now() / 1000)
      const quote = prepareMarketplaceV3MainnetQuote({
        marketplaceAddress: rawAddress,
        productId,
        priceNano: number(fields[3]),
        nowSeconds,
      })
      const envelope = buildMarketplaceV3MainnetWalletRequest({
        quote,
        expectedMarketplaceAddress: rawAddress,
        walletChain: wallet.account.chain,
        buyerAddress: wallet.account.address,
        nowSeconds,
      })
      await checkBuyerPage(observationEpoch);
      if (observationEpoch !== v3ObservationEpoch.current ||
          tonConnectUI.wallet?.account.chain !== "-239" ||
          !tonConnectUI.wallet.account.address ||
          !Address.parse(tonConnectUI.wallet.account.address).equals(Address.parse(wallet.account.address))) {
        throw new Error("Wallet or listing changed during Mainnet preview")
      }
      if (observationEpoch !== v3ObservationEpoch.current) return
      // Record the exact quote the customer reviewed. This is display-only:
      // a quote is never a wallet transaction permission, and it is invalidated
      // when the connected wallet or selected product changes.
      setV3MainnetPrepared({
        productId: productId.toString(10),
        buyerAddress: Address.parse(wallet.account.address).toRawString(),
        contractAddress: Address.parse(rawAddress).toRawString(),
        priceNano: quote.priceNano.toString(10),
        reserveNano: quote.reserveNano.toString(10),
        totalNano: envelope.messages[0].amount,
        queryId: quote.queryId.toString(10),
        expiresAt: quote.deadline,
      })
      // Quote remains informational until the server release gate passes.
      setV3MainnetQuoteMessage(v3MainnetCheckoutEnabled ? t(
        `Mainnet quote ready: ${envelope.messages[0].amount} nanotons total for product #${productId.toString()}. Recheck the details before authorizing payment.`,
        `主网报价已准备：商品 #${productId.toString()}，总额 ${envelope.messages[0].amount} nanotons。请核对后再确认付款。`
      ) : t(
        `Preview only: ${envelope.messages[0].amount} nanotons total (price ${quote.priceNano.toString()} + reserve ${quote.reserveNano.toString()} nanotons), product #${productId.toString()}. Payment remains disabled.`,
        `仅预览：商品 #${productId.toString()}，总额 ${quote.totalNano.toString()} nanotons（售价 ${quote.priceNano.toString()} + 预留金 ${quote.reserveNano.toString()}）。付款保持禁用。`
      ))
      return envelope
    } catch (cause) {
      if (observationEpoch === v3ObservationEpoch.current) {
        setV3MainnetQuoteMessage(cause instanceof Error ? cause.message : "Mainnet quote preview failed")
      }
    } finally {
      setV3MainnetQuoteBusy(false)
    }
  }

  async function previewV4MainnetPurchase() {
    if (!isV4Listing || !product || product.status !== "listed" || isSeller || v3MainnetQuoteBusy) return
    const epoch = v3ObservationEpoch.current
    setV3MainnetQuoteBusy(true)
    setV3MainnetQuoteMessage("")
    try {
      const meta = product.productMetadata ?? {}
      const id = meta.v4_mainnet_product_id
      const address = meta.v4_mainnet_marketplace_address
      if (meta.chain_version !== "v4-mainnet" || typeof id !== "string" ||
          !/^[1-9][0-9]{0,19}$/.test(id) || BigInt(id) > 0xffff_ffff_ffff_ffffn ||
          id !== product.marketplaceProductId || typeof address !== "string" ||
          !product.marketplaceContractAddress || !product.nftItemAddress || !product.sellerWalletRaw ||
          !Address.parse(address).equals(Address.parse(product.marketplaceContractAddress))) throw Error("Invalid V4 listing binding")
      const price = toNano(product.priceTonExact)
      const {data,error} = await buyerRequest(epoch,"marketplace-v2-state", {body:{
        action:"v4-checkout-quote",network_global_id:-239,marketplace_address:address,product_id:id,
        item_address:product.nftItemAddress,seller_address:product.sellerWalletRaw,price_nano:price.toString()
      }})
      if(epoch!==v3ObservationEpoch.current)return
      if(error||data?.success!==true||data.quote_verified!==true||data.chain_version!=="v4-mainnet"||
         data.network_global_id!==-239||data.checkout_enabled!==false||data.maySign!==false||data.mayBroadcast!==false||
         data.product_id!==id||!Address.parse(data.marketplace_address).equals(Address.parse(address))||
         !Address.parse(data.nft_item_address).equals(Address.parse(product.nftItemAddress))||
         !Address.parse(data.seller_address).equals(Address.parse(product.sellerWalletRaw))||
         data.catalog_price_nano!==price.toString()||String(meta.v4_anchor_micros??"0")!==data.anchor_micros||typeof data.price_nano!=="string"||! /^[1-9][0-9]{0,19}$/.test(data.price_nano)||data.reserve_nano!=="200000000"||data.total_nano!==(BigInt(data.price_nano)+200000000n).toString())
        throw Error("V4 checkout is not available")
      setV3MainnetQuoteMessage(t("Verified quote (payment disabled): ","已核验报价（付款未开放）：")+formatMainnetTon(data.total_nano)+" GRAM")
    } catch {
      if(epoch===v3ObservationEpoch.current)setV3MainnetQuoteMessage(t("V4 checkout currently unavailable.","V4 购买暂未开放。"))
    } finally { setV3MainnetQuoteBusy(false) }
  }

  function v4PurchaseIdentity() {
    const meta=product?.productMetadata
    if(!product||meta?.chain_version!=="v4-mainnet"||product.deliveryMode!=="escrow"||
       typeof meta.v4_mainnet_product_id!=="string"||!/^[1-9][0-9]{0,19}$/.test(meta.v4_mainnet_product_id)||
       meta.v4_mainnet_product_id!==product.marketplaceProductId||
       BigInt(meta.v4_mainnet_product_id)>0xffff_ffff_ffff_ffffn||
       typeof meta.v4_mainnet_marketplace_address!=="string"||!product.marketplaceContractAddress||
       !Address.parse(meta.v4_mainnet_marketplace_address).equals(Address.parse(product.marketplaceContractAddress)))return null
    const marketplace=Address.parseFriendly(meta.v4_mainnet_marketplace_address)
    if(marketplace.isTestOnly||marketplace.address.workChain!==0)return null
    return {productId:meta.v4_mainnet_product_id,marketplace:meta.v4_mainnet_marketplace_address,
      raw:marketplace.address.toRawString(),uuid:product.id,price:toNano(product.priceTonExact)}
  }

  async function readV4OrderStatus() {
    if(!isV4Listing||!product||v3MainnetOrderInFlight.current)return
    const wallet=tonConnectUI.wallet
    if(!wallet||wallet.account.chain!=="-239"||isSeller)return
    const epoch=v3ObservationEpoch.current
    v3MainnetOrderInFlight.current=true
    try {
      const identity=v4PurchaseIdentity()
      if(!identity)return
      const buyer=Address.parse(wallet.account.address).toRawString()
      const {data,error}=await buyerRequest(epoch,"marketplace-v3-mainnet-order-status",{body:{
        product_id:identity.productId,marketplace_address:identity.marketplace,buyer_address:buyer}})
      if(epoch!==v3ObservationEpoch.current)return
      if(error||data?.success!==true||data.network!=="mainnet"||data.maySign!==false||data.mayBroadcast!==false)
        throw Error("V4 order status unavailable")
      if(data.found===false){
        setV3MainnetOrderMessage(t("No indexed order for this wallet yet. If you paid, do not pay again.","当前钱包尚无已索引订单。若已付款，请勿重复付款。"))
        return
      }
      if(data.found!==true||data.product_id!==identity.productId||typeof data.completed!=="boolean")
        throw Error("V4 order identity mismatch")
      const completed=data.payment_state==="finalized"&&data.nft_delivery_state==="finalized"&&data.reserve_state==="refunded"&&data.settlement_state==="finalized"
      if(data.completed!==completed)throw Error("V4 order finality mismatch")
      setV3MainnetOrderMessage(completed?t("Order completed","订单已完成"):
        t("Order observed; delivery and settlement confirmation pending.","订单已记录，等待交付及结算确认。"))
      setV3MainnetOrderWatching(!completed)
    }catch{
      if(epoch===v3ObservationEpoch.current)setV3MainnetOrderMessage(t("V4 order status unavailable. Do not repeat a payment.","V4 订单状态暂不可查询，请勿重复付款。"))
    }finally{v3MainnetOrderInFlight.current=false}
  }

  async function submitV4MainnetPurchase() {
    if(!isV4Listing||!product||product.status!=="listed"||isSeller||v3PurchaseBusyRef.current)return
    // Current server responses explicitly keep checkout_enabled=false.
    // The complete wallet path is staged but cannot open until the production
    // settlement service is ready and the server changes that authorization.
    const wallet=tonConnectUI.wallet
    if(!wallet){await tonConnectUI.openModal();return}
    if(wallet.account.chain!=="-239")return
    const epoch=v3ObservationEpoch.current
    v3PurchaseBusyRef.current=true
    setV3MainnetQuoteBusy(true)
    try{
      const identity=v4PurchaseIdentity()
      if(!identity||!product.sellerWalletRaw)throw Error("Invalid V4 catalog binding")
      const buyer=Address.parse(wallet.account.address).toRawString()
      if(Address.parse(buyer).equals(Address.parse(product.sellerWalletRaw)))throw Error("Seller cannot buy own listing")
      const key=["v4-mainnet-purchase-attempt-v1",identity.raw,identity.productId,buyer].join(":")
      if(localStorage.getItem(key)!==null){
        setV3MainnetOrderWatching(true)
        await readV4OrderStatus()
        return
      }
      const {data:intent,error}=await buyerRequest(epoch,"marketplace-v3-mainnet-purchase-intent",{body:{
        chain_version:"v4-mainnet",product_uuid:identity.uuid,product_id:identity.productId,
        marketplace_address:identity.marketplace,buyer_address:buyer,price_nano:identity.price.toString()
      }})
      if(error||!intent)throw Error("V4 checkout unavailable")
      const price=anchor?BigInt(String(intent.price_nano)):identity.price;
      const request=buildMarketplaceV4MainnetWalletRequest({intent,marketplaceAddress:identity.marketplace,
        productId:BigInt(identity.productId),priceNano:price,anchorMicros:anchor??"0",buyerAddress:buyer,walletChain:wallet.account.chain,
        nowSeconds:Math.floor(Date.now()/1000)})
      if(anchor){
        if(epoch!==v3ObservationEpoch.current||request.validUntil<=Math.floor(Date.now()/1000)+15)return;
        const accepted=await new Promise<boolean>(resolve=>{anchorDecision.current=resolve;setAnchorConfirmation({total:formatMainnetTon(request.messages[0].amount)});const timeout=window.setTimeout(()=>{if(anchorDecision.current===finish)resolveAnchorConfirmation(false)},Math.max(0,(request.validUntil-15)*1000-Date.now()));function finish(value:boolean){window.clearTimeout(timeout);resolve(value)}anchorDecision.current=finish;});
        if(!accepted)return;
      }
      await checkBuyerPage(epoch);
      const current=tonConnectUI.wallet
      if(epoch!==v3ObservationEpoch.current||current?.account.chain!=="-239"||
         !Address.parse(current.account.address).equals(Address.parse(buyer))||
         localStorage.getItem(key)!==null||Math.floor(Date.now()/1000)+15>=request.validUntil)
        throw Error("V4 listing or wallet changed")
      localStorage.setItem(key,JSON.stringify({intentId:intent.intent_id,queryId:intent.query_id,createdAt:new Date().toISOString()}))
      setV3MainnetOrderWatching(true)
      setV3MainnetQuoteMessage(t("Confirm in your wallet. Do not pay twice.","请在钱包确认，请勿重复付款。"))
      // No retry, even if the wallet acknowledgement is lost.
      void tonConnectUI.sendTransaction(request,{modals:[],notifications:["before"]}).catch(()=>{
        if(epoch===v3ObservationEpoch.current)setV3MainnetQuoteMessage(t("Wallet response unavailable; do not pay again.","钱包回执未返回，请勿重复付款。"))
      })
      void readV4OrderStatus()
    }catch{
      if(epoch===v3ObservationEpoch.current)setV3MainnetQuoteMessage(t("V4 payment is not available. No new payment was requested.","V4 付款尚不可用，未请求新付款。"))
    }finally{v3PurchaseBusyRef.current=false;setV3MainnetQuoteBusy(false)}
  }

  useEffect(()=>{
    if(!isV4Listing||!product||!walletAddress||isSeller||!buyerPage)return
    const refresh=()=>{if(!document.hidden)void readV4OrderStatus()}
    refresh()
    const timer=window.setInterval(refresh,15000)
    return ()=>window.clearInterval(timer)
  },[isV4Listing,product?.id,product?.status,walletAddress,isSeller,tonConnectUI.wallet?.account.chain,buyerPage])

  function pendingMainnetPurchaseKey() {
    if (isV4Listing) return null
    const wallet = tonConnectUI.wallet
    const metadata = product?.productMetadata ?? {}
    const productId = metadata.v3_mainnet_product_id
    const address = metadata.v3_mainnet_marketplace_address
    if (!wallet || wallet.account.chain !== "-239" ||
        (typeof productId !== "string" && typeof productId !== "number") ||
        (typeof productId === "number" && !Number.isSafeInteger(productId)) ||
        !/^[1-9][0-9]{0,19}$/.test(String(productId)) ||
        BigInt(String(productId)) > 0xffff_ffff_ffff_ffffn ||
        typeof address !== "string" || !address.trim()) return null
    try {
      const contract = Address.parseFriendly(address)
      const buyer = Address.parse(wallet.account.address)
      if (contract.isTestOnly || contract.address.workChain !== 0 ||
          buyer.workChain !== 0 ||
          (product?.marketplaceContractAddress &&
           !Address.parse(product.marketplaceContractAddress).equals(contract.address))) return null
      return [
        "v3-mainnet-purchase-attempt-v1", contract.address.toRawString(),
        BigInt(String(productId)).toString(10), buyer.toRawString()
      ].join(":")
    } catch { return null }
  }

  async function submitV3MainnetPurchase() {
    if (isV4Listing) return
    // The server release gate is checked again at click-time and immediately
    // before wallet submission. Cached previews do not authorize payment.
    if (!v3MainnetCheckoutEnabled || !v3MainnetReleaseRef.current) {
      setV3MainnetQuoteMessage(t(
        "Mainnet customer payments remain disabled pending S09 release approval.",
        "主网客户付款尚未获得 S09 发布批准，不能提交钱包。"
      ))
      return
    }
    if (!product || product.status !== "listed" || product.deliveryMode !== "escrow" || isSeller ||
        v3PurchaseBusyRef.current || v3MainnetQuoteBusy) return
    if(!tonConnectUI.wallet){await tonConnectUI.openModal();return}
    // Refuse a second wallet request before even regenerating a quote.
    // A local attempt is an uncertain payment, never safe to retry blindly.
    const existingAttemptKey = pendingMainnetPurchaseKey()
    if (existingAttemptKey && window.localStorage.getItem(existingAttemptKey) !== null) {
      setV3MainnetOrderWatching(true)
      setV3MainnetQuoteMessage(t(
        "Purchase already attempted for this wallet. No new payment was requested; check the existing order below.",
        "当前钱包已发起购买，不会再次请求付款。请在下方查询原订单。"
      ))
      return
    }
    v3PurchaseBusyRef.current = true
    const epoch = v3ObservationEpoch.current
    try {
      // Re-run all custody, product, seller, price and contract checks, and
      // regenerate the quote at the instant the customer elects to purchase.
      let request = await previewV3MainnetPurchase()
      if (!request) throw new Error("Mainnet checkout verification did not complete")
      const wallet = tonConnectUI.wallet
      if (!wallet || wallet.account.chain !== "-239" ||
          epoch !== v3ObservationEpoch.current ||
          !Address.parse(wallet.account.address).equals(Address.parse(request.from))) {
        throw new Error("The Mainnet buyer wallet changed")
      }
      const metadata = product.productMetadata ?? {}
      const productId = BigInt(String(metadata.v3_mainnet_product_id ?? "0"))
      const contract = String(metadata.v3_mainnet_marketplace_address ?? "")
      const current = await readV3MainnetProductOrder(productId, contract)
      if (current.productStatus !== 2n || current.orderId !== null ||
          !Number.isFinite(Date.parse(current.observedAt)) ||
          Date.now() - Date.parse(current.observedAt) > 15000 ||
          epoch !== v3ObservationEpoch.current ||
          tonConnectUI.wallet?.account.chain !== "-239" ||
          !tonConnectUI.wallet.account.address ||
          !Address.parse(tonConnectUI.wallet.account.address).equals(Address.parse(request.from)) ||
          Math.floor(Date.now() / 1000) + 15 >= request.validUntil) {
        throw new Error("Mainnet purchase state changed; no wallet request was sent")
      }
      const lockKey = pendingMainnetPurchaseKey()
      if (!lockKey) throw new Error("Connected Mainnet buyer or product binding changed")
      if (window.localStorage.getItem(lockKey)) {
        throw new Error("This wallet has already attempted this purchase. Check chain order status; do not pay again.")
      }
      const {data: release, error: releaseError} = await supabase.functions.invoke(
        "marketplace-v3-mainnet-readonly",{body:{method:"checkoutReleaseStatus",product_id:productId.toString(10)}}
      )
      if (releaseError || release?.success !== true || release.network !== "mainnet" ||
          release.checkout_enabled !== true || release.maySign !== false ||
          release.mayBroadcast !== false || !v3MainnetReleaseRef.current ||
          epoch !== v3ObservationEpoch.current) {
        throw new Error("Mainnet purchase release is not approved")
      }
      if (release.release_scope === "s09_single_order" &&
          (productId !== 1n || request.messages.length !== 1 ||
           request.messages[0].amount !== "210000000" || request.network !== "-239")) {
        throw new Error("S09 one-order acceptance scope or amount mismatch")
      }
      // The release lookup is asynchronous. The buyer, contract and listing
      // can change while it is pending; perform a final account and order
      // check immediately before opening the TON Connect payment modal.
      const finalWallet = tonConnectUI.wallet
      if (epoch !== v3ObservationEpoch.current ||
          !v3MainnetReleaseRef.current ||
          !finalWallet || finalWallet.account.chain !== "-239" ||
          !Address.parse(finalWallet.account.address).equals(Address.parse(request.from)) ||
          lockKey !== pendingMainnetPurchaseKey() ||
          window.localStorage.getItem(lockKey) !== null ||
          Math.floor(Date.now() / 1000) + 15 >= request.validUntil) {
        throw new Error("Wallet, product or Mainnet release changed; wallet payment was not opened")
      }
      const finalObservation = await readV3MainnetProductOrder(productId, contract)
      if (finalObservation.productStatus !== 2n || finalObservation.orderId !== null ||
          !Number.isFinite(Date.parse(finalObservation.observedAt)) ||
          Date.now() - Date.parse(finalObservation.observedAt) > 15000 ||
          epoch !== v3ObservationEpoch.current ||
          !tonConnectUI.wallet || tonConnectUI.wallet.account.chain !== "-239" ||
          !Address.parse(tonConnectUI.wallet.account.address).equals(Address.parse(request.from)) ||
          !v3MainnetReleaseRef.current ||
          lockKey !== pendingMainnetPurchaseKey() ||
          Math.floor(Date.now() / 1000) + 15 >= request.validUntil) {
        throw new Error("Mainnet listing or wallet changed; payment request cancelled")
      }
      // The quote displayed above was informational. Before asking TON
      // Connect to pay, persist one canonical server-issued purchase intent.
      // The server independently enforces the same S09 release gate, current
      // chain listing, exact price, buyer wallet and unique payment query ID.
      // No browser-provided transaction hash can create a chain order.
      const { data: intent, error: intentError } = await buyerRequest(epoch,
        "marketplace-v3-mainnet-purchase-intent", {
          body: {
            product_uuid: product.id,
            product_id: productId.toString(10),
            marketplace_address: contract,
            buyer_address: request.from,
            price_nano: (BigInt(request.messages[0].amount) - 200000000n).toString(10),
          },
        }
      )
      if (intentError || intent?.success !== true || intent?.network !== "mainnet" ||
          typeof intent?.intent_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(intent.intent_id) ||
          intent.product_id !== productId.toString(10) ||
          intent.marketplace_raw !== Address.parse(contract).toRawString().toLowerCase() ||
          intent.buyer_wallet_raw !== Address.parse(request.from).toRawString().toLowerCase() ||
          intent.price_nano !== (BigInt(request.messages[0].amount) - 200000000n).toString(10) ||
          intent.reserve_nano !== "200000000" ||
          typeof intent.query_id !== "string" ||
          !/^[1-9][0-9]{0,19}$/.test(intent.query_id) ||
          BigInt(intent.query_id) > 0xffff_ffff_ffff_ffffn ||
          !Number.isSafeInteger(intent.deadline_seconds) ||
          intent.maySign !== false || intent.mayBroadcast !== false) {
        throw new Error("Mainnet server purchase intent not persisted; payment not requested")
      }
      const issuedAt = Math.floor(Date.now() / 1000)
      const canonicalQuote = prepareMarketplaceV3MainnetQuote({
        marketplaceAddress: contract,
        productId,
        priceNano: BigInt(intent.price_nano),
        queryId: BigInt(intent.query_id),
        nowSeconds: issuedAt,
        deadlineSeconds: intent.deadline_seconds,
      })
      request = buildMarketplaceV3MainnetWalletRequest({
        quote: canonicalQuote,
        expectedMarketplaceAddress: contract,
        walletChain: "-239",
        buyerAddress: intent.buyer_wallet_raw,
        nowSeconds: issuedAt,
      })
      await checkBuyerPage(epoch);
      if (request.messages.length !== 1 ||
          request.messages[0].amount !==
            (BigInt(intent.price_nano) + BigInt(intent.reserve_nano)).toString(10) ||
          request.from !== Address.parse(intent.buyer_wallet_raw).toRawString() ||
          epoch !== v3ObservationEpoch.current ||
          !tonConnectUI.wallet || tonConnectUI.wallet.account.chain !== "-239" ||
          !Address.parse(tonConnectUI.wallet.account.address).equals(Address.parse(request.from)) ||
          lockKey !== pendingMainnetPurchaseKey() ||
          window.localStorage.getItem(lockKey) !== null ||
          !v3MainnetReleaseRef.current) {
        throw new Error("Mainnet wallet or canonical server intent changed; no payment requested")
      }
      // Display the exact authoritative order intent used in the wallet.
      setV3MainnetPrepared({
        productId: productId.toString(10),
        buyerAddress: intent.buyer_wallet_raw,
        contractAddress: intent.marketplace_raw,
        priceNano: intent.price_nano,
        reserveNano: intent.reserve_nano,
        totalNano: request.messages[0].amount,
        queryId: intent.query_id,
        expiresAt: intent.deadline_seconds,
      })
      // Preserve an uncertain wallet submission as an attempted payment.
      // A wallet rejection must never automatically retry or submit twice.
      window.localStorage.setItem(lockKey, JSON.stringify({
        network: "-239", payload: request.messages[0].payload,
        intentId: intent.intent_id, queryId: intent.query_id,
        createdAt: new Date().toISOString(), state: "wallet-requested"
      }))
      // The durable attempt lock is already stored. Chain monitoring must
      // not depend on a mobile wallet returning a TON Connect response.
      setV3MainnetOrderWatching(true)
      setV3MainnetOrderPhase("waiting")
      setV3MainnetQuoteMessage(t(
        "Confirm this payment in your wallet. Monitoring on-chain order status; do not pay twice.",
        "请在钱包内确认付款。网页将自动查询链上订单，请勿重复付款。"
      ))
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          tonConnectUI.sendTransaction(request, { modals: [], notifications: ["before"] }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Wallet acknowledgement timed out")), 30000)
          })
        ])
      } catch {
        // Rejection and timeout are both uncertain after dispatch. Never
        // clear the lock, retry, or reset the current chain observation.
        if (epoch === v3ObservationEpoch.current) {
          setV3MainnetQuoteMessage(t(
            "Wallet acknowledgement unavailable. Do not pay again; monitoring will continue.",
            "钱包回执未返回。请勿再次付款，网页将继续查询链上订单。"
          ))
        }
      } finally {
        if (timer !== undefined) clearTimeout(timer)
        if (epoch === v3ObservationEpoch.current) void v3MainnetRefresh.current()
      }
    } catch (cause) {
      if (epoch === v3ObservationEpoch.current) {
        setV3MainnetQuoteMessage(cause instanceof Error ? cause.message : "Mainnet purchase unavailable")
      }
    } finally {
      v3PurchaseBusyRef.current = false
    }
  }

  async function readV3MainnetOrderStatus() {
    if (v3MainnetOrderInFlight.current || !product || isV4Listing) return
    v3MainnetOrderInFlight.current = true
    const observationEpoch = v3ObservationEpoch.current
    setV3MainnetOrderBusy(true)
    setV3MainnetOrderMessage(t("Reading Mainnet V3 order…", "正在查询 V3 主网订单……"))
    try {
      // Only products explicitly bound to a Mainnet V3 contract may be read.
      // Never reuse a Testnet product ID or an unqualified legacy ID.
      const metadata = product.productMetadata ?? {}
      const chainProductId = metadata.v3_mainnet_product_id
      const mainnetAddress = metadata.v3_mainnet_marketplace_address
      if ((typeof chainProductId !== "string" && typeof chainProductId !== "number") ||
          (typeof chainProductId === "number" && !Number.isSafeInteger(chainProductId)) ||
          !/^[1-9][0-9]*$/.test(String(chainProductId)) ||
          typeof mainnetAddress !== "string" || !mainnetAddress.trim()) {
        throw new Error(t(
          "This listing has not been bound to a deployed Mainnet V3 product. No payment is available.",
          "该商品尚未绑定已部署的 V3 主网合约及商品编号，无法购买。"
        ))
      }
      const productId = BigInt(chainProductId)
      if (productId > 0xffff_ffff_ffff_ffffn) throw new Error("Invalid Mainnet V3 product ID")
      const expected = Address.parse(mainnetAddress)
      if (expected.workChain !== 0 ||
          (product.marketplaceContractAddress &&
           !Address.parse(product.marketplaceContractAddress).equals(expected))) {
        throw new Error("Mainnet V3 Marketplace binding does not match this listing")
      }
      const observation = await readV3MainnetProductOrder(productId, mainnetAddress)
      if (observationEpoch !== v3ObservationEpoch.current) return
      if (observation.orderId === null) {
        // A wallet may have accepted a request whose transaction has not yet
        // reached the Marketplace. Continue observing instead of silently
        // stopping or suggesting that the customer should pay a second time.
        const pendingKey = pendingMainnetPurchaseKey()
        const locallyPending = pendingKey !== null && window.localStorage.getItem(pendingKey) !== null
        setV3MainnetOrderWatching(locallyPending)
        setV3MainnetOrderPhase(locallyPending ? "waiting" : null)
        setV3MainnetOrderMessage(locallyPending
          ? t("The previous Mainnet purchase attempt is awaiting chain indexing. Do not pay again; this page will keep checking.", "此前的主网购买请求仍待链上索引。请勿重复付款，此页面将继续查询。")
          : t("No on-chain order is recorded for this Mainnet listing. This read-only result does not authorize payment.", "主网链上尚无关联订单。本次只读查询不构成付款授权。"))
        return
      }
      const status = observation.productStatus?.toString() ?? "unknown"
      const reserve = observation.reserveStatus?.toString() ?? "unknown"
      const buyerWallet = tonConnectUI.wallet
      if (!buyerWallet || buyerWallet.account.chain !== "-239") {
        setV3MainnetOrderWatching(false)
        setV3MainnetOrderPhase(null)
        setV3MainnetOrderMessage(t(
          "Connect your Mainnet wallet to view the buyer-specific order progress.",
          "请连接主网钱包以查看与该买家对应的订单进度。"
        ))
        return
      }
      const buyerAddress = Address.parse(buyerWallet.account.address)
      if (buyerAddress.workChain !== 0) throw new Error("Unexpected connected wallet workchain")
      // An indexed order is a server-observed projection, not an instruction to
      // pay or an independent finality proof. Compare its immutable IDs against
      // the live on-chain getter before showing customer-facing progress.
      const { data: mirror, error: mirrorError } = await buyerRequest(observationEpoch,
        "marketplace-v3-mainnet-order-status",
        { body: { product_id: productId.toString(10), marketplace_address: mainnetAddress,
          buyer_address: buyerAddress.toRawString() } }
      )
      if (observationEpoch !== v3ObservationEpoch.current ||
          !tonConnectUI.wallet?.account.address ||
          !Address.parse(tonConnectUI.wallet.account.address).equals(buyerAddress)) return
      let completed = false
      let buyerOrderVerified = false
      let progress = t(
        "No indexed purchase for this connected wallet, or the Mainnet order index is unavailable.",
        "当前钱包没有已索引的购买订单，或主网订单索引暂不可用。"
      )
      if (!mirrorError && mirror?.success === true &&
          mirror?.network === "mainnet" && mirror?.maySign === false &&
          mirror?.mayBroadcast === false && mirror?.found === true &&
          mirror?.product_id === productId.toString(10) &&
          mirror?.order_id === observation.orderId.toString(10) &&
          ["unverified", "observed", "finalized", "rejected", "manual_review"].includes(mirror.payment_state) &&
          ["unverified", "observed", "finalized", "bounced", "manual_review"].includes(mirror.nft_delivery_state) &&
          ["unverified", "allocated", "in_flight", "refunded", "settled", "manual_review"].includes(mirror.reserve_state) &&
          ["unverified", "pending", "observed", "finalized", "manual_review"].includes(mirror.settlement_state) &&
          typeof mirror.completed === "boolean" &&
          (mirror.settlement_progress === null ||
            ["quorum_assembled", "prepared_only", "submission_uncertain", "vault_observed_unfinalized"].includes(mirror.settlement_progress))) {
        buyerOrderVerified = true
        const fullyFinalized = mirror.payment_state === "finalized" &&
          mirror.nft_delivery_state === "finalized" &&
          mirror.settlement_state === "finalized" &&
          mirror.reserve_state === "refunded"
        if (mirror.completed !== fullyFinalized) {
          throw new Error(t(
            "Mainnet order completion disagrees with its verified phases.",
            "主网订单完成状态与各项确认阶段不一致。"
          ))
        }
        completed = fullyFinalized
        setV3MainnetOrderPhase(fullyFinalized ? "completed" :
          ["rejected", "manual_review"].includes(mirror.payment_state) ||
          ["bounced", "manual_review"].includes(mirror.nft_delivery_state) ||
          mirror.reserve_state === "manual_review" ||
          mirror.settlement_state === "manual_review" ? "attention" :
          mirror.nft_delivery_state !== "finalized" ? 
            (mirror.payment_state === "unverified" ? "waiting" : "delivery") :
          mirror.settlement_state !== "finalized" ||
          mirror.reserve_state !== "refunded" ? "settlement" : "payment")
        const payment = mirror.payment_state === "observed"
          ? t("Payment observed (not finalized)", "已观察到付款（尚未最终确认）")
          : mirror.payment_state === "finalized"
            ? t("Payment finalized by index", "索引记录付款已最终确认")
            : t(`Payment: ${mirror.payment_state}`, `付款：${mirror.payment_state}`)
        const settlementProgress = mirror.settlement_progress === "quorum_assembled"
          ? t("3/3 signatures assembled", "已组装 3/3 签名")
          : mirror.settlement_progress === "prepared_only"
            ? t("Settlement prepared; not submitted", "结算已准备，尚未提交")
            : mirror.settlement_progress === "submission_uncertain"
              ? t("Settlement submission uncertain; checking chain", "结算提交状态未知，正在核对链上结果")
              : mirror.settlement_progress === "vault_observed_unfinalized"
                ? t("Vault change observed; finality not established", "已观察到 Vault 变更，尚未确认最终性")
                : ""
        progress = t(
          `${payment}; NFT delivery: ${mirror.nft_delivery_state}; reserve: ${mirror.reserve_state}; settlement: ${mirror.settlement_state}. ${settlementProgress} Read-only server index, not a fresh finality proof.`,
          `${payment}；NFT 交付：${mirror.nft_delivery_state}；预留金：${mirror.reserve_state}；结算：${mirror.settlement_state}。${settlementProgress}以上为只读服务器记录，不是实时最终性证明。`
        )
      } else if (!mirrorError && mirror?.success === true &&
                 mirror?.found === true && mirror?.order_id !== observation.orderId.toString(10)) {
        throw new Error(t("Mainnet order index conflicts with on-chain order ID.", "主网索引订单编号与链上订单不一致。"))
      }
      // A chain order could belong to another buyer, OR the server index
      // could simply lag behind the connected buyer's chain payment.
      // A found:false projection cannot distinguish those cases. Preserve
      // the duplicate-payment lock and continue read-only checks; never
      // imply this order belongs to the connected wallet.
      const localKey = pendingMainnetPurchaseKey()
      const locallyAttempted = localKey !== null && window.localStorage.getItem(localKey) !== null
      if (locallyAttempted && !mirrorError && mirror?.success === true &&
          mirror.network === "mainnet" && mirror.found === false) {
        setV3MainnetOrderWatching(true)
        setV3MainnetOrderPhase("waiting")
        setV3MainnetOrderMessage(t(
          "This listing has an on-chain order, but your buyer-specific record is not indexed yet. It may belong to another buyer or indexing may be delayed. Do not pay again; monitoring will continue.",
          "该商品已有链上订单，但暂未索引到当前买家。可能是其他买家下单，也可能是索引延迟。请勿重复付款，系统将继续查询。"
        ))
        return
      }
      if (!buyerOrderVerified) {
        // An unverified order is not this wallet's purchase. If this wallet
        // already submitted a request, keep its duplicate-payment lock and
        // monitor indexing; otherwise do not poll another buyer's order.
        setV3MainnetOrderWatching(locallyAttempted)
        setV3MainnetOrderPhase(locallyAttempted ? "waiting" : null)
        setV3MainnetOrderMessage(locallyAttempted
          ? t("Your purchase attempt is not yet matched to the buyer order index. This chain order may belong to someone else; do not pay again. Continue checking your wallet history.",
              "此前的购买尝试尚未匹配到买家订单索引。链上订单可能属于其他买家，请勿重复付款，并核对钱包交易记录。")
          : t("The listing has an on-chain order, but no order is verified for your connected wallet.",
              "该商品已有链上订单，但当前钱包尚无已确认关联的订单。"))
        return
      }
      // A finalized buyer-specific projection ends polling, but it never
      // clears the durable payment-attempt lock or treats local state as
      // authorization for a new transaction.
      setV3MainnetOrderWatching(!completed)
      setV3MainnetOrderMessage(t(
        `Mainnet order #${observation.orderId.toString()}, listing status ${status}, reserve getter ${reserve}. ${progress}`,
        `主网订单 #${observation.orderId.toString()}，商品状态码 ${status}，链上预留金状态码 ${reserve}。${progress}`
      ))
    } catch (cause) {
      if (observationEpoch === v3ObservationEpoch.current) {
        setV3MainnetOrderMessage(cause instanceof Error ? cause.message : "Mainnet order query failed")
      }
    } finally {
      v3MainnetOrderInFlight.current = false
      setV3MainnetOrderBusy(false)
    }
  }

  // Only the mounted customer page polls. This never signs, pays, or dispatches
  // transactions; a page navigation or wallet change cancels the watch.
  v3MainnetRefresh.current = readV3MainnetOrderStatus
  // Restore monitoring after a page reload or wallet reconnect. This only
  // reads chain state and never resubmits a wallet transaction.
  useEffect(() => {
    if (!product || !walletAddress || !buyerPage) return
    const key = pendingMainnetPurchaseKey()
    if (!key) return
    try {
      if (window.localStorage.getItem(key) === null) {
        // Sold listings remain readable by the original buyer on another device.
        if (product.status === "sold" && !isSeller) void v3MainnetRefresh.current()
        return
      }
      setV3MainnetOrderWatching(true)
      setV3MainnetOrderPhase("waiting")
      void v3MainnetRefresh.current()
    } catch {
      // Storage is optional, not payment authorization.
    }
  }, [id, product?.id, product?.status, walletAddress, tonConnectUI.wallet?.account.chain, isSeller,buyerPage])
  useEffect(() => {
    if (!v3MainnetOrderWatching) return
    const poll = window.setInterval(() => {
      if (!document.hidden) void v3MainnetRefresh.current()
    }, 15000)
    return () => window.clearInterval(poll)
  }, [v3MainnetOrderWatching, id, walletAddress, tonConnectUI.wallet?.account.chain])

  function delistKey(){
    if(!product||!isSeller||!walletAddress)return null;
    return "ton-marketplace:delist:"+product.id+":"+Address.parse(walletAddress).toRawString();
  }

  async function checkSellerDelist(send=false) {
    if(!product||!isSeller||product.deliveryMode!=="escrow"||delistInFlight.current||isV4Listing)return;
    const key=delistKey(),wallet=tonConnectUI.wallet;
    if(!key||!wallet||wallet.account.chain!=="-239")return;
    const seller=Address.parse(wallet.account.address).toRawString(),productUuid=product.id;
    const epoch=v3ObservationEpoch.current;
    const current=()=>epoch===v3ObservationEpoch.current&&tonConnectUI.wallet?.account.chain==="-239"&&Address.parse(tonConnectUI.wallet.account.address).toRawString()===seller;
    delistInFlight.current=true;
    if(send)setDelistBusy(true);
    try{
      if(!isWalletVerified){
        if(send){setDelistMessage(t("Verify your seller wallet, then select Delist again.","请验证卖家钱包后再次点击下架。"));await connectAndVerifyWallet();}
        return;
      }
      await ensureAnonymousSession();
      const {data,error}=await anonymousSupabase.functions.invoke("publish-nft-product",{body:{action:"seller-delist-status",product_uuid:productUuid,wallet_address:seller}});
      if(!current())return;
      if(error||data?.success!==true||data.mayBroadcast!==false){
        // Surface failures on deliberate action or an outstanding return,
        // not during ordinary background reads of an untouched listing.
        if(send||localStorage.getItem(key)!==null)throw Error(t("Unable to verify the seller and NFT return status. No new transaction was sent.","暂时无法核验卖家及 NFT 退回状态，未发起新交易。"));
        return;
      }
      if(data.delisted===true){
        localStorage.removeItem(key);
        invalidateListedProductsCache();
        try{sessionStorage.removeItem("ton-marketplace:wallet-assets:v2:"+walletAddress.toLowerCase());}catch{/* optional */}
        setDelistPending(false);
        navigate("/assets",{replace:true});
        return;
      }
      if(data.return_pending===true||localStorage.getItem(key)!==null){
        setDelistPending(true);
        setDelistMessage(t("Waiting for NFT return. Do not submit another transaction.","正在等待 NFT 退回，请勿重复提交。"));
        return;
      }
      if(!send)return;
      setDelistMessage("");
      if(data.can_cancel!==true||String(data.product_id)!==String(product.marketplaceProductId)||
         !product.marketplaceContractAddress||!Address.parse(data.marketplace_address).equals(Address.parse(product.marketplaceContractAddress))||
         !Address.parse(data.marketplace_address).equals(Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"))||
         !/^[1-9][0-9]{0,19}$/.test(data.product_id)||BigInt(data.product_id)>0xffff_ffff_ffff_ffffn||!current())throw Error(t("This listing is not eligible for delisting.","当前商品不符合下架条件。"));
      if(!current()||localStorage.getItem(key)!==null)return;
      const payload=beginCell().storeUint(0x71b00012,32).storeUint(BigInt(data.product_id),64).endCell().toBoc().toString("base64");
      const attempt=JSON.stringify({productId:data.product_id,requestedAt:Date.now()});
      localStorage.setItem(key,attempt);
      setDelistPending(true);
      setDelistMessage(t("Confirm the delisting transaction in your wallet.","请在钱包确认下架交易。"));
      // The chain, not the wallet bridge acknowledgement, determines success.
      // Persist the attempt before opening the wallet and release the read lock
      // immediately so the existing return observer can run concurrently.
      const sameAttempt=()=>current()&&localStorage.getItem(key)===attempt;
      const walletFailed=(cause:unknown)=>{
        if(!sameAttempt())return;
        if(cause instanceof Error&&cause.name==="UserRejectsError"){
          localStorage.removeItem(key);
          setDelistPending(false);
          setDelistMessage(t("Delisting cancelled.","已取消下架。"));
          return;
        }
        // A lost response does not justify resending. Keep the attempt lock.
        setDelistMessage(t("Waiting for NFT return. Do not submit another transaction.","正在等待 NFT 退回，请勿重复提交。"));
      };
      try{
        void tonConnectUI.sendTransaction({
          validUntil:Math.floor(Date.now()/1000)+300,network:"-239",from:seller,
          messages:[{address:Address.parse(data.marketplace_address).toString({bounceable:true,testOnly:false}),amount:toNano("0.2").toString(),payload}]
        }, { modals: [], notifications: [] }).then(()=>{
          if(sameAttempt())setDelistMessage(t("Waiting for NFT return. Do not submit another transaction.","正在等待 NFT 退回，请勿重复提交。"));
        },walletFailed);
      }catch(cause){walletFailed(cause);}
    }catch(cause){if(current())setDelistMessage(cause instanceof Error?cause.message:"Delisting unavailable");}
    finally{delistInFlight.current=false;setDelistBusy(false);}
  }
  delistWatchRef.current=()=>checkSellerDelist();
  useEffect(()=>{
    if(!isSeller||!product||product.deliveryMode!=="escrow")return;
    const key=delistKey();
    if(!key)return;
    // Poll only while a return is pending; leave untouched listings idle.
    let pending=delistPending;
    try{if(localStorage.getItem(key)!==null){pending=true;setDelistPending(true)}}catch{/* optional */}
    if(!pending)return;
    void delistWatchRef.current();
    const refresh=()=>{if(!document.hidden)void delistWatchRef.current()};
    const poll=window.setInterval(refresh,5000);
    document.addEventListener("visibilitychange",refresh);
    window.addEventListener("focus",refresh);
    return ()=>{
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("focus",refresh);
    };
  },[id,product?.id,isSeller,isWalletVerified,walletAddress,delistPending]);

  async function readV3TestnetOrderStatus() {
    if (v3OrderBusy || !product) return
    const observationEpoch = v3ObservationEpoch.current
    setV3OrderBusy(true)
    if (observationEpoch === v3ObservationEpoch.current) setV3OrderMessage("正在读取测试网链上订单状态……")
    try {
      const rawId = product.productMetadata?.v3_testnet_product_id ?? product.marketplaceProductId
      if (product.productMetadata?.v3_testnet_product_id == null && !product.marketplaceContractAddress) {
        throw new Error("商品缺少 V3 测试网合约绑定，无法可靠查询订单。")
      }
      if ((typeof rawId !== "string" && typeof rawId !== "number") ||
          (typeof rawId === "number" && !Number.isSafeInteger(rawId)) ||
          !/^[1-9][0-9]*$/.test(String(rawId))) {
        throw new Error("该商品没有有效的 V3 测试网链上商品编号。")
      }
      const chainId = BigInt(rawId)
      if (chainId > 0xffff_ffff_ffff_ffffn) throw new Error("V3 商品编号超出范围。")
      const diagnostic = await inspectMarketplaceV3TestnetProduct(chainId)
      if (product.marketplaceContractAddress &&
          !Address.parse(product.marketplaceContractAddress).equals(Address.parse(diagnostic.marketplaceAddress))) {
        throw new Error("商品关联的 Marketplace 合约不是当前 V3 测试网合约。")
      }
      if (diagnostic.existingOrderId === null) {
        if (observationEpoch === v3ObservationEpoch.current) setV3OrderMessage(diagnostic.status === 2n
          ? "测试网链上商品仍在出售，尚无订单。此查询不代表购买授权。"
          : `测试网链上商品状态：${diagnostic.status?.toString() ?? "不存在"}；尚无关联订单。`)
        return
      }
      // Order diagnostics can span several RPC reads. Confirm the same
      // order still occupies this product before presenting its state.
      const [latestOrder, latestStatus] = await Promise.all([
        readMarketplaceV3TestnetGetter("orderIdForProductV2", chainId),
        readMarketplaceV3TestnetGetter("productStatusV2", chainId),
      ])
      const latestOrderEntry = latestOrder.stack[0] as { type?: unknown; value?: unknown } | undefined
      const latestStatusEntry = latestStatus.stack[0] as { type?: unknown; value?: unknown } | undefined
      const parseChainNumber = (entry: { type?: unknown; value?: unknown } | undefined): bigint | null =>
        entry?.type === "num" && typeof entry.value === "string" &&
        (/^(0|[1-9][0-9]*)$/.test(entry.value) || /^0x[0-9a-fA-F]+$/.test(entry.value))
          ? BigInt(entry.value) : null
      if (latestOrder.stack.length !== 1 || latestStatus.stack.length !== 1 ||
          !Address.parse(latestOrder.contract_address).equals(Address.parse(diagnostic.marketplaceAddress)) ||
          !Address.parse(latestStatus.contract_address).equals(Address.parse(diagnostic.marketplaceAddress)) ||
          parseChainNumber(latestOrderEntry) !== diagnostic.existingOrderId ||
          parseChainNumber(latestStatusEntry) !== diagnostic.status) {
        throw new Error("查询期间订单或商品状态已改变，请重新查询。")
      }
      const reserve = diagnostic.reserveStatus === null ? "尚无状态" : diagnostic.reserveStatus.toString()
      const productStatusLabel: Record<string, string> = {
        "1": "已登记", "2": "出售中", "3": "处理中", "5": "已完成或终止（需核对收据）", "6": "退款或取消（需核对收据）",
      }
      const statusText = diagnostic.status === null ? "不存在" :
        productStatusLabel[diagnostic.status.toString()] ?? "未知状态"
      const orderMessage = diagnostic.status === 2n
        ? "链上仍显示出售中，但存在关联订单，状态冲突，请勿再次付款。"
        : "订单已占用商品，禁止重复付款。NFT 交付与预留金最终结算仍需独立链上收据证明。"
      if (observationEpoch === v3ObservationEpoch.current) setV3OrderMessage(`测试网订单 #${diagnostic.existingOrderId.toString()}；商品：${statusText}；预留金状态码：${reserve}。${orderMessage}`)
    } catch (cause) {
      if (observationEpoch === v3ObservationEpoch.current) setV3OrderMessage(cause instanceof Error ? cause.message : "订单状态读取失败。")
    } finally {
      setV3OrderBusy(false)
    }
  }

  if (loading || (product !== null && product.id !== id)) {
    return (
      <div className="rounded-3xl border border-white/10 p-6 text-sm text-zinc-400">
        {t("Loading product details…", "正在加载商品详情…")}
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-4 rounded-3xl border border-white/10 p-6">
        <h1 className="text-2xl text-white">
          {t("Failed to load product", "读取商品失败")}
        </h1>
        <p className="text-sm text-red-300">{error}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full border border-white/20 px-4 py-2 text-sm text-white"
        >
          {t("Reload", "重新加载")}
        </button>
        <button type="button" onClick={goBack} className="block text-sm text-zinc-400 underline">
          {t("Back", "返回上一页")}
        </button>
      </div>
    )
  }

  if (!product) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl text-white">
          {t("Product Not Found", "未找到商品")}
        </h1>
        <p className="text-sm text-zinc-400">
          {t(
            "This product may not exist, may have been delisted, or may no longer be available.",
            "商品可能不存在、已下架，或不再出售。"
          )}
        </p>
        <button type="button" onClick={goBack} className="text-sm text-zinc-400 underline">
          {t("Back", "返回上一页")}
        </button>
      </div>
    )
  }

  const typeLabel =
    language === "en"
      ? PRODUCT_TYPE_LABELS[product.type]
      : PRODUCT_TYPE_LABELS_ZH[product.type]

  const metadata = product.productMetadata ?? {}
  const animatedUrl = typeof metadata.animated_url === "string" ? metadata.animated_url : null
  const telegramUrl = typeof metadata.telegram_url === "string" ? metadata.telegram_url : null
  const giftAnimation = giftAnimationUrl(product)
  const rawAttributes = metadata.attributes
  const attributes = rawAttributes && typeof rawAttributes === "object" && !Array.isArray(rawAttributes)
    ? Object.entries(rawAttributes as Record<string, unknown>).filter(([, value]) => typeof value === "string" && value.trim())
    : []
  const attributeLabels: Record<string, [string, string]> = {
    model: ["Model", "型号"],
    backdrop: ["Backdrop", "背景"],
    symbol: ["Symbol", "符号"],
    quantity: ["Quantity", "数量"],
    number: ["Number", "编号"],
  }

  const isGift = product.type === "gift"
  const giftSource = giftAnimation?.match(/^https:\/\/nft\.fragment\.com\/gift\/([a-z0-9_-]+)\.lottie\.json$/)?.[1]
  const historyUrl = giftDetails.data?.fragmentUrl ?? (giftSource ? "https://fragment.com/gift/" + giftSource : null)
  const walletLink = (address: string) => "https://tonviewer.com/" + encodeURIComponent(address)
  const shortWallet = (address: string) => address.length > 24 ? address.slice(0, 12) + " ... " + address.slice(-10) : address
  const attributeValue = (key: string) => {
    const value = giftDetails.data?.attributes?.[key] ?? attributes.find(([name]) => name === key)?.[1]
    return typeof value === "string" ? value : null
  }
  const giftRows: [string, string | null][] = [
    [t("Owner", "持有人"), giftDetails.data?.owner ?? null],
    [t("Model", "型号"), attributeValue("model")],
    [t("Backdrop", "背景"), attributeValue("backdrop")],
    [t("Symbol", "符号"), attributeValue("symbol")],
    [t("Issued", "发行数量"), giftDetails.data?.issued ?? attributeValue("quantity")],
  ]

  return (
    <div className={isGift ? "mx-auto max-w-4xl space-y-5" : "mx-auto max-w-xl space-y-6 rounded-3xl border border-white/10 p-6"}>
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={goBack} aria-label={t("Back", "返回上一页")} title={t("Back", "返回上一页")}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7" /></svg>
        </button>
        {isGift ? <>
          <h1 className="min-w-0 break-words text-2xl font-bold text-white sm:text-3xl">{product.title}</h1>
          <span className={product.status === "sold" ? "rounded-md bg-red-500/10 px-2 py-1 text-xs font-semibold text-red-300" : "rounded-md bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-300"}>{product.status === "sold" ? t("Sold", "已售出") : t("For sale", "出售中")}</span>
        </> : <p className="text-xs uppercase tracking-wider text-zinc-500">{typeLabel}</p>}
        {product.nftItemAddress&&<AssetWatchLink id={product.id} source="product"/>}
      </header>
      <div className={isGift ? "grid min-w-0 items-start gap-6 md:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]" : "space-y-6"}>
        <div className={isGift ? "order-1 min-w-0 space-y-3 md:order-2" : "space-y-6"}>
      {giftAnimation ? (
        <GiftDetailMedia key={giftAnimation} imageUrl={product.imageUrl} animationUrl={giftAnimation}
          title={product.title} replayLabel={t("Replay gift animation", "重新播放礼物动画")} />
      ) : product.imageUrl && (
        <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
          <img
            src={product.imageUrl}
            alt={product.title}
            className="absolute inset-0 h-full w-full object-cover"
            onError={(event) => {
              event.currentTarget.style.display = "none"
            }}
          />
        </div>
      )}

      {animatedUrl && !giftAnimation && (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/20">
          <video src={animatedUrl} controls playsInline preload="metadata" className="max-h-[520px] w-full object-contain" />
        </div>
      )}


          {isGift && telegramUrl && (
            <a href={telegramUrl} target="_blank" rel="noreferrer" className="inline-block break-all text-sm text-sky-300 hover:underline">{t("View original Telegram gift page", "查看 Telegram 原始礼物页面")}</a>
          )}
        </div>
        <div className={isGift ? "order-2 min-w-0 space-y-5 md:order-1" : "space-y-6"}>
          {isGift ? (
            <>
              <dl className="overflow-hidden rounded-xl bg-[#202930] text-sm">
                {giftRows.map(([label, value], index) => (
                  <div key={label} className="grid grid-cols-[minmax(78px,0.8fr)_minmax(0,1.6fr)] gap-3 border-b border-black/20 px-4 py-3 last:border-0">
                    <dt className="text-[#9aabba]">{label}</dt>
                    <dd className="min-w-0 break-words font-semibold text-white">{index === 0 && value ? <>{giftDetails.data?.ownerAddress ? <a href={walletLink(giftDetails.data.ownerAddress)} target="_blank" rel="noreferrer" title={giftDetails.data.ownerAddress} className="text-sky-300 hover:underline">{shortWallet(value)}</a> : <span>{value}</span>}</> : value ?? (giftDetails.busy && (index === 0 || index === 4) ? t("Loading…", "加载中…") : "—")}</dd>
                  </div>
                ))}
              </dl>
              <section className="overflow-hidden rounded-xl bg-[#202930]">
                <div className="bg-[#283440] px-4 py-3 text-sm font-medium text-[#9aabba]">{t("Sale Price", "出售价格")}</div>
                <div className="flex items-center gap-2 px-4 py-4 text-lg font-bold text-white">
                  <GramTokenMark className="h-5 w-5" />{displayPrice??t("Rate unavailable","汇率暂不可用")}{anchor&&<small className="text-xs text-zinc-400">{anchorLabel(anchor)} USDT</small>}
                </div>
              </section>
            </>
          ) : (
            <>
              {attributes.length > 0 && (
                <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <h2 className="mb-3 text-sm font-semibold text-white">{t("Collectible attributes", "收藏品属性")}</h2>
                  <dl className="grid grid-cols-2 gap-3">
                    {attributes.map(([key, value]) => (
                      <div key={key} className="min-w-0">
                        <dt className="text-xs text-zinc-500">{attributeLabels[key]?.[language === "en" ? 0 : 1] ?? key}</dt>
                        <dd className="mt-1 break-words text-sm text-zinc-200">{String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
              {telegramUrl && <a href={telegramUrl} target="_blank" rel="noreferrer" className="inline-block text-sm text-sky-300 underline">{t("View original Telegram gift page", "查看 Telegram 原始礼物页面")}</a>}
              {product.type === "username" && <p className="text-base font-medium tracking-wide text-zinc-300">username</p>}
              <h1 className="text-4xl font-medium text-white">{product.type === "number" ? formatTelegramNumber(product.title) : product.title}</h1>
              <p className="text-zinc-400">{product.subtitle}</p>
              <p className="flex items-center gap-2 text-3xl font-semibold text-emerald-300"><GramTokenMark className="h-7 w-7" />{displayPrice??t("Rate unavailable","汇率暂不可用")}{anchor&&<small className="text-xs text-zinc-400">{anchorLabel(anchor)} USDT</small>}</p>
            </>
          )}

      <AdminSaleCountdown product={product}/>
      {product.status === "sold" && (
        <p role="status" className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-100">
          {t("Sold — new purchases are closed. Existing buyer order details remain available below.",
             "商品已售出，不能再次购买。原买家仍可在下方查询订单进度。")}
        </p>
      )}

      {anchorConfirmation&&<AnchorPurchaseConfirmation total={anchorConfirmation.total} t={t} onCancel={()=>resolveAnchorConfirmation(false)} onConfirm={()=>resolveAnchorConfirmation(true)}/>}
      {isV4Listing ? (
        <section className="space-y-3">
          {isSeller&&new URLSearchParams(window.location.search).get("negotiation")==="unsaved"&&<p role="alert" className="text-sm text-amber-200">{t("Listing completed, but contact was not saved. Set it below; no extra listing transaction is required.","商品已上架，但联系方式未保存。请在下方重新设置，无需再次上架交易。")}</p>}
          {product.status==="listed"&&product.listingMode!=="auction"&&isSeller&&isWalletVerified&&<V4NegotiationSeller key={product.id} productId={product.id} t={t}/>}
          {product.status==="listed"&&!isSeller&&<button type="button" onClick={()=>void previewV4MainnetPurchase()} disabled={v3MainnetQuoteBusy} className="w-full rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{v3MainnetQuoteBusy?t("Checking…","正在核验…"):t("Check V4 purchase quote","查询 V4 购买报价")}</button>}
          <p role="status" className="text-xs text-zinc-400">{isSeller?t("V4 seller delisting is not yet enabled.","V4 卖家下架尚未开放。"):t("V4 payment and settlement are not yet enabled.","V4 付款及结算尚未开放。")}</p>
          {!isSeller&&product.listingMode!=="auction"&&<div className="flex gap-2">
            {product.status==="listed"&&<button type="button" onClick={()=>void submitV4MainnetPurchase()} disabled={true} className="flex-1 rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{t("Buy","购买")}</button>}
            <V4NegotiationBuyer key={product.id+":"+walletAddress} productId={product.id} listed={product.status==="listed"} t={t}/>
          </div>}
          {v3MainnetOrderMessage&&<p role="status" className="text-xs text-zinc-300">{v3MainnetOrderMessage}</p>}
          {v3MainnetQuoteMessage&&<p role="status" className="text-xs text-zinc-300">{v3MainnetQuoteMessage}</p>}
        </section>
      ) : product.deliveryMode === "manual" ? (
        <section className="space-y-3">
          {product.status === "listed" && !checkout && (
            <button type="button" onClick={() => void startManualCheckout()} disabled={checkoutBusy} className="w-full rounded-full bg-sky-600 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
              {checkoutBusy ? "正在创建订单…" : "立即购买"}
            </button>
          )}
          {checkout && (
            <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex items-center justify-between gap-3"><span className="text-xs text-zinc-500">订单号</span><span className="text-sm font-semibold text-white">{checkout.orderNo}</span></div>
              <div className="flex items-center justify-between gap-3"><span className="text-xs text-zinc-500">应付金额</span><span className="text-lg font-bold text-white">{checkout.amount} {checkout.currency}</span></div>
              <div><p className="mb-1 text-xs text-zinc-500">收款钱包</p><p className="break-all rounded-lg bg-black/20 p-3 text-xs text-zinc-300">{checkout.paymentAddress}</p></div>
              <p className="text-xs text-amber-200">请使用当前已验证的钱包付款，并在备注中保留订单号。订单有效期至：{new Date(checkout.expiresAt).toLocaleString()}</p>
              {!paymentVerified && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <button type="button" onClick={() => void payManualOrder()} disabled={checkoutBusy} className="rounded-full bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">使用 TON Connect 付款</button>
                  <button type="button" onClick={() => void verifyManualPayment(checkout.orderId)} disabled={checkoutBusy} className="rounded-full border border-white/15 px-4 py-2.5 text-sm text-zinc-200 hover:bg-white/5 disabled:opacity-50">核实付款</button>
                </div>
              )}
              {paymentVerified && <p className="text-sm text-emerald-300">已确认收款 · 等待管理员人工交付</p>}
            </div>
          )}
          {checkoutMessage && <p role="status" className="rounded-xl bg-white/[0.05] p-3 text-xs leading-5 text-zinc-300">{checkoutMessage}</p>}
        </section>
      ) : (
        <>
          {product.status==="listed" && (isSeller ? (
            <button type="button" onClick={()=>{if(walletAddress&&!delistInFlight.current){setDelistMessage("");setDelistConfirmation({productId:product.id,seller:Address.parse(walletAddress).toRawString()})}}} disabled={delistBusy||delistPending} className="w-full rounded-xl bg-[#b74747] px-4 py-3 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">
              {delistPending?t("Delisting…","下架中…"):delistBusy?t("Checking…","正在核验…"):t("Delist","下架")}
            </button>
          ) : (
            <>
              <button type="button" onClick={()=>void submitV3MainnetPurchase()} disabled={!v3MainnetCheckoutEnabled||v3MainnetQuoteBusy||v3MainnetOrderWatching} className="w-full rounded-xl bg-sky-600 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50">
                {v3MainnetOrderWatching?t("Purchase pending…","购买处理中…"):v3MainnetQuoteBusy?t("Preparing purchase…","正在准备购买…"):t("Buy","购买")}
              </button>
              {v3MainnetCheckoutEnabled && <p className="text-xs text-zinc-400">{t("Total with 0.2 GRAM reserve","含 0.2 GRAM 预留金的总额")}: {formatMainnetTon((toNano(product.priceTonExact)+200000000n).toString())} GRAM</p>}
              {!v3MainnetCheckoutEnabled&&<p role="status" className="text-xs text-zinc-400">{v3MainnetReleaseStatus==="checking"?t("Checking availability…","正在检查购买状态…"):t("Purchase currently unavailable.","暂不可购买。")}</p>}
            </>
          ))}
          {delistConfirmation&&isSeller&&product.status==="listed"&&delistConfirmation.productId===product.id&&delistConfirmation.seller===Address.parse(walletAddress).toRawString()&&!delistPending&&<DelistConfirmation name={product.title} t={t} onCancel={()=>setDelistConfirmation(null)} onConfirm={()=>{setDelistConfirmation(null);void checkSellerDelist(true)}}/>}
          {isSeller&&delistMessage&&<p role="status" className="text-sm text-zinc-300">{delistMessage}</p>}
          {!isSeller&&v3MainnetPrepared&&v3MainnetOrderWatching&&<p className="text-xs text-zinc-400">{t("Wallet payment total","钱包付款总额")}: {formatMainnetTon(v3MainnetPrepared.totalNano)} GRAM</p>}
          {!isSeller&&v3MainnetQuoteMessage&&<p role="status" className="text-xs text-zinc-300">{v3MainnetQuoteMessage}</p>}
          {!isSeller && v3MainnetOrderWatching && (
            <p className="text-xs text-sky-300">{t(
              "Order status refreshes every 15 seconds while this page is open.",
              "页面打开期间，订单状态每 15 秒自动刷新。"
            )}</p>
          )}
          {!isSeller && v3MainnetOrderPhase && (
            <div aria-label="Mainnet order progress" className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="mb-2 text-xs font-medium text-zinc-200">{t("Purchase progress (read only)", "购买进度（只读）")}</p>
              <ol className="space-y-2 text-xs text-zinc-300">
                {([
                  ["waiting", t("Waiting for chain indexing", "等待链上确认订单")],
                  ["payment", t("Payment confirmation", "付款确认")],
                  ["delivery", t("NFT delivery confirmation", "NFT 交付确认")],
                  ["settlement", t("Reserve and settlement confirmation", "预留金与结算确认")],
                  ["completed", t("Order completed", "订单已完成")],
                ] as const).map(([phase, label], index) => {
                  const phases = ["waiting", "payment", "delivery", "settlement", "completed"]
                  const currentIndex = phases.indexOf(v3MainnetOrderPhase)
                  const active = v3MainnetOrderPhase === "attention" ? index === 0 : currentIndex >= index
                  return <li key={phase} className={active ? "text-sky-200" : "text-zinc-500"}>
                    <span className="mr-2">{active ? "●" : "○"}</span>{label}
                  </li>
                })}
              </ol>
              {v3MainnetOrderPhase === "attention" && (
                <p className="mt-2 text-amber-200">{t("This order needs manual review. Do not make another payment.", "订单需人工核对，请勿再次付款。")}</p>
              )}
              {v3MainnetOrderPhase === "completed" && (
                <p className="mt-2 text-emerald-300">{t("The order index reports all delivery and settlement phases finalized.", "订单索引显示交付与结算阶段均已最终确认。")}</p>
              )}
            </div>
          )}
          {!isSeller && (v3MainnetOrderWatching || v3MainnetOrderPhase) && v3MainnetOrderMessage && (
            <p role="status" className="break-all rounded-xl bg-white/[0.05] p-3 text-xs leading-5 text-zinc-300">
              {v3MainnetOrderMessage}
            </p>
          )}
          {v3TestnetCheckoutEnabled && (
            <p className="text-xs leading-5 text-amber-200">
              {t(
                "Testnet preview only: test TON has no monetary value. The buttons below read or submit Testnet transactions and never enable Mainnet V3 checkout.",
                "以下功能仅供测试网预览：测试 TON 无实际货币价值。下方按钮只读取或提交测试网交易，不会启用主网 V3 购买。"
              )}
            </p>
          )}
          {v3TestnetCheckoutEnabled && (
            <div className="space-y-2 border-t border-amber-500/20 pt-3">
              <button type="button" onClick={() => void readV3TestnetCustodyBinding()} disabled={v3ReadBusy} className="w-full rounded-full border border-white/20 px-4 py-2.5 text-sm text-zinc-200 hover:bg-white/5 disabled:opacity-50">
                          {v3ReadBusy ? "正在读取测试网链上状态…" : "读取 V3 测试网托管合约"}
                        </button>
                        {v3ReadMessage && <p role="status" className="break-all rounded-xl bg-white/[0.05] p-3 text-xs leading-5 text-zinc-300">{v3ReadMessage}</p>}
                        <button type="button" onClick={() => void checkV3TestnetPurchasePrerequisites()} disabled={v3PreflightBusy} className="w-full rounded-full border border-sky-500/40 px-4 py-2.5 text-sm text-sky-200 hover:bg-sky-500/10 disabled:opacity-50">
                          {v3PreflightBusy ? "正在检查测试网购买条件…" : "检查 V3 测试网购买条件（不付款）"}
                        </button>
                        {v3PreflightMessage && <p role="status" className="break-all rounded-xl bg-white/[0.05] p-3 text-xs leading-5 text-zinc-300">{v3PreflightMessage}</p>}
                        {v3TestnetCheckoutEnabled && (
                          <button type="button" onClick={() => void checkV3TestnetPurchasePrerequisites(true)}
                            disabled={v3PreflightBusy || v3OrderBusy}
                            className="w-full rounded-full border border-amber-400/60 bg-amber-500/15 px-4 py-3 text-sm font-semibold text-amber-100 hover:bg-amber-500/25 disabled:opacity-50">
                            {v3PreflightBusy ? "正在重新验证测试网购买条件…" : "使用测试网 TON 购买（需钱包确认）"}
                          </button>
                        )}
                        <button type="button" onClick={() => void readV3TestnetOrderStatus()} disabled={v3OrderBusy} className="w-full rounded-full border border-white/20 px-4 py-2.5 text-sm text-zinc-200 hover:bg-white/5 disabled:opacity-50">
                          {v3OrderBusy ? "正在查询测试网订单…" : "查询 V3 测试网订单与预留金状态"}
                        </button>
                        {v3OrderMessage && <p role="status" className="break-all rounded-xl bg-white/[0.05] p-3 text-xs leading-5 text-zinc-300">{v3OrderMessage}</p>}
            </div>
          )}
        </>
      )}

        </div>
      </div>
      {isGift && (
        <section className="space-y-4 pt-4">
          <h2 className="text-xl font-bold text-white sm:text-2xl">{t("Ownership History", "持有历史")}</h2>
          <div className="overflow-hidden rounded-xl bg-[#202930]">
            <div className="grid grid-cols-[1fr_1fr_1fr] gap-2 bg-[#283440] px-4 py-3 text-xs font-semibold text-[#9aabba] sm:text-sm">
              <span>{t("Sale price", "成交价格")}</span><span>{t("Date", "日期")}</span><span>{t("Buyer", "买家")}</span>
            </div>
            {giftDetails.data?.history.map(row => (
              <div key={row.id} className="grid grid-cols-[1fr_1fr_1fr] gap-2 border-t border-black/20 px-4 py-3 text-xs sm:text-sm">
                <span className="flex items-center gap-1 font-semibold text-white">{row.amount ? <><GramTokenMark className="h-4 w-4 shrink-0" />{row.amount}</> : t("Transferred", "已转移")}</span>
                <span className="break-words text-zinc-400">{row.timestamp ? new Date(row.timestamp * 1000).toLocaleString() : row.dateLabel}</span>
                <a href={walletLink(row.address)} target="_blank" rel="noreferrer" title={row.address} className="min-w-0 truncate text-sky-300 hover:underline">{shortWallet(row.address)}</a>
              </div>
            ))}
            {giftDetails.busy && <p role="status" className="px-4 py-4 text-center text-sm text-zinc-400">{t("Loading history…", "正在加载持有历史…")}</p>}
            {!giftDetails.busy && !giftDetails.data?.history.length && <p className="px-4 py-5 text-center text-sm text-zinc-400">{giftDetails.data?.historyStatus === "available" ? t("No indexed transfers found.", "未找到已索引的转移记录。") : giftDetails.data?.historyStatus === "no_public_chain" ? t("No public on-chain NFT address found for this Telegram gift. On-chain history is unavailable.", "该 Telegram 礼物尚未找到公开链上 NFT 地址，无法展示链上持有历史。") : t("Ownership history is currently unavailable.", "暂时无法获取持有历史。")}</p>}
            {giftDetails.error && <p className="px-4 py-2 text-center text-xs text-amber-300">{t("Unable to refresh public gift data.", "公开礼物数据刷新失败。")}</p>}
            {giftDetails.data?.historySource && <p className="px-4 py-2 text-xs text-zinc-400">{giftDetails.data.historySource === "toncenter" ? t("Source: TON chain index; prices only when identified by TonAPI.", "来源：TON 链上索引；仅展示 TonAPI 已识别的成交金额。") : t("Source: public Fragment history; only currently published rows.", "来源：Fragment 公开历史，仅展示当前公开记录。")}</p>}
            {giftDetails.data?.nextOffset != null && <button type="button" disabled={giftDetails.busy} onClick={() => void giftDetails.loadMore()} className="block w-full border-t border-black/20 px-4 py-3 text-center text-sm font-semibold text-sky-300 hover:bg-white/5 disabled:opacity-50">{t("Show more", "显示更多")}</button>}
            {historyUrl && <a href={historyUrl} target="_blank" rel="noreferrer" className="block border-t border-black/20 px-4 py-3 text-center text-sm font-semibold text-sky-300 hover:bg-white/5">{t("View ownership history on Fragment", "在 Fragment 查看持有历史")}</a>}
          </div>
        </section>
      )}
    </div>
  )
}


