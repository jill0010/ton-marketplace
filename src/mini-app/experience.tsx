import {useEffect,useRef,useState} from "react"
import {isLocale,tr,type Locale,type Page} from "./copy"
type Context={endpoint:string;apiKey:string;initData:string;expiresAt:number;page:Page}
type Action="language_read"|"language_set"|"share_check"
type Result={language:Locale}|{shareable:boolean}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export async function experienceRequest(ctx:Context,action:Action,value:string|null,signal:AbortSignal):Promise<Result>{
 if(!ctx.initData||!ctx.apiKey||ctx.expiresAt*1000<=Date.now())throw Error("identity")
 const response=await fetch(ctx.endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:ctx.apiKey},body:JSON.stringify({initData:ctx.initData,page:ctx.page,offset:0,experience:{action,value}}),signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
 const p=await response.json()
 if(!response.ok)throw Error(typeof p.error==="string"?p.error:"unavailable")
 if(p.experience?.action!==action||p.experience?.value!==value||p.expiresAt!==ctx.expiresAt||p.expiresAt*1000<=Date.now())throw Error("unavailable")
 if(action==="share_check"){if(typeof p.shareable!=="boolean")throw Error("unavailable");return {shareable:p.shareable}}
 if(!isLocale(p.language)||(action==="language_set"&&p.language!==value))throw Error("unavailable")
 return {language:p.language}
}
const languages:Record<Locale,string>={en:"English",zh:"简体中文","zh-TW":"繁體中文",ru:"Русский",es:"Español",ja:"日本語",fr:"Français",ar:"العربية"}
export function LanguageSettings({ctx,lang,onLanguage,onInvalid}:{ctx:Context;lang:Locale;onLanguage:(v:Locale)=>void;onInvalid:()=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [saved,setSaved]=useState<Locale|null>(null),[choice,setChoice]=useState<Locale|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState<"languageSaved"|"languageUncertain"|"rate"|null>(null)
 const controller=useRef<AbortController|null>(null),generation=useRef(0)
 const run=async(action:"language_read"|"language_set"="language_read")=>{
  if(controller.current||document.hidden||action==="language_set"&&(!saved||!choice||saved===choice))return
  if(ctx.expiresAt*1000<=Date.now()){onInvalid();return}
  const c=new AbortController(),seq=++generation.current;controller.current=c;setBusy(true);setNotice(null)
  const timeout=window.setTimeout(()=>c.abort(),12000)
  try{
   const r=await experienceRequest(ctx,action,action==="language_set"?choice:null,c.signal)
   if(seq!==generation.current||document.hidden||!("language" in r))return
   setSaved(r.language);setChoice(r.language);onLanguage(r.language)
   if(action==="language_set")setNotice("languageSaved")
  }catch(e){if(seq!==generation.current)return;setSaved(null);setChoice(null);if(e instanceof Error&&["identity","disabled","page_disabled"].includes(e.message))onInvalid();else setNotice(e instanceof Error&&e.message==="rate"?"rate":"languageUncertain")}
  finally{clearTimeout(timeout);if(seq===generation.current){controller.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  const stop=()=>{generation.current++;controller.current?.abort();controller.current=null}
  const clear=()=>{stop();setSaved(null);setChoice(null);setNotice(null);setBusy(false)}
  const visibility=()=>{if(document.hidden)clear();else void run()}
  const expiry=window.setTimeout(()=>{clear();onInvalid()},Math.max(0,ctx.expiresAt*1000-Date.now()))
  clear();void run();document.addEventListener("visibilitychange",visibility)
  return()=>{clearTimeout(expiry);stop();document.removeEventListener("visibilitychange",visibility)}
 },[ctx.endpoint,ctx.apiKey,ctx.initData,ctx.expiresAt,ctx.page])
 return <article className="mini-detail mini-account-card">
  <p className="mini-hint">{t("languageShared")}</p>
  <button className="mini-plain mini-wallet-link" disabled={busy} onClick={()=>void run()}>{t("refresh")}</button>
  {busy&&<p role="status">{t("loading")}</p>}
  {saved&&<section className="mini-detail-actions">
   <label>{t("languageSettings")}<select value={choice??saved} disabled={busy} onChange={e=>{if(isLocale(e.target.value))setChoice(e.target.value)}}>{(Object.keys(languages) as Locale[]).map(v=><option key={v} value={v}>{languages[v]}</option>)}</select></label>
   <button className="mini-primary" disabled={busy||!choice||choice===saved} onClick={()=>void run("language_set")}>{t("languageSave")}</button>
  </section>}
  {notice&&<p role={notice==="languageSaved"?"status":"alert"}>{t(notice)}</p>}
 </article>
}
export function PublicShare({ctx,lang,item,openTelegramLink}:{ctx:Context;lang:Locale;item:string;openTelegramLink?:(url:string)=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [grant,setGrant]=useState<number|null>(null),[stale,setStale]=useState(false),[manual,setManual]=useState(false),[copied,setCopied]=useState(false),[busy,setBusy]=useState(false)
 const controller=useRef<AbortController|null>(null),generation=useRef(0)
 const publicUrl=uuid.test(item)?"https://freegment.com/product/"+item:""
 const check=async()=>{
  if(!publicUrl||controller.current||document.hidden||ctx.expiresAt*1000<=Date.now())return
  const c=new AbortController(),seq=++generation.current;controller.current=c;setBusy(true);setGrant(null);setManual(false);setCopied(false)
  const timeout=window.setTimeout(()=>c.abort(),12000)
  try{
   const r=await experienceRequest(ctx,"share_check",item,c.signal)
   if(seq!==generation.current||document.hidden)return
   if("shareable" in r&&r.shareable){setGrant(Math.min(Date.now()+30000,ctx.expiresAt*1000));setStale(false)}else setStale(false)
  }catch{if(seq===generation.current)setStale(false)}finally{clearTimeout(timeout);if(seq===generation.current){controller.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  const stop=()=>{generation.current++;controller.current?.abort();controller.current=null}
  const clear=()=>{stop();setGrant(null);setStale(false);setManual(false);setCopied(false);setBusy(false)}
  const visibility=()=>{if(document.hidden)clear();else void check()}
  clear();void check();document.addEventListener("visibilitychange",visibility)
  return()=>{stop();document.removeEventListener("visibilitychange",visibility)}
 },[ctx.endpoint,ctx.apiKey,ctx.initData,ctx.expiresAt,ctx.page,item])
 useEffect(()=>{if(!grant)return;const timeout=window.setTimeout(()=>{setGrant(null);setStale(true);setManual(false);setCopied(false)},Math.max(0,grant-Date.now()));return()=>clearTimeout(timeout)},[grant])
 const current=()=>!!grant&&grant>Date.now()&&ctx.expiresAt*1000>Date.now()&&!document.hidden
 const share=()=>{if(!current()){void check();return}try{if(!openTelegramLink)throw Error("unsupported");openTelegramLink("https://t.me/share/url?url="+encodeURIComponent(publicUrl))}catch{setManual(true)}}
 const copy=async()=>{if(!current()){void check();return}const seq=generation.current;try{await navigator.clipboard.writeText(publicUrl);if(seq===generation.current&&current())setCopied(true)}catch{if(seq===generation.current&&current())setManual(true)}}
 if(stale&&!grant)return <button className="mini-plain" disabled={busy} onClick={()=>void check()}>{t("shareRecheck")}</button>
 if(!grant)return null
 return <section className="mini-detail-actions">
  <p className="mini-hint">{t("shareHint")}</p>
  {openTelegramLink&&<button className="mini-plain" disabled={busy} onClick={share}>{t("publicShare")}</button>}
  <button className="mini-plain" disabled={busy} onClick={()=>void copy()}>{t("shareCopy")}</button>
  {copied&&<p role="status">{t("shareCopied")}</p>}
  {manual&&<label>{t("shareManual")}<input aria-label={t("shareCopy")} dir="ltr" value={publicUrl} readOnly onFocus={e=>e.currentTarget.select()}/></label>}
 </section>
}
