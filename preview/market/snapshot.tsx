import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react"
import {Link,useNavigate} from "react-router-dom"
import {useLanguage} from "../../src/lib/useLanguage"
import {WalletNavigation} from "../../src/components/WalletNavigation"
import {catalogView,gram,type Catalog,type OrderSummary} from "../../src/lib/unified-storefront"
import {TelegramConnectIcon,telegramConnect,tonConnect} from "../../src/components/FragmentConnectStyle"

declare const SNAPSHOT:{catalog:Catalog & {now:number};orders:OrderSummary[]
  previews:Record<string,{version:number;totalNano:string;extraNano:string;reference:string}>}
export const {catalog,orders,previews}=SNAPSHOT
export const views=catalogView(catalog,catalog.now,"all","","default")
const publicPeers=views.filter(({row,nano})=>nano!==null && ["bot","channel","group"].includes(row.kind))
export const peers=publicPeers.map(({row,nano},i)=>{
  const customer=row.productId.startsWith("peer_")
  const username=customer?row.description.replace(/^@/,""):"sample_"+row.kind+"_"+i
  return {source:customer?"customer":"manual",...(customer?{chat_id:"-"+(500+i)}:{}),
    chat_type:row.kind==="group"?"supergroup":row.kind,username,title:row.title,
    price_nano:String(nano),checked_at:new Date(row.listedAt*1000).toISOString(),
    reserved:false,ownership_verified:row.state==="listed"}
})
export function peerId(index:number){
  return publicPeers[index]?.row.productId
}
// Fixed Unix seconds from the offline service fixture, keyed to customer
// samples only. No official deadline, fabricated auction or runtime extension.
const demoEnds:Readonly<Record<string,number>>={
  peer_6:1798537380,
  "00000000-0000-4000-8000-000000000012":1797960300,
  "00000000-0000-4000-8000-000000000002":1797940980,
  "00000000-0000-4000-8000-000000000003":1798041600
}
export const market:import("../../src/lib/market-filters").MarketSnapshot={
  now:catalog.now,
  ordered:views.map(({row,nano})=>{
    const peer=peers[publicPeers.findIndex(x=>x.row.productId===row.productId)]
    return {key:peer?.username??row.productId,listedAt:row.listedAt,price:nano,endsAt:demoEnds[row.productId],
      category:row.kind==="phone_number"?"number":row.kind==="username"||row.kind==="gift"?row.kind:"offchain",
      number:row.kind==="phone_number"?row.title:undefined,
      status:row.state==="listed"?"sale":"display"}
  })
}
// Only the HomePage display fields are projected. Never invent a payment route.
const products=views.flatMap(({row,nano,anchor})=>{
  if(nano===null||row.state!=="listed"||!["phone_number","username","gift"].includes(row.kind))return []
  return [{id:row.productId,title:row.title,type:row.kind==="phone_number"?"number":row.kind,
    subtitle:row.description,priceTonExact:gram(nano),createdAt:new Date(row.listedAt*1000).toISOString(),
    status:"listed",listingMode:"sale",currency:"GRAM",imageUrl:null,
    productMetadata:anchor?{chain_version:"v4-mainnet",v4_anchor_micros:row.priceUnits}:{}}]
})
export const getCachedListedProducts=()=>products
export const getListedProducts=async()=>products

// Build-only substitutes for the original clients. Reject every other operation.
export const supabase={
  rpc:async()=>({data:null,error:true}),
  functions:{invoke:async(name:string,{body}:{body:Record<string,unknown>})=>{
    if(name==="v4-offchain-catalog"&&body.unified===true && body.kind==="all" &&
       body.query===""&&body.offset===0 && peers.length<50)
      return {data:{success:true,available:true,unified:true,total:peers.length,matched:peers.length,items:peers}}
    if(name==="marketplace-v2-state"&&body.action==="v4-unified-rate"&&catalog.rate)
      return {data:{success:true,chain_version:"v4-mainnet",network_global_id:-239,
        rate_micros:catalog.rate.micros,expires_at:Math.floor(Date.now()/1000)+65}}
    throw Error("Offline fixture only")
  }}
}
// The real scheduler receives a free mobile-only sample. No campaign or click service.
export const adsCall=async({action,language}:{action:string;language:string})=>{
  if(action==="display"){
    const captions:Record<string,string>={
      en:"About the marketplace",zh:"了解商城","zh-TW":"瞭解商城",ru:"О маркетплейсе",
      fr:"À propos du marché",ja:"マーケットについて",ar:"عن السوق",es:"Sobre el mercado"
    }
    return {items:[{id:"sample-mobile",placement:"mobile",kind:"free",sort_order:0,ends_at:null,
      title:"Freegment",description:captions[language]??captions.en,target_url:"/about"}]}
  }
  throw Error("Ads offline")
}
export const guestAdsCall=adsCall
// No matching official files in this offline catalog. Never request CDN media.
export const giftAnimationUrl=()=>null
export const GiftDetailMedia=()=>null
export const useVerifiedTonWallet=()=>({isWalletVerified:false})

// Presentation state scoped to the offline file. Never passed to the wallet or ad providers.
const Accounts=createContext<{ton:boolean;telegram:boolean;wallet:(v:boolean)=>void;login:(v:boolean)=>void}|null>(null)
export function useDemoAccount(){return useContext(Accounts)!}
export function DemoAccounts({children}:{children:ReactNode}){
  const [ton,wallet]=useState(false)
  const [telegram,login]=useState(false)
  useEffect(()=>{
    if(window.parent===window)return
    const choose=(e:MessageEvent)=>{
      if(e.source!==window.parent||e.data?.kind!=="review-accounts")return
      const state=e.data.state
      if(!["guest","ton","telegram","both"].includes(state))return
      wallet(state==="ton"||state==="both")
      login(state==="telegram"||state==="both")
    }
    window.addEventListener("message",choose)
    return ()=>window.removeEventListener("message",choose)
  },[])
  useEffect(()=>{
    if(window.parent!==window)window.parent.postMessage({kind:"review-selection",state:ton?(telegram?"both":"ton"):(telegram?"telegram":"guest")},"*")
  },[ton,telegram])
  return <Accounts.Provider value={{ton,wallet,telegram,login}}>{children}</Accounts.Provider>
}
function DemoTelegramMenu(){
  const {login}=useContext(Accounts)!
  const {t}=useLanguage()
  const [open,setOpen]=useState(false)
  return <>
    <button type="button" className={telegramConnect+" telegram-account-trigger"} aria-expanded={open}
      onClick={()=>setOpen(!open)} onBlur={event=>{if(!event.currentTarget.parentElement?.contains(event.relatedTarget))setOpen(false)}}>
      <TelegramConnectIcon/>@demo · Telegram
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 10l5-5 5 5" stroke="currentColor" fill="none"/></svg>
    </button>
    {open&&<div id="telegram-account-menu" className="absolute end-0 z-50 grid w-56 rounded-lg bg-[#2d3948] p-1.5 text-sm shadow-xl">
      <Link to="/offchain" className="p-3" onClick={()=>setOpen(false)}>{t("My Usernames","我的用户名")}</Link>
      <Link to="/telegram-login" className="p-3" onClick={()=>setOpen(false)}>{t("Telegram profile","Telegram 个人资料")}</Link>
      <button type="button" className="p-3 text-start" onClick={()=>login(false)}>{t("Log out of Telegram","退出 Telegram 登录")}</button>
    </div>}
  </>
}
export function ConnectTelegramButton(){
  const inline=window.matchMedia("(max-width: 767px)").matches
  const {telegram,login}=useContext(Accounts)!
  const {t}=useLanguage()
  return <div className="relative">
    {telegram&&inline?<DemoTelegramMenu/>:telegram?<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <Link to="/telegram-login" className={telegramConnect}><TelegramConnectIcon/>@demo</Link>
      <button type="button" className="text-sky-300" onClick={()=>login(false)}>{t("Log out of Telegram","退出 Telegram")}</button>
    </div>:<button type="button" className={telegramConnect+" md:opacity-60"} translate="no" onClick={()=>login(true)}>
      <TelegramConnectIcon/><span>Connect Telegram</span></button>}
  </div>
}
export function ConnectTonButton({inline=false}:{inline?:boolean}){
  const {ton,wallet}=useContext(Accounts)!
  const {t}=useLanguage()
  const go=useNavigate()
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!open)return
    const outside=(e:Event)=>{if(!root.current?.contains(e.target as Node))setOpen(false)}
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setOpen(false)}
    document.addEventListener("pointerdown",outside)
    document.addEventListener("keydown",escape)
    return ()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape)}
  },[open])
  const links=<WalletNavigation inline={inline} onChoose={item=>{
    setOpen(false)
    if(item.action==="logout")wallet(false)
    else if(item.path)go(item.path)
  }}/>
  if(inline&&ton)return <div className="wallet-panel">
    <bdi dir="ltr">Freegment · DEMO</bdi><span>{t("Demo TON wallet","模拟 TON 钱包")}</span>{links}
  </div>
  return <div ref={root} className="relative">
    <button type="button" className={tonConnect+(ton?"":" md:opacity-60")} aria-expanded={ton?open:undefined}
      onClick={()=>{if(ton)setOpen(!open);else{wallet(true);setOpen(!inline)}}}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 5.2h17L12 20.3 3.5 5.2Z"/><path d="M12 5.2v15.1"/>
      </svg><span translate="no">{ton?"TON · DEMO":"Connect TON"}</span>
    </button>
    {ton&&open&&links}
  </div>
}
