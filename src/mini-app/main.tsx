import {BackArrow} from "../components/BackArrow"
import {useEffect,useRef,useState} from "react"
import {createRoot} from "react-dom/client"
import {pages,isPage,isLocale,tr,label,hints,errorKeys,type Page,type Locale} from "./copy"
import "./style.css"
import {walletRequest,walletIsVerified,shortWallet,type WalletStatus} from "./wallet-api"
import {subscriptionRequest} from "./subscriptions"
import {supportRequest} from "./support"
import {experienceRequest,PublicShare} from "./experience"
import LaunchPreview from "./launch-preview"
import AccountPanel,{type AccountSelection,type AccountView} from "./account-view"

type Row={id:string;name:string;status:string;category?:string;amount?:string;side?:string;updated?:string;ends?:string}
type Data={page:Page;pages:Page[];language:Locale;expiresAt:number;rows:Row[];more:boolean;discovery?:true;catalogNavigation?:true;catalogClosed?:boolean;catalog?:Catalog;detailActions?:true;accountActions?:true}
const filterCategories=["all","username","number","gift"] as const
type DetailSource="product"|"auction"|"offchain"|"order"
type DetailKind="read"|"precheck"|"watch_on"|"watch_off"
type DetailState="available"|"reserved"|"self"|"missing"|"order"|"closed"
type DetailResult={selection:string;kind:DetailKind;state:DetailState;row:Row|null;watchEnabled:boolean|null;watchResult:boolean|null;checkedAt:number}
const detailSourceFor=(page:Page,row:Row):DetailSource|null=>page==="orders"?"order":page==="auctions"?"auction":page==="marketplace"?["channel","supergroup"].includes(row.category??"")?"offchain":["active","waiting_bid"].includes(row.status)?"auction":row.status==="listed"?"product":null:null
const detailStates:DetailState[]=["available","reserved","self","missing","order","closed"]
type FilterCategory=typeof filterCategories[number]
type Filters={query:string;category:FilterCategory}
const emptyFilters=():Filters=>({query:"",category:"all"})
const canDiscover=(page:Page)=>page==="marketplace"||page==="auctions"
const categoryTabs=["username","number","gift","offchain"] as const
type Category=typeof categoryTabs[number]
type Listing="all"|"fixed"|"auction"|"channel"|"supergroup"
type Sort="popular"|"price_asc"|"price_desc"|"newest"|"ending"
type Catalog={category:Category;query:string;listing:Listing;sort:Sort}
const initialCategory=()=>categoryTabs.find(c=>c===new URLSearchParams(location.search).get("category"))??"username"
const defaultCatalog=(category:Category=initialCategory(),listing:Listing="all"):Catalog=>({category,query:"",listing,sort:"popular"})
const categoryKeys={username:"collectUsername",number:"collectNumber",gift:"gift",offchain:"offchainCategory"} as const
const listingKeys={all:"allListings",fixed:"forSale",auction:"onAuction",channel:"channel",supergroup:"supergroup"} as const
const sortKeys={popular:"popular",price_asc:"priceAsc",price_desc:"priceDesc",newest:"newestListing",ending:"endingSoon"} as const
const siteRoutes={telegram:"https://freegment.com/telegram-login",ads:"https://freegment.com/ads",earnings:"https://freegment.com/invite",wallet:"https://freegment.com/profile",assets:"https://freegment.com/offchain",store:"https://freegment.com/offchain"} as const
type TelegramApp={initData:string;ready:()=>void;expand?:()=>void;close:()=>void;openLink?:(url:string)=>void;openTelegramLink?:(url:string)=>void;BackButton?:{show:()=>void;hide:()=>void;onClick:(f:()=>void)=>void;offClick:(f:()=>void)=>void}}
const telegram=()=> (window as Window & {Telegram?:{WebApp?:TelegramApp}}).Telegram?.WebApp
const initialPage=()=>{const value=new URLSearchParams(window.location.search).get("page");return isPage(value)?value:"marketplace"}
const endpoint="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-customer-mini-app"
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const fmtTime=(v:string|undefined,lang:Locale)=>{if(!v)return "";const d=new Date(v);return Number.isNaN(d.getTime())?"":new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short"}).format(d)}
function sdk():Promise<TelegramApp|null>{
 const existing=telegram();if(existing)return Promise.resolve(existing)
 return new Promise(resolve=>{
  const script=document.createElement("script");script.src="https://telegram.org/js/telegram-web-app.js";script.referrerPolicy="no-referrer";script.async=true
  const timer=window.setTimeout(()=>{script.remove();resolve(null)},8000)
  script.onload=()=>{clearTimeout(timer);resolve(telegram()??null)}
  script.onerror=()=>{clearTimeout(timer);resolve(null)}
  document.head.append(script)
 })
}
function useMiniApp(){
 const [app,setApp]=useState<TelegramApp|null>(null)
 const [boot,setBoot]=useState(true)
 const init=useRef("")
 useEffect(()=>{let live=true;void sdk().then(a=>{
  if(!live)return
  if(a&&typeof a.initData==="string"&&a.initData.length>0){init.current=a.initData;setApp(a);a.ready();a.expand?.()
   // Telegram SDK already read the fragment; do not retain credentials in visible URL.
   history.replaceState(null,"",location.pathname+location.search)
  }
  setBoot(false)
 }).catch(()=>{if(live)setBoot(false)})
 return()=>{live=false;init.current=""}},[])
 return {app,boot,init}
}
function MiniApp(){
 const {app,boot,init}=useMiniApp()
 const [page,setPage]=useState<Page>(initialPage)
 const [offset,setOffset]=useState(0)
 const [filters,setFilters]=useState<Filters>(emptyFilters)
 const [draft,setDraft]=useState<Filters>(emptyFilters)
 const [discovery,setDiscovery]=useState(false)
 const [catalogReady,setCatalogReady]=useState(false)
 const [catalog,setCatalog]=useState<Catalog>(()=>defaultCatalog(initialCategory(),initialPage()==="auctions"?"auction":"all"))
 const [catalogDraft,setCatalogDraft]=useState<Catalog>(()=>defaultCatalog(initialCategory(),initialPage()==="auctions"?"auction":"all"))
 const browsing=catalogReady&&page==="marketplace"
 const [lang,setLang]=useState<Locale>("en")
 const [allowed,setAllowed]=useState<Page[]>([])
 const [data,setData]=useState<Data|null>(null)
 const [launchDismissed,setLaunchDismissed]=useState(false)
 const launchOpen=!launchDismissed&&page==="marketplace"&&!!app&&new URLSearchParams(init.current).get("start_param")?.startsWith("p_")===true
 const [detail,setDetail]=useState<Row|null>(null)
 const [detailReady,setDetailReady]=useState(false)
 const [accountReady,setAccountReady]=useState(false)
 const [accountPanel,setAccountPanel]=useState<AccountSelection|null>(null)
 const [detailResult,setDetailResult]=useState<DetailResult|null>(null)
 const [detailBusy,setDetailBusy]=useState(false)
 const [detailError,setDetailError]=useState("")
 const detailRequest=useRef<AbortController|null>(null)
 const [error,setError]=useState("")
 const [busy,setBusy]=useState(false)
 const [retry,setRetry]=useState(0)
 const drawer=useRef<HTMLDialogElement>(null)
 const [menuOpen,setMenuOpen]=useState(false)
 const [subscriptionsReady,setSubscriptionsReady]=useState(false)
 const [supportReady,setSupportReady]=useState(false)
 const [languageReady,setLanguageReady]=useState(false)
 const [walletMenuStatus,setWalletMenuStatus]=useState<WalletStatus|null>(null),[walletMenuChecking,setWalletMenuChecking]=useState(false),[walletMenuError,setWalletMenuError]=useState(false),[walletUnlinkBusy,setWalletUnlinkBusy]=useState(false),[walletUnlinkFailed,setWalletUnlinkFailed]=useState(false)
 const [walletTransport,setWalletTransport]=useState<string|null>(null),walletUnlinkLock=useRef(false)
 const activeTab=useRef<HTMLButtonElement>(null)
 const expiry=useRef(0)
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr"},[lang])
 const selectCategory=(category:Category)=>{setLaunchDismissed(true);setAccountPanel(null);drawer.current?.close();const next=defaultCatalog(category);setCatalog(next);setCatalogDraft(next);setPage("marketplace");setOffset(0);setData(null);setDetail(null);setError("");history.replaceState(null,"",location.pathname+"?page=marketplace&category="+category);window.scrollTo({top:0,behavior:"auto"})}
 const selectPage=(next:Page)=>{setLaunchDismissed(true);setAccountPanel(null);drawer.current?.close();if(page===next&&offset===0&&!detail)return;if(page===next&&offset===0){setDetail(null);return}setDetail(null);setData(null);setError("");if(next!==page){setFilters(emptyFilters());setDraft(emptyFilters());setDiscovery(false)}setPage(next);setOffset(0);history.replaceState(null,"",location.pathname+"?page="+next);window.scrollTo({top:0,behavior:"auto"})}
 useEffect(()=>{
  if(boot||!app)return
  if(!key||location.origin!=="https://freegment.com"){setError("unavailable");return}
  if(!init.current||expiry.current&&Date.now()>=expiry.current*1000){setData(null);setError("identity");return}
  const controller=new AbortController();let live=true
  setData(null);setDetail(null);setBusy(true);setError("")
  const timeout=window.setTimeout(()=>controller.abort(),12000)
  void (async()=>{
   try{
    const res=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({initData:init.current,page,offset,...(browsing?{catalog}:canDiscover(page)&&(filters.query||filters.category!=="all")?{filters}:{})}),signal:controller.signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
    const payload=await res.json()
    if(!live)return
    if(!res.ok){if(Array.isArray(payload.pages))setAllowed(payload.pages.filter(isPage));setError(typeof payload.error==="string"&&Object.hasOwn(errorKeys,payload.error)?payload.error:"unavailable");return}
    if(payload.page!==page||!Array.isArray(payload.pages)||!Array.isArray(payload.rows)||!isLocale(payload.language)||!Number.isSafeInteger(payload.expiresAt)||payload.expiresAt*1000<=Date.now()||typeof payload.more!=="boolean"){setError("identity");return}
    if(browsing&&(payload.catalogNavigation!==true||!payload.catalog||payload.catalog.category!==catalog.category||payload.catalog.query!==catalog.query||payload.catalog.listing!==catalog.listing||payload.catalog.sort!==catalog.sort||typeof payload.catalogClosed!=="boolean")){setError("unavailable");return}
    if(!browsing&&canDiscover(page)&&(filters.query||filters.category!=="all")&&payload.discovery!==true){setError("unavailable");return}
    if(payload.detailActions===true)setDetailReady(true);if(payload.accountActions===true)setAccountReady(true);setDiscovery(canDiscover(page)&&payload.discovery===true);expiry.current=payload.expiresAt;setLang(payload.language);setAllowed(payload.pages.filter(isPage));
    if(!catalogReady&&payload.catalogNavigation===true&&payload.pages.includes("marketplace")){
     setCatalogReady(true)
     if(page==="marketplace"||page==="auctions"){
      const next=defaultCatalog(initialCategory(),page==="auctions"?"auction":"all");setCatalog(next);setCatalogDraft(next);setPage("marketplace");setOffset(0);setFilters(emptyFilters());setDraft(emptyFilters());setData(null);history.replaceState(null,"",location.pathname+"?page=marketplace&category="+next.category);return
     }
    }
    setData(payload as Data)
   }catch{if(live)setError("unavailable")}finally{clearTimeout(timeout);if(live)setBusy(false)}
  })()
  return()=>{live=false;controller.abort();clearTimeout(timeout)}
 },[app,boot,init,page,offset,retry,filters,browsing,catalog])
 // Hide every private row at expiry even when there is no further network request.
 useEffect(()=>{
  if(!data)return
  const expire=()=>{if(Date.now()>=data.expiresAt*1000){setData(null);setDetail(null);setAccountPanel(null);setError("identity")}}
  const timeout=window.setTimeout(expire,Math.max(0,data.expiresAt*1000-Date.now()))
  document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[data])
 useEffect(()=>{
  const button=app?.BackButton;if(!button)return
  const back=()=>{if(drawer.current?.open)drawer.current.close();else if(accountPanel)setAccountPanel(null);else if(launchOpen)setLaunchDismissed(true);else setDetail(null)}
  if(detail||menuOpen||accountPanel||launchOpen){button.show();button.onClick(back)}else button.hide()
  return()=>{button.offClick(back);button.hide()}
 },[app,detail,menuOpen,accountPanel,launchOpen])
 const detailSource=detail&&detailReady?detailSourceFor(page,detail):null
 const selection=detailSource&&detail?page+":"+detailSource+":"+detail.id:""
 const currentDetail=detailResult?.selection===selection&&selection?detailResult:null
 const displayedDetail=detailSource?currentDetail?.row??null:detail
 const runDetail=(kind:DetailKind)=>{
  if(!detail||!detailSource||!app||!key||!init.current||location.origin!=="https://freegment.com"||expiry.current*1000<=Date.now())return
  detailRequest.current?.abort()
  const controller=new AbortController();detailRequest.current=controller
  const action={kind,source:detailSource,item:detail.id}
  const timeout=window.setTimeout(()=>controller.abort(),12000)
  const current=()=>detailRequest.current===controller
  setDetailBusy(true);setDetailError("");setDetailResult(null)
  void (async()=>{
   try{
    const res=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({initData:init.current,page,offset:0,action}),signal:controller.signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
    const payload=await res.json()
    if(!current()||controller.signal.aborted)return
    if(!res.ok){
     const err=typeof payload.error==="string"&&Object.hasOwn(errorKeys,payload.error)?payload.error:"unavailable"
     if(["identity","disabled","page_disabled"].includes(err)){setData(null);setDetail(null);setError(err)}else setDetailError(err)
     return
    }
    if(payload.detailActions!==true||payload.page!==page||payload.action?.kind!==kind||payload.action?.source!==detailSource||payload.action?.item!==detail.id||
     !detailStates.includes(payload.detailState)||!Array.isArray(payload.rows)||payload.rows.length>(1)||!Number.isSafeInteger(payload.expiresAt)||payload.expiresAt*1000<=Date.now()||!isLocale(payload.language)){
      setDetailError("unavailable");return
    }
    const row=payload.rows[0]??null
    if((row&&row.id!==detail.id)||(["closed","missing"].includes(payload.detailState)?row!==null:row===null)){setDetailError("unavailable");return}
    setLang(payload.language);expiry.current=payload.expiresAt
    setDetailResult({selection,kind,state:payload.detailState,row,watchEnabled:payload.watchEnabled,watchResult:payload.watchResult,checkedAt:Date.now()})
   }catch{if(current())setDetailError("unavailable")}finally{clearTimeout(timeout);if(current()){detailRequest.current=null;setDetailBusy(false)}}
  })()
 }
 useEffect(()=>{
  setDetailResult(null);setDetailError("");setDetailBusy(false)
  if(selection)runDetail("read")
  return()=>{const pending=detailRequest.current;detailRequest.current=null;pending?.abort()}
 },[selection])
 const continueDetail=()=>{
  if(!detail||!detailSource||!currentDetail||!currentDetail.row||expiry.current*1000<=Date.now())return
  if(detailSource!=="order"&&(currentDetail.kind!=="precheck"||currentDetail.state!=="available"||Date.now()-currentDetail.checkedAt>60000)){runDetail("precheck");return}
  const id=encodeURIComponent(detail.id)
  const path=detailSource==="product"?"/product/"+id:detailSource==="auction"?"/auction/"+id:detailSource==="offchain"?"/channels/"+id:"/channels/orders"
  const url="https://freegment.com"+path
  if(app?.openLink)app.openLink(url);else window.open(url,"_blank","noopener,noreferrer")
 }
 const actualError=boot?"":!app?"openTelegram":error
 const visible=allowed.length?pages.filter(p=>allowed.includes(p)):[]
 const loading=boot||busy||!!app&&!data&&!actualError
 const move=(to:number)=>{setData(null);setDetail(null);setOffset(to);window.scrollTo({top:0,behavior:"auto"})}
 const refresh=()=>{setDetail(null);setData(null);setError("");setRetry(x=>x+1)}
 const applyFilters=(next:Filters)=>{if(busy||!discovery||!canDiscover(page))return;const normalized={query:next.query.trim(),category:next.category};if(normalized.query===filters.query&&normalized.category===filters.category&&offset===0)return;setData(null);setDetail(null);setError("");setFilters(normalized);setOffset(0)}
 const clearFilters=()=>{const empty=emptyFilters();setDraft(empty);applyFilters(empty)}
 const applyCatalog=(next:Catalog)=>{if(busy||!browsing)return;const normalized={...next,query:next.query.trim()};if(normalized.query===catalog.query&&normalized.category===catalog.category&&normalized.listing===catalog.listing&&normalized.sort===catalog.sort&&offset===0)return;setCatalog(normalized);setData(null);setDetail(null);setError("");setOffset(0)}
 const resetCatalog=()=>{const next=defaultCatalog(catalog.category);setCatalogDraft(next);applyCatalog(next)}
 const openSite=(kind:keyof typeof siteRoutes)=>{drawer.current?.close();const url=siteRoutes[kind];if(app?.openLink)app.openLink(url);else window.open(url,"_blank","noopener,noreferrer")}
 const verified=!!app&&expiry.current*1000>Date.now()&&!actualError
 const openAccount=(view:AccountView,item:string|null=null)=>{if(!verified||!data||walletUnlinkLock.current)return;drawer.current?.close();setDetail(null);setAccountPanel({view,item});window.scrollTo({top:0,behavior:"auto"})}
 const invalidAccount=()=>{setAccountPanel(null);setData(null);setDetail(null);setError("identity")}
 // The drawer reflects the server's current Telegram-scoped proof, not a
 // restored TonConnect transport or a website wallet login.
 const launchExpiry=data?.expiresAt??0
 useEffect(()=>{
  setSubscriptionsReady(false);if(!menuOpen||!accountReady||!verified||!launchExpiry)return
  const c=new AbortController();const timeout=window.setTimeout(()=>c.abort(),10000);let live=true
  void subscriptionRequest({endpoint,apiKey:key,initData:init.current,expiresAt:launchExpiry,page},"status",null,c.signal).then(()=>{if(live)setSubscriptionsReady(true)}).catch(()=>{}).finally(()=>clearTimeout(timeout))
  return()=>{live=false;c.abort();clearTimeout(timeout)}
 },[menuOpen,accountReady,verified,launchExpiry,page])
 useEffect(()=>{
  setSupportReady(false);if(!menuOpen||!accountReady||!verified||!launchExpiry)return
  const c=new AbortController();const timeout=window.setTimeout(()=>c.abort(),10000);let live=true
  void supportRequest({endpoint,apiKey:key,initData:init.current,expiresAt:launchExpiry,page},"status",null,null,c.signal).then(()=>{if(live)setSupportReady(true)}).catch(()=>{}).finally(()=>clearTimeout(timeout))
  return()=>{live=false;c.abort();clearTimeout(timeout)}
 },[menuOpen,accountReady,verified,launchExpiry,page])
 useEffect(()=>{
  setLanguageReady(false);if(!menuOpen||!accountReady||!verified||!launchExpiry)return
  const c=new AbortController();const timeout=window.setTimeout(()=>c.abort(),10000);let live=true
  void experienceRequest({endpoint,apiKey:key,initData:init.current,expiresAt:launchExpiry,page},"language_read",null,c.signal).then(p=>{if(live&&"language" in p){setLanguageReady(true);setLang(p.language)}}).catch(()=>{}).finally(()=>clearTimeout(timeout))
  return()=>{live=false;c.abort();clearTimeout(timeout)}
 },[menuOpen,accountReady,verified,launchExpiry,page])
 useEffect(()=>{
  setWalletMenuStatus(null);setWalletMenuError(false)
  if(!menuOpen||!accountReady||!verified||!launchExpiry||walletUnlinkBusy){setWalletMenuChecking(false);if(!menuOpen)setWalletUnlinkFailed(false);return}
  let live=true;setWalletMenuChecking(true)
  void walletRequest({endpoint,apiKey:key,initData:init.current,expiresAt:launchExpiry,page},"status").then(p=>{if(live&&!walletUnlinkLock.current)setWalletMenuStatus(p)}).catch(()=>{if(live)setWalletMenuError(true)}).finally(()=>{if(live)setWalletMenuChecking(false)})
  return()=>{live=false}
 },[menuOpen,accountReady,verified,launchExpiry,page,walletUnlinkBusy,walletTransport])
 useEffect(()=>{
  if(!walletMenuStatus?.proofExpiresAt)return
  const expire=()=>{if(!walletIsVerified(walletMenuStatus))setWalletMenuStatus(null)}
  const timer=window.setTimeout(expire,Math.max(0,walletMenuStatus.proofExpiresAt*1000-Date.now()))
  document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",expire)}
 },[walletMenuStatus])
 const drawerVerified=walletIsVerified(walletMenuStatus)&&(!walletTransport||walletTransport===walletMenuStatus?.wallet)
 const drawerAddress=drawerVerified?walletMenuStatus?.wallet:walletTransport
 const disconnectFromMenu=async()=>{
  // While the wallet panel owns an active SDK transport/proof flow, its
  // existing controls perform disconnect instead; never race its challenge.
  if(walletUnlinkLock.current||!drawerVerified||!launchExpiry||accountPanel?.view==="wallet")return
  walletUnlinkLock.current=true;setWalletUnlinkBusy(true);setWalletUnlinkFailed(false);setWalletMenuStatus(null)
  // Unmount the current private view before revoking, including asset/Ads leases.
  setAccountPanel(null);setDetail(null)
  try{
   const p=await walletRequest({endpoint,apiKey:key,initData:init.current,expiresAt:launchExpiry,page},"unlink")
   if(p.verified||p.adsAuthorized)throw Error("Unlink not confirmed")
   setWalletMenuStatus(p)
  }catch{setWalletUnlinkFailed(true)}finally{walletUnlinkLock.current=false;setWalletUnlinkBusy(false)}
 }
 const showAccount=!!accountPanel&&accountReady&&verified&&!!data
 const titleKey=browsing?categoryKeys[catalog.category]:page
 const listings:Listing[]=catalog.category==="offchain"?["all","channel","supergroup"]:allowed.includes("auctions")?["all","fixed","auction"]:["all","fixed"]
 const sorts:Sort[]=catalog.category==="offchain"?["popular","price_desc","price_asc","newest"]:["popular","price_desc","price_asc","newest","ending"]
 const activeCatalogFilter=!!(catalog.query||catalog.listing!=="all"||catalog.sort!=="popular")
 const openMenu=()=>{if(drawer.current&&!drawer.current.open){drawer.current.showModal();setMenuOpen(true)}}
 useEffect(()=>{activeTab.current?.scrollIntoView({block:"nearest",inline:"nearest",behavior:"auto"})},[page,lang,allowed,catalog.category])
 const amountKey=page==="orders"?"orderAmount":"amount"
 const statusTone=(status:string)=>["listed","active"].includes(status)?"available":["reserved","waiting_bid"].includes(status)?"pending":"neutral"
 const renderMenuPages=(group:Page[])=>group.filter(p=>visible.includes(p)).map(p=><button type="button" key={p} className="mini-menu-link" aria-current={page===p?"page":undefined} onClick={()=>selectPage(p)}>{t(p)}<span className="mini-chevron" aria-hidden="true">›</span></button>)
 return <main className="mini-shell">
  <div className="mini-top">
   <header className="mini-header"><div className="mini-brand"><span className="mini-logo" aria-hidden="true">F</span><strong>Freegment</strong></div>{app&&<button type="button" className="mini-menu-toggle" aria-label={t("menu")} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={openMenu}><span className="mini-menu-icon" aria-hidden="true"><i/><i/><i/></span></button>}</header>
   {catalogReady&&allowed.includes("marketplace")?<nav className="mini-nav mini-category-nav" aria-label="Freegment">{categoryTabs.map(c=><button key={c} ref={browsing&&catalog.category===c?activeTab:undefined} aria-current={browsing&&catalog.category===c?"page":undefined} onClick={()=>selectCategory(c)}>{t(categoryKeys[c])}</button>)}</nav>:visible.length>0&&<nav className="mini-nav" aria-label="Freegment">{visible.map(p=><button key={p} ref={page===p?activeTab:undefined} aria-current={page===p?"page":undefined} onClick={()=>selectPage(p)}>{t(p)}</button>)}</nav>}
  </div>
  {app&&<dialog ref={drawer} className="mini-drawer" aria-label={t("menu")} onClose={()=>setMenuOpen(false)} onClick={e=>{if(e.target===e.currentTarget)drawer.current?.close()}}>
   <div className="mini-menu-panel">
    <div className="mini-menu-header"><strong>Freegment</strong><button type="button" className="mini-plain mini-menu-close" onClick={()=>drawer.current?.close()}>{t("close")}</button></div>
    {catalogReady?<><button type="button" className="mini-menu-link mini-telegram-account" onClick={()=>accountReady&&verified?openAccount("summary"):openSite("telegram")}><span><strong>{t("telegramLogin")}</strong>{verified&&<small>{t("telegramVerified")}</small>}</span><span aria-hidden="true">{accountReady&&verified?"›":"↗"}</span></button>
     <section className="mini-menu-group">{renderMenuPages(["assets","orders","store"])}
      {verified&&<>{languageReady&&<button type="button" className="mini-menu-link" onClick={()=>openAccount("language")}>{t("languageSettings")}<span aria-hidden="true">›</span></button>}{supportReady&&<button type="button" className="mini-menu-link" onClick={()=>openAccount("support")}>{t("customerSupport")}<span aria-hidden="true">›</span></button>}{subscriptionsReady&&<button type="button" className="mini-menu-link" onClick={()=>openAccount("subscriptions")}>{t("mySubscriptions")}<span aria-hidden="true">›</span></button>}<button type="button" className="mini-menu-link" onClick={()=>accountReady?openAccount("ads"):openSite("ads")}>{t("adsManager")}<span aria-hidden="true">{accountReady?"›":"↗"}</span></button><button type="button" className="mini-menu-link" onClick={()=>accountReady?openAccount("earnings"):openSite("earnings")}>{t("myEarnings")}<span aria-hidden="true">{accountReady?"›":"↗"}</span></button></>}
     </section>
     {verified&&<div className="mini-exit mini-wallet-menu">
      {accountReady&&(drawerAddress||walletMenuChecking||walletMenuError)&&<div className="mini-wallet-menu-status" role="status">
       <strong>{t(drawerVerified?"walletIdentityVerified":walletTransport?"walletUnverified":walletMenuChecking?"loading":"walletUnavailable")}</strong>{drawerAddress&&<span dir="ltr">{shortWallet(drawerAddress)}</span>}
      </div>}
      {walletUnlinkFailed&&<p className="mini-hint" role="alert">{t("walletDisconnectFailed")}</p>}
      <button type="button" className="mini-primary mini-wallet-link" disabled={walletUnlinkBusy} onClick={()=>accountReady?openAccount("wallet"):openSite("wallet")}>{t(accountReady&&(drawerAddress||walletMenuChecking||walletMenuError||!walletMenuStatus)?"manageWallet":"connectWallet")}</button>
      {accountReady&&drawerVerified&&accountPanel?.view!=="wallet"&&<button type="button" className="mini-plain mini-wallet-link" disabled={walletUnlinkBusy} onClick={()=>void disconnectFromMenu()}>{t("disconnectWallet")}</button>}
      {walletUnlinkBusy&&<small role="status" className="mini-website-note">{t("loading")}</small>}
      <small className="mini-website-note">{drawerVerified&&walletMenuStatus?.proofExpiresAt?t("walletIdentityExpiry")+" "+new Date(walletMenuStatus.proofExpiresAt*1000).toLocaleTimeString(lang):t(accountReady?"walletConnectNote":"websiteWallet")}</small>
     </div>}
    </>:<>
     {visible.some(p=>p==="marketplace"||p==="auctions")&&<section className="mini-menu-group"><h2>{t("marketGroup")}</h2>{renderMenuPages(["marketplace","auctions"])}</section>}
     {visible.some(p=>p==="assets"||p==="orders"||p==="store")&&<section className="mini-menu-group"><h2>{t("accountGroup")}</h2>{renderMenuPages(["assets","orders","store"])}</section>}
     <button type="button" className="mini-plain mini-exit" onClick={()=>{drawer.current?.close();app.close()}}>{t("closeApp")}</button>
    </>}
   </div>
  </dialog>}
  <section aria-label={t(titleKey)} className="mini-body">
   {showAccount&&accountPanel&&data?<AccountPanel key={accountPanel.view+":"+accountPanel.item} selection={accountPanel} page={page} lang={lang} endpoint={endpoint} apiKey={key} initData={init.current} expiresAt={data.expiresAt} allowed={allowed} onBack={()=>setAccountPanel(null)} onWallet={()=>openAccount("wallet")} onSite={openSite} onInvalid={invalidAccount} onTransportChange={setWalletTransport} onLanguage={setLang} openTelegramLink={app?.openTelegramLink?(url=>app.openTelegramLink?.(url)):undefined}/>:launchOpen&&data&&verified?<LaunchPreview endpoint={endpoint} apiKey={key} initData={init.current} expiresAt={data.expiresAt} lang={lang} onBack={()=>setLaunchDismissed(true)}/>:<>
   {detail?<div className="mini-detail-toolbar"><button className="mini-plain mini-back" onClick={()=>setDetail(null)}><BackArrow className="mini-back-arrow"/> {t("back")}</button>{detailSource&&<button className="mini-plain" disabled={detailBusy} onClick={()=>runDetail("read")}>{t("refresh")}</button>}</div>:<>
    <div className="mini-heading"><h1>{t(titleKey)}</h1>{data&&<button className="mini-plain" onClick={refresh}>{t("refresh")}</button>}</div>
    <p className="mini-hint">{t(browsing?"catalogHint":hints[page])}</p>
    {accountReady&&verified&&data&&(page==="assets"||page==="store")&&<div className="mini-management"><button className="mini-plain" onClick={()=>openAccount("manage")}>{t(page==="assets"?"manageAssets":"manageStore")}</button></div>}
    {browsing&&actualError!=="identity"&&actualError!=="disabled"&&actualError!=="page_disabled"&&<form className="mini-discovery" onSubmit={e=>{e.preventDefault();applyCatalog(catalogDraft)}}>
     <div className="mini-search-line"><input type="search" maxLength={100} value={catalogDraft.query} aria-label={t("searchName")} placeholder={t("searchName")} autoComplete="off" onChange={e=>setCatalogDraft(x=>({...x,query:e.target.value}))}/><button type="submit" className="mini-primary" disabled={busy}>{t("search")}</button></div>
     <div className="mini-filter-line"><select aria-label={t("listingFilter")} value={catalogDraft.listing} disabled={busy} onChange={e=>{const listing=listings.find(v=>v===e.target.value);if(listing){const next={...catalogDraft,listing};setCatalogDraft(next);applyCatalog(next)}}}>{listings.map(v=><option key={v} value={v}>{t(listingKeys[v])}</option>)}</select>
     <select aria-label={t("sortBy")} value={catalogDraft.sort} disabled={busy} onChange={e=>{const sort=sorts.find(v=>v===e.target.value);if(sort){const next={...catalogDraft,sort};setCatalogDraft(next);applyCatalog(next)}}}>{sorts.map(v=><option key={v} value={v}>{t(v==="newest"&&catalog.category==="offchain"?"recentVerified":sortKeys[v])}</option>)}</select></div>
     {(activeCatalogFilter||catalogDraft.query)&&<button type="button" className="mini-plain mini-clear" disabled={busy} onClick={resetCatalog}>{t("clearFilters")}</button>}
     <p className="mini-search-scope">{t(catalog.sort==="popular"?catalog.category==="offchain"?"offchainPopularBasis":"popularBasis":"catalogScope")}</p>
    </form>}
    {!browsing&&discovery&&canDiscover(page)&&actualError!=="identity"&&actualError!=="disabled"&&actualError!=="page_disabled"&&<form className="mini-discovery" onSubmit={e=>{e.preventDefault();applyFilters(draft)}}>
     <div className="mini-search-line"><input type="search" value={draft.query} maxLength={100} aria-label={t("searchName")} placeholder={t("searchName")} onChange={e=>setDraft(x=>({...x,query:e.target.value}))} autoComplete="off"/><button className="mini-primary" type="submit" disabled={busy}>{t("search")}</button></div>
     <div className="mini-filter-line"><select aria-label={t("assetType")} value={draft.category} onChange={e=>{const category=filterCategories.find(c=>c===e.target.value);if(category)setDraft(x=>({...x,category}))}}>{filterCategories.map(c=><option key={c} value={c}>{t(c==="all"?"allTypes":c)}</option>)}</select>{(draft.query||draft.category!=="all"||filters.query||filters.category!=="all")&&<button type="button" className="mini-plain" disabled={busy} onClick={clearFilters}>{t("clearFilters")}</button>}</div>
     {(filters.query||filters.category!=="all")&&<p className="mini-search-scope">{t("searchScope")}</p>}
    </form>}
   </>}
   {loading&&!actualError&&<p role="status" className="mini-state">{t("loading")}</p>}
   {actualError&&<div role="alert" className="mini-state"><p>{t(errorKeys[actualError]??"unavailable")}</p>{["rate","unavailable","page_disabled"].includes(actualError)&&app&&<button className="mini-primary" onClick={refresh}>{t("refresh")}</button>}</div>}
   {data&&!detail&&!data.rows.length&&<p className="mini-state">{t(data.catalogClosed?"offchainClosed":browsing?activeCatalogFilter?"noMatches":"empty":filters.query||filters.category!=="all"?"noMatches":"empty")}</p>}
   {data&&!detail&&data.rows.length>0&&<div className="mini-list">
    <div className="mini-list-head"><span>{t("assetColumn")}</span><span>{t(amountKey)}</span><span aria-hidden="true"/></div>
    {data.rows.map(row=><button type="button" key={row.id} className="mini-row" onClick={()=>{if(accountReady&&(page==="assets"||page==="store")){openAccount("asset",row.id);return}setDetail(row);window.scrollTo({top:0,behavior:"auto"})}}>
     <span className="mini-asset"><strong dir="auto">{row.name}</strong><span className="mini-meta"><span className="mini-category">{label(lang,row.category)}</span><span className="mini-status" data-tone={statusTone(row.status)}>{label(lang,row.status)}{row.side?" · "+label(lang,row.side):""}</span></span></span>
     <span className="mini-value">{row.amount?<strong dir="ltr">{row.amount} GRAM</strong>:<span>{t("priceNotSet")}</span>}{row.ends&&<small>{fmtTime(row.ends,lang)}</small>}</span><span className="mini-chevron" aria-hidden="true">›</span>
    </button>)}
   </div>}
   {detail&&data&&detailSource&&detailBusy&&<p role="status" className="mini-state">{t("loading")}</p>}
   {detail&&data&&detailSource&&detailError&&<p role="alert" className="mini-state">{t(errorKeys[detailError]??"unavailable")}</p>}
   {detail&&data&&detailSource&&currentDetail&&!currentDetail.row&&<p role="status" className="mini-state">{t(currentDetail.state==="closed"?"offchainClosed":"detailMissing")}</p>}
   {detail&&data&&displayedDetail&&<article className="mini-detail">
    <div className="mini-detail-title"><span className="mini-category">{label(lang,displayedDetail.category)}</span><h1 dir="auto">{displayedDetail.name}</h1><span className="mini-status" data-tone={statusTone(displayedDetail.status)}>{label(lang,displayedDetail.status)}{displayedDetail.side?" · "+label(lang,displayedDetail.side):""}</span></div>
    <dl><div><dt>{t(amountKey)}</dt><dd>{displayedDetail.amount?<span dir="ltr">{displayedDetail.amount} GRAM</span>:t("priceNotSet")}</dd></div>
    {displayedDetail.updated&&<div><dt>{t("updated")}</dt><dd>{fmtTime(displayedDetail.updated,lang)}</dd></div>}
    {displayedDetail.ends&&<div><dt>{t("ends")}</dt><dd>{fmtTime(displayedDetail.ends,lang)}</dd></div>}</dl>
    {currentDetail&&detailSource==="product"&&page==="marketplace"&&currentDetail.state==="available"&&currentDetail.row&&data&&!detailBusy&&<PublicShare key={currentDetail.row.id} ctx={{endpoint,apiKey:key,initData:init.current,expiresAt:data.expiresAt,page}} lang={lang} item={currentDetail.row.id} openTelegramLink={app?.openTelegramLink?(url=>app.openTelegramLink?.(url)):undefined}/>}
    {currentDetail&&detailSource&&!detailBusy&&<div className="mini-detail-actions">
     {currentDetail.state==="order"?<><p className="mini-hint">{t("orderProgress")}</p><button className="mini-primary" onClick={continueDetail}>{t("openOrderWebsite")}</button></>:<>
      {currentDetail.state==="available"&&<>{currentDetail.kind==="precheck"?<><p role="status" className="mini-hint">{t("listingVerified")} {t("websiteCheck")}</p><button className="mini-primary" onClick={continueDetail}>{t("continueWebsite")}</button></>:<button className="mini-primary" onClick={()=>runDetail("precheck")}>{t(detailSource==="auction"?"bidCheck":"listingCheck")}</button>}</>}
      {currentDetail.state==="self"&&<p className="mini-hint">{t("selfListing")}</p>}
      {currentDetail.state==="reserved"&&<p className="mini-hint">{t("reservedListing")}</p>}
      {typeof currentDetail.watchEnabled==="boolean"&&<><p className="mini-hint">{t("watchConsent")}</p><button className="mini-plain" aria-pressed={currentDetail.watchEnabled} onClick={()=>runDetail(currentDetail.watchEnabled?"watch_off":"watch_on")}>{t(currentDetail.watchEnabled?"watchOff":"watchOn")}</button>
       {currentDetail.watchResult!==null&&<p role="status" className="mini-hint">{t(currentDetail.watchResult?currentDetail.watchEnabled?"watchSaved":"watchStopped":"watchRejected")}</p>}</>}
     </>}
    </div>}
   </article>}
   {data&&!detail&&(offset>0||data.more)&&<div className="mini-pagination"><button className="mini-plain" disabled={offset===0} onClick={()=>move(offset-20)}>{t("previous")}</button><span>{offset/20+1}</span><button className="mini-plain" disabled={!data.more} onClick={()=>move(offset+20)}>{t("next")}</button></div>}
   </>}
  </section>
 </main>
}
createRoot(document.getElementById("mini-app-root")!).render(<MiniApp/>)

