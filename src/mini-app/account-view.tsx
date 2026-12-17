import {Component,lazy,Suspense,useEffect,useState,type ReactNode} from "react"
import {tr,label,isLocale,type Locale,type Page} from "./copy"
import LinkedAssets from "./linked-assets"
import Subscriptions from "./subscriptions"
import SupportPanel from "./support"
import {LanguageSettings} from "./experience"
import InvitePanel from "./invite"
import AdsView from "./ads-view"
import {walletRequest,walletIsVerified,shortWallet,type WalletStatus} from "./wallet-api"
const WalletView=lazy(()=>import("./wallet-view"))
export type AccountView="summary"|"earnings"|"asset"|"ads"|"wallet"|"manage"|"subscriptions"|"support"|"language"
export type AccountSelection={view:AccountView;item:string|null}
type Row={id:string;name:string;status:string;category?:string;amount?:string;updated?:string}
type Payload={accountRequest:{view:string;item:string|null};account:unknown;rows:Row[];expiresAt:number;language:Locale}
const nano=(x:string)=>{const d=x.padStart(10,"0");return d.slice(0,-9)+"."+d.slice(-9).replace(/0+$/,"")}
const displayNano=(x:string)=>nano(x).replace(/\.$/,"")
const numeric=(x:unknown):x is string=>typeof x==="string"&&/^[0-9]{1,40}$/.test(x)
type Site="telegram"|"ads"|"earnings"|"wallet"|"assets"|"store"
type Props={selection:AccountSelection;page:Page;lang:Locale;endpoint:string;apiKey:string;initData:string;expiresAt:number;allowed:Page[];onBack:()=>void;onWallet:()=>void;onSite:(site:Site)=>void;onInvalid:()=>void;onTransportChange:(address:string|null)=>void;onLanguage:(v:Locale)=>void;openTelegramLink?:(url:string)=>void}
class WalletBoundary extends Component<{fallback:ReactNode;children:ReactNode},{failed:boolean}>{
 state={failed:false}
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?this.props.fallback:this.props.children}
}
export default function AccountPanel({selection,page,lang,endpoint,apiKey,initData,expiresAt,allowed,onBack,onWallet,onSite,onInvalid,onTransportChange,onLanguage,openTelegramLink}:Props){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [data,setData]=useState<Payload|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0)
 const {view,item}=selection,requestView=view==="manage"?"summary":view,remote=view==="summary"||view==="earnings"||view==="asset"||view==="manage"
 const ctx={endpoint,apiKey,initData,expiresAt,page}
 const [walletStatus,setWalletStatus]=useState<WalletStatus|null>(null)
 useEffect(()=>{if(!(view==="manage"||view==="summary"||view==="asset"))return;let live=true;void walletRequest(ctx,"status").then(v=>{if(live)setWalletStatus(v)}).catch(()=>{});return()=>{live=false}},[view,endpoint,apiKey,initData,expiresAt,page])
 useEffect(()=>{if(!walletStatus?.proofExpiresAt)return;const timeout=window.setTimeout(()=>setWalletStatus(null),Math.max(0,walletStatus.proofExpiresAt*1000-Date.now()));return()=>clearTimeout(timeout)},[walletStatus])
 useEffect(()=>{
  setData(null);setError(false);if(!remote)return
  if(!initData||!apiKey||Date.now()>=expiresAt*1000){onInvalid();return}
  let live=true;const c=new AbortController();setBusy(true);const timeout=window.setTimeout(()=>c.abort(),12000)
  void (async()=>{
   try{
    const r=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:apiKey},body:JSON.stringify({initData,page,offset:0,account:{view:requestView,item}}),signal:c.signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
    const p=await r.json();if(!live)return
    if(!r.ok){if(["identity","disabled","page_disabled"].includes(p.error))onInvalid();else setError(true);return}
    if(p.accountActions!==true||p.page!==page||p.accountRequest?.view!==requestView||p.accountRequest?.item!==item||!Array.isArray(p.rows)||!isLocale(p.language)||!Number.isSafeInteger(p.expiresAt)||p.expiresAt*1000<=Date.now()){setError(true);return}
    if(view==="asset"&&(p.rows.length>1||p.rows[0]&&p.rows[0].id!==item)||view!=="asset"&&p.rows.length){setError(true);return}
    setData(p)
   }catch{if(live)setError(true)}finally{clearTimeout(timeout);if(live)setBusy(false)}
  })()
  return()=>{live=false;c.abort();clearTimeout(timeout)}
 },[view,item,page,initData,expiresAt,endpoint,apiKey,refresh,remote,requestView])
 // A short-lived financial read is a snapshot, never a persistent wallet session.
 useEffect(()=>{if(view!=="earnings"||!data)return;const deadline=Math.min(Date.now()+30000,data.expiresAt*1000);const expire=()=>{if(Date.now()>=deadline)setData(null)};const timeout=window.setTimeout(expire,Math.max(0,deadline-Date.now()));document.addEventListener("visibilitychange",expire);return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}},[view,data])
 const obj=data?.account&&typeof data.account==="object"?data.account as Record<string,unknown>:null
 const profile=obj?.profile&&typeof obj.profile==="object"?obj.profile as Record<string,unknown>:null
 const own=data?.rows[0]
 const rewards=obj?.authorized===true&&numeric(obj.availableNano)&&numeric(obj.lockedNano)&&numeric(obj.adsCreditedNano)?{available:obj.availableNano,locked:obj.lockedNano,ads:obj.adsCreditedNano}:null
 const title=view==="language"?"languageSettings":view==="support"?"customerSupport":view==="subscriptions"?"mySubscriptions":view==="summary"?"accountProfile":view==="earnings"?"myEarnings":view==="ads"?"adsManager":view==="wallet"?"connectWallet":view==="manage"?(page==="store"?"manageStore":"manageAssets"):"details"
 const count=(k:"registered"|"priced")=>{const value=obj?.[k];return typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?String(value):"—"}
 return <>
  <div className="mini-detail-toolbar"><button className="mini-plain" onClick={onBack}>‹ {t("back")}</button>{remote&&<button className="mini-plain" disabled={busy} onClick={()=>setRefresh(x=>x+1)}>{t("refresh")}</button>}</div>
  <div className="mini-heading"><h1>{t(title)}</h1></div>
  {busy&&<p role="status" className="mini-state">{t("loading")}</p>}
  {error&&<p role="alert" className="mini-state">{t("unavailable")}</p>}
  {(view==="summary"||view==="manage")&&obj&&<article className="mini-detail mini-account-card"><div className="mini-detail-title"><strong dir="auto">{typeof profile?.displayName==="string"?profile.displayName:t("telegramVerified")}</strong>{typeof profile?.username==="string"&&<span dir="ltr">@{profile.username}</span>}<span className="mini-hint">{t("telegramVerified")}</span></div><dl>
   {allowed.includes("assets")&&<div><dt>{t("registeredAssets")}</dt><dd>{count("registered")}</dd></div>}
   {allowed.includes("store")&&<div><dt>{t("pricedAssets")}</dt><dd>{count("priced")}</dd></div>}
  </dl><div className="mini-detail-actions"><p className="mini-hint">{t("websiteManageHint")}</p>{walletStatus&&<><p className="mini-hint">{walletIsVerified(walletStatus)&&walletStatus.wallet?t("walletIdentityVerified")+" "+shortWallet(walletStatus.wallet):t("manageProofHint")}</p><button className="mini-plain" onClick={onWallet}>{t(walletIsVerified(walletStatus)?"manageWallet":"verifyWalletIdentity")}</button></>}{view==="summary"&&<button className="mini-plain" onClick={()=>onSite("telegram")}>{t("telegramLogin")}</button>}{(page==="store"?allowed.includes("store"):allowed.includes("assets"))&&<button className="mini-primary" onClick={()=>onSite(page==="store"?"store":"assets")}>{t(page==="store"?"manageStore":"manageAssets")}</button>}</div></article>}
  {view==="manage"&&page==="assets"&&obj&&<LinkedAssets ctx={ctx} lang={lang} onWallet={onWallet} onWebsite={()=>onSite("assets")}/>}
  {view==="asset"&&data&&!own&&<p className="mini-state">{t("detailMissing")}</p>}
  {view==="asset"&&own&&<article className="mini-detail mini-account-card"><div className="mini-detail-title"><span>{label(lang,own.category)}</span><h1 dir="auto">{own.name}</h1><span className="mini-status">{label(lang,own.status)}</span></div><dl><div><dt>{t("amount")}</dt><dd dir="ltr">{own.amount?own.amount+" GRAM":t("priceNotSet")}</dd></div>{own.updated&&!Number.isNaN(Date.parse(own.updated))&&<div><dt>{t("updated")}</dt><dd>{new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short"}).format(new Date(own.updated))}</dd></div>}</dl><div className="mini-detail-actions"><p className="mini-hint">{t("websiteManageHint")}</p>{walletStatus&&!walletIsVerified(walletStatus)&&<button className="mini-plain" onClick={onWallet}>{t("verifyWalletIdentity")}</button>}<button className="mini-primary" onClick={()=>onSite(page==="store"?"store":"assets")}>{t(page==="store"?"manageStore":"manageAssets")}</button></div></article>}
  {view==="earnings"&&<article className="mini-detail mini-account-card">{rewards?<><dl><div><dt>{t("availableRewards")}</dt><dd dir="ltr">{displayNano(rewards.available)} TON</dd></div><div><dt>{t("lockedRewards")}</dt><dd dir="ltr">{displayNano(rewards.locked)} TON</dd></div><div><dt>{t("lifetimeAdsRewards")}</dt><dd>{displayNano(rewards.ads)} TON</dd></div></dl><p className="mini-hint">{t("snapshotHint")}</p></>:<p className="mini-hint">{data&&!obj?.authorized?t("earningsConsentHint"):t("snapshotHint")}</p>}<button className="mini-primary mini-wallet-link" onClick={()=>onSite("earnings")}>{t("websiteEarnings")}</button></article>}
  {view==="earnings"&&<InvitePanel ctx={ctx} lang={lang} openTelegramLink={openTelegramLink}/>}
  {view==="subscriptions"&&<Subscriptions ctx={ctx} lang={lang} onInvalid={onInvalid}/>}
  {view==="support"&&<SupportPanel ctx={ctx} lang={lang} onInvalid={onInvalid}/>}
  {view==="language"&&<LanguageSettings ctx={ctx} lang={lang} onLanguage={onLanguage} onInvalid={onInvalid}/>}
  {view==="ads"&&<AdsView lang={lang} ctx={ctx} onWallet={onWallet} onSite={()=>onSite("ads")}/>}
  {view==="wallet"&&<WalletBoundary fallback={<article className="mini-detail mini-account-card"><p role="alert">{t("walletUnavailable")}</p><button className="mini-primary" onClick={()=>onSite("wallet")}>{t("websiteWallet")}</button></article>}><Suspense fallback={<p className="mini-state">{t("loading")}</p>}><WalletView lang={lang} ctx={ctx} onTransportChange={onTransportChange} onWebsite={()=>onSite("wallet")}/></Suspense></WalletBoundary>}
 </>
}

