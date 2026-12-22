import {useMarketPhone} from "../hooks/useMarketPhone"
import {MarketFilterBar,useMarketTitle} from "../components/MarketFilters"
import {listingEnd,filterMarket,initialFilters,matchesAssetTab,selectStatus,type MarketSnapshot,type MarketFilters} from "../lib/market-filters"
import {clockFor} from "../lib/market-clock"
import {MarketCountdown,MarketTime,useListingEnds,useMarketClock} from "../components/MarketCountdown"
import {OfficialHero} from "../components/AdsDisplay";
import {useV4DisplayRate,productAnchor,displayProductPrice} from "../hooks/useV4DisplayRate";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { ProductCard } from "../components/ProductCard"
import { GramTokenMark } from "../components/GramTokenMark"
import { OffchainHomeListings, type OffchainCatalogStatus } from "../components/OffchainHomeListings"
import { unifiedOffchainCatalog, type UnifiedMarketListing } from "../lib/offchain-market"
import { marketPageSize, marketPageFromSnapshot, offchainCatalogChangeKey, type OffchainCatalogPage } from "../lib/offchain-asset-selection"
import { getCachedListedProducts, getListedProducts } from "../services/products"
import { useLanguage } from "../lib/useLanguage"
import { formatTelegramNumber } from "../lib/formatTelegramNumber"
import type { Product, ProductType } from "../types/product"

type HomeCategory = ProductType | "offchain"

const HOME_CATEGORIES = [
  { type: "number", en: "Numbers", zh: "匿名号码" },
  { type: "username", en: "Usernames", zh: "用户名" },
  { type: "gift", en: "Gifts", zh: "收藏礼物" },
  { type: "offchain", en: "Off-chain Assets", zh: "未上链资产" },
] as const

const MARKET_CATEGORIES = [
  HOME_CATEGORIES[3],
  {type:"username",en:"Collectible Usernames",zh:"收藏用户名"},
  {type:"number",en:"Collectible Numbers",zh:"收藏号码"},
  {type:"gift",en:"Collectible Gifts",zh:"收藏礼物"},
] as const

const compactNames={
  en:["Off-chain Assets","Usernames","Numbers","Gifts"],
  zh:["未上链资产","用户名","号码","礼物"],
  "zh-TW":["未上鏈資產","用戶名","號碼","禮物"],
  ru:["Вне блокчейна","Имена","Номера","Подарки"],
  ja:["オフチェーン","ユーザー名","番号","ギフト"],
  fr:["Hors chaîne","Pseudos","Numéros","Cadeaux"],
  es:["Fuera de cadena","Alias","Números","Regalos"],
  ar:["خارج السلسلة","المعرّفات","الأرقام","الهدايا"]
} as const

// Narrow phones still expose the complete category name to assistive technology.
const narrowOffchain: Partial<Record<keyof typeof compactNames,string>> = {
  en:"Off-chain",ru:"Офчейн",es:"Off-chain"
}

export function MarketCategories({market,selectedType,selectCategory,countText}:{
  market:boolean;selectedType:HomeCategory|null;selectCategory:(type:HomeCategory)=>void
  countText?:(type:HomeCategory)=>string
}){
  const {language,t}=useLanguage()
  const phone=useMarketPhone()
  const narrowLabel=phone?narrowOffchain[language]:undefined
  const categories=useRef<HTMLDivElement>(null)
  // Fit the widest translated label once for the entire row. Never scale a hit target.
  useLayoutEffect(()=>{
    const row=categories.current
    if(!phone||!row)return
    const labels=Array.from(row.querySelectorAll<HTMLElement>("button > span:first-child"))
    const fit=()=>{
      row.style.removeProperty("--category-size")
      row.removeAttribute("data-narrow")
      const available=row.getBoundingClientRect().width/4-6
      if(available<=0||!labels.length)return
      const size=parseFloat(getComputedStyle(labels[0]).fontSize)
      const fitSize=()=>size*available/Math.max(...labels.map(label=>label.getBoundingClientRect().width))
      let shared=fitSize()
      if(narrowLabel&&shared<10.5){
        row.setAttribute("data-narrow","")
        shared=fitSize()
      }
      if(shared<size)row.style.setProperty("--category-size",Math.floor(shared*10)/10+"px")
    }
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(row)
    document.fonts.addEventListener("loadingdone",fit)
    return ()=>{
      observer.disconnect()
      document.fonts.removeEventListener("loadingdone",fit)
      row.style.removeProperty("--category-size")
      row.removeAttribute("data-narrow")
    }
  },[phone,language,narrowLabel,market])
  return (
    <div ref={categories} className="asset-categories grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {(market?MARKET_CATEGORIES:HOME_CATEGORIES).map((category,index) => {
        const isOffchain = category.type === "offchain"
        const fullName = t(category.en,category.zh)
        const smallName = isOffchain ? narrowLabel : undefined
        const isSelected = selectedType === category.type
        return (
          <button
            key={category.type}
            type="button"
            aria-pressed={isSelected}
            aria-label={smallName?fullName:undefined}
            onClick={() => selectCategory(category.type)}
            className={`rounded-2xl border border-white/20 bg-white/[0.06] p-5 text-left text-white transition hover:border-white/40 ${isSelected ? "border-white/50 bg-white/10" : ""}`}
          >
            <span className="font-medium">
              {market||smallName?<><span className="category-full">{fullName}</span>
                <b className="category-short">{market?compactNames[language][index]:fullName}</b></>:fullName}
              {smallName&&<b className="category-narrow">{smallName}</b>}
            </span>
            {countText&&<span className="mt-2 block text-xs text-zinc-500">{countText(category.type)}</span>}
          </button>
        )
      })}
    </div>
  )
}

const POPULAR_TITLES: Record<HomeCategory, [string, string]> = {
  number: ["Popular Numbers", "热门号码"],
  username: ["Popular Usernames", "热门用户名"],
  gift: ["Popular Gifts", "热门礼物"],
  offchain: ["Off-chain marketplace", "未上链资产市场"],
}

function getGiftSeries(title: string): string {
  return title.replace(/\s*#\d+\s*$/, "").trim() || title
}

// Each browser-history entry keeps its own view, so Back and Forward
// restore the originating category and filters.
type HomeView = {
  searchQuery: string
  selectedType: HomeCategory | null
  filters: MarketFilters
  priceDescending: boolean
  priceSortActive: boolean
  selectedGiftSeries: string | null
  giftSeriesQuery: string
  offchainKind: string
  offchainOffset: number
}
type OffchainPage = OffchainCatalogPage<UnifiedMarketListing>
const homeViews = new Map<string, HomeView>()
const homeScroll = new Map<string, number>()

// A complete ordered snapshot is injected only for the isolated owner review.
export function HomePage({market:source}:{market?:MarketSnapshot}={}) {
  const market=useMarketClock(source)
  // Reuse each existing catalogue read once per batch of crossed deadlines.
  // Only a newer service response can extend the listing or change its state.
  const [productExpiry,peerExpiry]=useMemo(()=>{
    let product=0,peer=0
    if(source&&market&&market.now>source.now)for(const row of source.ordered){
      const end=listingEnd(row,source.now)
      if(end===undefined||end>market.now)continue
      if(row.category==="offchain")peer=Math.max(peer,end)
      else product=Math.max(product,end)
    }
    return [product,peer]
  },[source,market])
  const { t,language } = useLanguage()
  const navigate = useNavigate()
  const location = useLocation()
  const entryKey = location.key
  const previousView = homeViews.get(entryKey)
  const initialScroll = useRef(homeScroll.get(entryKey) ?? 0)
  const initialScrollRestored = useRef(false)
  const [initialCatalog] = useState(getCachedListedProducts)
  const [products, setProducts] = useState<Product[]>(initialCatalog ?? [])
  const rate=useV4DisplayRate(products.some(p=>productAnchor(p)!==null));
  const [loading, setLoading] = useState(initialCatalog === null)
  const [refreshing, setRefreshing] = useState(true)
  const [hasCatalog, setHasCatalog] = useState(initialCatalog !== null)
  const [error, setError] = useState("")
  const [productRefresh, setRevision] = useState(0)
  const revision = productRefresh + "/" + productExpiry
  const [searchQuery, setSearchQuery] = useState(previousView?.searchQuery ?? "")
  const [selectedType, setSelectedType] = useState<HomeCategory | null>(() => {
    if (previousView) return previousView.selectedType
    const category = new URLSearchParams(location.search).get("category")
    return category === "gift" || category === "username" || category === "number" || category === "offchain" ? category : market ? "offchain" : "number"
  })
  const [filters,setFilters]=useState(previousView?.filters??initialFilters)
  const [priceDescending, setPriceDescending] = useState(previousView?.priceDescending ?? true)
  const [priceSortActive, setPriceSortActive] = useState(previousView?.priceSortActive ?? false)
  const [selectedGiftSeries, setSelectedGiftSeries] = useState<string | null>(previousView?.selectedGiftSeries ?? null)
  const [giftSeriesQuery, setGiftSeriesQuery] = useState(previousView?.giftSeriesQuery ?? "")

  const [offchainKind, setOffchainKind] = useState(previousView?.offchainKind ?? "all")
  const [offchainOffset, setOffchainOffset] = useState(previousView?.offchainOffset ?? 0)
  const [peerRefresh, setOffchainRevision] = useState(0)
  const offchainRevision = peerRefresh + "/" + peerExpiry
  const [offchainBase,setOffchainBase] = useState<OffchainPage|null>(null)
  const [offchainBaseStatus,setOffchainBaseStatus] = useState<OffchainCatalogStatus>("loading")
  const [offchainTotal,setOffchainTotal] = useState<number|null>(null)
  const [offchainRefreshing,setOffchainRefreshing] = useState(true)
  const offchainLastRead = useRef(0)
  const [offchainRemote,setOffchainRemote] = useState<{key:string;status:OffchainCatalogStatus;page:OffchainPage|null}|null>(null)
  const offchainSelected = selectedType === "offchain"
  const marketOffset = offchainOffset
  const marketKind = offchainKind
  const marketQuery = offchainSelected ? searchQuery : ""
  const marketSort = priceSortActive ? priceDescending ? "price_desc" : "price_asc" : "recent"
  const marketKey = JSON.stringify([marketOffset,marketKind,marketQuery,marketSort])
  const localOffchainPage = useMemo(()=>{
    if(!market)return marketPageFromSnapshot(offchainBase,marketKind,marketQuery,marketSort,marketOffset)
    // Never reorder a partial page as if it represented all listings.
    if(!offchainBase || offchainBase.total!==offchainBase.items.length ||
       offchainBase.total!==offchainBase.matched || offchainBase.total>marketPageSize)return null
    const page=marketPageFromSnapshot(offchainBase,"all",marketQuery,"recent",0)
    if(!page)return null
    const visible=page.items.filter(item=>matchesAssetTab(item.chat_type,marketKind))
    const items=filterMarket(visible,p=>p.username,market,"offchain",filters)
    return {...page,items,matched:items.length}
  },[offchainBase,marketKind,marketQuery,marketSort,marketOffset,market,filters])
  const remoteOffchainPage = offchainRemote?.key===marketKey ? offchainRemote : null
  const offchainPage = localOffchainPage ?? remoteOffchainPage?.page ?? null
  const offchainStatus = offchainBaseStatus!=="ready" ? offchainBaseStatus : localOffchainPage ? "ready" : remoteOffchainPage?.status ?? "loading"

  useEffect(() => {
    homeViews.set(entryKey, { searchQuery, selectedType, filters, priceDescending, priceSortActive, selectedGiftSeries, giftSeriesQuery, offchainKind, offchainOffset })
    // Bound the in-memory history cache; no wallet or personal data is stored.
    if (homeViews.size > 100) {
      const oldest = homeViews.keys().next().value
      if (oldest !== undefined) { homeViews.delete(oldest); homeScroll.delete(oldest) }
    }
  }, [entryKey, searchQuery, selectedType, filters, priceDescending, priceSortActive, selectedGiftSeries, giftSeriesQuery, offchainKind, offchainOffset])

  // Detach before a detail route resets the window in its layout effect.
  // A passive cleanup can otherwise save that reset as the list position.
  useLayoutEffect(() => {
    if (loading || (!initialScrollRestored.current && offchainSelected && offchainStatus === "loading")) return
    let listening = false
    const save = () => homeScroll.set(entryKey, window.scrollY)
    const frame = window.requestAnimationFrame(() => {
      if (!initialScrollRestored.current) {
        window.scrollTo(0, initialScroll.current)
        initialScrollRestored.current = true
      }
      window.addEventListener("scroll", save, { passive: true })
      listening = true
    })
    return () => {
      window.cancelAnimationFrame(frame)
      if (listening) window.removeEventListener("scroll", save)
    }
  }, [entryKey, loading, offchainSelected, offchainStatus])

  useEffect(() => {
    let active = true, running = false, retryTimer: number | undefined
    let lastAttempt = 0
    async function load(allowRecovery: boolean) {
      if (!active || running) return
      running = true
      lastAttempt = Date.now()
      setRefreshing(true)
      setError("")
      try {
        const result = await getListedProducts()
        if (active) { setProducts(result); setHasCatalog(true) }
      } catch {
        if (active) {
          setError("catalog")
          // One automatic recovery after both paths fail, never a tight loop.
          if (allowRecovery) retryTimer = window.setTimeout(() => { if (!document.hidden && navigator.onLine) void load(false) }, 15000)
        }
      } finally {
        running = false
        if (active) { setLoading(false); setRefreshing(false) }
      }
    }
    const recover = () => {
      if (document.hidden || !navigator.onLine || Date.now()-lastAttempt<15000) return
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      void load(false)
    }
    queueMicrotask(() => { if (active) void load(true) })
    window.addEventListener("online",recover)
    document.addEventListener("visibilitychange",recover)
    return () => {
      active = false
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      window.removeEventListener("online",recover)
      document.removeEventListener("visibilitychange",recover)
    }
  }, [revision])

  // Prefetch the unfiltered display catalog once, independently of the selected
  // home category. The last successful total is not a page/loading state.
  useEffect(() => {
    let active = true
    setOffchainRefreshing(true)
    queueMicrotask(()=>{
      if(!active)return
      void unifiedOffchainCatalog("all","","recent",0).then(result => {
        if (!active) return
        offchainLastRead.current=Date.now()
        setOffchainBase(result)
        setOffchainTotal(result.available?result.total:null)
        setOffchainBaseStatus(result.available?"ready":"closed")
        if(!result.available)setOffchainRemote(null)
      }).catch(() => {
        if(active)setOffchainBaseStatus("failed")
      }).finally(()=>{
        if(active)setOffchainRefreshing(false)
      })
    })
    return () => { active = false }
  }, [offchainRevision])

  // Small complete catalogs switch/search/sort locally without clearing the
  // visible rows; large catalogs retain canonical server-side pagination.
  useEffect(() => {
    if(market||!offchainSelected||offchainBaseStatus!=="ready"||!offchainBase?.available||localOffchainPage)return
    let active = true
    setOffchainRemote(previous=>previous?.key===marketKey&&previous.status==="ready"?previous:{key:marketKey,status:"loading",page:null})
    const timer=window.setTimeout(()=>{
      void unifiedOffchainCatalog(marketKind,marketQuery,marketSort,marketOffset).then(result=>{
        if(!active)return
        if(!result.available){
          setOffchainBase(result);setOffchainTotal(null);setOffchainBaseStatus("closed");setOffchainRemote(null)
          return
        }
        setOffchainTotal(result.total)
        if(marketOffset>0&&result.items.length===0){setOffchainOffset(0);return}
        setOffchainRemote({key:marketKey,status:"ready",page:result})
      }).catch(()=>{
        if(active)setOffchainRemote({key:marketKey,status:"failed",page:null})
      })
    },marketQuery?180:0)
    return ()=>{active=false;window.clearTimeout(timer)}
  },[market,offchainSelected,offchainBase,offchainBaseStatus,localOffchainPage,marketKey,marketKind,marketQuery,marketSort,marketOffset])

  useEffect(()=>{
    if(offchainSelected&&localOffchainPage&&marketOffset>0&&localOffchainPage.items.length===0)setOffchainOffset(0)
  },[offchainSelected,localOffchainPage,marketOffset])

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setOffchainRevision(v => v + 1)
    }
    const publicationChanged = (event:StorageEvent) => {
      if(event.key===offchainCatalogChangeKey)refresh()
    }
    document.addEventListener("visibilitychange",refresh)
    window.addEventListener("online",refresh)
    window.addEventListener("storage",publicationChanged)
    return () => {
      document.removeEventListener("visibilitychange",refresh)
      window.removeEventListener("online",refresh)
      window.removeEventListener("storage",publicationChanged)
    }
  }, [])

  const giftSeries = useMemo(() => {
    const names = products
      .filter((product) => product.type === "gift")
      .map((product) => getGiftSeries(product.title))
    return [...new Set(names)].sort((a, b) => a.localeCompare(b))
  }, [products])

  const visibleGiftSeries = useMemo(() => {
    const query = giftSeriesQuery.trim().toLowerCase()
    return giftSeries.filter((name) => !query || name.toLowerCase().includes(query))
  }, [giftSeries, giftSeriesQuery])

  const visibleProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    const result = products.filter((product) => {
      if (selectedType && product.type !== selectedType) return false
      if (!market && product.listingMode === "auction") return false
      if (selectedType === "gift" && selectedGiftSeries &&
        getGiftSeries(product.title) !== selectedGiftSeries) return false
      if (!query) return true
      if(market && product.type==="number" && /^[+0-9 ()-]+$/.test(query)){
        const digits=query.replace(/[^0-9]/g,"")
        if(digits && product.title.replace(/[^0-9]/g,"").includes(digits))return true
      }
      return [product.title, product.subtitle, product.id]
        .some((field) => field.toLowerCase().includes(query))
    })
    if(market&&selectedType)return filterMarket(result,p=>p.id,market,selectedType,filters)
    return result.sort((a, b) => {
      if (priceSortActive) {
        const ap=displayProductPrice(a,rate),bp=displayProductPrice(b,rate);
        if(ap===null||bp===null)return ap===bp?0:ap===null?1:-1;
        return priceDescending ? Number(bp)-Number(ap) : Number(ap)-Number(bp)
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })
  }, [products, searchQuery, selectedType, selectedGiftSeries, priceDescending, priceSortActive,rate,market,filters])

  function selectCategory(type: HomeCategory) {
    // Revalidate an older snapshot silently on return, never evict a valid count.
    if(type==="offchain"&&!offchainSelected&&!offchainRefreshing&&Date.now()-offchainLastRead.current>30000)setOffchainRevision(v=>v+1)
    if(market&&type!==selectedType){
      setSearchQuery("")
      setOffchainKind("all")
      setFilters(initialFilters)
      setOffchainOffset(0)
    }
    setSelectedType(type)
    setSelectedGiftSeries(null)
  }

  function togglePriceRanking() {
    setPriceSortActive(true)
    if(offchainSelected)setOffchainOffset(0)
    setPriceDescending(current => !current)
  }

  const ends=useListingEnds(market,selectedType)
  const states=useMemo(()=>new Map(market?.ordered.filter(row=>row.category===selectedType)
    .map(row=>[row.key,row.status])),[market,selectedType])
  const phone=useMarketPhone()
  const collections=useRef<HTMLDetailsElement>(null)
  const mobileGifts=phone&&selectedType==="gift"
  useEffect(()=>{
    if(!mobileGifts)return
    const outside=(event:Event)=>{
      const el=collections.current
      if(el?.open&&!el.contains(event.target as Node))el.open=false
    }
    document.addEventListener("pointerdown",outside)
    document.addEventListener("focusin",outside)
    return ()=>{
      document.removeEventListener("pointerdown",outside)
      document.removeEventListener("focusin",outside)
    }
  },[mobileGifts])
  function closeCollections(){
    const el=collections.current
    if(el?.open){
      el.open=false
      el.querySelector("summary")?.focus({preventScroll:true})
    }
  }
  function chooseSeries(value:string|null){
    setSelectedGiftSeries(value)
    closeCollections()
  }
  const seriesPanel=selectedType==="gift"&&(
    <aside className="h-fit rounded-2xl border border-white/10 bg-white/[0.025] p-4">
      <h3 className="mb-3 text-sm font-semibold text-white">{t("Gift Collections", "礼物系列")}</h3>
      <input
        type="search"
        value={giftSeriesQuery}
        onChange={(event) => setGiftSeriesQuery(event.target.value)}
        placeholder={t("Search collections", "搜索系列")}
        className="mb-3 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none placeholder:text-zinc-500 focus:border-white/25"
      />
      <div className="max-h-[560px] space-y-1 overflow-y-auto pr-1">
        <button type="button" aria-pressed={selectedGiftSeries===null} onClick={() => chooseSeries(null)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${selectedGiftSeries === null ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-white"}`}>
          <span>{t("All collections", "全部系列")}</span>
          <span className="text-xs text-zinc-500">{products.filter((p) => p.type === "gift").length}</span>
        </button>
        {visibleGiftSeries.map((series) => {
          const count = products.filter((p) => p.type === "gift" && getGiftSeries(p.title) === series).length
          return (
            <button key={series} type="button" aria-pressed={selectedGiftSeries===series} onClick={() => chooseSeries(series)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${selectedGiftSeries === series ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-white"}`}>
              <span className="truncate pr-2">{series}</span>
              <span className="shrink-0 text-xs text-zinc-500">{count}</span>
            </button>
          )
        })}
        {visibleGiftSeries.length === 0 && <p className="px-3 py-2 text-xs text-zinc-500">{t("No collections found", "没有找到系列")}</p>}
      </div>
    </aside>
  )
  const marketTitle=useMarketTitle(selectedType??"number",filters.status)
  const bar=market&&selectedType?<MarketFilterBar key={selectedType} category={selectedType}
    value={filters} onChange={next=>{setFilters(next);setOffchainOffset(0)}}/>:null
  const selectedTitle = market?marketTitle:selectedType
    ? t(...POPULAR_TITLES[selectedType])
    : t("Popular Listings", "热门商品")

  return (
    <MarketTime.Provider value={clockFor(source)}><div className="market-home space-y-10">
      <OfficialHero/>

      <section className="home-lookup space-y-4">
        <div className={mobileGifts?"gift-search-row":undefined}>
         <div className="relative min-w-0">
          <label htmlFor="home-product-search" className="sr-only">{t("Search products", "搜索商品")}</label>
          <input
            id="home-product-search"
            type="search"
            value={searchQuery}
            onChange={(event) => {setSearchQuery(event.target.value);setOffchainOffset(0)}}
            placeholder={mobileGifts?t("Search gifts","搜索礼物"):offchainSelected ? t("Search name or @username","搜索名称或 @username") : t("Enter a username, number or gift...", "请输入用户名、匿名号码、收藏礼物...")}
            className="w-full rounded-full border border-white/15 bg-white/[0.03] py-3 pr-20 pl-5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-white/40"
          />
          {searchQuery.length > 0 && (
            <button type="button" onClick={() => {setSearchQuery("");setOffchainOffset(0)}} className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10">
              {t("Clear", "清除")}
            </button>
          )}
         </div>
         {mobileGifts&&<details className="gift-collections" ref={collections}
            onKeyDown={event=>{if(event.key==="Escape")closeCollections()}}>
            <summary>
              <span>{selectedGiftSeries??t("Collections","礼物系列")}</span>
              <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 5l5.5 5 5.5-5"/></svg>
            </summary>
            {seriesPanel}
          </details>}
        </div>

        <MarketCategories market={!!market} selectedType={selectedType} selectCategory={selectCategory} countText={category=>{
            const isOffchain=category === "offchain"
            const count = isOffchain ? offchainTotal ?? 0 : products.filter(item => item.type === category).length
            const countLoading = isOffchain ? offchainTotal === null && offchainBaseStatus === "loading" : loading
            const countAvailable = isOffchain ? offchainTotal !== null : hasCatalog
            const formattedCount = new Intl.NumberFormat(language).format(count)

            return countLoading ? t("Loading…", "加载中…") : !countAvailable ? "—" : t("{count} listed","{count} 件在售").replace("{count}",formattedCount)
        }}/>
      </section>

      {offchainSelected ? (
        <OffchainHomeListings
          filterBar={bar}
          ends={ends} states={states}
          status={offchainStatus}
          items={offchainPage?.items??[]}
          matched={offchainPage?.matched??0}
          refreshing={offchainRefreshing}
          kind={offchainKind}
          onKindChange={kind=>{
            setOffchainKind(kind)
            setOffchainOffset(0)
            if(market&&kind==="all")setFilters(current=>selectStatus(current,"hot"))
          }}
          sort={marketSort}
          onTogglePrice={togglePriceRanking}
          onRefresh={() => setOffchainRevision(v => v + 1)}
          offset={offchainOffset}
          onPageChange={setOffchainOffset}
        />
      ) : (
      <section>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-white">{selectedTitle}</h2>
          {bar ?? (selectedType && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={togglePriceRanking}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:bg-white/10"
                aria-label={t("Toggle price ranking order", "切换价格排行顺序")}
              >
                {t("Price Ranking", "价格排行")}
                <span className="text-sky-300">{priceSortActive ? (priceDescending ? "↓" : "↑") : ""}</span>
              </button>
            </div>
          ))}
        </div>

        {loading && <div role="status" aria-label={t("Loading products…", "正在加载商品…")} className="space-y-2 rounded-2xl border border-white/10 p-4">{Array.from({length: 4}, (_, i) => <div key={i} aria-hidden="true" className="h-12 animate-pulse rounded-lg bg-white/[0.05] motion-reduce:animate-none" />)}</div>}

        {!loading && error && (
          <div role="status" className={hasCatalog?"flex flex-wrap items-center gap-3 text-xs text-zinc-400":"rounded-2xl border border-white/10 p-5"}>
            <p>{hasCatalog ? t("Showing the last available catalog. Listing availability may change.", "当前显示上次读取的商品，实际在售状态可能变化。") : t("Failed to load products. Please try again.", "读取商品失败，请稍后重试。")}</p>
            <button type="button" disabled={refreshing} onClick={() => { if (!hasCatalog) setLoading(true); setRevision(x=>x+1) }} className="mt-4 rounded-full border border-white/20 px-4 py-2 text-sm text-white">
              {t("Retry", "重试")}
            </button>
          </div>
        )}

        {!loading && hasCatalog && (
          <div className={selectedType === "gift" ? "grid min-w-0 max-w-full gap-5 lg:grid-cols-[230px_minmax(0,1fr)]" : "block"}>
            {!mobileGifts&&seriesPanel}

            <div className="w-full min-w-0 max-w-full overflow-hidden">
              {visibleProducts.length === 0 ? (
                <p className="rounded-2xl border border-white/10 p-5 text-sm text-zinc-400">
                  {market && !error ? t("No listings match your filters.","没有符合筛选条件的商品。") : error ? t("No matching products in the last available catalog.", "上次读取的目录中没有匹配商品。") : t("No matching products. Try another keyword or collection.", "没有找到匹配商品，请更换关键词或系列。")}
                </p>
              ) : (
                selectedType === "username" || selectedType === "number" ? (
                  <div className="overflow-x-auto rounded-2xl border border-white/20 bg-white/[0.06]">
                    <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                      <thead className="bg-[#283440] text-xs font-semibold tracking-wide text-[#91a8c0]">
                        <tr>
                          <th className="px-5 py-3">{selectedType === "username" ? t("Username", "用户名") : t("Number", "号码")}</th>
                          <th className="px-5 py-4">{t("Value", "价格")}</th>
                          <th className="px-5 py-4">{t("Status", "状态")}</th>
                          <th className="w-12 px-4 py-4" aria-label={t("Details", "详情")} />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/10">
                        {visibleProducts.map((product) => {
                          const price=displayProductPrice(product,rate)
                          const state=states.get(product.id)
                          const sold=product.status==="sold"||state==="sold"
                          const unavailable=state==="display"
                          const auction=product.listingMode==="auction"||state==="auction"
                          const rawName = product.title.replace(/^@/, "").replace(/^\+/, "")
                          return (
                            <tr key={product.id} className="cursor-pointer bg-white/[0.06] hover:bg-white/[0.11] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400"
                              role="link"
                              tabIndex={0}
                              aria-label={t("View product details", "查看商品详情") + ": " + product.title}
                              onClick={(event) => {
                                if ((event.target as HTMLElement).closest("a, button, input, select, textarea")) return
                                navigate("/product/" + product.id)
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault()
                                  navigate("/product/" + product.id)
                                }
                              }}>
                              <td className="px-5 py-3">
                                <Link to={"/product/" + product.id} className="group inline-flex flex-col items-start">
                                  <span className="text-[15px] font-bold text-white transition group-hover:text-sky-300">
                                    {product.type === "username" ? "@" + rawName : formatTelegramNumber("+" + rawName)}
                                  </span>
                                  {product.type === "username" && (
                                    <span className="mt-0.5 text-xs font-medium text-[#38a9ff] transition group-hover:text-[#70c2ff]">
                                      {rawName}.t.me
                                    </span>
                                  )}
                                </Link>
                              </td>
                              <td className="px-5 py-3">
                                <div className="flex items-center gap-1.5 font-bold tabular-nums text-white">
                                  <GramTokenMark className="h-4 w-4" />
                                  <span dir="ltr">{price===null?t("Rate unavailable","汇率暂不可用"):price+" GRAM"}</span>
                                </div>
                                <p className="mt-0.5 text-xs text-[#9aabba]">{t("Sale price", "出售价格")}</p>
                              </td>
                              <td className="px-5 py-3" data-routine={!sold&&!unavailable&&!auction||undefined}>
                                <span className="text-sm font-semibold text-[#20e68a]">
                                  {sold?t("Sold","已售出"):unavailable?t("Trading not yet available","暂未开放交易"):auction?t("On auction","拍卖中"):t("For sale", "出售中")}
                                </span>
                                {!sold&&!unavailable&&<MarketCountdown end={ends.get(product.id)}/>}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <Link
                                  to={"/product/" + product.id}
                                  aria-label={t("View product details", "查看商品详情")}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-xl leading-none text-[#718293] transition hover:bg-white/10 hover:text-white"
                                >
                                  ›
                                </Link>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="gift-grid grid w-full min-w-0 max-w-full grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                    {visibleProducts.map((product) => <div key={product.id} className="min-w-0 max-w-full"><ProductCard product={product} compact mobileGift={mobileGifts} state={states.get(product.id)} end={ends.get(product.id)}/></div>)}
                    {!mobileGifts&&Array.from({ length: visibleProducts.length === 0 ? 5 : (5 - (visibleProducts.length % 5)) % 5 }, (_, index) => (
                      <div
                        key={`gift-slot-${index}`}
                        aria-hidden="true"
                        className="aspect-[4/5] min-w-0 max-w-full rounded-2xl border border-dashed border-white/10 bg-white/[0.025]"
                      />
                    ))}
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </section>
      )}
      {/* Top auctions will return after the existing auction production release gate is verified. */}
    </div></MarketTime.Provider>
  )
}
