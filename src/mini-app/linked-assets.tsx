import {useEffect,useRef,useState} from "react"
import {tr,label,type Locale} from "./copy"
import type {WalletContext} from "./wallet-api"
import {LinkedAssetRefresh} from "./linked-assets-refresh"
type Account={key:number;current:boolean;username:string|null;name:string|null}
type Asset={key:number;name:string;category:string;status:string;priceNano:string|null}
type Result={assetManagement:true;state:"verify"|"link"|"ready";expiresAt:number;proofExpiresAt?:number;importAllowed?:boolean;accounts?:Account[];assets?:Asset[];moreAccounts?:boolean;moreAssets?:boolean}
const botImport="https://t.me/FgmtBot?start=import_assets"
const price=(v:string)=>{const d=v.padStart(10,"0");const fraction=d.slice(-9).replace(/0+$/,"");return d.slice(0,-9)+(fraction?"."+fraction:"")+" GRAM"}
const valid=(p:Result,expiresAt:number)=>{
 if(!p||p.assetManagement!==true||!["verify","link","ready"].includes(p.state)||!Number.isSafeInteger(p.expiresAt)||p.expiresAt>expiresAt||p.expiresAt*1000<=Date.now())return false
 if(p.state!=="ready")return !p.accounts&&!p.assets&&!p.importAllowed
 const a=p.accounts,b=p.assets
 if(!Number.isSafeInteger(p.proofExpiresAt)||(p.proofExpiresAt??0)>p.expiresAt||(p.proofExpiresAt??0)*1000<=Date.now()||!Array.isArray(a)||a.length<1||a.length>50||!Array.isArray(b)||b.length>200||typeof p.importAllowed!=="boolean"||typeof p.moreAccounts!=="boolean"||typeof p.moreAssets!=="boolean")return false
 const str=(s:unknown,n:number)=>s===null||typeof s==="string"&&s.length<=n
 if(!a.every(x=>x&&Number.isSafeInteger(x.key)&&x.key>=1&&x.key<=50&&typeof x.current==="boolean"&&str(x.username,64)&&str(x.name,100))||a.filter(x=>x.current).length!==1)return false
 const keys=new Set(a.map(x=>x.key))
 return keys.size===a.length&&b.every(x=>x&&keys.has(x.key)&&typeof x.name==="string"&&/^@[A-Za-z0-9_]{1,64}$/.test(x.name)&&["channel","supergroup"].includes(x.category)&&typeof x.status==="string"&&x.status.length<=40&&(x.priceNano===null||typeof x.priceNano==="string"&&/^\d{1,40}$/.test(x.priceNano)))
}
export default function LinkedAssets({ctx,lang,onWallet,onWebsite}:{ctx:WalletContext;lang:Locale;onWallet:()=>void;onWebsite:()=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false),[selected,setSelected]=useState(0)
 const lease=useRef<LinkedAssetRefresh<Result>|null>(null),selection=useRef<Account|null>(null)
 const [expired,setExpired]=useState(false)
 const sameAccount=(a:Account,b:Account)=>a.key===b.key&&a.current===b.current&&a.username===b.username&&a.name===b.name
 useEffect(()=>{
  setData(null);setBusy(false);setError(false);setExpired(false);setSelected(0);selection.current=null
  const refresh=new LinkedAssetRefresh<Result>({
   now:Date.now,schedule:(fn,ms)=>window.setTimeout(fn,ms),cancel:id=>window.clearTimeout(id),
   request:async signal=>{
    if(!ctx.initData||!ctx.apiKey||Date.now()>=ctx.expiresAt*1000)throw Error("Expired")
    const c=new AbortController(),abort=()=>c.abort();signal.addEventListener("abort",abort,{once:true})
    if(signal.aborted)c.abort()
    const timer=window.setTimeout(abort,12000)
    try{
     const r=await fetch(ctx.endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:ctx.apiKey},body:JSON.stringify({initData:ctx.initData,page:"assets",offset:0,assetManagement:"read"}),signal:c.signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
     const p=await r.json() as Result
     if(!r.ok||!valid(p,ctx.expiresAt))throw Error("unavailable")
     return p
    }finally{clearTimeout(timer);signal.removeEventListener("abort",abort)}
   },
   publish:p=>{
    setData(p)
    if(p?.state==="ready"){
     const old=selection.current,match=old?p.accounts?.find(a=>sameAccount(a,old)):undefined
     selection.current=match??null;setSelected(match?.key??0);setExpired(false)
    }else if(p){selection.current=null;setSelected(0);setExpired(false)}
   },
   busy:setBusy,error:setError,expired:()=>{setExpired(true);selection.current=null;setSelected(0)}
  })
  lease.current=refresh
  const hide=()=>{selection.current=null;setSelected(0);refresh.pause()},show=()=>{if(document.visibilityState!=="hidden")refresh.resume()}
  const visibility=()=>{if(document.visibilityState==="hidden")hide();else show()}
  const app=(window as Window&{Telegram?:{WebApp?:{onEvent?:(name:string,fn:()=>void)=>void;offEvent?:(name:string,fn:()=>void)=>void}}}).Telegram?.WebApp
  if(document.visibilityState==="hidden")hide()
  window.addEventListener("pagehide",hide);window.addEventListener("pageshow",show);document.addEventListener("visibilitychange",visibility)
  try{app?.onEvent?.("deactivated",hide);app?.onEvent?.("activated",show)}catch{}
  return()=>{lease.current=null;refresh.stop();window.removeEventListener("pagehide",hide);window.removeEventListener("pageshow",show);document.removeEventListener("visibilitychange",visibility);try{app?.offEvent?.("deactivated",hide);app?.offEvent?.("activated",show)}catch{}}
 },[ctx.initData,ctx.expiresAt,ctx.endpoint,ctx.apiKey,ctx.page])
 const read=()=>{setExpired(false);if(document.visibilityState!=="hidden")lease.current?.resume();lease.current?.start()}
 const openBot=()=>{
  if(!data?.importAllowed||!lease.current?.fresh())return
  selection.current=null;setSelected(0);lease.current.pause()
  const app=(window as Window&{Telegram?:{WebApp?:{openTelegramLink?:(url:string)=>void;openLink?:(url:string)=>void}}}).Telegram?.WebApp
  if(app?.openTelegramLink)app.openTelegramLink(botImport);else if(app?.openLink)app.openLink(botImport);else window.open(botImport,"_blank","noopener,noreferrer")
 }
 const accounts=data?.accounts??[],assets=(data?.assets??[]).filter(a=>selected===0||a.key===selected)
 const accountName=(a:Account)=>[a.username?"@"+a.username:a.name||String(a.key),a.current?t("currentAccount"):""].filter(Boolean).join(" · ")
 return <article className="mini-detail mini-account-card">
  <div className="mini-detail-title"><strong>{t("linkedAccounts")}</strong></div>
  <div className="mini-detail-actions">
   <button className="mini-plain" disabled={busy} onClick={()=>void read()}>{t("readLinkedAssets")}</button>
   {busy&&!data&&<p role="status" className="mini-hint">{t("loading")}</p>}
   {error&&<p role="alert" className="mini-hint">{t("unavailable")}</p>}
   {(data?.state==="verify"||expired)&&<><p className="mini-hint">{t("linkedVerify")}</p><button className="mini-primary" onClick={onWallet}>{t("verifyWalletIdentity")}</button></>}
   {data?.state==="link"&&<><p className="mini-hint">{t("linkedWebsite")}</p><button className="mini-primary" onClick={onWebsite}>{t("manageAssets")}</button></>}
   {data?.state==="ready"&&<>
    <select aria-label={t("linkedAccounts")} value={selected} onChange={e=>{const key=Number(e.target.value);selection.current=accounts.find(a=>a.key===key)??null;setSelected(key)}}><option value={0}>{t("allAccounts")}</option>{accounts.map(a=><option key={a.key} value={a.key}>{accountName(a)}</option>)}</select>
    {(data.moreAccounts||data.moreAssets)&&<p className="mini-hint">{t("linkedLimited")}</p>}
    {assets.length===0?<p className="mini-hint">{t("empty")}</p>:<dl>{assets.map((a,i)=><div key={a.name+":"+i}><dt dir="auto">{a.name} · {label(lang,a.category)} · {accountName(accounts.find(x=>x.key===a.key)!)}</dt><dd>{label(lang,a.status)} · {a.priceNano!==null?price(a.priceNano):t("priceNotSet")}</dd></div>)}</dl>}
    <p className="mini-hint">{t("importBotHint")}</p>
    {data.importAllowed?<button className="mini-primary" onClick={openBot}>{t("importInBot")}</button>:<button className="mini-plain" onClick={onWebsite}>{t("manageAssets")}</button>}
   </>}
  </div>
 </article>
}
