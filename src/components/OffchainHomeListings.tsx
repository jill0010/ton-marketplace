import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { GramTokenMark } from "./GramTokenMark"
import { filterMarketListings, marketPageSize } from "../lib/offchain-asset-selection"
import { manualOffchainCatalog, tonAmount, type ChannelListing, type ManualOffchainListing } from "../lib/offchain-market"
import { useLanguage } from "../lib/useLanguage"

export type OffchainCatalogStatus = "loading" | "ready" | "closed" | "failed"

type Props = {
  status: OffchainCatalogStatus
  items: ChannelListing[]
  query: string
  kind: string
  onKindChange: (kind: string) => void
  sort: string
  onTogglePrice: () => void
  onRefresh: () => void
  offset: number
  onPageChange: (offset: number) => void
}

export function OffchainHomeListings({status,items,query,kind,onKindChange,sort,onTogglePrice,onRefresh,offset,onPageChange}: Props) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const visible = useMemo(() => filterMarketListings(items,query,kind,sort),[items,query,kind,sort])
  const controlClass = "rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"

  return <section>
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
      <h2 className="text-xl font-semibold tracking-tight text-white">{t("Off-chain marketplace","未上链资产市场")}</h2>
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/my-usernames" className="px-2 text-sm text-sky-300">{t("My Usernames","我的用户名")}</Link>
        <Link to="/channels/orders" className="px-2 text-sm text-sky-300">{t("My orders","我的订单")}</Link>
        <select aria-label={t("Asset type","资产类型")} value={kind} onChange={e => onKindChange(e.target.value)} className="rounded-xl border border-white/10 bg-[#151923] px-3 py-2.5 text-sm text-white">
          <option value="all">{t("All types","全部类型")}</option>
          <option value="channel">{t("Channels","频道")}</option>
          <option value="supergroup">{t("Groups","群组")}</option>
          <option value="bot">Bot</option>
        </select>
        <button type="button" onClick={onTogglePrice} className={controlClass} aria-label={t("Toggle price ranking order","切换价格排行顺序")}>
          {t("Price Ranking","价格排行")} <span className="text-sky-300">{sort==="price_desc"?"↓":sort==="price_asc"?"↑":""}</span>
        </button>
        <button type="button" onClick={onRefresh} disabled={status==="loading"} className={controlClass}>{t("Refresh","刷新")}</button>
      </div>
    </div>

    {status==="loading" ? <div role="status" aria-label={t("Loading listings…","正在加载商品……")} className="space-y-2 rounded-2xl border border-white/10 p-4">
      {Array.from({length:3},(_,i)=><div key={i} aria-hidden="true" className="h-12 animate-pulse rounded-lg bg-white/[0.05] motion-reduce:animate-none"/>)}
    </div> : status==="failed" ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 p-5 text-amber-200">
      <span>{t("Channel market unavailable. Please retry.","频道市场暂不可用，请重试。")}</span>
      <button type="button" onClick={onRefresh} className={controlClass}>{t("Retry","重试")}</button>
    </div> : status==="closed" ? <p role="status" className="rounded-2xl border border-white/10 p-5 text-zinc-400">{t("Off-chain marketplace is not released yet.","未上链资产市场暂未开放。")}</p> : <>
      <p className="mb-3 text-xs text-zinc-400">{t("Only currently verified public listings are shown. Filters and sorting apply to the current page.","仅展示当前有效确权的公开挂牌。筛选和排序作用于当前页。")}</p>
      {visible.length===0 ? <p className="rounded-2xl border border-white/10 p-5 text-sm text-zinc-400">
        {items.length===0?t("No verified listings yet.","暂无有效确权的在售商品。"):t("No listings match your filters.","没有符合筛选条件的商品。")}
      </p> : <div className="overflow-x-auto rounded-2xl border border-white/20 bg-white/[0.06]">
        <table className="w-full min-w-[560px] border-collapse text-start text-sm">
          <thead className="bg-[#283440] text-xs font-semibold tracking-wide text-[#91a8c0]">
            <tr>
              <th scope="col" className="w-[60%] px-5 py-3 text-start">{t("Off-chain Assets","未上链资产")}</th>
              <th scope="col" className="w-[17%] px-5 py-4 text-start">{t("Value","价格")}</th>
              <th scope="col" className="px-5 py-4 text-start">{t("Status","状态")}</th>
              <th scope="col" className="w-12 px-4 py-4 text-end" aria-label={t("Details","详情")}/>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {visible.map(item=>{
              const href="/channels/"+encodeURIComponent(item.chat_id)
              return <tr key={item.chat_id} className="cursor-pointer bg-white/[0.06] hover:bg-white/[0.11]" onClick={event=>{
                if (!(event.target as HTMLElement).closest("a, button, input, select, textarea")) navigate(href, {state:{fromOffchainMarket:true}})
              }}>
                <td className="px-5 py-3">
                  <Link to={href} state={{fromOffchainMarket:true}} className="group inline-flex max-w-full flex-col items-start">
                    <span dir="ltr" className="break-all text-[15px] font-bold text-white transition group-hover:text-sky-300">@{item.username}</span>
                    {item.title && <span dir="auto" className="mt-0.5 break-all text-xs font-medium text-[#38a9ff]">{item.title}</span>}
                    <span className="mt-0.5 text-xs text-[#9aabba]">{item.chat_type==="supergroup"?t("Public group","公开群组"):t("Public channel","公开频道")}</span>
                  </Link>
                </td>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-1.5 font-bold tabular-nums text-white">
                    <GramTokenMark className="h-4 w-4"/><span dir="ltr">{tonAmount(item.price_nano)} GRAM</span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#9aabba]">{t("Sale price","出售价格")}</p>
                </td>
                <td className="px-5 py-3"><span className={item.reserved?"text-sm font-semibold text-amber-200":"text-sm font-semibold text-[#20e68a]"}>
                  {item.reserved?t("Reserved","已预订"):t("Ownership verified","所有权已核验")}
                </span></td>
                <td className="px-4 py-3 text-end">
                  <Link to={href} state={{fromOffchainMarket:true}} aria-label={t("View product details","查看商品详情")+" @"+item.username} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-xl leading-none text-[#718293] transition hover:bg-white/10 hover:text-white rtl:rotate-180">›</Link>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>}
      {(offset>0||items.length>=marketPageSize)&&<div className="mt-4 flex items-center justify-between gap-3">
        <button type="button" disabled={offset===0} onClick={()=>onPageChange(Math.max(0,offset-marketPageSize))} className={controlClass}>{t("Previous","上一页")}</button>
        <span className="text-xs text-zinc-400">{t("Page","第")} {Math.floor(offset/marketPageSize)+1}</span>
        <button type="button" disabled={items.length<marketPageSize||offset>=10000} onClick={()=>onPageChange(offset+marketPageSize)} className={controlClass}>{t("Next","下一页")}</button>
      </div>}
    </>}
    {status==="ready"&&<ManualOffchainDisplay key={JSON.stringify([kind,query,sort])} kind={kind} query={query} sort={sort}/>}
  </section>
}

// This section is never routed to the verified customer checkout/detail path.
// It uses independent paging because the existing verified page count is not
// the manual catalog count. It explicitly labels ownership as unverified.
const manualCopy={
 en:["Administrator manual delivery","Ownership not verified. Viewing only; payment and delivery disabled.","Unavailable","Bot"],
 zh:["管理员人工交付","未核验所有权。仅供展示，付款和交付暂未开放。","暂时不可用","Bot"],
 "zh-TW":["管理員人工交付","未核驗所有權。僅供展示，付款及交付尚未開放。","暫時不可用","Bot"],
 ru:["Ручная передача администратором","Право собственности не проверено. Только просмотр; оплата и передача отключены.","Недоступно","Бот"],
 ja:["管理者による手動引き渡し","所有権未確認。閲覧専用で、支払いと引き渡しは無効です。","利用できません","Bot"],
 fr:["Livraison manuelle par l’administrateur","Propriété non vérifiée. Consultation uniquement ; paiement et livraison désactivés.","Indisponible","Bot"],
 es:["Entrega manual por el administrador","Propiedad no verificada. Solo consulta; pago y entrega deshabilitados.","No disponible","Bot"],
 ar:["التسليم اليدوي بواسطة المسؤول","لم يتم التحقق من الملكية. للعرض فقط؛ الدفع والتسليم معطلان.","غير متاح","بوت"]
} as const;
function ManualOffchainDisplay({kind,query,sort}:{kind:string;query:string;sort:string}){
 const {t,language}=useLanguage();
 const copy=manualCopy[language]??manualCopy.en;
 const [page,setPage]=useState(0),[items,setItems]=useState<ManualOffchainListing[]>([]),[status,setStatus]=useState<"loading"|"ready"|"closed"|"failed">("loading");
 useEffect(()=>{
  let active=true;
  setStatus("loading");setItems([]);
  void manualOffchainCatalog(kind,query,sort,page*30).then(result=>{
   if(!active)return;
   setItems(result.items);setStatus(result.available?"ready":"closed");
  }).catch(()=>{if(active)setStatus("failed")});
  return()=>{active=false};
 },[kind,query,sort,page]);
 if(status==="closed"||status==="ready"&&items.length===0&&page===0)return null;
 return <section className="mt-6 space-y-3">
  <h3 className="text-base font-semibold">{copy[0]}</h3>
  <p className="text-xs text-amber-200">{copy[1]}</p>
  {status==="failed"?<p role="alert" className="text-sm text-zinc-400">{copy[2]}</p>:status==="loading"?<p role="status" className="text-sm text-zinc-400">{t("Loading listings…","正在加载商品……")}</p>:<div className="divide-y divide-white/10 rounded-xl border border-white/10">{items.slice(0,30).map(item=><article key={item.username} className="flex flex-wrap items-center justify-between gap-2 p-4">
   <div className="min-w-0"><p dir="ltr" className="break-all font-semibold">@{item.username}</p>{item.title&&<p dir="auto" className="break-words text-xs text-zinc-400">{item.title}</p>}<p className="text-xs text-zinc-400">{item.asset_type==="channel"?t("Public channel","公开频道"):item.asset_type==="supergroup"?t("Public group","公开群组"):copy[3]}</p></div>
   <span dir="ltr" className="font-semibold">{tonAmount(item.price_nano)} GRAM</span>
  </article>)}</div>}
  {(page>0||items.length>30)&&<div className="flex justify-between gap-2"><button type="button" disabled={page===0||status==="loading"} onClick={()=>setPage(n=>n-1)}>{t("Previous","上一页")}</button><button type="button" disabled={items.length<=30||status==="loading"||page*30>=9990} onClick={()=>setPage(n=>n+1)}>{t("Next","下一页")}</button></div>}
 </section>
}

