import {useEffect,useRef,useState} from "react"
import {tr,type Locale,type Page} from "./copy"
type Context={endpoint:string;apiKey:string;initData:string;expiresAt:number;page:Page}
type Invite={code:string;captured:string;validUntil:number}
type Status="hidden"|"inactive"|"ready"|"stale"|"error"
const codePattern=/^[a-f0-9]{32}$/
export async function inviteRequest(ctx:Context,signal:AbortSignal):Promise<Invite|null>{
 if(!ctx.initData||!ctx.apiKey||ctx.expiresAt*1000<=Date.now())throw Error("identity")
 const response=await fetch(ctx.endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:ctx.apiKey},body:JSON.stringify({initData:ctx.initData,page:ctx.page,offset:0,invite:"read"}),signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
 const p=await response.json()
 if(!response.ok)throw Error(typeof p.error==="string"?p.error:"unavailable")
 if(p.expiresAt!==ctx.expiresAt||p.expiresAt*1000<=Date.now()||!Object.hasOwn(p,"invite"))throw Error("unavailable")
 if(p.invite===null)return null
 const x=p.invite
 if(!x||typeof x.code!=="string"||!codePattern.test(x.code)||typeof x.captured!=="string"||!/^(0|[1-9][0-9]{0,18})$/.test(x.captured)||!Number.isSafeInteger(x.validUntil)||x.validUntil*1000<=Date.now()||x.validUntil>ctx.expiresAt||x.validUntil*1000>Date.now()+30000)throw Error("unavailable")
 return {code:x.code,captured:x.captured,validUntil:x.validUntil}
}
export default function InvitePanel({ctx,lang,openTelegramLink}:{ctx:Context;lang:Locale;openTelegramLink?:(url:string)=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [status,setStatus]=useState<Status>("hidden"),[data,setData]=useState<Invite|null>(null),[busy,setBusy]=useState(false),[manual,setManual]=useState(false),[copied,setCopied]=useState(false)
 const controller=useRef<AbortController|null>(null),generation=useRef(0),available=useRef(false)
 const check=async()=>{
  if(controller.current||document.hidden||ctx.expiresAt*1000<=Date.now())return
  const c=new AbortController(),seq=++generation.current;controller.current=c;setBusy(true);setData(null);setManual(false);setCopied(false)
  const timer=window.setTimeout(()=>c.abort(),12000)
  try{
   const next=await inviteRequest(ctx,c.signal)
   if(seq!==generation.current||document.hidden)return
   available.current=true;setData(next);setStatus(next?"ready":"inactive")
  }catch(e){
   if(seq!==generation.current)return
   if(e instanceof Error&&["disabled","page_disabled","identity","request"].includes(e.message)){available.current=false;setStatus("hidden")}
   else setStatus(available.current?"error":"hidden")
  }finally{clearTimeout(timer);if(seq===generation.current){controller.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  const stop=()=>{generation.current++;controller.current?.abort();controller.current=null}
  const clear=()=>{stop();setData(null);setManual(false);setCopied(false);setBusy(false);setStatus("hidden")}
  const visibility=()=>{if(document.hidden)clear();else void check()}
  clear();available.current=false;void check();document.addEventListener("visibilitychange",visibility)
  const expire=window.setTimeout(clear,Math.max(0,ctx.expiresAt*1000-Date.now()))
  return()=>{stop();clearTimeout(expire);document.removeEventListener("visibilitychange",visibility)}
 },[ctx.endpoint,ctx.apiKey,ctx.initData,ctx.expiresAt,ctx.page])
 useEffect(()=>{if(!data)return;const timer=window.setTimeout(()=>{setData(null);setManual(false);setCopied(false);setStatus("stale")},Math.max(0,data.validUntil*1000-Date.now()));return()=>clearTimeout(timer)},[data])
 const current=()=>!!data&&data.validUntil*1000>Date.now()&&ctx.expiresAt*1000>Date.now()&&!document.hidden
 const link=data&&codePattern.test(data.code)?"https://t.me/FgmtBot?start=ref_"+data.code:""
 const share=()=>{
  if(!current()||!link){void check();return}
  try{if(!openTelegramLink)throw Error("unsupported");openTelegramLink("https://t.me/share/url?url="+encodeURIComponent(link))}catch{setManual(true)}
 }
 const copy=async()=>{
  if(!current()||!link){void check();return}
  const seq=generation.current
  try{await navigator.clipboard.writeText(link);if(seq===generation.current&&current())setCopied(true)}catch{if(seq===generation.current&&current())setManual(true)}
 }
 if(status==="hidden")return null
 return <article className="mini-detail mini-account-card">
  <h2>{t("inviteHeading")}</h2>
  {busy?<p role="status">{t("loading")}</p>:data&&status==="ready"?<>
   <dl><div><dt>{t("inviteCaptured")}</dt><dd dir="ltr">{data.captured}</dd></div></dl>
   <p className="mini-hint">{t("inviteHint")}</p>
   <div className="mini-detail-actions">
    {openTelegramLink&&<button className="mini-plain" onClick={share}>{t("inviteShare")}</button>}
    <button className="mini-plain" onClick={()=>void copy()}>{t("inviteCopy")}</button>
    {copied&&<p role="status">{t("shareCopied")}</p>}
    {manual&&<label>{t("shareManual")}<input aria-label={t("inviteCopy")} dir="ltr" value={link} readOnly onFocus={e=>e.currentTarget.select()}/></label>}
   </div>
  </>:<><p className="mini-hint" role="status">{t(status==="inactive"?"inviteUnavailable":status==="stale"?"inviteExpired":"unavailable")}</p><button className="mini-plain mini-wallet-link" disabled={busy} onClick={()=>void check()}>{t("refresh")}</button></>}
 </article>
}
