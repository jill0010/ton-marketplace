import {BackArrow} from "../components/BackArrow"
import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { useTonAddress } from "@tonconnect/ui-react"
import { anonymousSupabase, ensureAnonymousSession } from "../lib/supabase"
import { useLanguage } from "../lib/useLanguage"
import { GramTokenMark } from "../components/GramTokenMark"

type PremiumOrder = {
  id: string
  order_no: string
  recipient_username: string
  plan_name: string
  usd_amount: number | string
  gram_amount: number | string
  gram_usd_rate: number | string
  payment_method: string
  status: string
  created_at: string
  expires_at: string | null
  paid_at: string | null
  completed_at: string | null
  customer_cancelled_at?: string | null
}

type PremiumPayment = {
  order_id: string
  network: string
  tx_hash: string
  chain_status: string
  admin_confirmed: boolean
}

const STATUS_LABELS: Record<string, [string, string]> = {
  pending: ["Awaiting payment", "等待付款"],
  payment_submitted: ["Payment submitted · Awaiting verification", "已提交付款 · 等待链上核实"],
  payment_detected: ["Payment detected · Awaiting review", "已检测付款 · 等待审核"],
  paid: ["Paid", "已付款"],
  processing: ["Processing", "处理中"],
  completed: ["Completed", "已完成"],
  expired: ["Expired", "已过期"],
  cancelled: ["Cancelled", "已取消"],
  exception: ["Requires support", "需要联系客服"],
  refund_requested: ["Refund requested", "退款审核中"],
  refund_pending: ["Refund approved", "等待人工退款"],
  refunded: ["Manual refund recorded", "已记录人工退款"],
}

function formatDate(value: string | null, language: string) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat(language === "zh" ? "zh-CN" : language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}

export function PremiumHistoryPage() {
  const { t, language } = useLanguage()
  const walletAddress = useTonAddress(false)
  const [orders, setOrders] = useState<PremiumOrder[]>([])
  const [payments, setPayments] = useState<PremiumPayment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [checkingOrderId, setCheckingOrderId] = useState("")
  const [actionMessage, setActionMessage] = useState("")
  const [snapshotWallet,setSnapshotWallet]=useState("")
  const [autoChecking,setAutoChecking]=useState(false)
  const [showAbandoned,setShowAbandoned]=useState(false)
  const generation=useRef(0)
  const busy=useRef(false)
  const scanBusy=useRef(false)
  const translate=useRef(t)
  translate.current=t
  const checkedAt=useRef(new Map<string,number>())

  // A slow authentication/chain request must not hold the history spinner.
  const loadHistory = useCallback(async (background=false) => {
    if (!walletAddress || busy.current) return
    const id=generation.current
    const current=()=>generation.current===id
    busy.current=true
    if(!background)setLoading(true)
    setError("")
    const controller=new AbortController()
    const timeout=window.setTimeout(()=>controller.abort(),8000)
    let timer:number|undefined
    try {
      const session=await Promise.race([
        ensureAnonymousSession(),
        new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(Error("SESSION_TIMEOUT")),5000)})
      ])
      window.clearTimeout(timer)
      if(!current())return
      // Use the already obtained session token for this read. Avoid acquiring
      // the Supabase auth lock a second time via functions.invoke().
      const response=await fetch(import.meta.env.VITE_SUPABASE_URL+"/functions/v1/v4-premium-customer-orders",{
        method:"POST",
        headers:{"Content-Type":"application/json",apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,Authorization:"Bearer "+session.access_token},
        body:JSON.stringify({action:"history",wallet:walletAddress}),
        signal:controller.signal,
        cache:"no-store"
      })
      if(!current())return
      if(response.status===401||response.status===403){
        setSnapshotWallet("");setOrders([]);setPayments([])
        throw Error(translate.current("Wallet session unavailable. Verify your wallet again if needed.","钱包会话暂不可用，必要时请重新验证钱包。"))
      }
      if(!response.ok)throw Error("HISTORY_UNAVAILABLE")
      const data=await response.json()
      if(!current())return
      if(data?.success!==true||!Array.isArray(data.orders)||!Array.isArray(data.payments))throw Error("HISTORY_UNAVAILABLE")
      const result={orders:data.orders as PremiumOrder[],payments:data.payments as PremiumPayment[]}
      setSnapshotWallet(walletAddress);setOrders(result.orders);setPayments(result.payments)
      setLoading(false)
      // Never await chain verification in the history loading path.
      const paid=new Set(result.payments.filter(p=>p.chain_status==="confirmed").map(p=>p.order_id))
      const now=Date.now()
      const candidates=result.orders.filter(o=>o.payment_method==="GRAM"&&["pending","payment_submitted","payment_detected"].includes(o.status)&&!paid.has(o.id)&&Date.parse(o.expires_at??"")>now-24*3600000&&(checkedAt.current.get(o.id)??0)<now-30000).slice(0,3)
      if(candidates.length&&!scanBusy.current){
        scanBusy.current=true
        setAutoChecking(true)
        void (async()=>{
          let changed=false
          try {
            for(const o of candidates){
              if(!current())return
              checkedAt.current.set(o.id,Date.now())
              const scanController=new AbortController()
              const scanTimer=window.setTimeout(()=>scanController.abort(),12000)
              try {
                const {data,error}=await anonymousSupabase.functions.invoke("verify-gram-premium-payment",{body:{order_id:o.id},signal:scanController.signal})
                if(!error&&data?.success===true&&data.paymentVerified===true)changed=true
              }catch{/* No false payment confirmation. */}
              finally{window.clearTimeout(scanTimer)}
            }
          }finally{
            if(current()){scanBusy.current=false;setAutoChecking(false);if(changed)void loadHistory(true)}
          }
        })()
      }
    }catch(cause){
      if(current()){
        const message=cause instanceof Error?cause.message:""
        setError(message==="SESSION_TIMEOUT"||message==="HISTORY_UNAVAILABLE"||controller.signal.aborted?translate.current("History is temporarily unavailable. Refresh to retry.","交易记录暂时无法读取，请点击刷新重试。"):message||translate.current("Unable to load transaction history.","暂时无法读取交易记录。"))
      }
    }finally{
      window.clearTimeout(timeout);window.clearTimeout(timer)
      if(current()){busy.current=false;setLoading(false)}
    }
  },[walletAddress])

  useEffect(()=>{
    generation.current++;busy.current=false;scanBusy.current=false;checkedAt.current.clear()
    setOrders([]);setPayments([]);setSnapshotWallet("");setActionMessage("");setAutoChecking(false);setShowAbandoned(false);setError("")
    if(!walletAddress){setLoading(false);return}
    void loadHistory()
    const refresh=()=>{if(document.visibilityState==="visible")void loadHistory(true)}
    const timer=window.setInterval(refresh,20000)
    window.addEventListener("focus",refresh)
    return()=>{generation.current++;busy.current=false;scanBusy.current=false;window.clearInterval(timer);window.removeEventListener("focus",refresh)}
  },[loadHistory,walletAddress])

  async function requestRefund(order:PremiumOrder) {
    const reason=window.prompt(t("Reason for refund (before delivery)","请输入退款原因（仅限交付前）"))
    if(!reason?.trim()||checkingOrderId)return
    setCheckingOrderId(order.id)
    try{
      await ensureAnonymousSession()
      const {data,error}=await anonymousSupabase.functions.invoke("v4-premium-customer-orders",{body:{action:"request_refund",wallet:walletAddress,order_id:order.id,reason:reason.trim()}})
      if(error||data?.success!==true)throw Error(t("Refund request unavailable","退款申请未成功"))
      setActionMessage(t("Refund requested. Please wait for administrator review.","已申请退款，请等待管理员审核。"))
      await loadHistory()
    }catch(e){setActionMessage(e instanceof Error?e.message:String(e))}
    finally{setCheckingOrderId("")}
  }
  async function reportUnmatched(order:PremiumOrder){
    if(checkingOrderId)return
    const hash=window.prompt(t("Actual transaction hash","实际付款交易哈希"))
    if(!hash?.trim())return
    const amount=window.prompt(t("Actual amount transferred (up to 6 decimals)","实际转账金额（最多6位小数）"))
    if(!amount?.trim())return
    setCheckingOrderId(order.id)
    try{
      await ensureAnonymousSession()
      const {data,error}=await anonymousSupabase.functions.invoke("v4-premium-customer-orders",{body:{action:"report_unmatched",wallet:walletAddress,order_id:order.id,tx_hash:hash.trim(),amount:amount.trim()}})
      if(error||data?.success!==true)throw Error(t("Report unavailable","提交核查失败"))
      setActionMessage(t("Report submitted for review; this is not a payment confirmation.","已提交人工核查，尚不代表付款确认。"))
    }catch(e){setActionMessage(e instanceof Error?e.message:String(e))}
    finally{setCheckingOrderId("")}
  }
  const ownedOrders=snapshotWallet===walletAddress?orders:[]
  const paymentByOrder = new Map((snapshotWallet===walletAddress?payments:[]).map((payment) => [payment.order_id, payment]))
  const abandoned=(order:PremiumOrder)=>order.payment_method==="GRAM"&&order.status==="pending"&&!order.paid_at&&!order.completed_at&&!paymentByOrder.has(order.id)&&(Boolean(order.customer_cancelled_at)||Date.parse(order.expires_at??"")<=Date.now())
  const hasAbandoned=ownedOrders.some(abandoned)
  const visibleOrders=ownedOrders.filter(o=>showAbandoned||!abandoned(o))
  async function cancelCheckout(order:PremiumOrder){
    if(checkingOrderId||!window.confirm(t("Cancel this unpaid checkout? Only cancel if you did not send funds.","取消这笔未付款订单？请仅在没有实际转账时取消。")))return
    setCheckingOrderId(order.id)
    try{
      await ensureAnonymousSession()
      const {data,error}=await anonymousSupabase.functions.invoke("v4-premium-customer-orders",{body:{action:"cancel_gram_checkout",wallet:walletAddress,order_id:order.id}})
      if(error||data?.success!==true)throw Error(t("Cancellation unavailable. Please refresh.","取消失败，请刷新记录。"))
      if(snapshotWallet===walletAddress)setOrders(current=>current.map(o=>o.id===order.id?{...o,customer_cancelled_at:new Date().toISOString()}:o))
      setActionMessage(t("Unpaid checkout archived.","未付款订单已取消。"))
      await loadHistory(true)
    }catch(e){setActionMessage(e instanceof Error?e.message:String(e))}
    finally{setCheckingOrderId("")}
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {!walletAddress ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-sky-400/10 text-sky-300">
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <rect x="3.5" y="6" width="17" height="12" rx="2.5" />
              <path d="M3.5 10h17M7 14h3" />
            </svg>
          </div>
          <h2 className="mt-4 text-lg font-semibold text-white">{t("Connect your wallet to view transaction history", "连接钱包后查看交易记录")}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">{t("Connect the TON wallet you use on this marketplace to continue.", "请连接你在本商城使用的 TON 钱包后继续查看。")}</p>
          
          <Link to="/premium" className="mt-5 inline-block text-sm text-sky-300 hover:underline">{t("Back to Premium", "返回会员购买")}</Link>
        </div>
      ) : (
      <>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            {t("Transaction history", "交易记录")}
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            {t("Your Telegram Premium orders and payment status.", "查看你的 Telegram Premium 订单及付款状态。")}
          </p>
        </div>
        <button type="button" onClick={() => void loadHistory()} disabled={loading} className="shrink-0 rounded-full border border-white/10 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-white/5 disabled:opacity-50">
          {loading ? t("Loading…", "读取中…") : t("Refresh", "刷新")}
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-400/20 bg-red-400/5 p-4 text-sm text-red-300">
          {error}
        </div>
      )}
      {actionMessage && (
        <p role="status" className="rounded-xl border border-white/10 bg-black/20 p-4 text-sm text-zinc-300">
          {actionMessage}
        </p>
      )}

      {loading && !visibleOrders.length && <p className="py-8 text-center text-sm text-zinc-400">{t("Loading transaction history…", "正在读取交易记录…")}</p>}

      {!loading && !error && visibleOrders.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-sky-400/10 text-sky-300">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d="M7 3.75h7l4 4v12.5H7a2 2 0 0 1-2-2v-12.5a2 2 0 0 1 2-2Z" />
              <path d="M14 3.75v4h4M8.5 12h7M8.5 15.5h7" />
            </svg>
          </div>
          <h2 className="mt-4 text-base font-semibold text-white">{t("No transactions yet", "暂无交易记录")}</h2>
          <p className="mt-2 text-sm text-zinc-400">{t("Your Premium orders will appear here after you create an order.", "创建 Premium 订单后，记录会显示在这里。")}</p>
          <Link to="/premium" className="mt-5 inline-flex rounded-full bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-300">
            {t("Buy Telegram Premium", "购买 Telegram Premium")}
          </Link>
        </div>
      )}

      {visibleOrders.length > 0 && (
        <div className="space-y-3">
          {visibleOrders.map((order) => {
            const payment = paymentByOrder.get(order.id)
            const displayStatus=abandoned(order)?(order.customer_cancelled_at?"cancelled":"expired"):order.status
            const [statusEn, statusZh] = STATUS_LABELS[displayStatus] ?? [displayStatus, displayStatus]
            const completed = order.status === "completed"
            const detected = order.status === "payment_detected"
            return (
              <article key={order.id} className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-zinc-500">{t("Order", "订单号")} · {order.order_no}</p>
                    <h2 className="mt-1 text-base font-semibold text-white">{order.plan_name}</h2>
                    <p className="mt-1 text-sm text-zinc-400">{t("Recipient", "收件人")}：@{order.recipient_username}</p>
                  </div>
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ${completed ? "bg-emerald-400/10 text-emerald-300" : detected ? "bg-amber-400/10 text-amber-300" : "bg-white/10 text-zinc-300"}`}>
                    {t(statusEn,statusZh)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3 sm:grid-cols-3">
                  <div>
                    <p className="text-xs text-zinc-500">{t("Amount", "金额")}</p>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-white">{order.payment_method === "GRAM" ? <><GramTokenMark className="h-4 w-4" />{Number(order.gram_amount).toFixed(2)} GRAM</> : order.payment_method === "USDT_TRC20" ? `${Number(order.usd_amount).toFixed(2)} USDT` : `${Number(order.gram_amount).toFixed(6)} ${order.payment_method.split("_")[0]}`}</p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-500">{t("Payment method", "支付方式")}</p>
                    <p className="mt-1 text-sm text-white">{order.payment_method === "USDT_TRC20" ? "USDT · TRC20" : order.payment_method === "GRAM" ? "GRAM · TON Mainnet" : order.payment_method}</p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-500">{t("Created", "创建时间")}</p>
                    <p className="mt-1 text-sm text-white">{formatDate(order.created_at, language)}</p>
                  </div>
                </div>
                {payment && (
                  <div className="space-y-1 border-t border-white/10 pt-3">
                    <p className="text-xs text-zinc-500">{t("Transaction ID", "交易哈希（TxID）")}</p>
                    <a href={payment.network === "TON_MAINNET" ? `https://tonviewer.com/transaction/${encodeURIComponent(payment.tx_hash)}` : undefined} target="_blank" rel="noreferrer" className="block break-all text-xs text-sky-300 hover:underline">
                      {payment.tx_hash}
                    </a>
                    <p className="text-xs text-zinc-500">
                      {payment.admin_confirmed ? t("Payment confirmed by administrator", "管理员已确认收款") : t("On-chain payment detected; awaiting administrator confirmation", "已检测到链上付款，等待管理员确认")}
                    </p>
                  </div>
                )}
                {!abandoned(order)&&order.payment_method==="GRAM"&&["pending","payment_submitted","payment_detected"].includes(order.status)&&payment?.chain_status!=="confirmed"&&<p role="status" className="text-xs text-sky-300">{autoChecking?t("Automatically checking payment…","正在自动核实链上付款……"):t("Waiting for automatic payment confirmation","等待自动核实付款")}</p>}
                {!abandoned(order)&&order.payment_method==="GRAM"&&order.status==="pending"&&!payment&&!order.paid_at&&<button type="button" disabled={!!checkingOrderId||loading||!!error} onClick={()=>void cancelCheckout(order)} className="rounded-full border border-white/20 px-4 py-2 text-xs text-zinc-300">{t("Cancel unpaid order","取消未付款订单")}</button>}
                {payment?.chain_status==="confirmed" && ["payment_detected","paid","processing"].includes(order.status) && <button type="button" disabled={!!checkingOrderId||loading||!!error} onClick={()=>void requestRefund(order)} className="rounded-full border border-amber-400/30 px-4 py-2 text-xs text-amber-200">{t("Request refund","申请退款")}</button>}
                {order.order_no.startsWith("SC-") && <button type="button" disabled={!!checkingOrderId||loading||!!error} onClick={()=>void reportUnmatched(order)} className="rounded-full border border-white/20 px-4 py-2 text-xs">{t("Report unmatched payment","申报异常付款")}</button>}
                {order.completed_at && (
                  <p className="text-xs text-emerald-300">{t("Completed", "完成时间")}：{formatDate(order.completed_at, language)}</p>
                )}
              </article>
            )
          })}
        </div>
      )}

      {hasAbandoned&&<div className="text-center"><button type="button" onClick={()=>setShowAbandoned(v=>!v)} className="text-xs text-zinc-500 hover:text-zinc-300">{showAbandoned?t("Hide cancelled checkouts","隐藏废弃付款单"):t("View cancelled or expired checkouts","查看已取消或过期付款单")}</button></div>}
      <div className="text-center">
        <Link to="/premium" className="text-sm text-sky-300 hover:underline"><BackArrow/> {t("Back to Premium", "返回会员购买")}</Link>
      </div>
      </>
      )}
    </div>
  )
}
