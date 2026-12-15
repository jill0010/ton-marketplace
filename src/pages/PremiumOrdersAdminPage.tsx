import {useAdminWalletConfirmation} from "../components/useAdminWalletConfirmation";
import { useCallback, useEffect, useRef, useState } from "react"
import {retryAdminRead} from "../lib/admin-session-recovery"
import { FunctionsHttpError } from "@supabase/supabase-js"
import { Link } from "react-router-dom"
import { supabase } from "../lib/supabase"
import { GramTokenMark } from "../components/GramTokenMark"

type PremiumOrder = {
  id: string
  order_no: string
  buyer_wallet: string | null
  recipient_username: string
  plan_name: string
  gram_amount: number | string
  gram_usd_rate: number | string
  usd_amount: number | string | null
  payment_method: string
  payment_address: string
  status: string
  created_at: string
  expires_at: string
  paid_at: string | null
  completed_at: string | null
  can_archive: boolean
}

type PremiumPayment = {
  id: string
  order_id: string
  network: string
  tx_hash: string
  sender_wallet: string | null
  receiver_wallet: string
  amount: number | string
  chain_status: string
  admin_confirmed: boolean
  admin_confirmed_at: string | null
  chain_timestamp: string | null
  telegram_notified_at: string | null
}

type PendingInvoice={id:string;currency:string;network:string;recipient_username:string;plan_id:string;amount_micros:string;receiver:string;created_at:string;expires_at:string;can_archive:boolean}
type OrderLog={order_id:string;action:string;old_status:string|null;new_status:string|null;note:string|null;created_at:string}
type DeliveryRecord={order_id:string;delivery_reference:string|null;note:string|null;delivered_at:string|null}
const STABLE_METHODS=new Set(["USDT_ETH","USDT_TON","USDT_POL","USDT_BSC","USDT_TRX","USDC_ETH","USDC_Base","USDC_POL"])
function group(status:string){return ["paid","processing","payment_detected"].includes(status)?"delivery":status==="completed"?"completed":status.startsWith("refund")?"refund":status==="exception"?"exception":["pending","payment_submitted","expired","cancelled"].includes(status)?"pending":"other"}
type DeliveryInput = { reference: string; note: string }
type FastSnapshot={policy:{enabled:boolean;max_order_micros:number;max_exposure_micros:number;confirmations:number};healthy:boolean;exposureMicros:string;receipts:{invoice_id:string;state:string;last_error:boolean;last_checked_at:string}[]}

const premiumLabels:Record<string,string>={pending:"待付款",expired:"已过期",cancelled:"已取消",paid:"已到账",processing:"交付中",payment_detected:"待确认收款",payment_submitted:"已申报付款",completed:"已交付",refund_requested:"退款申请",refund_pending:"待退款",refunded:"已退款",refund_rejected:"退款拒绝",exception:"异常",confirmed:"已确认",unconfirmed:"未确认",failed:"失败",reported:"已申报",verified:"已核验",unmatched:"未匹配",rejected:"已拒绝",approved:"已通过",archived:"已归档",confirm_gram_payment:"确认 GRAM 收款",complete_delivery:"记录交付",approve_refund:"同意退款",reject_refund:"拒绝退款",record_manual_refund:"记录人工退款",delete_abandoned_order:"移除废弃订单",review_exception:"记录异常核查",verify_unmatched:"核验未匹配转账",created:"创建订单",create:"创建订单",payment_confirmed:"确认付款",manual_delivery:"人工交付",safe:"安全确认",finalized:"最终确认",reorg:"链上重组",quarter:"3 个月","half-year":"6 个月",year:"12 个月"};
function premiumLabel(v:string|null|undefined){return !v?"—":premiumLabels[v]??v}
function planLabel(v:string){return v.replace(/\b(1|3|6|12)\s*months?\b/gi,(_,n)=>n+" 个月")}
const premiumErrors:Record<string,string>={"Authentication required":"请重新登录管理员钱包","Administrator access required":"管理员权限不足","Service unavailable":"服务暂不可用","Order page unavailable":"订单列表暂不可用","Review queue unavailable":"核查队列暂不可用","Invoice details unavailable":"付款单详情暂不可用","Fulfillment snapshot unavailable":"交付详情暂不可用","Fast payment schema not released":"快速到账功能尚未部署","Fast payment policy unavailable or risk limit exceeded":"快速到账设置不可用或超过风险额度","Only expired unpaid records without financial evidence may be deleted":"仅可删除无资金凭证的过期未付款记录","Claim unavailable":"转账申报不可用","Invoice unavailable":"付款单不可用","Transfer may be allocated or require normal verification":"转账可能已分配或需走正常核验流程","Refund details unavailable":"退款详情暂不可用","Refund hash required":"请输入退款交易哈希","Delivery reference or note is too long":"交付凭证或备注过长","The order is not eligible for this action, or the change could not be saved.":"订单不符合操作条件或未能保存","The order transition could not be confirmed.":"订单状态变更尚未确认，请先刷新核对","Unable to process the Premium order action.":"会员订单操作暂不可用","Failed to send a request to the Edge Function":"暂时无法连接后台接口，请刷新核对","Edge Function returned a non-2xx status code":"后台请求未确认，请刷新核对"};
function premiumError(v:string){return premiumErrors[v]??v}

async function adminActionError(error: unknown, fallback: string) {
  if (error instanceof FunctionsHttpError) {
    try { const data = await error.context.json(); if (typeof data?.error === "string") return premiumError(data.error) } catch { /* response unavailable */ }
  }
  return error instanceof Error ? premiumError(error.message) : fallback
}

function dateLabel(value: string | null) {
  if (!value) return "—"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString()
}

export function PremiumOrdersAdminPage() {
  const {walletOnly,confirmWallet}=useAdminWalletConfirmation();
  const t = (_en:string,zh:string)=>zh
  const [orders, setOrders] = useState<PremiumOrder[]>([])
  const [payments, setPayments] = useState<PremiumPayment[]>([])
  const [inputs, setInputs] = useState<Record<string, DeliveryInput>>({})
  const [loading, setLoading] = useState(true)
  const [busyOrder, setBusyOrder] = useState("")
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [reviewQueue,setReviewQueue]=useState<{exceptions:{invoice_id:string;reason:string;occurrences:number;candidate_hashes:string[];reviewed_at:string|null;last_seen_at:string;review_note:string|null}[];refunds:{order_id:string;network:string;original_sender:string;amount:number|string;state:string;reason:string;refund_tx:string|null}[];invoices:{id:string;currency:string;network:string;recipient_username:string;amount_micros:number|string;receiver:string;expires_at:string}[]}>({exceptions:[],refunds:[],invoices:[]})
  const [unmatched,setUnmatched]=useState<{id:string;invoice_id:string;tx_hash:string;claimed_amount_micros:number|string;state:string;created_at:string}[]>([])
  const [search,setSearch]=useState("")
  const [statusFilter,setStatusFilter]=useState("delivery")
  const [pending,setPending]=useState<PendingInvoice[]>([])
  const [logs,setLogs]=useState<OrderLog[]>([])
  const [deliveries,setDeliveries]=useState<DeliveryRecord[]>([])
  const [fulfillmentError,setFulfillmentError]=useState(false)
  const [queueError,setQueueError]=useState("")
  const [queueLoading,setQueueLoading]=useState(true)
  const [snapshotReady,setSnapshotReady]=useState(false)
  const loadGeneration=useRef(0)
  const [fast,setFast]=useState<FastSnapshot|null>(null)
  const [fastDraft,setFastDraft]=useState({enabled:false,maxOrder:50,maxExposure:500,confirmations:6})
  const [fastBusy,setFastBusy]=useState(false)
  async function saveFast(){
    if(fastBusy||!fast)return
    if(!window.confirm(t("Enable or change Premium-only early delivery risk settings?","确认修改仅限 Premium 的快速到账风险设置？")))return
    setFastBusy(true)
    try {
      if(walletOnly)await confirmWallet();
      const {data,error}=await supabase.functions.invoke("admin-premium-order-action",{body:{action:"fast_settings",order_id:"00000000-0000-0000-0000-000000000000",enabled:fastDraft.enabled,maxOrderMicros:Math.round(fastDraft.maxOrder*1e6),maxExposureMicros:Math.round(fastDraft.maxExposure*1e6),confirmations:fastDraft.confirmations}})
      if(error||data?.success!==true)throw Error(t("Settings rejected; check risk limits.","设置未保存，请检查风险额度及异常订单。"))
      setFast(data);setMessage(t("Fast payment settings saved.","快速到账设置已保存。"))
    }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setFastBusy(false)}
  }

  const loadOrders = useCallback(async () => {
    const generation=++loadGeneration.current
    const current=()=>loadGeneration.current===generation
    setLoading(true)
    setError("")
    setQueueError("")
    setQueueLoading(true)
    try {
      // The Edge Function authenticates the administrator on every request.
      // Do not add a redundant serial auth.getUser network round trip.
      const snapshot=await retryAdminRead(()=>supabase.functions.invoke("admin-premium-order-action",{body:{action:"order_page",order_id:"00000000-0000-0000-0000-000000000000"}}))
      if(!current())return
      if(snapshot.error||snapshot.data?.success!==true) {
        setFulfillmentError(true);setSnapshotReady(false)
        setOrders([]);setPayments([]);setPending([]);setLogs([]);setDeliveries([])
        throw Error(snapshot.error?await adminActionError(snapshot.error,"订单列表暂不可用"):"订单列表暂不可用")
      }
      setFulfillmentError(false);setOrders(snapshot.data.orders??[]);setPayments(snapshot.data.payments??[]);setPending(snapshot.data.pending??[]);setLogs(snapshot.data.logs??[]);setDeliveries(snapshot.data.deliveries??[])
      setSnapshotReady(true)
      void retryAdminRead(()=>supabase.functions.invoke("admin-premium-order-action",{body:{action:"fast_policy",order_id:"00000000-0000-0000-0000-000000000000"}})).then(({data,error})=>{
        if(!current())return
        if(error||data?.success!==true||!data.policy){setFast(null);return}
        setFast(data);setFastDraft({enabled:data.policy.enabled,maxOrder:Number(data.policy.max_order_micros)/1e6,maxExposure:Number(data.policy.max_exposure_micros)/1e6,confirmations:data.policy.confirmations})
      }).catch(()=>{if(current())setFast(null)})
      // Publish the main snapshot immediately. Secondary review requests
      // run concurrently and never keep the primary order list loading.
      setLoading(false)
      void (async()=>{
        try {
          const [reports,queue]=await Promise.allSettled([
            retryAdminRead(()=>supabase.functions.invoke("admin-premium-order-action",{body:{action:"list_unmatched",order_id:"00000000-0000-0000-0000-000000000000"}})),
            retryAdminRead(()=>supabase.functions.invoke("admin-premium-order-action",{body:{action:"list_review_queue",order_id:"00000000-0000-0000-0000-000000000000"}}))
          ])
          if(!current())return
          const reportOk=reports.status==="fulfilled"&&!reports.value.error&&reports.value.data?.success===true
          const queueOk=queue.status==="fulfilled"&&!queue.value.error&&queue.value.data?.success===true
          if(reportOk&&reports.status==="fulfilled")setUnmatched(reports.value.data.claims??[])
          if(queueOk&&queue.status==="fulfilled")setReviewQueue(queue.value.data)
          setQueueError(reportOk&&queueOk?"":"审核队列暂不可用")
        }catch{
          if(current())setQueueError("审核队列暂不可用")
        }finally{if(current())setQueueLoading(false)}
      })()
    } catch (cause) {
      if(!current())return
      setFulfillmentError(true)
      setError(cause instanceof Error ? cause.message : "读取 Premium 订单失败。")
      setQueueLoading(false)
    } finally {
      if(current())setLoading(false)
    }
  }, [])

  useEffect(() => { void loadOrders(); return ()=>{loadGeneration.current++} }, [loadOrders])

  async function deleteAbandoned(id:string,kind:"order"|"invoice"){
    if(busyOrder||loading||fulfillmentError)return
    if(!window.confirm(t("Delete this expired unpaid record from the active list? Its history is retained for late payment recovery.","删除这笔已过期的未付款订单？将从日常列表移除，保留迟到款项核查记录。")))return
    setBusyOrder(id);setError("");setMessage("")
    try {
      if(walletOnly)await confirmWallet();
      const {data,error}=await supabase.functions.invoke("admin-premium-order-action",{body:{action:"delete_abandoned_order",order_id:id,kind}})
      if(error||data?.success!==true||data.status!=="archived")throw Error(t("Cannot delete this order. Payment or evidence may exist.","不能删除该订单，可能已有付款或相关凭证。"))
      setMessage(t("Abandoned order deleted from active list","废弃订单已从列表删除"))
      await loadOrders()
    }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusyOrder("")}
  }

  async function confirmPayment(order: PremiumOrder, payment: PremiumPayment) {
    if (busyOrder) return
    if (payment.chain_status !== "confirmed") {
      setError("链上交易尚未确认，不能人工确认收款。")
      return
    }
    setBusyOrder(order.id)
    setError("")
    setMessage("")
    try {
      if(walletOnly)await confirmWallet();
      const { data, error } = await supabase.functions.invoke("admin-premium-order-action", {
        body: { action: "confirm_gram_payment", order_id: order.id, payment_id: payment.id },
      })
      if (error) throw new Error(await adminActionError(error,"会员付款确认失败"))
      if (data?.success !== true || data?.status !== "paid") {
        throw new Error(typeof data?.error === "string" ? data.error : "会员付款确认失败")
      }
      setMessage("订单 " + order.order_no + " 已确认收款。请完成 Telegram Premium 人工开通后，再标记为已完成。")
      await loadOrders()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "确认收款失败。")
    } finally {
      setBusyOrder("")
    }
  }

  async function confirmUsdtPayment(order: PremiumOrder) {
    if (busyOrder) return
    const txHash = (inputs[order.id]?.reference ?? "").trim()
    if (!/^[0-9a-fA-F]{64}$/.test(txHash)) {
      setError("请输入有效的 64 位 TRON 交易哈希后再确认收款。")
      return
    }
    setBusyOrder(order.id)
    setError("")
    setMessage("")
    try {
      if(walletOnly)await confirmWallet();
      const { data, error } = await supabase.functions.invoke("admin-confirm-usdt-payment", {
        body: { order_id: order.id, tx_hash: txHash },
      })
      if (error) throw new Error(error.message || "USDT 付款确认失败")
      if (data?.success !== true) throw new Error(typeof data?.error === "string" ? data.error : "USDT 付款确认失败")
      setMessage("订单 " + order.order_no + " 已确认 USDT 收款。" + (data.telegramNotified ? " Telegram 机器人已播报。" : " 机器人通知未能确认送达。") + "请完成人工开通后标记为已完成。")
      await loadOrders()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "确认 USDT 收款失败。")
    } finally {
      setBusyOrder("")
    }
  }

  async function refundAction(order:PremiumOrder,action:string) {
    if(busyOrder)return
    const tx=action==="record_manual_refund"?window.prompt(t("Enter the actual manual refund transaction hash. This records your confirmation, not an automatic transfer.","请输入已经实际手动退款的交易哈希。此操作仅记录人工退款，不会自动转账。")):null
    if(action==="record_manual_refund"&&!tx?.trim())return
    if(!window.confirm(action==="approve_refund"?t("Confirm no Premium gift has already been sent, including an in-progress delivery. Approve refund?","请确认尚未赠送会员（包括交付中的订单），再同意退款。确认？"):t("Confirm this refund action?","确认执行此退款操作？")))return
    setBusyOrder(order.id)
    try {
      if(walletOnly)await confirmWallet();
      const {data,error}=await supabase.functions.invoke("admin-premium-order-action",{body:{action,order_id:order.id,refund_tx:tx?.trim()}})
      if(error||data?.success!==true)throw Error("退款操作未确认")
      await loadOrders()
    }catch(e){window.alert(e instanceof Error?e.message:String(e))}
    finally{setBusyOrder("")}
  }

  async function completeDelivery(order: PremiumOrder) {
    if (busyOrder || loading || fulfillmentError) return
    if (order.status !== "paid" && order.status !== "processing") {
      setError("请先确认收款，再记录 Premium 开通。")
      return
    }
    if(!window.confirm(t("Confirm only after you have actually activated Telegram Premium for @","仅在实际为以下用户开通会员后确认：@")+order.recipient_username+" · "+order.plan_name))return
    setBusyOrder(order.id)
    setError("")
    setMessage("")
    const input = inputs[order.id] ?? { reference: "", note: "" }
    try {
      if(walletOnly)await confirmWallet();
      const { data, error } = await supabase.functions.invoke("admin-premium-order-action", {
        body: {
          action: "complete_delivery",
          order_id: order.id,
          delivery_reference: input.reference.trim(),
          note: input.note.trim(),
        },
      })
      if (error) throw new Error(await adminActionError(error,"会员交付请求失败"))
      if (data?.success !== true || data?.status !== "completed") {
        throw new Error(typeof data?.error === "string" ? data.error : "会员交付未能确认")
      }
      setMessage("订单 " + order.order_no + " 已记录为人工开通完成。")
      await loadOrders()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "记录 Premium 开通失败。")
    } finally {
      setBusyOrder("")
    }
  }

  async function reviewException(id:string){
    const note=window.prompt(t("Record investigation note (does not confirm payment)","记录核查备注（不会确认到账）"))
    if(!note?.trim()||busyOrder)return
    setBusyOrder(id)
    try {
      if(walletOnly)await confirmWallet();
      const {data,error}=await supabase.functions.invoke("admin-premium-order-action",{body:{action:"review_exception",order_id:id,note:note.trim()}})
      if(error||data?.success!==true)throw Error("核查记录保存失败")
      await loadOrders()
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusyOrder("")}
  }
  async function verifyUnmatched(id:string){
    if(busyOrder)return
    setBusyOrder(id)
    try {
      if(walletOnly)await confirmWallet();
      const {data,error}=await supabase.functions.invoke("admin-premium-order-action",{body:{action:"verify_unmatched",order_id:id}})
      if(error||data?.success!==true)throw Error(t("Unable to verify unmatched transfer","异常转账核验失败"))
      setMessage(t("Transfer verified; ownership and disposition still require review.","已核验链上转账，资金归属及处理仍需人工审核。"))
      await loadOrders()
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusyOrder("")}
  }
  const refundByOrder=new Map(reviewQueue.refunds.map(r=>[r.order_id,r]))
  const invoiceById=new Map(reviewQueue.invoices.map(i=>[i.id,i]))
  const matches=(s:string)=>s.toLowerCase().includes(search.trim().toLowerCase())
  const filteredOrders=orders.filter(o=>(statusFilter==="all"||group(o.status)===statusFilter)&&matches([o.order_no,o.recipient_username,o.buyer_wallet??"",o.payment_method].join(" ")))
  const filteredPending=pending.filter(i=>matches([i.id,i.recipient_username,i.currency,i.network,i.receiver].join(" ")))
  const statusLabel=(s:string)=>s==="pending"?t("Unpaid","待付款"):s==="expired"?t("Expired","已过期"):s==="cancelled"?t("Cancelled","已取消"):s==="paid"?t("Paid · awaiting delivery","已到账 · 待交付"):s==="processing"?t("Delivering","交付中"):s==="payment_detected"?t("Awaiting confirmation","待确认收款"):s==="completed"?t("Delivered","已交付"):s==="refund_requested"?t("Refund requested","退款申请"):s==="refund_pending"?t("Refund pending","待退款"):s==="refunded"?t("Refunded","已退款"):premiumLabel(s)
  const tabs=[{id:"delivery",label:t("Delivery queue","待交付 / 交付中"),count:orders.filter(o=>group(o.status)==="delivery").length},{id:"pending",label:t("Unpaid / expired","待付款 / 已过期"),count:pending.length+orders.filter(o=>group(o.status)==="pending").length},{id:"completed",label:t("Delivered","已交付"),count:orders.filter(o=>o.status==="completed").length},{id:"refund",label:t("Refunds","退款"),count:orders.filter(o=>group(o.status)==="refund").length},{id:"exception",label:t("Exceptions","异常"),count:reviewQueue.exceptions.length+unmatched.length+orders.filter(o=>group(o.status)==="exception").length},{id:"all",label:t("All orders","全部订单"),count:orders.length+pending.length}]
  const paymentByOrder = new Map(payments.map((payment) => [payment.order_id, payment]))

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest text-zinc-500">FREEGMENT · 会员管理</p>
          <h1 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">{t("Premium orders", "Premium 订单管理")}</h1>
          <p className="mt-2 text-sm text-zinc-400">{t("Manage verified payments and manual Telegram Premium delivery.", "管理已核验到账、人工交付及退款。")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/premium-pricing" className="rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 hover:bg-white/5">{t("Premium pricing", "会员定价")}</Link>
          <button type="button" onClick={() => void loadOrders()} disabled={loading} className="rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 hover:bg-white/5 disabled:opacity-50">{loading ? t("Loading…", "读取中…") : t("Refresh", "刷新")}</button>
        </div>
      </header>

      <details className="space-y-3 rounded-xl border border-white/10 p-4">
        <summary className="cursor-pointer font-semibold">{t("Premium fast payment settings","Premium 快速到账设置")}</summary>
        {!fast?<p className="text-xs text-zinc-400">{t("Unavailable or not deployed. Strict verification remains the default.","配置暂不可用或尚未部署，默认维持严格确认。")}</p>:<>
          <p className="text-sm">{t("ETH USDT only; both RPCs must report Safe. Other networks and NFT settlement are unchanged.","仅限 ETH 网络 USDT，双节点 Safe。其他网络及 NFT 结算保持不变。")}</p>
          <p className="text-sm text-amber-200">{t("Outstanding risk","未最终确认及未处理重组风险")}：{(Number(fast.exposureMicros)/1e6).toFixed(6)} / {Number(fast.policy.max_exposure_micros)/1e6} USDT 等值 · {fast.healthy?t("Healthy","复核正常"):t("Paused by risk guard","风险门禁阻断")}</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fastDraft.enabled} onChange={e=>setFastDraft({...fastDraft,enabled:e.target.checked})}/>{t("Enable fast payment for newly created invoices","启用新订单快速到账")}</label>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs">{t("Per-order limit","单笔上限")}<input type="number" min={1} max={50} step="1" value={fastDraft.maxOrder} onChange={e=>setFastDraft({...fastDraft,maxOrder:Number(e.target.value)})} className="block w-full rounded border border-white/15 bg-black/20 p-2"/></label>
            <label className="text-xs">{t("Total risk limit","累计风险上限")}<input type="number" min={1} max={500} step="1" value={fastDraft.maxExposure} onChange={e=>setFastDraft({...fastDraft,maxExposure:Number(e.target.value)})} className="block w-full rounded border border-white/15 bg-black/20 p-2"/></label>
            <label className="text-xs">{t("ETH confirmations","ETH 最少确认数")}<input type="number" min={6} max={64} step="1" value={fastDraft.confirmations} onChange={e=>setFastDraft({...fastDraft,confirmations:Number(e.target.value)})} className="block w-full rounded border border-white/15 bg-black/20 p-2"/></label>
          </div>
          <button type="button" disabled={fastBusy} onClick={()=>void saveFast()} className="rounded-lg bg-sky-400 px-4 py-2 text-sm text-black disabled:opacity-50">{t("Save settings","保存设置")}</button>
          <p className="text-xs text-zinc-400">{t("Refunds require finality. Reorganizations pause fast payment and preserve delivery history.","退款须等最终确认；链上重组自动暂停快速到账，保留交付证据。")}</p>
        </>}
      </details>
      {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/5 p-4 text-sm text-red-300">{premiumError(error)}</p>}
      {message && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-4 text-sm text-emerald-300">{message}</p>}
      {loading && !snapshotReady && <p className="py-8 text-center text-sm text-zinc-400">{t("Loading orders…", "正在读取订单……")}</p>}
      {fulfillmentError&&<p role="alert" className="rounded-xl border border-amber-400/30 p-3 text-sm text-amber-300">{t("Invoice and delivery details unavailable. Refresh before fulfilling.","付款单及交付详情暂不可用，请刷新后再交付。")}</p>}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{tabs.map(tab=><button key={tab.id} type="button" aria-pressed={statusFilter===tab.id} onClick={()=>setStatusFilter(tab.id)} className={`rounded-xl border p-3 text-left ${statusFilter===tab.id?"border-sky-400 bg-sky-400/10":"border-white/10"}`}><p className="text-xs text-zinc-400">{tab.label}</p><p className="mt-1 text-xl font-semibold">{!snapshotReady ? "—" : tab.id==="exception"&&(queueLoading||queueError) ? "—" : tab.count}</p></button>)}</div>
      <p className="text-xs text-zinc-500">{t("Counts reflect the latest 200 orders and 200 unpaid invoices. Refresh before manual delivery.","统计为最近200笔订单及200笔未付款单；人工交付前请刷新。")}</p>
      {!loading && !error && orders.length === 0 && pending.length===0 && <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-10 text-center text-sm text-zinc-400">{t("No Premium orders yet.", "目前还没有 Premium 订单。")}</div>}

      {queueError && <p role="alert" className="text-sm text-amber-300">{queueError}</p>}
      {(statusFilter==="exception"||statusFilter==="all")&&<section className="space-y-3 rounded-xl border border-white/10 p-4">
        <h2 className="font-semibold">{t("Payment investigation queue","异常付款核查队列")}</h2>
        <p className="text-xs text-zinc-400">{t("Diagnostic only. Reviewing a case does not confirm payment or authorize refunds.","仅供核查；记录备注不会确认付款或授权退款。")}</p>
        {reviewQueue.exceptions.map(x=>{const i=invoiceById.get(x.invoice_id);return <div key={x.invoice_id} className="space-y-1 border-t border-white/10 pt-3 text-sm">
          <p>{premiumLabel(x.reason)} · {x.occurrences} · {dateLabel(x.last_seen_at)}</p><p className="break-all text-xs">{x.invoice_id} · {i?.currency} {i?.network} · @{i?.recipient_username}</p>
          {i && <p className="break-all text-xs">{(Number(i.amount_micros)/1e6).toFixed(6)} · {i.receiver}</p>}
          {x.candidate_hashes.map(h=><p key={h} className="break-all text-xs">{h}</p>)}
          {x.review_note && <p className="text-xs">{x.review_note}</p>}
          <button type="button" disabled={!!busyOrder} onClick={()=>void reviewException(x.invoice_id)} className="rounded-lg border border-white/20 px-3 py-1 text-xs">{t("Record review","记录核查")}</button>
        </div>})}
        {unmatched.map(c=><div key={c.id} className="space-y-1 border-t border-white/10 pt-3 text-xs"><p>{t("Reported transfer","客户申报转账")} · {premiumLabel(c.state)}</p><p className="break-all">{c.invoice_id}</p><p className="break-all">{c.tx_hash}</p><p>{(Number(c.claimed_amount_micros)/1e6).toFixed(6)}</p>{c.state==="reported"&&<button type="button" disabled={!!busyOrder} onClick={()=>void verifyUnmatched(c.id)} className="rounded-lg border border-white/20 px-3 py-1">{t("Verify transfer","核验异常转账")}</button>}</div>)}
        {queueLoading&&<p className="text-xs text-zinc-400">{t("Loading review queue…","正在读取核查队列……")}</p>}
        {!queueLoading&&!reviewQueue.exceptions.length&&!unmatched.length&&!queueError&&<p className="text-xs text-zinc-400">{t("No diagnostics","暂无核查记录")}</p>}
      </section>}
      <div className="flex flex-wrap gap-2"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("Order, recipient, wallet or payment method","订单号、用户名、钱包或支付方式")} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 p-2 text-sm"/></div>
      {(statusFilter==="pending"||statusFilter==="all")&&<section className="space-y-3">
        {filteredPending.map(i=><article key={i.id} className="space-y-2 rounded-xl border border-white/10 p-4"><p className="text-xs text-zinc-500">SC-{i.id}</p><h2 className="font-semibold">@{i.recipient_username} · {i.plan_id==="quarter"?t("3 months","3个月"):i.plan_id==="half-year"?t("6 months","6个月"):t("12 months","12个月")}</h2><p className="text-sm">{(Number(i.amount_micros)/1e6).toFixed(6)} {i.currency} · {i.network}</p><p className="text-xs text-amber-300">{Date.parse(i.expires_at)<=Date.now()?t("Expired — do not pay","已过期，请勿付款"):t("Awaiting verified payment","等待核验到账")}</p><p className="break-all text-xs text-zinc-400">{i.receiver}</p><p className="text-xs text-zinc-500">{dateLabel(i.created_at)} → {dateLabel(i.expires_at)}</p>{i.can_archive&&<button type="button" disabled={!!busyOrder||loading||fulfillmentError} onClick={()=>void deleteAbandoned(i.id,"invoice")} className="rounded-lg border border-red-400/40 px-3 py-2 text-xs text-red-300 disabled:opacity-50">{t("Delete order","删除订单")}</button>}</article>)}
        {!filteredPending.length&&!filteredOrders.length&&<p className="text-sm text-zinc-400">{t("No matching unpaid stablecoin invoices","没有符合条件的待付款单")}</p>}
      </section>}
      <section className="space-y-4">
        {!loading&&!error&&!filteredOrders.length&&statusFilter!=="pending"&&statusFilter!=="exception"&&statusFilter!=="all"&&<p className="rounded-xl border border-white/10 p-6 text-center text-sm text-zinc-400">{t("No matching orders","暂无符合条件的订单")}</p>}
        {filteredOrders.map((order) => {
          const payment = paymentByOrder.get(order.id)
          const fastReceipt=fast?.receipts.find(f=>f.invoice_id===order.id)
          const refund=refundByOrder.get(order.id)
          const amount = order.payment_method === "GRAM"
            ? <span className="inline-flex items-center gap-1.5"><GramTokenMark className="h-4 w-4" />{Number(order.gram_amount).toFixed(2)} GRAM</span>
            : order.payment_method==="USDT_TRC20"?Number(order.usd_amount??0).toFixed(2)+" USDT":Number(order.gram_amount).toFixed(6)+" "+order.payment_method.split("_")[0]
          const canConfirm = order.status === "payment_detected" && payment?.chain_status === "confirmed"
          const stable=STABLE_METHODS.has(order.payment_method)
          const canComplete = !loading&&!fulfillmentError&&payment?.chain_status==="confirmed"&&(stable||payment.admin_confirmed)&&(order.status==="processing"||order.status==="paid")
          const delivery=deliveries.find(d=>d.order_id===order.id)
          const orderLogs=logs.filter(l=>l.order_id===order.id)
          const input = inputs[order.id] ?? { reference: "", note: "" }
          return (
            <article key={order.id} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-zinc-500">{order.order_no}</p>
                  <h2 className="mt-1 text-lg font-semibold text-white">{planLabel(order.plan_name)} · @{order.recipient_username}</h2>
                  <p className="mt-1 break-all text-xs text-zinc-500">{order.buyer_wallet ?? "未记录买家钱包"}</p>
                </div>
                <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-zinc-200">{order.status==="pending"&&Date.parse(order.expires_at)<=Date.now()?t("Expired","已过期"):statusLabel(order.status)}</span>
              </div>

              <div className="grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-4">
                <div><p className="text-xs text-zinc-500">{t("Amount", "订单金额")}</p><p className="mt-1 text-sm font-semibold text-white">{amount}</p></div>
                <div><p className="text-xs text-zinc-500">{t("Payment method", "支付方式")}</p><p className="mt-1 text-sm text-white">{order.payment_method === "GRAM" ? "GRAM · TON 主网" : order.payment_method}</p></div>
                <div><p className="text-xs text-zinc-500">{t("Created", "创建时间")}</p><p className="mt-1 text-sm text-white">{dateLabel(order.created_at)}</p></div>
                <div><p className="text-xs text-zinc-500">{t("Expires", "过期时间")}</p><p className="mt-1 text-sm text-white">{dateLabel(order.expires_at)}</p></div>
              </div>

              {refund && <div className="space-y-1 rounded-lg border border-amber-400/20 p-3 text-xs text-amber-200"><p>{t("Refund request","退款申请")} · {premiumLabel(refund.state)}</p><p>{t("Reason","原因")}：{refund.reason}</p><p className="break-all">{t("Original payment sender","原付款地址")}：{refund.original_sender}</p><p>{refund.amount} · {refund.network}</p>{refund.refund_tx&&<p className="break-all">{t("Manual refund reference","人工退款凭证")}：{refund.refund_tx}</p>}<p>{t("Confirm address ownership and actual transfer manually; exchange deposit addresses may require support.","退款前人工确认地址归属及实际转账；交易所代付地址须联系客服核实。")}</p></div>}
              {fastReceipt&&<p className={fastReceipt.state==="reorg"?"text-xs text-red-300":"text-xs text-amber-200"}>{fastReceipt.state==="reorg"?t("Reorganized · quarantined","链上重组 · 已隔离"):fastReceipt.state==="finalized"?t("Finality rechecked","最终性复核完成"):t("Safe payment · finality pending; refunds disabled","快速到账 · 最终性复核中，暂不可退款")}{fastReceipt.last_error?" · "+t("Review unavailable","复核异常"):""}</p>}
              {payment && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-zinc-300">{t("On-chain payment", "链上付款记录")} · {premiumLabel(payment.chain_status)}</p>
                    <span className={payment.chain_status==="confirmed"&&(stable||payment.admin_confirmed) ? "text-xs text-emerald-300" : "text-xs text-amber-300"}>{stable&&payment.chain_status==="confirmed"?t("System verified on-chain","系统链上核验通过"):payment.admin_confirmed?t("Admin confirmed","管理员已确认"):t("Awaiting admin confirmation","等待管理员确认")}</span>
                  </div>
                  <p className="break-all text-xs text-zinc-400">{t("Sender", "付款钱包")}：{payment.sender_wallet ?? "—"}</p>
                  <p className="break-all text-xs text-zinc-400">{t("Transaction", "交易哈希")}：<a href={payment.network === "TON_MAINNET" ? "https://tonviewer.com/transaction/" + encodeURIComponent(payment.tx_hash) : undefined} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">{payment.tx_hash}</a></p>
                  <p className="text-xs text-zinc-500">{t("Chain time", "链上时间")}：{dateLabel(payment.chain_timestamp)}</p>
                  {stable&&<p className="text-xs text-zinc-400">{t("Bot notification","Bot 通知")}：{payment.telegram_notified_at?dateLabel(payment.telegram_notified_at):t("Not recorded as sent","尚未记录发送成功")}</p>}
                  {order.paid_at&&["paid","processing"].includes(order.status)&&<p className="text-xs text-amber-300">{t("Time since payment","到账后经过")}：{Math.max(0,Math.floor((Date.now()-Date.parse(order.paid_at))/60000))} 分钟</p>}
                </div>
              )}

              {order.payment_method === "USDT_TRC20" && order.status === "pending" && Date.parse(order.expires_at)>Date.now() && (
                <div className="space-y-2 border-t border-white/10 pt-3">
                  <label className="block space-y-1 text-xs text-zinc-400">
                    TRON 交易哈希（64 位十六进制字符）
                    <input value={input.reference} onChange={(event) => setInputs((current) => ({ ...current, [order.id]: { ...input, reference: event.target.value } }))} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none focus:border-white/30" placeholder="粘贴已确认的 TRC20 交易哈希" />
                  </label>
                  <p className="break-all text-xs text-zinc-500">收款地址： {order.payment_address}</p>
                </div>
              )}

              {delivery&&<div className="space-y-1 text-xs text-zinc-400"><p>{t("Delivery record","交付记录")}：{dateLabel(delivery.delivered_at)}</p>{delivery.delivery_reference&&<p className="break-all">{delivery.delivery_reference}</p>}{delivery.note&&<p>{delivery.note}</p>}</div>}
              {!!orderLogs.length&&<details className="space-y-1 text-xs text-zinc-400"><summary className="cursor-pointer">{t("Operation history","操作日志")} ({orderLogs.length})</summary>{orderLogs.map((l,index)=><p key={index}>{dateLabel(l.created_at)} · {premiumLabel(l.old_status)} → {premiumLabel(l.new_status)} · {premiumLabel(l.action)}{l.note?" · "+l.note:""}</p>)}</details>}
              {canComplete && (
                <div className="grid gap-3 border-t border-white/10 pt-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-zinc-400">
                    {t("Delivery reference (optional)", "开通凭证（选填）")}
                    <input value={input.reference} onChange={(event) => setInputs((current) => ({ ...current, [order.id]: { ...input, reference: event.target.value } }))} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none focus:border-white/30" placeholder="Telegram 开通凭证 / 参考编号" />
                  </label>
                  <label className="space-y-1 text-xs text-zinc-400">
                    {t("Admin note (optional)", "管理员备注（选填）")}
                    <input value={input.note} onChange={(event) => setInputs((current) => ({ ...current, [order.id]: { ...input, note: event.target.value } }))} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none focus:border-white/30" placeholder={t("Manual delivery note", "人工开通备注")} />
                  </label>
                </div>
              )}

              <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
                {order.payment_method === "USDT_TRC20" && order.status === "pending" && Date.parse(order.expires_at)>Date.now() && <button type="button" onClick={() => void confirmUsdtPayment(order)} disabled={Boolean(busyOrder)} className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-black hover:bg-emerald-300 disabled:opacity-50">{busyOrder === order.id ? t("Saving…", "保存中…") : t("Confirm USDT received", "确认 USDT 已到账")}</button>}
                {order.can_archive&&<button type="button" disabled={!!busyOrder||loading||fulfillmentError} onClick={()=>void deleteAbandoned(order.id,"order")} className="rounded-full border border-red-400/40 px-4 py-2 text-sm text-red-300 disabled:opacity-50">{t("Delete order","删除订单")}</button>}
                {canConfirm && !fulfillmentError && payment && <button type="button" onClick={() => void confirmPayment(order, payment)} disabled={Boolean(busyOrder)||loading} className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-black hover:bg-emerald-300 disabled:opacity-50">{busyOrder === order.id ? t("Saving…", "保存中…") : t("Confirm payment received", "确认收到款项")}</button>}
                {order.status==="refund_requested" && <><button type="button" disabled={!!busyOrder} onClick={()=>void refundAction(order,"approve_refund")} className="rounded-full bg-amber-400 px-4 py-2 text-sm text-black">{t("Approve refund","同意退款")}</button><button type="button" disabled={!!busyOrder} onClick={()=>void refundAction(order,"reject_refund")} className="rounded-full border border-white/20 px-4 py-2 text-sm">{t("Reject refund","拒绝退款")}</button></>}
                {order.status==="refund_pending" && <button type="button" disabled={!!busyOrder} onClick={()=>void refundAction(order,"record_manual_refund")} className="rounded-full bg-amber-400 px-4 py-2 text-sm text-black">{t("Record manual refund","标记人工已退款")}</button>}
                {canComplete && <button type="button" onClick={() => void completeDelivery(order)} disabled={Boolean(busyOrder)} className="rounded-full bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-50">{busyOrder === order.id ? t("Saving…", "保存中…") : t("Confirm delivery completed", "确认交付完成")}</button>}
                {order.status === "completed" && <span className="text-sm text-emerald-300">{t("Premium delivery recorded", "已记录 Premium 开通完成")} · {dateLabel(order.completed_at)}</span>}
              </div>
            </article>
          )
        })}
      </section>
    </main>
  )
}
