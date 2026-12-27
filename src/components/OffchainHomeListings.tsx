import {reviewLink,type SnapshotPeer} from "../lib/storefront-reader"
import {FilterCaption} from "./MarketFilters"
import type {MarketFact} from "../lib/market-filters"
import { Link, useNavigate } from "react-router-dom"
import {MarketCountdown} from "./MarketCountdown"
import { GramTokenMark } from "./GramTokenMark"
import { marketPageSize } from "../lib/offchain-asset-selection"
import { tonAmount, type UnifiedMarketListing } from "../lib/offchain-market"
import { useLanguage } from "../lib/useLanguage"

type Row = UnifiedMarketListing | SnapshotPeer
export type OffchainCatalogStatus = "loading" | "ready" | "closed" | "failed"

type Props = {
  states?:ReadonlyMap<string,MarketFact["status"]>
  ends?:ReadonlyMap<string,number>
  mobileFilters?:boolean
  filterBar?: React.ReactNode
  status: OffchainCatalogStatus
  items: Row[]
  matched: number
  refreshing: boolean
  kind: string
  onKindChange: (kind: string) => void
  sort: string
  priceRankingAvailable: boolean
  onTogglePrice: () => void
  onRefresh: () => void
  offset: number
  onPageChange: (offset: number) => void
}

export function OffchainHomeListings({states,ends,filterBar,mobileFilters,status,items,matched,refreshing,kind,onKindChange,sort,priceRankingAvailable,onTogglePrice,onRefresh,offset,onPageChange}: Props) {
  const { t,language } = useLanguage()
  const shortHot={en:"Hot Assets",ru:"Топ",ja:"人気",fr:"Top actifs",es:"Populares",zh:"热门资产","zh-TW":"熱門資產",ar:"الرائجة"}[language]
  const navigate = useNavigate()
  const typeLabel=(item:Row)=>item.chat_type==="bot"?"Bot":item.chat_type==="supergroup"?t("Public group","公开群组"):t("Public channel","公开频道")
  const statusLabel=(item:Row)=>
    states?.get(item.username)==="sold"?t("Sold","已售出"):
    states?.get(item.username)==="display"||item.chat_type==="bot"?t("Trading not yet available","暂未开放交易"):
    item.source==="snapshot"?t("For sale","出售中"):item.reserved?t("Reserved","已预订"):item.ownership_verified?t("Ownership verified","所有权已验证"):t("Listing approved","挂牌已核准")
  const controlClass = "rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40"

  return <section>
    <div className="asset-toolbar mb-5 flex flex-wrap items-center justify-between gap-4">
      {filterBar?<div role="group" aria-label={t("Asset type","资产类型")} className="flex flex-wrap items-center gap-3">
        {([["all",t("Hot Assets","热门资产")],["peers",t("Groups/Channels","群组/频道")],["bot","Bot"]] as const)
          .map(([id,text])=><button key={id} type="button" aria-label={mobileFilters?text:undefined} aria-pressed={kind===id} onClick={()=>onKindChange(id)}
            className="min-h-9 rounded-lg bg-[#242e37] px-3 text-sm font-bold text-white hover:bg-[#303d48] aria-pressed:bg-[#248bd7] aria-pressed:hover:bg-[#248bd7]">
            {mobileFilters&&id==="all"?<FilterCaption full={text} short={shortHot}/>:text}
          </button>)}
      </div>:<h2 className="text-xl font-semibold tracking-tight text-white">{t("Off-chain marketplace","未上链资产市场")}</h2>}
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/my-usernames" className="px-2 text-sm text-sky-300">{t("My Usernames","我的用户名")}</Link>
        {!filterBar&&<select aria-label={t("Asset type","资产类型")} value={kind} onChange={e => onKindChange(e.target.value)} className="rounded-xl border border-white/10 bg-[#151923] px-3 py-2.5 text-sm text-white">
          <option value="all">{t("All types","全部类型")}</option>
          <option value="channel">{t("Channels","频道")}</option>
          <option value="supergroup">{t("Groups","群组")}</option>
          <option value="bot">Bot</option>
        </select>}
        {!filterBar&&<button type="button" disabled={!priceRankingAvailable} onClick={onTogglePrice} className={controlClass} aria-label={t("Toggle price ranking order","切换价格排行顺序")}>
          {t("Price Ranking","价格排行")} <span className="text-sky-300">{sort==="price_desc"?"↓":sort==="price_asc"?"↑":""}</span>
        </button>}
        {filterBar}
      </div>
    </div>
    {!priceRankingAvailable&&<p className="mb-3 text-xs text-zinc-400">{t("Price ranking unavailable without verified prices.","缺少可信价格，暂不支持价格排行。")}</p>}

    {status==="loading" ? <div role="status" aria-label={t("Loading listings…","正在加载商品……")} className="space-y-2 rounded-2xl border border-white/10 p-4">
      {Array.from({length:3},(_,i)=><div key={i} aria-hidden="true" className="h-12 animate-pulse rounded-lg bg-white/[0.05] motion-reduce:animate-none"/>)}
    </div> : status==="failed" ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 p-5 text-amber-200">
      <span>{t("Channel market unavailable. Please retry.","频道市场暂不可用，请重试。")}</span>
      <button type="button" onClick={onRefresh} disabled={refreshing} className={controlClass}>{t("Retry","重试")}</button>
    </div> : status==="closed" ? <p role="status" className="rounded-2xl border border-white/10 p-5 text-zinc-400">{t("Off-chain marketplace is not released yet.","未上链资产市场暂未开放。")}</p> : <>
      {items.length===0 ? <p className="rounded-2xl border border-white/10 p-5 text-sm text-zinc-400">
        {t("No listings match your filters.","没有符合筛选条件的商品。")}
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
            {items.map(item=>{
              const state=states?.get(item.username)
              const routine=!item.reserved&&item.chat_type!=="bot"&&state!=="sold"&&state!=="display"
              const href=item.source==="snapshot"?reviewLink("/channels/",item.selection):
                item.source==="customer"?"/channels/"+encodeURIComponent(item.chat_id):"/channels/manual/"+encodeURIComponent(item.username)
              const openDetail=()=>navigate(href,{state:{fromOffchainMarket:true}})
              return <tr key={item.source+":"+item.username} className="cursor-pointer bg-white/[0.06] hover:bg-white/[0.11]" onClick={event=>{
                if (!(event.target as HTMLElement).closest("a, button, input, select, textarea")) openDetail()
              }}>
                <td className="px-5 py-3">
                  <Link to={href} state={{fromOffchainMarket:true}} className="group inline-flex max-w-full flex-col items-start">
                    <span dir="ltr" className="break-all text-[15px] font-bold text-white transition group-hover:text-sky-300">@{item.username}</span>
                    <span className="mt-0.5 text-xs text-[#9aabba]">{typeLabel(item)}</span>
                  </Link>
                </td>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-1.5 font-bold tabular-nums text-white">
                    {item.source!=="snapshot"?t("Price unavailable","价格暂不可用"):item.price_nano===null?t("Rate unavailable","汇率暂不可用"):<><GramTokenMark className="h-4 w-4"/><span dir="ltr">{tonAmount(item.price_nano)} GRAM</span></>}
                  </div>
                  {item.source==="snapshot"&&<p className="mt-0.5 text-xs text-[#9aabba]">{t("Sale price","出售价格")}</p>}
                </td>
                <td className="px-5 py-3" data-routine={routine||undefined}><span className={item.reserved?"text-sm font-semibold text-amber-200":"text-sm font-semibold text-[#20e68a]"}>
                  {statusLabel(item)}
                </span>
                  {routine&&<MarketCountdown end={ends?.get(item.username)}/>}
                </td>
                <td className="px-4 py-3 text-end">
                  <Link to={href} state={{fromOffchainMarket:true}} aria-label={t("View product details","查看商品详情")+" @"+item.username} className="inline-flex h-8 w-8 items-center justify-center rounded-full text-xl leading-none text-[#718293] transition hover:bg-white/10 hover:text-white rtl:rotate-180">›</Link>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>}
      {(offset>0||matched>marketPageSize)&&<div className="mt-4 flex items-center justify-between gap-3">
        <button type="button" disabled={offset===0} onClick={()=>onPageChange(Math.max(0,offset-marketPageSize))} className={controlClass}>{t("Previous","上一页")}</button>
        <span className="text-xs text-zinc-400">{t("Page","第")} {Math.floor(offset/marketPageSize)+1}</span>
        <button type="button" disabled={offset+marketPageSize>=matched||offset>=10000} onClick={()=>onPageChange(offset+marketPageSize)} className={controlClass}>{t("Next","下一页")}</button>
      </div>}
    </>}
  </section>
}
