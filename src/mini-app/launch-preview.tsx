import {useEffect,useState} from "react"
import {tr,label,type Locale} from "./copy"

type Launch={id:string;version:string;category:string;name:string;amount:string;status:"listed";updated:string}
type Props={endpoint:string;apiKey:string;initData:string;expiresAt:number;lang:Locale;onBack:()=>void}
type State={kind:"loading"|"missing"|"unavailable"|"identity"}|{kind:"ready";row:Launch}
const valid=(x:unknown):x is Launch=>{
 if(!x||typeof x!=="object")return false
 const r=x as Partial<Launch>
 return typeof r.id==="string"&&/^[0-9a-f-]{36}$/.test(r.id)&&typeof r.version==="string"&&/^[1-9][0-9]{0,9}$/.test(r.version)&&
  ["username","number","phone_number","gift"].includes(r.category??"")&&typeof r.name==="string"&&r.name.length>0&&r.name.length<=256&&
  r.status==="listed"&&typeof r.amount==="string"&&/^\d{1,20}(?:\.\d{1,9})?$/.test(r.amount)&&/[1-9]/.test(r.amount)&&typeof r.updated==="string"&&Number.isFinite(Date.parse(r.updated))
}
// The untrusted SDK value merely triggers a request; only the server's
// signature-verified, version-bound projection can populate the preview.
export default function LaunchPreview({endpoint,apiKey,initData,expiresAt,lang,onBack}:Props){
 const [state,setState]=useState<State>({kind:"loading"})
 const [attempt,setAttempt]=useState(0)
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 useEffect(()=>{
  const controller=new AbortController();let live=true
  let freshness:number|undefined
  const clear=()=>{if(live){controller.abort();setState({kind:Date.now()>=expiresAt*1000?"identity":"unavailable"})}}
  setState({kind:"loading"})
  const timeout=window.setTimeout(clear,12000)
  // A resumed app must revalidate; never retain a quote through suspension.
  const resume=()=>{if(document.visibilityState==="visible"&&live){controller.abort();setState({kind:"loading"});setAttempt(x=>x+1)}}
  document.addEventListener("visibilitychange",resume)
  void (async()=>{
   try{
    if(!apiKey||location.origin!=="https://freegment.com"||Date.now()>=expiresAt*1000){if(live)setState({kind:"identity"});return}
    const res=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:apiKey},body:JSON.stringify({initData,page:"marketplace",offset:0,launch:"read"}),signal:controller.signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
    const p=await res.json()
    if(!live||controller.signal.aborted)return
    if(!res.ok){setState({kind:res.status===401?"identity":res.status===403?"missing":"unavailable"});return}
    if(p.expiresAt!==expiresAt||Date.now()>=expiresAt*1000){setState({kind:"identity"});return}
    if(p.launch===null){setState({kind:"missing"});return}
    if(!valid(p.launch)){setState({kind:"unavailable"});return}
    setState({kind:"ready",row:p.launch})
    freshness=window.setTimeout(clear,Math.min(30000,Math.max(0,expiresAt*1000-Date.now())))
   }catch{if(live&&!controller.signal.aborted)setState({kind:"unavailable"})}finally{clearTimeout(timeout)}
  })()
  return()=>{live=false;controller.abort();clearTimeout(timeout);clearTimeout(freshness);document.removeEventListener("visibilitychange",resume)}
 },[endpoint,apiKey,initData,expiresAt,attempt])
 return <>
  <div className="mini-detail-toolbar"><button className="mini-plain" onClick={onBack}>‹ {t("back")}</button><button className="mini-plain" disabled={state.kind==="loading"} onClick={()=>{setState({kind:"loading"});setAttempt(x=>x+1)}}>{t("refresh")}</button></div>
  {state.kind==="ready"?<article className="mini-detail">
   <div className="mini-detail-title"><span className="mini-category">{label(lang,state.row.category)}</span><h1 dir="auto">{state.row.name}</h1><span className="mini-status" data-tone="available">{label(lang,state.row.status)}</span></div>
   <dl><div><dt>{t("amount")}</dt><dd><span dir="ltr">{state.row.amount} GRAM</span></dd></div><div><dt>{t("updated")}</dt><dd>{new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short"}).format(new Date(state.row.updated))}</dd></div></dl>
   <p className="mini-hint">{t("deepLinkPreview")}</p>
  </article>:<p className="mini-state" role={state.kind==="loading"?"status":"alert"}>{t(state.kind==="loading"?"loading":state.kind==="missing"?"deepLinkUnavailable":state.kind==="identity"?"expired":"unavailable")}</p>}
 </>
}
