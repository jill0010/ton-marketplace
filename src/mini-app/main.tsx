import {useEffect,useRef,useState} from "react"
import {createRoot} from "react-dom/client"
import {pages,isPage,isLocale,tr,label,hints,errorKeys,type Page,type Locale} from "./copy"
import "./style.css"

type Row={id:string;name:string;status:string;category?:string;amount?:string;side?:string;updated?:string;ends?:string}
type Data={page:Page;pages:Page[];language:Locale;expiresAt:number;rows:Row[];more:boolean}
type TelegramApp={initData:string;ready:()=>void;expand?:()=>void;close:()=>void;BackButton?:{show:()=>void;hide:()=>void;onClick:(f:()=>void)=>void;offClick:(f:()=>void)=>void}}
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
 const [lang,setLang]=useState<Locale>("en")
 const [allowed,setAllowed]=useState<Page[]>([])
 const [data,setData]=useState<Data|null>(null)
 const [detail,setDetail]=useState<Row|null>(null)
 const [error,setError]=useState("")
 const [busy,setBusy]=useState(false)
 const [retry,setRetry]=useState(0)
 const expiry=useRef(0)
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 useEffect(()=>{document.documentElement.lang=lang;document.documentElement.dir=lang==="ar"?"rtl":"ltr"},[lang])
 const selectPage=(next:Page)=>{if(page===next&&offset===0&&!detail)return;setDetail(null);setData(null);setError("");setPage(next);setOffset(0);history.replaceState(null,"",location.pathname+"?page="+next)}
 useEffect(()=>{
  if(boot||!app)return
  if(!key||location.origin!=="https://freegment.com"){setError("unavailable");return}
  if(!init.current||expiry.current&&Date.now()>=expiry.current*1000){setData(null);setError("identity");return}
  const controller=new AbortController();let live=true
  setData(null);setDetail(null);setBusy(true);setError("")
  const timeout=window.setTimeout(()=>controller.abort(),12000)
  void (async()=>{
   try{
    const res=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:key},body:JSON.stringify({initData:init.current,page,offset}),signal:controller.signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
    const payload=await res.json()
    if(!live)return
    if(!res.ok){if(Array.isArray(payload.pages))setAllowed(payload.pages.filter(isPage));setError(typeof payload.error==="string"&&Object.hasOwn(errorKeys,payload.error)?payload.error:"unavailable");return}
    if(payload.page!==page||!Array.isArray(payload.pages)||!Array.isArray(payload.rows)||!isLocale(payload.language)||!Number.isSafeInteger(payload.expiresAt)||payload.expiresAt*1000<=Date.now()||typeof payload.more!=="boolean"){setError("identity");return}
    expiry.current=payload.expiresAt;setLang(payload.language);setAllowed(payload.pages.filter(isPage));setData(payload as Data)
   }catch{if(live)setError("unavailable")}finally{clearTimeout(timeout);if(live)setBusy(false)}
  })()
  return()=>{live=false;controller.abort();clearTimeout(timeout)}
 },[app,boot,init,page,offset,retry])
 // Hide every private row at expiry even when there is no further network request.
 useEffect(()=>{
  if(!data)return
  const expire=()=>{if(Date.now()>=data.expiresAt*1000){setData(null);setDetail(null);setError("identity")}}
  const timeout=window.setTimeout(expire,Math.max(0,data.expiresAt*1000-Date.now()))
  document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[data])
 useEffect(()=>{
  const button=app?.BackButton;if(!button)return
  const back=()=>setDetail(null)
  if(detail){button.show();button.onClick(back)}else button.hide()
  return()=>{button.offClick(back);button.hide()}
 },[app,detail])
 const actualError=boot?"":!app?"openTelegram":error
 const visible=allowed.length?pages.filter(p=>allowed.includes(p)):[]
 const loading=boot||busy||!!app&&!data&&!actualError
 const move=(to:number)=>{setData(null);setDetail(null);setOffset(to);window.scrollTo({top:0,behavior:"auto"})}
 const refresh=()=>{setDetail(null);setData(null);setError("");setRetry(x=>x+1)}
 return <main className="mini-shell">
  <header className="mini-header"><div className="mini-brand"><span className="mini-logo" aria-hidden="true">F</span><strong>Freegment</strong></div>{app&&<button className="mini-plain" onClick={()=>app.close()}>{t("close")}</button>}</header>
  {visible.length>0&&<nav className="mini-nav" aria-label="Freegment">{visible.map(p=><button key={p} aria-current={page===p?"page":undefined} onClick={()=>selectPage(p)}>{t(p)}</button>)}</nav>}
  <section aria-label={t(page)} className="mini-body">
   <div className="mini-heading"><div>{detail&&<button className="mini-plain mini-back" onClick={()=>setDetail(null)}>‹ {t("back")}</button>}<h1>{detail?t("details"):t(page)}</h1></div>{data&&!detail&&<button className="mini-plain" onClick={refresh}>{t("refresh")}</button>}</div>
   {!detail&&<p className="mini-hint">{t(hints[page])}</p>}
   {loading&&!actualError&&<p role="status" className="mini-state">{t("loading")}</p>}
   {actualError&&<div role="alert" className="mini-state"><p>{t(errorKeys[actualError]??"unavailable")}</p>{["rate","unavailable","page_disabled"].includes(actualError)&&app&&<button className="mini-primary" onClick={refresh}>{t("refresh")}</button>}</div>}
   {data&&!detail&&!data.rows.length&&<p className="mini-state">{t("empty")}</p>}
   {data&&!detail&&<div className="mini-list">{data.rows.map(row=><button type="button" key={row.id} className="mini-row" onClick={()=>setDetail(row)}>
    <div className="mini-asset"><span className="mini-category">{label(lang,row.category)}</span><strong dir="auto">{row.name}</strong><span className="mini-status">{label(lang,row.status)}{row.side?" · "+label(lang,row.side):""}</span></div>
    <div className="mini-value">{row.amount?<strong dir="ltr">{row.amount} GRAM</strong>:<span>{t("priceNotSet")}</span>}{row.ends&&<small>{fmtTime(row.ends,lang)}</small>}<span className="mini-chevron" aria-hidden="true">›</span></div>
   </button>)}</div>}
   {detail&&data&&<article className="mini-detail"><span className="mini-category">{label(lang,detail.category)}</span><h2 dir="auto">{detail.name}</h2><dl>
    <div><dt>{t("amount")}</dt><dd>{detail.amount?<span dir="ltr">{detail.amount} GRAM</span>:t("priceNotSet")}</dd></div>
    <div><dt>{t("status")}</dt><dd>{label(lang,detail.status)}{detail.side?" · "+label(lang,detail.side):""}</dd></div>
    {detail.updated&&<div><dt>{t("updated")}</dt><dd>{fmtTime(detail.updated,lang)}</dd></div>}
    {detail.ends&&<div><dt>{t("ends")}</dt><dd>{fmtTime(detail.ends,lang)}</dd></div>}
   </dl></article>}
   {data&&!detail&&(offset>0||data.more)&&<div className="mini-pagination"><button className="mini-plain" disabled={offset===0} onClick={()=>move(offset-20)}>{t("previous")}</button><span>{offset/20+1}</span><button className="mini-plain" disabled={!data.more} onClick={()=>move(offset+20)}>{t("next")}</button></div>}
  </section>
 </main>
}
createRoot(document.getElementById("mini-app-root")!).render(<MiniApp/>)
