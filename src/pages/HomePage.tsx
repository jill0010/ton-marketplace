import {matchingGift,type GiftView} from "../lib/gift-view"
import {usernameCopy} from "../lib/username-copy"
import {useMarketPhone} from "../hooks/useMarketPhone"
import {MarketFilterBar,useMarketTitle,usePhoneFilterFit} from "../components/MarketFilters"
import {listingEnd,filterMarket,initialFilters,matchesAssetTab,selectStatus,type MarketSnapshot,type MarketFilters} from "../lib/market-filters"
import {displayNano} from "../lib/username-view"
import {clockFor} from "../lib/market-clock"
import {MarketCountdown,MarketTime,useListingEnds,useMarketClock} from "../components/MarketCountdown"
import {OfficialHero} from "../components/AdsDisplay";
import {useV4DisplayRate,useV4PriceExpiry,productAnchor,displayProductPrice} from "../hooks/useV4DisplayRate";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { ProductCard } from "../components/ProductCard"
import { GramTokenMark } from "../components/GramTokenMark"
import { OffchainHomeListings, type OffchainCatalogStatus } from "../components/OffchainHomeListings"
import { unifiedOffchainCatalog, type UnifiedMarketListing } from "../lib/offchain-market"
import { assetFilter, marketPageFromSnapshot, offchainInventoryTotal, type OffchainCatalogPage } from "../lib/offchain-asset-selection"
import { observeOffchainCatalog } from "../lib/offchain-catalog-events"
import { getCachedListedProducts, getListedProducts } from "../services/products"
import { useLanguage } from "../lib/useLanguage"
import { formatTelegramNumber } from "../lib/formatTelegramNumber"
import {peerPage,productLink,type StorefrontRead,type ProjectedCatalog,type CardProduct} from "../lib/storefront-reader"
import {SnapshotCatalog} from "../components/StorefrontRead"

export {MarketCategories} from "../components/MarketCategories"
import {MarketCategories,type HomeCategory} from "../components/MarketCategories"
function getGiftSeries(title: string): string {
  return title.replace(/\s*#\d+\s*$/, "").trim() || title
}

// Each browser-history entry keeps its own view, so Back and Forward
// restore the originating category and filters.
type HomeView = {
  searchQuery: string
  selectedType: HomeCategory | null
  filters: MarketFilters
  selectedGiftSeries: string | null
  giftSeriesQuery: string
  offchainKind: string
  offchainOffset: number
}
type OffchainPage = OffchainCatalogPage<UnifiedMarketListing>
const homeViews = new Map<string, HomeView>()
const homeScroll = new Map<string, number>()

// Only an explicit reader can opt into the isolated snapshot.
type HomeProps={market?:MarketSnapshot;gifts?:Readonly<Record<string,GiftView>>}
export function HomePage({read,...props}:HomeProps & {read?:StorefrontRead}={}){
  const entry=useLocation().key
  return read?<SnapshotCatalog read={read} key={entry}>{data=>
    <HomeViewPage snapshot={data} market={data.market}/>}
  </SnapshotCatalog>:<HomeViewPage key={entry} {...props}/>
}
function HomeViewPage({market:source,gifts,snapshot}:HomeProps & {snapshot?:ProjectedCatalog}) {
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
  const [initialCatalog] = useState(()=>snapshot?.products??getCachedListedProducts())
  const [legacy, setProducts] = useState<CardProduct[]>(initialCatalog ?? [])
  const products=snapshot?.products??legacy
  const priceExpiryRevision=useV4PriceExpiry(products)
  const rate=useV4DisplayRate(products.some(p=>productAnchor(p)!==null));
  const [loading, setLoading] = useState(initialCatalog === null)
  const [refreshing, setRefreshing] = useState(!snapshot)
  const [hasCatalog, setHasCatalog] = useState(initialCatalog !== null)
  const [error, setError] = useState("")
  const [productRefresh, setRevision] = useState(0)
  const revision = productRefresh + "/" + productExpiry
  const [searchQuery, setSearchQuery] = useState(previousView?.searchQuery ?? "")
  const [selectedType, setSelectedType] = useState<HomeCategory | null>(() => {
    if (previousView) return previousView.selectedType
    const category = new URLSearchParams(location.search).get("category")
    return category === "gift" || category === "username" || category === "number" || category === "offchain" ? category : "offchain"
  })
  const [filters,setFilters]=useState(previousView?.filters??initialFilters)
  const [selectedGiftSeries, setSelectedGiftSeries] = useState<string | null>(previousView?.selectedGiftSeries ?? null)
  const [giftSeriesQuery, setGiftSeriesQuery] = useState(previousView?.giftSeriesQuery ?? "")

  const [offchainKind, setOffchainKind] = useState(previousView?.offchainKind ?? "all")
  const [offchainOffset, setOffchainOffset] = useState(previousView?.offchainOffset ?? 0)
  const [peerRefresh, setOffchainRevision] = useState(0)
  const offchainRevision = peerRefresh + "/" + peerExpiry
  const [offchainBase,setOffchainBase] = useState<OffchainPage|null>(null)
  const [offchainBaseStatus,setOffchainBaseStatus] = useState<OffchainCatalogStatus>("loading")
  const [legacyTotal,setOffchainTotal] = useState<number|null>(null)
  const offchainTotal=offchainInventoryTotal(snapshot,legacyTotal)
  const [offchainRefreshing,setOffchainRefreshing] = useState(!snapshot)
  const offchainLastRead = useRef(0)
  const [offchainRemote,setOffchainRemote] = useState<{key:string;status:OffchainCatalogStatus;page:OffchainPage|null}|null>(null)
  const offchainSelected = selectedType === "offchain"
  const {paginated,kind:marketKind,offset:marketOffset}=assetFilter(offchainBase,offchainKind,offchainOffset)
  useEffect(()=>{
    if(!offchainSelected||!offchainBase?.available)return
    if(marketKind!==offchainKind)setOffchainKind(marketKind)
    if(marketOffset!==offchainOffset)setOffchainOffset(marketOffset)
    if(paginated&&(filters.status!=="hot"||filters.sort==="ending"))setFilters(initialFilters)
  },[paginated,offchainSelected,offchainBase,marketKind,marketOffset,offchainKind,offchainOffset,filters])
  const marketQuery = offchainSelected ? searchQuery : ""
  // Legacy peer prices are references without a trusted price type/version.
  // Only the explicit snapshot reader supplies a price-ranked peer view.
  const peerFilters=useMemo<MarketFilters>(()=>!snapshot&&(filters.sort==="high"||filters.sort==="low")?{...filters,sort:"recent"}:filters,[snapshot,filters])
  const marketSort=peerFilters.sort==="high"?"price_desc":peerFilters.sort==="low"?"price_asc":"recent"
  const marketKey = JSON.stringify([marketOffset,marketKind,marketQuery,marketSort])
  const localOffchainPage = useMemo(()=>{
    if(snapshot&&market)return peerPage(snapshot.peers,market,marketKind,marketQuery,filters,marketOffset)
    if(!market){
      if(!offchainBase?.available)return null
      // No auction, sale history or listing deadline is supplied by this feed.
      if(filters.status==="auction"||filters.status==="sold"||filters.sort==="ending")
        return {...offchainBase,matched:0,items:[]}
      const page=marketPageFromSnapshot(offchainBase,marketKind==="peers"?"all":marketKind,marketQuery,marketSort,marketOffset)
      if(!page||paginated)return page
      const items=page.items.filter(item=>matchesAssetTab(item.chat_type,marketKind)&&
        (filters.status!=="sale"||(!item.reserved&&item.chat_type!=="bot")))
      return {...page,items,matched:items.length}
    }
    // Never reorder a partial page as if it represented all listings.
    if(!offchainBase?.available||paginated)return null
    const page=marketPageFromSnapshot(offchainBase,"all",marketQuery,"recent",0)
    if(!page)return null
    const visible=page.items.filter(item=>matchesAssetTab(item.chat_type,marketKind))
    const items=filterMarket(visible,p=>p.username,market,"offchain",peerFilters)
    return {...page,items,matched:items.length}
  },[offchainBase,marketKind,marketQuery,marketSort,marketOffset,market,filters,peerFilters,paginated,snapshot])
  const remoteOffchainPage = offchainRemote?.key===marketKey ? offchainRemote : null
  const offchainPage = localOffchainPage ?? remoteOffchainPage?.page ?? null
  const offchainStatus = snapshot?"ready":offchainBaseStatus!=="ready" ? offchainBaseStatus : localOffchainPage ? "ready" : remoteOffchainPage?.status ?? "loading"

  useEffect(() => {
    homeViews.set(entryKey, { searchQuery, selectedType, filters, selectedGiftSeries, giftSeriesQuery, offchainKind, offchainOffset })
    // Bound the in-memory history cache; no wallet or personal data is stored.
    if (homeViews.size > 100) {
      const oldest = homeViews.keys().next().value
      if (oldest !== undefined) { homeViews.delete(oldest); homeScroll.delete(oldest) }
    }
  }, [entryKey, searchQuery, selectedType, filters, selectedGiftSeries, giftSeriesQuery, offchainKind, offchainOffset])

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
    if(snapshot)return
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
  }, [revision,snapshot])

  // Prefetch the unfiltered display catalog once, independently of the selected
  // home category. The last successful total is not a page/loading state.
  useEffect(() => {
    if(snapshot)return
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
  }, [offchainRevision,snapshot])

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
    // SnapshotCatalog owns invalidation while its reader is mounted, including in-flight reads.
    if(!snapshot)return observeOffchainCatalog(()=>setOffchainRevision(v=>v+1))
  }, [snapshot])

  const copy=usernameCopy(language)
  const [collapsed,collapse]=useState(false)
  const series=useMemo(()=>{
    const all=new Map<string,{count:number;icon?:string;label:string}>()
    let total=0
    for(const product of products){
      if(product.type!=="gift")continue
      const key=getGiftSeries(product.title), info=all.get(key)??{count:0,label:getGiftSeries(product.title)}
      info.count++
      info.icon??=matchingGift(gifts?.[product.id],product.id,product.title)?.icon
      all.set(key,info)
      total++
    }
    return {all,total,names:[...all.keys()].sort((a,b)=>all.get(a)!.label.localeCompare(all.get(b)!.label,language))}
  },[products,gifts,language])
  const giftSeries=series.names
  const visibleGiftSeries = useMemo(() => {
    const query = giftSeriesQuery.trim().toLowerCase()
    return giftSeries.filter((name) => !query || series.all.get(name)!.label.toLowerCase().includes(query))
  }, [giftSeries, giftSeriesQuery,series])

  const visibleProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    const result = products.filter((product) => {
      if (selectedType && product.type !== selectedType) return false
      if (!market && product.listingMode === "auction") return false
      if (selectedType === "gift" && selectedGiftSeries &&
        getGiftSeries(product.title) !== selectedGiftSeries) return false
      if (!query) return true
      if(product.type==="number" && /^[+0-9 ()-]+$/.test(query)){
        const digits=query.replace(/[^0-9]/g,"")
        if(digits && product.title.replace(/[^0-9]/g,"").includes(digits))return true
      }
      return [product.title, product.subtitle, product.id]
        .some((field) => field.toLowerCase().includes(query))
    })
    if(market&&selectedType){
      if(snapshot)return filterMarket(result,p=>p.id,market,selectedType,filters)
      const priced=new Map(result.filter(p=>!("readVersion" in p)).map(p=>[p.id,displayNano(displayProductPrice(p,rate))]))
      const ordered=market.ordered.map(f=>f.category===selectedType&&f.status==="sale"&&priced.has(f.key)?{...f,price:priced.get(f.key)??null}:f)
      return filterMarket(result,p=>p.id,{...market,ordered},selectedType,filters)
    }
    // Preserve provider order when no explicit sort was chosen. Do not
    // synthesize an auction, deadline or recommendation from listing dates.
    if(!selectedType)return result
    const ordered=result.map(product=>({
      key:product.id,category:product.type,number:product.title,
      status:product.status==="sold"?"sold" as const:"sale" as const,
      price:displayNano(displayProductPrice(product,rate)),
      listedAt:Date.parse(product.createdAt)/1000
    }))
    return filterMarket(result,p=>p.id,{ordered,now:clockFor().read()},selectedType,filters)
  }, [products,searchQuery,selectedType,selectedGiftSeries,rate,market,filters,priceExpiryRevision,snapshot])

  function selectCategory(type: HomeCategory) {
    // Revalidate an older snapshot silently on return, never evict a valid count.
    if(type==="offchain"&&!offchainSelected&&!offchainRefreshing&&Date.now()-offchainLastRead.current>30000)setOffchainRevision(v=>v+1)
    if(type!==selectedType){
      setSearchQuery("")
      setOffchainKind("all")
      setFilters(initialFilters)
      setOffchainOffset(0)
    }
    setSelectedType(type)
    setSelectedGiftSeries(null)
  }

  function togglePriceRanking() {
    if(!snapshot)return
    setOffchainOffset(0)
    setFilters(current=>({...current,sort:current.sort==="low"?"high":"low"}))
  }

  const ends=useListingEnds(market,selectedType)
  const states=useMemo(()=>new Map(market?.ordered.filter(row=>row.category===selectedType)
    .map(row=>[row.key,row.status])),[market,selectedType])
  const phone=useMarketPhone()
  const collections=useRef<HTMLDetailsElement>(null)
  const mobileGifts=phone&&selectedType==="gift"
  // One observer for the whole flex row, including sidebar and viewport changes.
  const grid=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el=grid.current
    if(!el)return
    const fit=()=>{
      const style=getComputedStyle(el)
      const gap=parseFloat(style.columnGap)
      const size=parseFloat(style.getPropertyValue("--size"))
      const slots=(el.getBoundingClientRect().width+gap)/(size+gap)
      const count=Math.max(1,mobileGifts?Math.floor(slots):Math.round(slots))
      el.style.setProperty("--columns",String(count))
    }
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[selectedType,mobileGifts,loading,hasCatalog,visibleProducts.length])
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
    <aside className="gift-series">
      {!mobileGifts&&<button className="gift-toggle" aria-expanded={!collapsed} onClick={()=>collapse(!collapsed)}>
        <strong>{copy("collections")}</strong><span>{giftSeries.length}</span>
        <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 5l5.5 5 5.5-5"/></svg>
      </button>}
      {(mobileGifts||!collapsed)&&<>
        <input type="search" value={giftSeriesQuery} onChange={e=>setGiftSeriesQuery(e.target.value)}
          placeholder={copy("findSeries")} aria-label={copy("findSeries")}/>
        <div className="gift-choices">
          <button type="button" aria-pressed={!selectedGiftSeries} onClick={()=>chooseSeries(null)}>
            <span>{copy("allSeries")}</span><small>{series.total}</small>
          </button>
          {visibleGiftSeries.map(name=>{
            const {icon,count,label}=series.all.get(name)!
            return <button key={name} type="button" aria-pressed={selectedGiftSeries===name} onClick={()=>chooseSeries(name)}>
              {icon&&<img src={icon} width="20" height="20" alt="" loading="lazy"/>}
              <bdi>{label}</bdi><small>{count}</small>
            </button>
          })}
          {!visibleGiftSeries.length&&<p>{t("No collections found","没有找到系列")}</p>}
        </div>
      </>}
    </aside>
  )
  const marketTitle=useMarketTitle(selectedType??"number",filters.status)
  const mobileTools=phone&&!(offchainSelected&&paginated)&&(selectedType==="number"||selectedType==="offchain")?selectedType:null
  const visibleFilters=offchainSelected?peerFilters:filters
  const {root,split}=usePhoneFilterFit(mobileTools,visibleFilters)
  const changeFilter=(next:MarketFilters)=>{
    setFilters(offchainSelected&&!snapshot&&(next.sort==="high"||next.sort==="low")?{...next,sort:"recent"}:next)
    setOffchainOffset(0)
  }
  const bar=selectedType?<MarketFilterBar key={selectedType} category={selectedType}
    part={split?"pair":undefined} mobile={!!mobileTools} value={visibleFilters} onChange={changeFilter}/>:null
  const selectedTitle = marketTitle
  return (
    <MarketTime.Provider value={clockFor(source)}><div ref={root} className="market-home space-y-10">
      <OfficialHero/>

      <section className="home-lookup space-y-4">
        <div className={mobileGifts?"gift-search-row":split?"number-search-row":undefined}>
         <div className="relative min-w-0">
          <label htmlFor="home-product-search" className="sr-only">{t("Search products", "搜索商品")}</label>
          <input
            id="home-product-search"
            type="search"
            value={searchQuery}
            onChange={(event) => {setSearchQuery(event.target.value);setOffchainOffset(0)}}
            placeholder={split?t("Search","搜索"):mobileGifts?t("Search gifts","搜索礼物"):offchainSelected ? t("Search name or @username","搜索名称或 @username") : t("Enter a username, number or gift...", "请输入用户名、匿名号码、收藏礼物...")}
            className="w-full rounded-full border border-white/15 bg-white/[0.03] py-3 pr-20 pl-5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-white/40"
          />
          {searchQuery.length > 0 && (
            <button type="button" onClick={() => {setSearchQuery("");setOffchainOffset(0)}} className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10">
              {t("Clear", "清除")}
            </button>
          )}
         </div>
         {split&&<MarketFilterBar category="number" part="digits" mobile value={filters} onChange={changeFilter}/>}
         {mobileGifts&&<details className="gift-collections" ref={collections}
            onKeyDown={event=>{if(event.key==="Escape")closeCollections()}}>
            <summary>
              <span>{selectedGiftSeries?series.all.get(selectedGiftSeries)?.label??copy("collections"):copy("collections")}</span>
              <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 5l5.5 5 5.5-5"/></svg>
            </summary>
            {seriesPanel}
          </details>}
        </div>

        <MarketCategories selectedType={selectedType} selectCategory={selectCategory} countText={category=>{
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
          mobileFilters={mobileTools==="offchain"} filterBar={paginated?undefined:bar}
          ends={ends} states={states}
          status={offchainStatus}
          items={offchainPage?.items??[]}
          matched={offchainPage?.matched??0}
          refreshing={offchainRefreshing}
          kind={marketKind}
          onKindChange={kind=>{
            setOffchainKind(kind)
            setOffchainOffset(0)
            if(kind==="all")setFilters(current=>selectStatus(current,"hot"))
          }}
          sort={marketSort}
          priceRankingAvailable={!!snapshot}
          onTogglePrice={togglePriceRanking}
          onRefresh={() => setOffchainRevision(v => v + 1)}
          offset={marketOffset}
          onPageChange={setOffchainOffset}
        />
      ) : (
      <section>
        <div className={(mobileTools==="number"?"number-tools ":"")+"mb-5 flex flex-wrap items-center justify-between gap-4"}>
          <h2 className="text-xl font-semibold tracking-tight text-white">{selectedTitle}</h2>
          {bar}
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
          <div className={selectedType === "gift" ? "gift-browser" : "block"}>
            {!mobileGifts&&seriesPanel}

            <div className="w-full min-w-0 max-w-full overflow-hidden">
              {visibleProducts.length === 0 ? (
                <p className="rounded-2xl border border-white/10 p-5 text-sm text-zinc-400">
                  {!error ? t("No listings match your filters.","没有符合筛选条件的商品。") : error ? t("No matching products in the last available catalog.", "上次读取的目录中没有匹配商品。") : t("No matching products. Try another keyword or collection.", "没有找到匹配商品，请更换关键词或系列。")}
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
                                navigate(productLink(product))
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault()
                                  navigate(productLink(product))
                                }
                              }}>
                              <td className="px-5 py-3">
                                <Link to={productLink(product)} className="group inline-flex flex-col items-start">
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
                                  <span dir="ltr">{price===null?("readVersion" in product?t("Rate unavailable","汇率暂不可用"):t("Price unavailable","价格暂不可用")):price+" GRAM"}</span>
                                </div>
                                <p className="mt-0.5 text-xs text-[#9aabba]">{price!==null||"readVersion" in product?t("Sale price", "出售价格"):null}</p>
                              </td>
                              <td className="px-5 py-3" data-routine={!sold&&!unavailable&&!auction||undefined}>
                                <span className="text-sm font-semibold text-[#20e68a]">
                                  {sold?t("Sold","已售出"):unavailable?t("Trading not yet available","暂未开放交易"):auction?t("On auction","拍卖中"):t("For sale", "出售中")}
                                </span>
                                {!sold&&!unavailable&&<MarketCountdown end={ends.get(product.id)}/>}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <Link
                                  to={productLink(product)}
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
                  <div className="gift-grid" ref={grid}>
                    {visibleProducts.map(product=><ProductCard key={product.id} product={product} compact mobileGift={mobileGifts}
                      gift={matchingGift(gifts?.[product.id],product.id,product.title)}
                      state={states.get(product.id)} end={ends.get(product.id)}/>)}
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
