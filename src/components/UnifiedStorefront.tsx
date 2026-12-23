import {W08AssetDetail} from "./W08AssetDetail"
import { useState } from "react"
import { SORT_OPTIONS, SORT_LABELS, isCatalogSort, type CatalogSort } from "../lib/catalog"
import { useLanguage } from "../lib/useLanguage"
import { type OrderSummary, catalogView, gram, kindLabel, kinds, label, matchesPreview, titleFor,
  type Catalog, type DisplayItem, type Kind, type Preview, type Selection } from "../lib/unified-storefront"
import { GramTokenMark } from "./GramTokenMark"

const panel = "min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left break-words"
const action = "rounded-xl bg-sky-500 px-4 py-3 font-semibold text-white disabled:bg-zinc-800 disabled:text-zinc-400"
const sortEn = {default:"Default","price-asc":"Price: low first","price-desc":"Price: high first",newest:"Newest"}
type Screen = {selection:Selection; preview?:Preview; order?:boolean; failed?:boolean}

function Summary({item,full=false}:{item:DisplayItem;full?:boolean}) {
  const {t}=useLanguage()
  return <>
    <p className="text-xs text-zinc-400">{kindLabel(item.row.kind,t)}</p>
    <h2 className={"my-2 text-lg font-semibold "+(full?"break-all":"truncate")}>{titleFor(item.row)}</h2>
    <p className={"text-sm text-zinc-400 "+(full?"whitespace-pre-wrap break-all":"line-clamp-2")}>{item.row.description}</p>
    <p className="mt-4 break-all font-semibold text-emerald-300">
      <GramTokenMark /> {item.nano===null?t("Rate unavailable","汇率暂不可用"):gram(item.nano)+" GRAM"}
    </p>
    {item.row.state!=="listed" && <p>{t("Unavailable","暂不可购买")}</p>}
  </>
}

// Only supply a current, verified buyer response. On account change the
// parent clears it immediately. No cached rows, payment links or repricing.
export function BuyerHistory({orders}:{orders:readonly OrderSummary[]}) {
  const {t}=useLanguage()
  const names={
    awaiting:t("Awaiting payment","待付款"),paid:t("Paid","已付款"),review:t("Under review","复核中"),
    delivered:t("Delivered","已交付"),refunded:t("Refunded","已退款"),cancelled:t("Cancelled","已取消")
  }
  return <details data-history className={panel+" mb-4"}>
    <summary className="cursor-pointer text-sky-300">{t("My orders","我的订单")} ({orders.length})</summary>
    {orders.length===0 && <p>{t("No orders","暂无订单")}</p>}
    {orders.map(o=><details key={o.orderId} className="mt-3 border-t border-white/10 pt-3 break-all">
      <summary className="cursor-pointer">{names[o.state]} · {gram(BigInt(o.grossNano))} {o.currency} · {o.orderId}</summary>
      <p>{t("Listing","商品")} {o.productId}{o.version!==null && <> · {t("Version","版本")} {o.version}</>}</p>
      <time>{new Date(o.createdAt*1000).toISOString()}</time>
    </details>)}
  </details>
}

// Unmounted offline candidate. Inputs are public snapshots and an injected,
// read-only preview. No checkout, wallet, order creation or payment callback.
export function UnifiedStorefront({catalog,now,preview,orders}:{
  orders?:readonly OrderSummary[]
  catalog:Catalog; now:number; preview:(key:Selection)=>Preview
}) {
  const {language,t}=useLanguage()
  const [category,setCategory]=useState<Kind|"all">("all")
  const [query,setQuery]=useState("")
  const [sort,setSort]=useState<CatalogSort>("default")
  const [screen,setScreen]=useState<Screen|null>(null)
  const back=<button type="button" data-list className="mb-4 text-sky-300" onClick={()=>setScreen(null)}>
    ← {t("All listings","返回列表")}</button>
  let items:DisplayItem[]
  try {
    items=catalogView(catalog,now,category,query,sort)
  } catch {
    return <p role="alert">{t("Catalog unavailable","目录暂不可用")}</p>
  }

  if (!screen) return <section className="mx-auto max-w-6xl p-4">
    {orders && <BuyerHistory orders={orders}/>}
    <div className="mb-4 flex flex-wrap gap-2">
      <input className="min-w-0 flex-1 rounded-xl bg-zinc-900 p-3" type="search" value={query}
        aria-label={t("Search","搜索")} placeholder={t("Search","搜索商品")} onChange={e=>setQuery(e.target.value)}/>
      <select className="rounded-xl bg-zinc-900 p-3" aria-label={t("Sort","排序")} value={sort}
        onChange={e=>{if(isCatalogSort(e.target.value)) setSort(e.target.value)}}>
        {SORT_OPTIONS.map(v=><option key={v} value={v}>{t(sortEn[v],SORT_LABELS[v])}</option>)}
      </select>
    </div>
    <div className="mb-5 flex flex-wrap gap-2">
      {(["all",...kinds] as const).map(k=><button key={k} type="button" data-kind={k}
        className="rounded-xl bg-zinc-900 px-3 py-2 aria-pressed:bg-sky-700"
        aria-pressed={category===k} onClick={()=>setCategory(k)}>
        {k==="all"?t("All","全部"):label(k,language.startsWith("zh"))}</button>)}
    </div>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map(item=><button type="button" className={panel+" hover:border-sky-400"} key={item.row.productId}
        data-item={item.row.productId} onClick={()=>setScreen({selection:{
          productId:item.row.productId,version:item.row.version}})}>
        <Summary item={item}/>
        <span className="mt-3 block text-sm text-sky-300">{t("Details","查看详情")} →</span>
      </button>)}
    </div>
    {items.length===0 && <p>{t("No results","没有匹配的商品")}</p>}
  </section>

  const {selection,preview:p,order}=screen
  const item=items.find(({row})=>row.productId===selection.productId && row.version===selection.version)
  if (screen.failed) return <section>{back}
    <p role="alert">{t("Payment preview unavailable. Select again.","付款预览暂不可用，请重新选择")}</p>
  </section>
  if (!item || (p && !matchesPreview(item,p,now))) return <section>{back}
    <p role="alert">{t("Listing or quote changed. Select again.","商品或报价已变化，请重新选择")}</p>
  </section>
  const showPreview=()=>{
    try {
      const result=preview({...selection})
      if (matchesPreview(item,result,now)) {
        setScreen({selection,preview:{...result}})
        return
      }
    } catch { /* An unavailable preview must not leave a usable confirmation. */ }
    setScreen({selection,failed:true})
  }
  if(!p) return <W08AssetDetail item={item}
    back={()=>setScreen(null)} review={showPreview} canReview={item.nano!==null && item.row.state==="listed"}/>
  return <CheckoutConfirm item={item} p={p} order={!!order} back={back} toggle={()=>setScreen({...screen,order:!order})}/>
}

// Both consumers are read-only. The standalone file receives only a non-routable demo view.
type Confirmation=Pick<Preview,"orderId"|"recipient"|"reference"|"extraNano"|"totalNano"|"currency"|"expiresAt"> & {network:string}
export function CheckoutConfirm({item,p,order,back,toggle}:{
  item:DisplayItem;back:React.ReactNode
} & ({p:Confirmation;order:boolean;toggle:()=>void}|{p?:never;order?:never;toggle?:never})
){
  const {t}=useLanguage()
  return <section className="mx-auto max-w-xl p-4">
    {back}
    <article className={panel}>
      <h1 className="mb-4 text-xl font-semibold">{order?t("Order preview","订单预览"):
        t("Payment confirmation","付款确认")}</h1>
      <Summary item={item} full/>
      {p&&<dl className="my-5 space-y-2 text-sm">
          {[
            [t("Order","订单号"),p.orderId],[t("Network","网络"),p.network],
            [t("Recipient","收款地址"),p.recipient],[t("Reference","交易凭证"),p.reference],
            [t("Additional reserve","额外预留"),gram(BigInt(p.extraNano))+" "+p.currency],
            [t("Total transfer","转账总额"),gram(BigInt(p.totalNano))+" "+p.currency],
            [t("Valid before","有效截止时间"),new Date(p.expiresAt*1000).toISOString()]
          ].map(([name,value])=><div key={name} className="flex flex-wrap justify-between gap-2">
            <dt className="text-zinc-400">{name}</dt><dd className="min-w-0 break-all">{value}</dd></div>)}
        </dl>}
        <p className="mb-4 text-sm text-amber-200">{!p&&(item.row.kind==="group"||item.row.kind==="channel")?
          t("Payment and delivery are disabled. Do not transfer funds or ownership.","付款和交付暂未开放，请勿转账或转移所有权。"):t("Preview only. Do not transfer. Network fees are separate.",
          "仅供预览，请勿转账。网络费另计。")}</p>
        {p&&<button type="button" data-order className="mb-4 text-sky-300" onClick={toggle}>
          {order?t("Back to confirmation","返回付款确认"):t("View order","查看订单")}</button>}
        <button type="button" data-payment disabled className={action+" w-full"}>{t("Payment disabled","暂未开放付款")}</button>
    </article>
  </section>
}
