import {useEffect,useRef,useState} from "react"
import {tr,type Locale,type Page} from "./copy"
const choices={trade:["order","delivery","refund","other"],premium:["payment","delivery","other"],ads:["deposit","review","display","other"],account:["login","identity","assets","other"],other:["general"]} as const
type Category=keyof typeof choices
type Issue=typeof choices[Category][number]
type Action="status"|"read"|"submit"
type State="open"|"claimed"|"reviewed"
type Ticket={id:string;category:Category;issue:Issue|null;state:State;response:string|null}
type Context={endpoint:string;apiKey:string;initData:string;expiresAt:number;page:Page}
const labels={trade:"supportTrade",premium:"supportPremium",ads:"supportAds",account:"supportAccount",other:"supportOther",order:"supportOrder",delivery:"supportDelivery",refund:"supportRefund",payment:"supportPayment",deposit:"supportDeposit",review:"supportReview",display:"supportDisplay",login:"supportLogin",identity:"supportIdentity",assets:"supportAssets",general:"supportGeneral",open:"supportOpen",claimed:"supportClaimed",reviewed:"supportReviewed"} as const
const validCategory=(k:unknown):k is Category=>typeof k==="string"&&Object.hasOwn(choices,k)
const validIssue=(k:Category,i:unknown):i is Issue=>typeof i==="string"&&(choices[k] as readonly string[]).includes(i)
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const safeReply=(s:unknown)=>typeof s==="string"&&s.length<=300&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]|https?:\/\/|www\.|t\.me\//iu.test(s)
export async function supportRequest(ctx:Context,action:Action,category:Category|null,issue:Issue|null,signal:AbortSignal):Promise<Ticket|null>{
 if(!ctx.initData||!ctx.apiKey||ctx.expiresAt*1000<=Date.now())throw Error("identity")
 const response=await fetch(ctx.endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:ctx.apiKey},body:JSON.stringify({initData:ctx.initData,page:ctx.page,offset:0,support:{action,category,issue}}),signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
 const p=await response.json()
 if(!response.ok)throw Error(typeof p.error==="string"?p.error:"unavailable")
 if(p.support?.action!==action||p.support?.category!==category||p.support?.issue!==issue||p.expiresAt!==ctx.expiresAt||p.expiresAt*1000<=Date.now()||!Object.hasOwn(p,"ticket"))throw Error("unavailable")
 const x=p.ticket
 if(x===null){if(action==="submit")throw Error("unavailable");return null}
 if(action==="status"||!x||!uuid.test(x.id)||!validCategory(x.category)||(x.issue!==null&&!validIssue(x.category,x.issue))||!["open","claimed","reviewed"].includes(x.state)||(x.response!==null&&!safeReply(x.response)))throw Error("unavailable")
 return {id:x.id,category:x.category,issue:x.issue,state:x.state,response:x.response}
}
export default function SupportPanel({ctx,lang,onInvalid}:{ctx:Context;lang:Locale;onInvalid:()=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [ticket,setTicket]=useState<Ticket|null>(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState<"supportUncertain"|"rate"|null>(null)
 const [category,setCategory]=useState<Category|null>(null),[issue,setIssue]=useState<Issue|null>(null),[confirm,setConfirm]=useState(false)
 const controller=useRef<AbortController|null>(null),generation=useRef(0)
 const run=async(action:Action="read")=>{
  if(controller.current||document.hidden)return
  if(action==="submit"&&(!loaded||!confirm||!category||!issue||!validIssue(category,issue)||ticket&&ticket.state!=="reviewed"))return
  if(ctx.expiresAt*1000<=Date.now()){onInvalid();return}
  const c=new AbortController(),seq=++generation.current;controller.current=c;setBusy(true);setNotice(null);setConfirm(false)
  const timeout=window.setTimeout(()=>c.abort(),12000)
  try{
   const x=await supportRequest(ctx,action,action==="submit"?category:null,action==="submit"?issue:null,c.signal)
   if(seq!==generation.current||document.hidden)return
   setTicket(x);setLoaded(true);if(action==="submit"){setCategory(null);setIssue(null)}
  }catch(e){
   if(seq!==generation.current)return
   setTicket(null);setLoaded(false)
   if(e instanceof Error&&["identity","disabled","page_disabled"].includes(e.message))onInvalid();else setNotice(e instanceof Error&&e.message==="rate"?"rate":"supportUncertain")
  }finally{clearTimeout(timeout);if(seq===generation.current){controller.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  const stop=()=>{generation.current++;controller.current?.abort();controller.current=null}
  const visibility=()=>{if(document.hidden){stop();setTicket(null);setLoaded(false);setCategory(null);setIssue(null);setConfirm(false);setNotice(null);setBusy(false)}else void run()}
  const expiry=window.setTimeout(()=>{stop();setTicket(null);setLoaded(false);onInvalid()},Math.max(0,ctx.expiresAt*1000-Date.now()))
  setTicket(null);setLoaded(false);setCategory(null);setIssue(null);setConfirm(false);setNotice(null);setBusy(false)
  void run();document.addEventListener("visibilitychange",visibility)
  return()=>{clearTimeout(expiry);stop();document.removeEventListener("visibilitychange",visibility)}
 },[ctx.endpoint,ctx.apiKey,ctx.initData,ctx.expiresAt,ctx.page])
 const canSubmit=loaded&&(!ticket||ticket.state==="reviewed")
 return <article className="mini-detail mini-account-card">
  <p className="mini-hint">{t("supportShared")}</p>
  <button className="mini-plain mini-wallet-link" disabled={busy} onClick={()=>void run()}>{t("refresh")}</button>
  {busy&&<p role="status" className="mini-hint">{t("loading")}</p>}
  {notice&&<p role="alert" className="mini-hint">{t(notice)}</p>}
  {loaded&&!ticket&&<p className="mini-state">{t("supportNoTicket")}</p>}
  {ticket&&<section className="mini-detail-actions"><dl><div><dt>{t("supportTicket")}</dt><dd dir="ltr" style={{overflowWrap:"anywhere"}}>{ticket.id}</dd></div><div><dt>{t(labels[ticket.category])}{ticket.issue?" · "+t(labels[ticket.issue]):""}</dt><dd>{t(labels[ticket.state])}</dd></div></dl>{ticket.response&&<p dir="auto">{ticket.response}</p>}</section>}
  {canSubmit&&<section className="mini-detail-actions">
   <p className="mini-hint">{t("supportWarning")}</p>
   <label>{t("supportChoose")}<select disabled={busy||confirm} value={category??""} onChange={e=>{const k=e.target.value;setCategory(validCategory(k)?k:null);setIssue(null)}}><option value="">{t("supportChoose")}</option>{(Object.keys(choices) as Category[]).map(k=><option key={k} value={k}>{t(labels[k])}</option>)}</select></label>
   {category&&<label>{t("supportIssue")}<select disabled={busy||confirm} value={issue??""} onChange={e=>setIssue(validIssue(category,e.target.value)?e.target.value:null)}><option value="">{t("supportIssue")}</option>{choices[category].map(k=><option key={k} value={k}>{t(labels[k])}</option>)}</select></label>}
   {confirm?<><p role="status">{t("supportConfirm")}</p><button className="mini-primary" disabled={busy} onClick={()=>void run("submit")}>{t("supportSubmit")}</button><button className="mini-plain" disabled={busy} onClick={()=>setConfirm(false)}>{t("back")}</button></>:<button className="mini-primary" disabled={busy||!category||!issue} onClick={()=>setConfirm(true)}>{t("supportSubmit")}</button>}
  </section>}
 </article>
}
