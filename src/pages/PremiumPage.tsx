
import { useEffect, useRef, useState } from "react"
import { beginCell } from "@ton/core"
import { FunctionsHttpError } from "@supabase/supabase-js"
import {
  useTonAddress,
  useTonConnectUI,
} from "@tonconnect/ui-react"
import { Link } from "react-router-dom"
import { useLanguage } from "../lib/useLanguage"
import { GramTokenMark } from "../components/GramTokenMark"
import { premiumTonUsdtTransaction } from "../lib/premiumTonPayment"
import {
  anonymousSupabase,
  ensureAnonymousSession,
  supabase,
} from "../lib/supabase"

type Plan = {
  id: "year" | "half-year" | "quarter"
  period: string
  periodZh: string
  marketUsd: number
  gramPrice: number
}

type PricingRow = {
  id: Plan["id"]
  period: string
  market_usd: number | string
}

type WalletVerification = {
  verified: boolean
  address: string
  network: string
  walletVersion: string
  verifiedAt: number
  proofExpiresAt: number
}

const INITIAL_PLANS: Plan[] = [
  {
    id: "quarter",
    period: "3 months",
    periodZh: "3 个月",
    marketUsd: 10.99,
    gramPrice: 9.79,
  },
  {
    id: "half-year",
    period: "6 months",
    periodZh: "6 个月",
    marketUsd: 14.99,
    gramPrice: 13.05,
  },
  {
    id: "year",
    period: "12 months",
    periodZh: "12 个月",
    marketUsd: 27.99,
    gramPrice: 23.67,
  },
]

async function checkoutError(error: unknown) {
  if (error instanceof FunctionsHttpError) {
    try {
      const data = await error.context.json()
      return { code: typeof data?.code === "string" ? data.code : "", message: typeof data?.error === "string" ? data.error : error.message, resumeInvoiceId: typeof data?.resumeInvoiceId === "string" ? data.resumeInvoiceId : "" }
    } catch { /* No readable server response. */ }
  }
  return { code: "", message: error instanceof Error ? error.message : "Checkout unavailable", resumeInvoiceId: "" }
}

export function PremiumPage() {
  const { t } = useLanguage()
  const [tonConnectUI] = useTonConnectUI()
  const walletAddress = useTonAddress()

  const [username, setUsername] = useState("")
  const [telegramProfile, setTelegramProfile] = useState<{
    username: string
    displayName: string
    bio: string | null
    extra: string | null
    avatarUrl: string | null
    profileUrl: string
  } | null>(null)
  const [profileLookupState, setProfileLookupState] = useState<
    "idle" | "waiting" | "loading" | "success" | "error"
  >("idle")
  const [profileLookupMessage, setProfileLookupMessage] = useState("")
  const profileRequestRef = useRef(0)
  const [selectedPlan, setSelectedPlan] =
    useState<Plan["id"]>("year")

  const [plans, setPlans] = useState<Plan[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [quoteRate, setQuoteRate] = useState<number | null>(null)
  const [proofClock, setProofClock] = useState(Date.now())
  useEffect(() => { const timer = window.setInterval(() => setProofClock(Date.now()), 1000); return () => window.clearInterval(timer) }, [])
  const [restoringProof, setRestoringProof] = useState(true)
  const [connecting, setConnecting] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [walletVerification, setWalletVerification] =
    useState<WalletVerification | null>(null)
  const [proofMessage, setProofMessage] = useState("")
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutMessage, setCheckoutMessage] = useState("")
  const [pendingOrderId, setPendingOrderId] = useState("")
  const [gramReceipt, setGramReceipt] = useState<{orderNo:string; amount:string; expiresAt:string} | null>(null)
  const [gramChecking, setGramChecking] = useState(false)
  const gramCheckRef = useRef(false)
  const [gramWalletSubmitted, setGramWalletSubmitted] = useState(false)
  // A route link selects the payment form only; it never creates or pays an order.
  const linkedTonUsdt = new URLSearchParams(window.location.search).get("payment")==="USDT" && new URLSearchParams(window.location.search).get("network")==="TON"
  const [paymentMethod, setPaymentMethod] = useState<"GRAM" | "USDT" | "USDC">(()=>linkedTonUsdt?"USDT":"GRAM")
  const [paymentNetwork, setPaymentNetwork] = useState(()=>linkedTonUsdt?"TON":"ETH")
  const [paymentChosen,setPaymentChosen]=useState(()=>linkedTonUsdt)
  const [networkMenu, setNetworkMenu] = useState<"USDT"|"USDC"|null>(null)
  const networkMenuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!networkMenu) return
    function outside(e: PointerEvent) { if (!networkMenuRef.current?.contains(e.target as Node)) setNetworkMenu(null) }
    function escape(e: KeyboardEvent) { if (e.key === "Escape") setNetworkMenu(null) }
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape)
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape) }
  }, [networkMenu])
  const [giftPreview, setGiftPreview] = useState(false)
  const [stableInvoice, setStableInvoice] = useState<{orderId:string; currency:string; network:string; paymentAddress:string; tokenIdentifier:string; controlledAcceptance:boolean; amount:string; expiresAt:string; qrDataUrl:string|null; tonWallet?:string; buyerWallet?:string} | null>(null)
  const [stableTxHash, setStableTxHash] = useState("")
  const [stableModalOpen, setStableModalOpen] = useState(false)
  const [walletPrompt, setWalletPrompt] = useState(false)
  const [tonSubmitted, setTonSubmitted] = useState(false)
  const [tonLaunchReady, setTonLaunchReady] = useState(false)
  const attemptedTonInvoice = useRef(new Set<string>())
  const checkoutLock=useRef(false)
  const resumeInvoiceId = new URLSearchParams(window.location.search).get("resume_invoice")
  const [resumeCandidate,setResumeCandidate]=useState<{id:string;buyer:string|undefined;plan:string;recipient:string}|null>(null)
  useEffect(()=>{
    if(!giftPreview&&!(stableInvoice&&stableModalOpen)&&!walletPrompt)return
    const old=document.body.style.overflow
    document.body.style.overflow="hidden"
    return()=>{document.body.style.overflow=old}
  },[giftPreview,stableInvoice,stableModalOpen,walletPrompt])
  const stableRequest = useRef<{key:string; id:string} | null>(null)
  const [clock, setClock] = useState(Date.now())
  useEffect(() => {
    if (!stableInvoice) return
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [stableInvoice])
  const [paymentConfirmed, setPaymentConfirmed] = useState(false)
  const [fastPaymentConfirmed,setFastPaymentConfirmed]=useState(false)

  const pendingProofRef = useRef(false)
  const verificationInProgressRef = useRef(false)
  const restoreRequestRef = useRef(0)

  // =====================================================
  // Telegram username -> public profile lookup
  // =====================================================

  useEffect(() => {
    const requestId = ++profileRequestRef.current
    const normalizedUsername = username.trim().replace(/^@+/, "")

    setTelegramProfile(null)
    setProfileLookupMessage("")

    if (!normalizedUsername) {
      setProfileLookupState("idle")
      return
    }

    if (
      normalizedUsername.length < 4 ||
      normalizedUsername.length > 32 ||
      !/^[A-Za-z][A-Za-z0-9_]*$/.test(normalizedUsername)
    ) {
      setProfileLookupState("error")
      setProfileLookupMessage(
        "请输入有效的 Telegram 用户名（4–32 位，字母开头，可包含数字和下划线）。",
      )
      return
    }

    setProfileLookupState("waiting")
    const timer = window.setTimeout(async () => {
      if (requestId !== profileRequestRef.current) return
      setProfileLookupState("loading")

      try {
        await ensureAnonymousSession()
        const { data, error } = await anonymousSupabase.functions.invoke(
          "telegram-user-profile",
          { body: { username: normalizedUsername } },
        )

        if (requestId !== profileRequestRef.current) return
        if (error) {
          throw new Error(error.message || "Telegram 资料查询请求失败")
        }
        if (data?.success !== true || !data.profile) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "未能读取该用户的公开资料。",
          )
        }

        const profile = data.profile
        if (
          typeof profile.username !== "string" ||
          typeof profile.profileUrl !== "string"
        ) {
          throw new Error("Telegram 返回的资料格式无效。")
        }

        setTelegramProfile({
          username: profile.username,
          displayName:
            typeof profile.displayName === "string"
              ? profile.displayName
              : profile.username,
          bio: typeof profile.bio === "string" ? profile.bio : null,
          extra: typeof profile.extra === "string" ? profile.extra : null,
          avatarUrl:
            typeof profile.avatarUrl === "string"
              ? profile.avatarUrl
              : null,
          profileUrl: profile.profileUrl,
        })
        setProfileLookupState("success")
      } catch (error) {
        if (requestId !== profileRequestRef.current) return
        setProfileLookupState("error")
        setProfileLookupMessage(
          error instanceof Error
            ? error.message
            : "Telegram 资料查询失败，请稍后重试。",
        )
      }
    }, 550)

    return () => {
      window.clearTimeout(timer)
    }
  }, [username])

  async function fetchGramRate() {
    await ensureAnonymousSession()
    const {data,error} = await anonymousSupabase.functions.invoke("create-gram-premium-order", {body:{action:"quote"}})
    const rate = Number(data?.usdtRate)
    if (error || data?.success !== true || !Number.isFinite(rate) || rate <= 0) throw Error("Live quote unavailable")
    return rate
  }

  useEffect(() => {
    let active = true
    let busy = false
    async function refresh() {
      if (busy) return
      busy = true
      try { const rate = await fetchGramRate(); if (active) setQuoteRate(rate) }
      catch { if (active) setQuoteRate(null) }
      finally { busy = false }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 60000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  function gramForUsdt(usdt: number) {
    const cents = quoteRate === null ? 0 : Math.ceil(usdt / quoteRate * 100)
    return Number.isSafeInteger(cents) && cents > 0 ? cents / 100 : 0
  }

  // =====================================================
  // 1. 读取会员套餐价格
  // =====================================================

  useEffect(() => {
    let active = true

    async function loadPricing() {
      setLoading(true)
      setLoadError("")

      const { data, error } = await supabase
        .from("premium_pricing")
        .select("id, period, market_usd")

      if (!active) return

      if (error) {
        setLoadError(error.message)
        setPlans([])
        setLoading(false)
        return
      }

      const rows = (data ?? []) as PricingRow[]

      const loadedPlans = INITIAL_PLANS.flatMap((initial) => {
        const row = rows.find((item) => item.id === initial.id)

        if (!row) return []

        const marketUsd = Number(row.market_usd)

        if (
          !Number.isFinite(marketUsd) ||
          marketUsd <= 0
        ) {
          return []
        }

        return [{
          ...initial,
          marketUsd,
          gramPrice: 0,
        }]
      })

      setPlans(loadedPlans)

      if (loadedPlans.length !== INITIAL_PLANS.length) {
        setLoadError(
          "部分套餐价格缺失或无效，请联系管理员检查定价设置。",
        )
      }

      setLoading(false)
    }

    void loadPricing()

    return () => {
      active = false
    }
  }, [])

  // =====================================================
  // 3. 页面初始化：从服务器恢复钱包验证状态
  // =====================================================

  useEffect(() => {
    let active = true
    const requestId = ++restoreRequestRef.current

    async function restoreWalletVerification() {
      setRestoringProof(true)
      // 钱包尚未连接
      if (!walletAddress) {
        setWalletVerification(null)
        setProofMessage("")
        setRestoringProof(false)
        return
      }

      // 正在进行本次 TON Proof 时，不与恢复请求竞争
      if (
        pendingProofRef.current ||
        verificationInProgressRef.current
      ) {
        setRestoringProof(false)
        return
      }

      setWalletVerification(null)
      setProofMessage("正在恢复钱包身份验证状态……")

      try {
        // 必须取得当前买家的匿名 Supabase 会话
        await ensureAnonymousSession()

        if (
          !active ||
          requestId !== restoreRequestRef.current
        ) {
          return
        }

        // 获取 TON Connect 当前钱包的原始地址
        const currentWallet = tonConnectUI.wallet
        const currentAddress =
          currentWallet?.account.address
        const currentNetwork =
          currentWallet?.account.chain

        if (!currentWallet || !currentAddress) {
          setWalletVerification(null)
          setProofMessage(
            "钱包连接状态尚未准备完成，请稍后重新连接。",
          )
          return
        }

        if (currentNetwork !== "-239") {
          setWalletVerification(null)
          setProofMessage(
            "当前钱包不在 TON 主网，请切换至 TON 主网。",
          )
          return
        }

        // 通过后端查询当前匿名用户自己的验证记录
        const { data, error } =
          await anonymousSupabase.functions.invoke(
            "ton-proof-status",
            {
              body: {},
            },
          )

        if (error) {
          throw new Error(
            error.message || "钱包验证状态查询失败",
          )
        }

        if (
          !active ||
          requestId !== restoreRequestRef.current
        ) {
          return
        }

        if (data?.success !== true) {
          throw new Error(
            typeof data?.error === "string"
              ? data.error
              : "服务器未能确认钱包验证状态",
          )
        }

        // 当前匿名用户没有已验证钱包记录
        if (data.verified !== true || data.canonical !== true || !Number.isFinite(Date.parse(data.proofExpiresAt ?? "")) || Date.parse(data.proofExpiresAt) <= Date.now()) {
          setWalletVerification(null)
          setProofMessage(
            "当前登录会话没有已验证的钱包记录，请重新完成 TON Proof 验证。",
          )
          return
        }

        // 检查后端返回的数据结构
        if (
          typeof data.address !== "string" ||
          data.network !== "-239" ||
          typeof data.walletVersion !== "string"
        ) {
          throw new Error("服务器返回的钱包记录格式无效")
        }

        // 再次读取当前钱包，避免请求期间钱包发生切换
        const latestWallet = tonConnectUI.wallet
        const latestAddress =
          latestWallet?.account.address
        const latestNetwork =
          latestWallet?.account.chain

        // 必须与数据库中的原始钱包地址完全一致
        if (
          !latestWallet ||
          latestNetwork !== "-239" ||
          latestAddress !== data.address ||
          currentAddress !== data.address
        ) {
          setWalletVerification(null)
          setProofMessage(
            "当前连接的钱包与服务器已验证的钱包不一致，请重新验证。",
          )
          return
        }

        setWalletVerification({
          verified: true,
          address: data.address,
          network: data.network,
          walletVersion: data.walletVersion,
          verifiedAt: Date.parse(data.verifiedAt ?? ""),
          proofExpiresAt: Date.parse(data.proofExpiresAt ?? ""),
        })

        setProofMessage(
          `钱包身份验证已恢复 · ${data.walletVersion}`,
        )
      } catch (error) {
        if (
          !active ||
          requestId !== restoreRequestRef.current
        ) {
          return
        }

        setWalletVerification(null)

        const message =
          error instanceof Error
            ? error.message
            : "未知验证状态查询错误"

        console.error(
          "TON wallet verification restoration failed:",
          message,
        )

        setProofMessage(
          `无法恢复钱包验证状态：${message}`,
        )
      } finally {
        if (active && requestId === restoreRequestRef.current) setRestoringProof(false)
      }
    }

    void restoreWalletVerification()

    return () => {
      active = false
    }
  }, [walletAddress, tonConnectUI])

  // =====================================================
  // 4. 监听 TON 钱包连接并验证 TON Proof
  // =====================================================

  useEffect(() => {
    let active = true

    const unsubscribe = tonConnectUI.onStatusChange(
      async (wallet) => {
        if (!active) return

        // 钱包断开连接
        if (!wallet) {
          restoreRequestRef.current += 1
          setWalletVerification(null)
          setVerifying(false)
          verificationInProgressRef.current = false
          pendingProofRef.current = false
          setProofMessage("")
          return
        }

        // 只处理本次由页面主动发起的 Proof 连接
        if (!pendingProofRef.current) {
          return
        }

        if (verificationInProgressRef.current) {
          return
        }

        const tonProof = wallet.connectItems?.tonProof

        if (!tonProof) {
          pendingProofRef.current = false
          setWalletVerification(null)
          setProofMessage(
            "当前钱包没有返回 TON Proof，请断开钱包后重新连接，并使用支持 TON Proof 的钱包。",
          )
          return
        }

        if (!("proof" in tonProof)) {
          pendingProofRef.current = false
          setWalletVerification(null)
          setProofMessage(
            "当前钱包不支持所需的 TON Proof 验证，请尝试使用其他标准 TON 钱包版本。",
          )
          return
        }

        const proof = tonProof.proof
        const account = wallet.account

        if (!account.walletStateInit) {
          pendingProofRef.current = false
          setWalletVerification(null)
          setProofMessage(
            "钱包未提供 StateInit，无法完成钱包身份验证。",
          )
          return
        }

        if (account.chain !== "-239") {
          pendingProofRef.current = false
          setWalletVerification(null)
          setProofMessage(
            "当前钱包不在 TON 主网，请切换至 TON 主网后重新验证。",
          )
          return
        }

        verificationInProgressRef.current = true
        setVerifying(true)
        setProofMessage("正在向服务器验证钱包签名……")

        try {
          // 使用买家专用匿名 Supabase 会话
          await ensureAnonymousSession()

          // 向服务端提交 TON Proof
          const { data, error } =
            await anonymousSupabase.functions.invoke(
              "ton-proof-verify",
              {
                body: {
                  address: account.address,
                  network: account.chain,
                  public_key: account.publicKey,
                  proof: {
                    ...proof,
                    state_init: account.walletStateInit,
                  },
                },
              },
            )

          if (error) {
            throw new Error(
              error.message || "钱包验证请求失败",
            )
          }

          if (
            data?.success !== true ||
            data?.verified !== true ||
            data?.network !== "-239" ||
            typeof data?.address !== "string" ||
            typeof data?.walletVersion !== "string"
          ) {
            throw new Error(
              typeof data?.error === "string"
                ? data.error
                : "服务器未确认钱包身份",
            )
          }

          if (!active) return

          // 确保验证结果仍属于当前连接的钱包
          const latestWallet = tonConnectUI.wallet

          if (
            !latestWallet ||
            latestWallet.account.address !== account.address ||
            latestWallet.account.chain !== "-239" ||
            data.address !== account.address
          ) {
            throw new Error(
              "验证期间钱包连接发生变化，请重新验证。",
            )
          }

          const {data: persisted, error: persistedError} = await anonymousSupabase.functions.invoke("ton-proof-status", {body:{}})
          if (persistedError || persisted?.verified !== true || persisted.canonical !== true || persisted.address !== account.address || !Number.isFinite(Date.parse(persisted.proofExpiresAt ?? "")) || Date.parse(persisted.proofExpiresAt) <= Date.now()) throw Error("Wallet identity could not be restored")
          if (!active || tonConnectUI.wallet?.account.address !== account.address) return
          setWalletVerification({
            verified: true,
            address: data.address,
            network: data.network,
            walletVersion: data.walletVersion,
            verifiedAt: Date.parse(persisted.verifiedAt),
            proofExpiresAt: Date.parse(persisted.proofExpiresAt),
          })

          setProofMessage(
            `钱包身份验证成功 · ${data.walletVersion}`,
          )
        } catch (error) {
          if (!active) return

          setWalletVerification(null)

          const message =
            error instanceof Error
              ? error.message
              : "未知验证错误"

          console.error(
            "TON Proof verification failed:",
            message,
          )

          setProofMessage(
            `钱包身份验证失败：${message}`,
          )
        } finally {
          pendingProofRef.current = false
          verificationInProgressRef.current = false

          if (active) {
            setVerifying(false)
          }
        }
      },
    )

    return () => {
      active = false
      unsubscribe()
    }
  }, [tonConnectUI])

  // =====================================================
  // 5. 主动申请挑战值并发起 TON Proof 钱包连接
  // =====================================================

  async function connectAndVerifyWallet() {
    if (connecting || verifying) return

    if (tonConnectUI.connected) {
      setProofMessage(
        "当前钱包已经连接，但尚未完成本次 Proof 验证。请先断开钱包，再重新连接。",
      )
      return
    }

    setConnecting(true)
    setWalletVerification(null)
    setProofMessage("正在准备钱包身份验证……")

    pendingProofRef.current = false
    verificationInProgressRef.current = false

    try {
      // 确保使用独立的买家匿名会话
      await ensureAnonymousSession()

      // 设置 TON 主网
      tonConnectUI.setConnectionNetwork("-239")

      // 先进入挑战值加载状态
      tonConnectUI.setConnectRequestParameters({
        state: "loading",
      })

      // 向后端申请一次性挑战值
      const { data, error } =
        await anonymousSupabase.functions.invoke(
          "ton-proof-challenge",
          {
            body: {},
          },
        )

      if (error) {
        throw new Error(
          error.message || "挑战值申请失败",
        )
      }

      if (
        data?.success !== true ||
        typeof data?.payload !== "string" ||
        !/^[0-9a-f]{64}$/.test(data.payload)
      ) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "服务器返回的挑战值无效",
        )
      }

      // 将后端挑战值交给 TON Connect
      tonConnectUI.setConnectRequestParameters({
        state: "ready",
        value: {
          tonProof: data.payload,
        },
      })

      pendingProofRef.current = true

      setProofMessage(
        "挑战值已准备完成，请在钱包中确认连接和签名。",
      )

      // 打开钱包选择窗口
      await tonConnectUI.openModal()
    } catch (error) {
      pendingProofRef.current = false

      const message =
        error instanceof Error
          ? error.message
          : "未知错误"

      console.error(
        "TON wallet connection failed:",
        message,
      )

      setProofMessage(
        `无法发起钱包验证：${message}`,
      )
    } finally {
      setConnecting(false)
    }
  }

  // Keep the existing proof flow available without changing the current wallet button behavior.
  

  async function verifyGramOrder(orderId: string) {
    if (!orderId || gramCheckRef.current) return
    gramCheckRef.current = true
    setGramChecking(true)
    try {
      await ensureAnonymousSession()
      const { data, error } = await anonymousSupabase.functions.invoke(
        "verify-gram-premium-payment", { body: { order_id: orderId } },
      )
      if (error) {
        const detail = await checkoutError(error)
        if (detail.code === "GRAM_TRANSFER_NOT_FOUND") {
          setCheckoutMessage(t("Payment has not been confirmed on-chain yet. Do not pay again if your wallet was debited.", "链上暂未确认付款；如果钱包已扣款，请勿重复付款。"))
          return
        }
        throw Error(detail.message)
      }
      if (data?.success === true && data?.paymentVerified === true) {
        setPendingOrderId("")
        setFastPaymentConfirmed(false)
        setPaymentConfirmed(true)
        setCheckoutMessage("")
      } else {
        setCheckoutMessage(t("Payment is not confirmed. Check your wallet or contact support.", "付款尚未确认，请检查钱包记录或联系客服。"))
      }
    } catch (error) {
      setCheckoutMessage(error instanceof Error ? error.message : "Payment verification failed.")
    } finally {
      gramCheckRef.current = false
      setGramChecking(false)
    }
  }

  useEffect(() => {
    if (!pendingOrderId || checkoutBusy || !gramReceipt) return
    const timer = window.setInterval(() => {
      if (Date.now() < Date.parse(gramReceipt.expiresAt)) void verifyGramOrder(pendingOrderId)
    }, 20000)
    return () => window.clearInterval(timer)
  }, [pendingOrderId, checkoutBusy, gramReceipt])

  async function buyPremiumWithGram() {
    if (checkoutBusy || checkoutLock.current || !paymentChosen || paymentMethod!=="GRAM" || pendingOrderId) return
    if (!isWalletVerified || !tonConnectUI.wallet || tonConnectUI.wallet.account.chain !== "-239") {
      setCheckoutMessage(t("Connect and verify a TON Mainnet wallet first.", "请先连接并验证 TON 主网钱包。"))
      return
    }
    if (!selected || gramForUsdt(selected.marketUsd) <= 0) {
      setCheckoutMessage(t("Select a Premium plan with a live quote.", "请选择有实时报价的会员套餐。"))
      return
    }
    const recipientUsername = username.trim().replace(/^@+/, "")
    if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(recipientUsername)) {
      setCheckoutMessage(t("Enter a valid Telegram username (4–32 characters).", "请输入有效的 Telegram 用户名（4–32 个字符）。"))
      return
    }

    checkoutLock.current=true
    setCheckoutBusy(true)
    setCheckoutMessage(t("Creating your GRAM order…", "正在创建 GRAM 订单……"))
    let rejectedOrderId = ""
    try {
      await ensureAnonymousSession()
      const { data: order, error: orderError } = await anonymousSupabase.functions.invoke(
        "create-gram-premium-order",
        { body: { plan_id: selected.id, recipient_username: recipientUsername, expected_amount: gramForUsdt(selected.marketUsd).toFixed(2), expected_usdt: selected.marketUsd } },
      )
      if (orderError) {
        const detail = await checkoutError(orderError)
        if (["WALLET_NOT_VERIFIED", "WALLET_PROOF_EXPIRED"].includes(detail.code)) {
          setWalletVerification(null)
          throw Error(t("Wallet verification expired. Reconnect and verify again.", "钱包验证已过期，请重新连接并验证。"))
        }
        if (detail.code === "QUOTE_CHANGED") {
          try { setQuoteRate(await fetchGramRate()) } catch { setQuoteRate(null) }
          throw Error(t("Price changed. Review the new price and confirm again.", "报价已更新，请核对新价格并重新确认。"))
        }
        throw Error(detail.message)
      }
      if (order?.success !== true || typeof order.orderId !== "string" ||
          typeof order.paymentAddress !== "string" || typeof order.amountNano !== "string" ||
          typeof order.memo !== "string" || Number(order.amount) !== gramForUsdt(selected.marketUsd) ||
          !/^\d+$/.test(order.amountNano) || BigInt(order.amountNano) !== BigInt(Math.round(gramForUsdt(selected.marketUsd)*100)) * 10000000n) {
        throw new Error(typeof order?.error === "string" ? order.error : "Invalid GRAM order response")
      }

      setPendingOrderId(order.orderId)
      setGramWalletSubmitted(false)
      setGramReceipt({orderNo: String(order.orderNo), amount: String(order.amount), expiresAt: String(order.expiresAt)})
      setCheckoutMessage(t("Confirm the native GRAM transfer in your wallet…", "请在钱包中确认原生 GRAM 转账……"))
      const payload = beginCell().storeUint(0, 32).storeStringTail(order.memo).endCell().toBoc().toString("base64")
      const verifiedSender = tonConnectUI.wallet?.account.address;
      if (!verifiedSender || verifiedSender !== walletVerification?.address) {
        throw new Error("The connected wallet changed after verification. Reconnect and verify it before paying.");
      }

      try {
      setWalletPrompt(true)
      await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 300,
        network: "-239",
        from: verifiedSender,
        messages: [{ address: order.paymentAddress, amount: order.amountNano, payload }],
      })
      } catch (cause) {
        if (cause instanceof Error && (cause.name === "UserRejectsError" || cause.constructor.name === "UserRejectsError")) rejectedOrderId = order.orderId
        throw cause
      }

      setWalletPrompt(false)
      setGramWalletSubmitted(true)
      setCheckoutMessage(t("Wallet submitted the transfer. Waiting for TON Mainnet confirmation…", "钱包已提交转账，正在等待 TON 主网确认……"))
      await new Promise((resolve) => window.setTimeout(resolve, 2500))
      await verifyGramOrder(order.orderId)
    } catch (error) {
      if (rejectedOrderId) {
        try {
          const {data,error:cancelError}=await anonymousSupabase.functions.invoke("v4-premium-customer-orders",{body:{action:"cancel_gram_checkout",wallet:walletVerification?.address,order_id:rejectedOrderId}})
          if(cancelError||data?.success!==true)throw Error("Cancellation record unavailable")
          setPendingOrderId("");setGramReceipt(null);setGramWalletSubmitted(false)
          setCheckoutMessage(t("Payment cancelled. No purchase was completed.","已取消付款，未完成购买。"))
        }catch{
          setCheckoutMessage(t("Wallet declined the request. The order was retained for verification; do not pay again if funds were sent.","钱包已拒绝付款请求，订单暂保留以供核验。如已扣款请勿重复付款。"))
        }
      }else setCheckoutMessage(error instanceof Error ? error.message : "Unable to submit GRAM payment.")
    } finally {
      setWalletPrompt(false)
      checkoutLock.current=false
      setCheckoutBusy(false)
    }
  }


  // =====================================================
  // 6. 当前套餐与验证状态
  // =====================================================

  const selected = plans.find(
    (plan) => plan.id === selectedPlan,
  )

  const normalizedRecipient = username.trim().replace(/^@+/, "")
  const recipientValid =
    normalizedRecipient.length >= 4 &&
    normalizedRecipient.length <= 32 &&
    /^[A-Za-z][A-Za-z0-9_]*$/.test(normalizedRecipient) &&
    profileLookupState === "success" &&
    telegramProfile?.username.toLowerCase() === normalizedRecipient.toLowerCase()

  const isWalletVerified =
    walletVerification?.verified === true &&
    Number.isFinite(walletVerification.verifiedAt) && Number.isFinite(walletVerification.proofExpiresAt) && walletVerification.proofExpiresAt > proofClock && walletVerification.verifiedAt <= proofClock + 30000 &&
    walletVerification.network === "-239" &&
    walletVerification.address ===
      tonConnectUI.wallet?.account.address &&
    tonConnectUI.wallet?.account.chain === "-239"

  async function createStableInvoice(explicitResumeId?:string) {
    if (checkoutBusy || checkoutLock.current || !paymentChosen || !selected || !recipientValid || !isWalletVerified || paymentMethod === "GRAM" || stableInvoice || pendingOrderId) return
    const currency = paymentMethod, network = paymentNetwork
    const buyer = walletVerification?.address
    const resume = currency==="USDT"&&network==="TON" ? (explicitResumeId??resumeInvoiceId) : null
    const key = JSON.stringify([buyer, selected.id, normalizedRecipient, currency, network, resume])
    if (stableRequest.current?.key !== key) {
      const storageKey="premium-invoice-request:"+key
      const saved=sessionStorage.getItem(storageKey)
      const id=saved&&/^[0-9a-f-]{36}$/i.test(saved)?saved:crypto.randomUUID()
      sessionStorage.setItem(storageKey,id)
      stableRequest.current={key,id}
    }
    checkoutLock.current=true
    setCheckoutBusy(true)
    setTonSubmitted(false)
    setTonLaunchReady(false)
    let openedInvoice=false
    setResumeCandidate(null)
    setCheckoutMessage("")
    try {
      await ensureAnonymousSession()
      const { data, error } = await anonymousSupabase.functions.invoke("create-v4-premium-stablecoin-order", {
        body: { plan_id: selected.id, recipient_username: normalizedRecipient, currency, network, request_id: stableRequest.current.id, ...(network==="TON"?{wallet_payment:"jetton-v1"}:{}), ...(resume?{resume_invoice_id:resume}:{}) }
      })
      if (error) {
        const detail = await checkoutError(error)
        if (["WALLET_NOT_VERIFIED", "WALLET_PROOF_EXPIRED"].includes(detail.code)) {
          setWalletVerification(null)
          throw Error(t("Wallet verification expired. Reconnect and verify again.", "钱包验证已过期，请重新连接并验证。"))
        }
        if(detail.code==="CONTROLLED_INVOICE_EXISTS"&&currency==="USDT"&&network==="TON"&&!resume&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(detail.resumeInvoiceId)){
          setResumeCandidate({id:detail.resumeInvoiceId,buyer,plan:selected.id,recipient:normalizedRecipient})
          throw Error(t("Existing order found. Continue only if your wallet has not been debited.","已找到原付款单。如果钱包尚未扣款，请点击下方继续已有订单。"))
        }
        if(detail.code==="CONTROLLED_INVOICE_EXISTS"||detail.code==="INVOICE_CREATION_UNCONFIRMED"||detail.message==="Unable to create invoice or route unavailable"){
          throw Error(t("An invoice may already exist. Check transaction history. Do not create or pay another order until its status is clear.","可能已有付款订单，请先查看交易记录。确认状态前不要重复下单或付款。"))
        }
        if(detail.code==="CONTROLLED_RESUME_DENIED")throw Error(t("This invoice cannot be resumed under the current permit. Check history.","当前许可不允许恢复此付款单，请查看交易记录。"))
        if (/not released|route unavailable|checkout is not released/i.test(detail.message)||detail.code==="PAYMENT_ROUTE_UNAVAILABLE") {
          throw Error(t("This payment network is not open yet. Please choose another available method.","该付款网络暂未开放，请选择其他已开放的付款方式。"))
        }
        throw Error(detail.message)
      }
      if (data?.success !== true) throw Error(t("This payment network is currently unavailable.", "该付款网络暂未开放。"))
      if (data.currency !== currency || data.network !== network || typeof data.orderId !== "string" ||
          typeof data.paymentAddress !== "string" || !/^(?:0x[0-9a-fA-F]{40}|[A-Za-z0-9_-]{48}|T[1-9A-HJ-NP-Za-km-z]{33})$/.test(data.paymentAddress) ||
          typeof data.tokenIdentifier !== "string" || !/^(?:0x[0-9a-fA-F]{40}|[A-Za-z0-9_-]{48}|T[1-9A-HJ-NP-Za-km-z]{33})$/.test(data.tokenIdentifier) || typeof data.controlledAcceptance !== "boolean" ||
          (network==="TON"?data.qrDataUrl!==null:(typeof data.qrDataUrl !== "string" || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data.qrDataUrl) || data.qrDataUrl.length > 200000)) ||
          typeof data.amount !== "string" || !/^\d+\.\d{6}$/.test(data.amount) || Number(data.amount) <= 0 ||
          !Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now() ||
          tonConnectUI.wallet?.account.address !== buyer) throw Error("Invalid or expired invoice")
      setClock(Date.now())
      setStableInvoice(data)
      openedInvoice=true
      setStableModalOpen(true)
      if(currency==="USDT"&&network==="TON"){
        if(!buyer||typeof data.tonWallet!=="string"||typeof data.buyerWallet!=="string")throw Error(t("Wallet payment preparation unavailable. Keep this invoice; do not pay twice.","钱包付款准备暂不可用，请保留此订单，勿重复付款。"))
        const attemptKey="premium-ton-payment-attempt:"+data.orderId
        if(attemptedTonInvoice.current.has(data.orderId)||localStorage.getItem(attemptKey))throw Error(t("Payment already requested; check history. Do not pay again.","已请求过钱包付款，请查看交易记录，勿重复付款。"))
        // Validate the prepared invoice, but do not dispatch a wallet action
        // from a network-response callback (browser user activation may be gone).
        premiumTonUsdtTransaction(data,buyer,selected.marketUsd)
        setTonLaunchReady(true)
        setCheckoutMessage(t("Invoice ready. Click Pay in wallet to open your connected wallet.","付款单已准备好，请点击在钱包中付款，直接打开已连接的钱包。"))
      }
    } catch (cause) {
      const reason=cause instanceof Error?cause.message:t("Unable to create invoice","无法创建付款订单")
      setCheckoutMessage(openedInvoice?t("Invoice created. Wallet payment was not confirmed: ","订单已创建，钱包付款尚未确认：")+reason:reason)
    } finally { setWalletPrompt(false); checkoutLock.current=false; setCheckoutBusy(false); if(openedInvoice&&currency==="USDT"&&network==="TON")setStableModalOpen(true) }
  }

  // Keep the actual SDK invocation synchronous with the user's click.
  // No auth, fetch, timer or RPC before sendTransaction.
  async function launchPreparedTonPayment() {
    const invoice=stableInvoice
    const buyer=walletVerification?.address
    if(!tonLaunchReady||!invoice||!selected||!buyer||!invoice.tonWallet||!invoice.buyerWallet||
      checkoutBusy||checkoutLock.current||!isWalletVerified||tonSubmitted||
      invoice.currency!=="USDT"||invoice.network!=="TON")return
    const attemptKey="premium-ton-payment-attempt:"+invoice.orderId
    let dispatched=false
    checkoutLock.current=true
    setCheckoutBusy(true)
    try{
      if(tonConnectUI.wallet?.account.address!==buyer||tonConnectUI.wallet?.account.chain!=="-239"||
        !walletVerification||walletVerification.proofExpiresAt<=Date.now())throw Error("Wallet changed or verification expired")
      if(attemptedTonInvoice.current.has(invoice.orderId)||localStorage.getItem(attemptKey)){
        setTonLaunchReady(false)
        throw Error(t("Previous wallet request may have been submitted. Check your wallet and history; do not pay again.","之前的钱包请求可能已经提交，请检查钱包及历史记录，不要重复付款。"))
      }
      const tx=premiumTonUsdtTransaction({...invoice,tonWallet:invoice.tonWallet,buyerWallet:invoice.buyerWallet},buyer,selected.marketUsd)
      // Store the validity deadline before invoking the SDK. Unknown outcomes
      // remain blocked; only an explicit wallet rejection can permit retry.
      localStorage.setItem(attemptKey,JSON.stringify({state:"requested",validUntil:tx.validUntil}))
      attemptedTonInvoice.current.add(invoice.orderId)
      setTonLaunchReady(false)
      setCheckoutMessage("")
      setStableModalOpen(false)
      setWalletPrompt(true)
      dispatched=true
      const result=await tonConnectUI.sendTransaction(tx,{modals:["before","error"],notifications:["error"],skipRedirectToWallet:"never"})
      if(!result||typeof result.boc!=="string"||!result.boc)throw Error("Wallet response missing transaction confirmation")
      localStorage.setItem(attemptKey,JSON.stringify({state:"submitted",validUntil:tx.validUntil}))
      setTonSubmitted(true)
      setCheckoutMessage(t("Wallet submitted payment. Waiting for chain confirmation. Do not pay again.","钱包已提交付款，等待链上确认，请勿重复付款。"))
    }catch(cause){
      const rejected=cause instanceof Error&&(cause.name==="UserRejectsError"||cause.constructor.name==="UserRejectsError")
      if(dispatched&&rejected){
        localStorage.removeItem(attemptKey)
        attemptedTonInvoice.current.delete(invoice.orderId)
        // Re-prepare through the server before retry, including receipt check.
        setStableInvoice(null)
        setStableModalOpen(false)
        setResumeCandidate({id:invoice.orderId,buyer,plan:selected.id,recipient:normalizedRecipient})
        setCheckoutMessage(t("Wallet rejected payment. Continue the same order to check it again.","钱包已明确拒绝付款。请继续原订单，重新核对后再付款。"))
      }else{
        const name=cause instanceof Error?cause.name:"UnknownError"
        const message=cause instanceof Error?cause.message:String(cause)
        setCheckoutMessage(t("Wallet payment not confirmed: ","钱包付款尚未确认：")+name+": "+message+(dispatched?t(". Check your wallet before any further payment.","。请先检查钱包，勿重复付款。"):""))
      }
    }finally{
      setWalletPrompt(false)
      checkoutLock.current=false
      setCheckoutBusy(false)
      if(!dispatched||attemptedTonInvoice.current.has(invoice.orderId))setStableModalOpen(true)
    }
  }

  async function checkStablePayment() {
    if (!stableInvoice || checkoutBusy || !isWalletVerified) return
    setCheckoutBusy(true)
    try {
      await ensureAnonymousSession()
      const {data,error} = await anonymousSupabase.functions.invoke("verify-v4-premium-stablecoin-payment", {body:{invoice_id:stableInvoice.orderId,tx_hash:stableTxHash.trim()}})
      if(error || data?.success !== true || data?.paymentVerified !== true) throw Error(t("Payment not confirmed. Check your transaction reference or contact support.", "付款尚未确认，请检查交易哈希或联系客服。"))
      setStableInvoice(null)
      setStableModalOpen(false)
      setStableTxHash("")
      if(stableRequest.current)sessionStorage.removeItem("premium-invoice-request:"+stableRequest.current.key)
      stableRequest.current = null
      setFastPaymentConfirmed(data.confirmationLevel==="safe")
      setPaymentConfirmed(true)
      setCheckoutMessage("")
    } catch(cause) { setCheckoutMessage(cause instanceof Error ? cause.message : t("Verification unavailable", "暂无法核验")) }
    finally {setCheckoutBusy(false)}
  }

  useEffect(() => {
    if (!stableInvoice || !isWalletVerified) return
    let active = true, checking = false
    async function refreshInvoice() {
      if (!active || checking || !stableInvoice) return
      checking = true
      try {
        const {data,error} = await anonymousSupabase.functions.invoke("v4-premium-stablecoin-status",{body:{invoice_id:stableInvoice.orderId}})
        if (active && !error && data?.success === true && data?.paymentVerified === true) {
          setStableInvoice(null)
          setStableModalOpen(false)
          setStableTxHash("")
          if(stableRequest.current)sessionStorage.removeItem("premium-invoice-request:"+stableRequest.current.key)
          stableRequest.current = null
          setFastPaymentConfirmed(data.confirmationLevel==="safe")
          setPaymentConfirmed(true)
          setCheckoutMessage("")
        }else if(active&&!error&&data?.status==="exception"){
          setCheckoutMessage(t("Payment requires investigation. Do not pay again.","付款需要异常核查，请勿重复付款。"))
        }
      } catch { /* A failed status check never confirms payment. */ }
      finally { checking = false }
    }
    void refreshInvoice()
    const timer = window.setInterval(() => void refreshInvoice(), 15000)
    return () => {active=false;window.clearInterval(timer)}
  }, [stableInvoice,isWalletVerified])

  const secondsLeft = stableInvoice ? Math.max(0, Math.ceil((Date.parse(stableInvoice.expiresAt) - clock) / 1000)) : 0

  // =====================================================
  // 7. 页面
  // =====================================================


  return (
    <div className="mx-auto min-h-screen max-w-[520px] space-y-5 bg-[#111417] px-4 py-7 text-white sm:px-6">
      <div className="space-y-3 px-1 text-center">
        <h1 className="flex items-center justify-center gap-3 text-2xl font-bold tracking-tight sm:text-3xl">{t("Buy Telegram Premium", "购买 Telegram Premium")}
          <img src="/premium-star-original.svg" alt="Telegram Premium" className="h-9 w-9 shrink-0 object-contain sm:h-10 sm:w-10" />
        </h1>
        <p className="text-sm leading-relaxed text-slate-300">{t("Use your crypto wallet to buy a Telegram Premium subscription for yourself or your friends and colleagues.", "使用您的加密货币钱包为自己或您的朋友和同事购买 Telegram Premium 会员资格。")}</p>
      </div>
      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#13171c] p-5">
        <h2 className="px-4 text-sm font-semibold">{t("Choose recipient", "选择接收人")}</h2>
        <div className="flex items-center gap-3 rounded-xl bg-[#252f39] px-4 py-3">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 self-center text-zinc-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="13" cy="10" r="7" /><path d="m8 15-4 4" /></svg>
          <input id="premium-username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder={t("Please enter Telegram username...", "请输入 Telegram 用户名...")} autoComplete="off" maxLength={33} className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
        </div>
        {(profileLookupState === "waiting" || profileLookupState === "loading") && <p className="px-4 text-xs text-sky-300">{profileLookupState === "waiting" ? t("Preparing profile lookup…", "准备查询资料……") : t("Looking up Telegram profile…", "正在查询 Telegram 资料……")}</p>}
        {profileLookupState === "error" && <p className="px-4 text-xs text-amber-300">{profileLookupMessage}</p>}
        {telegramProfile && profileLookupState === "success" && <div className="mx-1 flex items-center gap-3 rounded-xl border border-white/10 bg-[#252f39] p-3">
          {telegramProfile.avatarUrl ? <img src={telegramProfile.avatarUrl} alt={telegramProfile.displayName} referrerPolicy="no-referrer" className="h-12 w-12 rounded-full object-cover" /> : <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-600">{telegramProfile.displayName.slice(0,1).toUpperCase()}</div>}
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{telegramProfile.displayName}</p><p className="text-xs text-sky-300">@{telegramProfile.username}</p>{telegramProfile.bio && <p className="line-clamp-2 text-xs text-slate-300">{telegramProfile.bio}</p>}<a href={telegramProfile.profileUrl} target="_blank" rel="noreferrer" className="text-xs text-sky-300">{t("View Telegram profile", "查看 Telegram 资料")}</a></div>
        </div>}
      </section>

      <section className="space-y-3">
        <h2 className="px-1 text-sm font-semibold">{t("Choose duration", "选择持续时间")}</h2>
        {!loading && !loadError && [...plans].reverse().map((plan) => {
          const active = selectedPlan === plan.id
          const discount = ({ quarter: 30, "half-year": 57, year: 72 } as Record<string, number>)[plan.id] ?? 0
          return <button key={plan.id} type="button" onClick={() => { setSelectedPlan(plan.id); setGiftPreview(false) }} className={`grid w-full grid-cols-[auto_minmax(0,1fr)_5.5rem_4rem] items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors ${active ? "border-sky-400 bg-[#202b36] shadow-[inset_0_0_0_1px_rgba(56,189,248,0.12)]" : "border-white/10 bg-[#131a22] hover:border-white/20 hover:bg-[#1a2530]"}`}>
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${active ? "border-sky-400" : "border-slate-400"}`}>{active && <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />}</span>
            <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">{t(plan.period, plan.periodZh)} <span className="rounded bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-white">-{discount}%</span></span>
            <span className="flex w-[5.5rem] items-center justify-start gap-1.5 whitespace-nowrap text-sm font-bold"><span className="flex h-5 w-5 shrink-0 items-center justify-center"><GramTokenMark className="h-4 w-4" /></span><span>{gramForUsdt(plan.marketUsd) > 0 ? gramForUsdt(plan.marketUsd).toFixed(2) : "—"}</span></span>
            <span className="whitespace-nowrap text-sm text-slate-400">${plan.marketUsd.toFixed(2)}</span>
          </button>
        })}
        {!loading && quoteRate === null && <p className="text-xs text-amber-300">{t("Live GRAM quote unavailable; stablecoin prices are unchanged.", "实时 GRAM 报价暂不可用，稳定币价格不受影响。")}</p>}
        {loading && <p className="px-4 text-xs text-slate-400">{t("Loading plans…", "正在加载套餐……")}</p>}
        {loadError && <p className="px-4 text-xs text-red-300">{loadError}</p>}
      </section>

      <section className="space-y-4 rounded-2xl border border-white/10 bg-[#13171c] p-5">
        <h2 className="text-sm font-semibold">{t("Payment Method", "付款方式")}</h2>
        <div ref={networkMenuRef} className="grid grid-cols-3 gap-2">
          <button type="button" aria-pressed={paymentChosen&&paymentMethod==="GRAM"} disabled={checkoutBusy||giftPreview||Boolean(stableInvoice)||Boolean(pendingOrderId)} onClick={()=>{setPaymentMethod("GRAM");setPaymentChosen(true);setNetworkMenu(null);setPaymentConfirmed(false);setCheckoutMessage("")}} className={`flex min-h-14 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-bold sm:text-sm ${paymentChosen&&paymentMethod==="GRAM"?"border-sky-400 bg-[#202b36]":"border-white/10 bg-[#252f39]"}`}>
            <GramTokenMark className="h-4 w-4 shrink-0"/> GRAM <span className="text-slate-400">TON</span>
          </button>
          {(["USDT","USDC"] as const).map(method=><div key={method} className="relative">
            <button type="button" aria-expanded={networkMenu===method} aria-pressed={paymentMethod===method} disabled={checkoutBusy||giftPreview||Boolean(stableInvoice)||Boolean(pendingOrderId)} onClick={()=>setNetworkMenu(networkMenu===method?null:method)} className={`flex min-h-14 w-full items-center justify-center gap-1 rounded-xl border px-1.5 text-xs font-bold sm:text-sm ${paymentMethod===method?"border-sky-400 bg-[#202b36]":"border-white/10 bg-[#252f39]"}`}>
              <img src={method==="USDT"?"/usdt-logo.svg":"/usdc-logo.svg"} alt="" className="h-4 w-4 shrink-0"/>{method}
              {paymentMethod===method&&<span className="text-xs font-semibold text-slate-400 sm:text-sm">{paymentNetwork}</span>}
              <svg className="ml-auto h-3 w-3 shrink-0 text-slate-400" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m3 6 5 5 5-5"/></svg>
            </button>
            {networkMenu===method&&<div className="absolute left-0 right-0 top-full z-30 mt-1 min-w-[112px] rounded-lg bg-[#303c49] py-1 shadow-xl">
              {(method==="USDT"?["ETH","TON","POL","BSC","TRX"]:["ETH","Base","POL"]).map(network=><button key={network} type="button" onClick={()=>{setPaymentMethod(method);setPaymentNetwork(network);setPaymentChosen(true);setNetworkMenu(null);setPaymentConfirmed(false);setCheckoutMessage("")}} className="flex w-full items-center justify-center gap-1.5 px-2 py-3 text-left text-xs font-semibold hover:bg-white/10 focus:bg-white/10">
                <span className="relative inline-flex"><img src={method==="USDT"?"/usdt-logo.svg":"/usdc-logo.svg"} alt="" className="h-4 w-4"/><span className={`absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full border border-[#303c49] text-[6px] text-white ${network==="POL"?"bg-violet-600":network==="BSC"?"bg-yellow-500":network==="TRX"?"bg-red-500":network==="Base"?"bg-blue-600":network==="TON"?"bg-sky-500":"bg-slate-500"}`}>{network==="ETH"?"♦":network==="POL"?"∞":network==="BSC"?"◆":network==="TRX"?"△":network==="TON"?"▽":"●"}</span></span>
                <span>{method} <span className="text-slate-400">{network}</span></span>
              </button>)}
            </div>}
          </div>)}
        </div>
        {!paymentChosen&&<p role="status" className="text-xs text-sky-300">{t("Choose a payment currency and network before continuing.","请先明确选择付款币种及网络。")}</p>}
        {paymentMethod!=="GRAM"&&<p className="text-xs text-slate-300">{paymentMethod==="USDT"&&paymentNetwork==="POL"?"USDT0 · ":paymentMethod==="USDT"&&paymentNetwork==="BSC"?"Binance-Peg USDT · ":""}{t("Availability and exact amount are confirmed by the server before payment.","付款前由服务器确认网络可用性及准确付款金额。")}</p>}
      </section>
      <section className="space-y-3">
        {proofMessage && !proofMessage.startsWith("钱包身份验证已恢复") && <p className="text-xs text-slate-400">{proofMessage}</p>}
        {walletAddress && !isWalletVerified && !restoringProof && !verifying && <button type="button" disabled={connecting || verifying || checkoutBusy} onClick={async () => { try { await tonConnectUI.disconnect(); await connectAndVerifyWallet() } catch { setProofMessage(t("Reconnect failed; please try again.", "重新连接失败，请重试。")) } }} className="w-full rounded-xl border border-sky-400 px-4 py-3 text-sky-300">{t("Verify wallet identity", "验证钱包身份")}</button>}
        {!walletAddress && <button type="button" disabled={connecting || verifying} onClick={() => void connectAndVerifyWallet()} className="w-full rounded-xl border border-sky-400 px-4 py-3 text-sky-300">{t("Connect Wallet", "连接钱包")}</button>}
        <button type="button" onClick={() => { setPaymentConfirmed(false); setGiftPreview(true) }} disabled={checkoutBusy || !paymentChosen || !recipientValid || !isWalletVerified || loading || Boolean(loadError) || !selected || (paymentMethod === "GRAM" && gramForUsdt(selected.marketUsd) <= 0) || Boolean(stableInvoice) || Boolean(pendingOrderId)} className="w-full rounded-xl bg-[#248BDA] px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{checkoutBusy ? t("Processing…", "处理中……") : t("Gift Telegram Premium", "赠送 Telegram Premium")}</button>
        {pendingOrderId && <section role="status" className="space-y-3 rounded-xl border border-sky-400/30 bg-[#192027] p-4">
          <h2 className="text-base font-semibold">{gramWalletSubmitted ? t("Waiting for on-chain confirmation", "等待链上付款确认") : t("Order created · payment not confirmed", "订单已创建 · 尚未确认付款")}</h2>
          {gramReceipt && <><p className="text-sm font-semibold">{Number(gramReceipt.amount).toFixed(2)} GRAM</p><p className="break-all text-xs text-slate-300">{t("Order", "订单")}：{gramReceipt.orderNo}</p></>}
          <p className="text-xs text-amber-300">{t("If your wallet was debited, do not pay again. A new order notification is not a payment confirmation.", "如果钱包已扣款，请勿重复付款。新订单通知不代表已到账。")}</p>
          <p className="text-xs text-slate-300">{gramChecking ? t("Checking payment…", "正在核实付款……") : t("Payment status is checked automatically.", "系统自动核实付款状态。")}</p>
          {!checkoutBusy && !gramChecking && <button type="button" onClick={()=>{ if(!window.confirm(t("Leave this payment screen? The existing order remains in history. Do not pay again if funds were sent.","返回付款方式选择？原订单仍保留在历史记录。如果已经转账，请勿重复付款。")))return; setPendingOrderId("");setGramReceipt(null);setGramWalletSubmitted(false);setPaymentChosen(false);setCheckoutMessage("") }} className="w-full rounded-xl border border-white/15 p-2 text-sm">{t("Return to payment selection","返回选择付款方式")}</button>}
          <Link to="/premium/history" className="block text-center text-sm text-sky-300">{t("View Order History", "查看历史订单")}</Link>
        </section>}
      </section>
      {giftPreview && selected && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-4" onClick={() => setGiftPreview(false)}>
        <section role="dialog" aria-modal="true" aria-labelledby="premium-gift-title" className="relative w-full max-w-[360px] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-[8px] bg-[#1a2026] p-5 text-center shadow-xl" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")setGiftPreview(false)}}>
          <button autoFocus type="button" aria-label={t("Close","关闭")} onClick={()=>setGiftPreview(false)} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-xl text-slate-400">×</button>
          <h2 id="premium-gift-title" className="mb-[15px] text-[18px] leading-[22px] font-bold">{t("Gift Telegram Premium","赠送 Telegram Premium")}</h2>
          <p className="mx-2 mb-[15px] text-[14px] leading-[19px] text-[#9baebf]">{t("Do you want to buy a Telegram Premium subscription for","是否为")} <strong>{telegramProfile?.displayName||"@"+normalizedRecipient}</strong>{t("?"," 购买 Telegram Premium？")}</p>
          <p className="mb-5 text-[14px] leading-[19px] text-[#9baebf]">{t("The recipient will receive a gift like this:","接收人将收到如下会员礼物：")}</p>
          <div className="mx-auto flex h-[260px] w-[224px] max-w-full flex-col items-center rounded-[16px] bg-[#242e38] pt-4 text-white">
            <p className="text-[14px] leading-[19px] font-bold">{t("Telegram Premium Gift","Telegram Premium 礼物")}</p>
            <p className="text-[13px] leading-[19px]">{t("Subscription gift","会员订阅礼物")}</p>
            <img src="/premium-gift-preview.webp" alt="" className="mt-[1px] h-[144px] w-[144px] object-contain" />
            <p className="mt-[10px] text-[15px] leading-5 font-bold">Telegram Premium</p>
            <p className="text-[13px] leading-5">{t(selected.period,selected.periodZh)}</p>
          </div>
          <div className="mt-[10px] min-h-[38px] text-[13px] leading-[18px] text-[#cbd7e5]">
            {paymentMethod==="GRAM"?gramForUsdt(selected.marketUsd).toFixed(2)+" GRAM · TON":selected.marketUsd.toFixed(2)+" "+paymentMethod+" · "+paymentNetwork}
            {paymentMethod==="USDT"&&paymentNetwork==="TON"&&<p className="text-[11px] text-slate-400">{t("Exact invoice amount in wallet; 0.1 TON attached for gas (unused gas may return).","钱包显示准确账单金额；附带 0.1 TON 用于链上费用（剩余费用可能退回）。")}</p>}
            {resumeInvoiceId&&paymentMethod==="USDT"&&paymentNetwork==="TON"&&<p className="text-xs text-amber-300">{t("Resume existing invoice only if you have not paid.","仅在尚未付款时继续原订单。")}</p>}
          </div>
          <button type="button" disabled={checkoutBusy||!paymentChosen||!recipientValid||!isWalletVerified||(paymentMethod==="GRAM"&&gramForUsdt(selected.marketUsd)<=0)||Boolean(stableInvoice)||Boolean(pendingOrderId)} onClick={()=>{if(resumeInvoiceId&&paymentMethod==="USDT"&&paymentNetwork==="TON"&&!window.confirm(t("Confirm this invoice has not been paid. Never send a second payment.","请确认原订单尚未付款，切勿重复转账。")))return;setGiftPreview(false);if(paymentMethod==="GRAM")void buyPremiumWithGram();else void createStableInvoice()}} className="mt-[20px] h-[46px] w-full rounded-[8px] bg-[#248bda] px-4 text-[15px] leading-[18px] font-bold disabled:opacity-50">{t("Buy Gift for","购买礼物给")} {telegramProfile?.displayName||"@"+normalizedRecipient}</button>
        </section>
      </div>}
      {walletPrompt && <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4"><section role="status" className="w-full max-w-[416px] rounded-[16px] bg-[#222d37] px-6 py-12 text-center shadow-xl">
        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-[24px] border-2 border-[#477ca9] bg-[#172438]"><GramTokenMark className="h-10 w-10"/></div>
        <h2 className="text-[22px] leading-7 font-bold">{t("Confirm the transaction in your wallet","请在钱包中确认交易")}</h2>
        <p className="mt-2 text-[15px] text-slate-400">{t("It will only take a moment.","请在已连接的钱包中完成确认。")}</p>
      </section></div>}
      {stableInvoice&&!stableModalOpen&&!walletPrompt&&<button type="button" onClick={()=>setStableModalOpen(true)} className="w-full rounded-lg border border-white/15 p-3 text-sm">{t("View pending payment","查看待付款订单")}</button>}
      {stableInvoice && stableModalOpen && !walletPrompt && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-label={t("Complete Payment","完成付款")} className="relative max-h-[calc(100dvh-32px)] w-full max-w-[360px] overflow-y-auto space-y-4 rounded-[8px] bg-[#1a2026] p-5 shadow-xl">
        <button type="button" aria-label={t("Close","关闭")} onClick={()=>setStableModalOpen(false)} className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-xl text-slate-400">×</button>
        <h2 className="text-center text-xl font-semibold">{t("Complete Payment", "完成付款")}</h2>
        <p className="text-center text-sm text-slate-300">{secondsLeft > 0 ? t("Waiting for payment confirmation", "等待付款确认") : t("Invoice expired. Do not send payment.", "订单已过期，请勿继续付款。")}</p>
        <p className="text-center font-mono text-lg">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2,"0")}</p>
        {stableInvoice.network==="TON"&&<p className="text-center text-sm text-sky-300">{tonLaunchReady?t("Ready for wallet payment","已准备好钱包付款"):tonSubmitted?t("Wallet submitted. Waiting for confirmation.","钱包已提交，等待链上确认。"):t("Check your wallet and order history before any further payment. Do not pay twice.","请检查钱包及订单历史，切勿重复付款。")}</p>}
        {secondsLeft > 0 && stableInvoice.network!=="TON" && stableInvoice.qrDataUrl && <img src={stableInvoice.qrDataUrl} alt={t("Receiving address QR code", "收款地址二维码")} className="mx-auto h-56 w-56 rounded-lg bg-white p-1" />}
        <div className="space-y-2 rounded-xl bg-black/20 p-3">
          <p className="text-sm">{stableInvoice.currency} · {stableInvoice.network}{stableInvoice.currency === "USDT" && stableInvoice.network === "POL" ? " (USDT0)" : stableInvoice.currency === "USDT" && stableInvoice.network === "BSC" ? " (Binance-Peg USDT)" : ""}</p>
          {stableInvoice.controlledAcceptance && <p className="text-xs text-amber-300">{t("Controlled acceptance order — real payment", "受控验收订单 — 真实付款")}</p>}
          <p className="text-xs text-slate-400">{t("Token contract (not the payment address)", "代币合约（不是收款地址）")}</p>
          <p className="break-all text-xs text-slate-400">{stableInvoice.tokenIdentifier}</p>
          <p className="font-semibold">{stableInvoice.amount} {stableInvoice.currency}</p>
          <p className="break-all text-xs">{stableInvoice.paymentAddress}</p>
          {secondsLeft > 0 && stableInvoice.network!=="TON" && <div className="flex gap-2">
            <button type="button" onClick={() => void navigator.clipboard.writeText(stableInvoice.amount).catch(() => setCheckoutMessage(t("Copy failed", "复制失败")))} className="flex-1 rounded-lg border border-white/15 p-2 text-xs">{t("Copy amount", "复制金额")}</button>
            <button type="button" onClick={() => void navigator.clipboard.writeText(stableInvoice.paymentAddress).catch(() => setCheckoutMessage(t("Copy failed", "复制失败")))} className="flex-1 rounded-lg border border-white/15 p-2 text-xs">{t("Copy address", "复制地址")}</button>
          </div>}
        </div>
        <p className="text-xs text-amber-300">{t("Send the exact amount using only the displayed token and network. Do not pay after expiration. Keep your transaction reference.", "请仅使用所示币种和网络支付准确金额，过期后不要付款，请保留交易凭证。")}</p>
        {stableInvoice.network==="TON"&&tonLaunchReady&&secondsLeft>15&&<button type="button" disabled={checkoutBusy||!isWalletVerified} onClick={()=>void launchPreparedTonPayment()} className="w-full rounded-xl bg-[#248BDA] p-3 font-semibold disabled:opacity-50">{t("Pay in wallet","在钱包中付款")}</button>}
        {stableInvoice.network!=="TON"&&<details className="space-y-2"><summary className="cursor-pointer text-xs text-slate-400">{t("Payment not detected? Submit transaction reference","付款未识别？提交交易凭证")}</summary>
          <label htmlFor="premium-txhash" className="text-sm">{stableInvoice.network === "TON" ? t("Receiving jetton-wallet transaction hash (hex)", "收款 Jetton 钱包交易哈希（十六进制）") : t("Transaction hash", "付款交易哈希")}</label>
          <input id="premium-txhash" value={stableTxHash} onChange={e=>setStableTxHash(e.target.value)} maxLength={66} className="w-full rounded-lg bg-black/30 p-3 text-sm" placeholder={(stableInvoice.network === "TRX" || stableInvoice.network === "TON") ? "64-character transaction ID" : "0x…"} />
          <button type="button" disabled={checkoutBusy || !isWalletVerified || !((stableInvoice.network === "TRX" || stableInvoice.network === "TON") ? /^[0-9a-fA-F]{64}$/ : /^0x[0-9a-fA-F]{64}$/).test(stableTxHash.trim())} onClick={()=>void checkStablePayment()} className="w-full rounded-xl bg-[#248BDA] p-3 font-semibold disabled:opacity-50">{t("Check payment", "核实付款")}</button>
        </details>}
        {checkoutMessage&&<p role="status" className="rounded-lg bg-black/20 p-3 text-xs text-slate-300">{checkoutMessage}</p>}
        <p className="text-xs text-slate-400">{t("Invoice ID", "付款单号")}: {stableInvoice.orderId}</p>
        <Link to="/premium/history" className="block text-center text-sm text-sky-300">{t("View Order History", "查看历史订单")}</Link>
      </section></div>}
      {paymentConfirmed && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"><section role="dialog" aria-modal="true" aria-label={t("Payment Successful", "付款成功")} className="w-full max-w-sm space-y-3 rounded-xl bg-[#192027] p-5 text-center">
        <h2 className="text-lg font-semibold text-emerald-300">{t("Payment Successful", "付款成功")}</h2>
        {fastPaymentConfirmed&&<p className="text-xs text-amber-200">{t("Safe confirmation accepted. Final chain confirmation is still being monitored.","已通过快速安全确认，后台仍在追踪链上最终确认。")}</p>}
        <p className="text-sm leading-6 text-slate-300">{t("Your payment has been confirmed. Your discounted Telegram Premium order is being processed and is expected to be fulfilled within 1–100 minutes. Processing may take longer during peak periods or service delays.", "您的付款已确认，特惠 Telegram Premium 订单正在处理中。预计将在1–100分钟内完成开通。如遇订单高峰或服务延迟，处理时间可能有所延长。")}</p>
        <Link to="/premium/history" className="block rounded-xl bg-[#248BDA] px-4 py-3 font-semibold">{t("View Order History", "查看历史订单")}</Link>
        <button type="button" onClick={() => setPaymentConfirmed(false)} className="w-full rounded-xl border border-white/15 p-2">{t("Close", "关闭")}</button>
      </section></div>}
      {checkoutMessage && <p role="status" className="rounded-xl bg-[#252f39] p-3 text-xs leading-5 text-slate-300">{checkoutMessage}</p>}
      {resumeCandidate&&paymentMethod==="USDT"&&paymentNetwork==="TON"&&resumeCandidate.buyer===walletVerification?.address&&resumeCandidate.plan===selected?.id&&resumeCandidate.recipient===normalizedRecipient&&!stableInvoice&&!pendingOrderId&&<button type="button" disabled={checkoutBusy||!isWalletVerified||!recipientValid} onClick={()=>{
        if(!window.confirm(t("Confirm your wallet has not been debited and no payment is pending. Never pay twice.","请确认钱包未扣款，也没有正在处理的付款。切勿重复付款。")))return
        void createStableInvoice(resumeCandidate.id)
      }} className="w-full rounded-xl border border-sky-400 px-4 py-3 text-sm font-semibold text-sky-300">{t("Continue existing USDT-TON order","继续已有 USDT-TON 订单")}</button>}
      <div className="pt-1 text-center"><Link to="/premium/history" className="text-sm text-sky-300 hover:underline">{t("View Transactions History", "查看交易记录")}</Link></div>
    </div>
  )

}
