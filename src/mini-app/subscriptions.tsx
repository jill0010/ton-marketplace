import {useEffect,useRef,useState} from "react"
import {tr,type Locale,type Page} from "./copy"
type Action="status"|"read"|"enable"|"disable"|"remove"
type Item={watch:string;name:string;enabled:boolean}
type Context={endpoint:string;apiKey:string;initData:string;expiresAt:number;page:Page}
type Result={items:Item[];changed:boolean|null}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export async function subscriptionRequest(ctx:Context,action:Action,item:string|null,signal:AbortSignal):Promise<Result>{
 if(!ctx.initData||!ctx.apiKey||ctx.expiresAt*1000<=Date.now())throw Error("identity")
 const response=await fetch(ctx.endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:ctx.apiKey},body:JSON.stringify({initData:ctx.initData,page:ctx.page,offset:0,subscriptions:{action,item}}),signal,cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
 const p=await response.json()
 if(!response.ok)throw Error(typeof p.error==="string"?p.error:"unavailable")
 if(p.subscription?.action!==action||p.subscription?.item!==item||p.expiresAt!==ctx.expiresAt||p.expiresAt*1000<=Date.now()||!Array.isArray(p.items)||p.items.length>10||p.items.some((x:Item)=>!x||typeof x.watch!=="string"||!uuid.test(x.watch)||typeof x.name!=="string"||x.name.length<1||x.name.length>256||typeof x.enabled!=="boolean")||new Set(p.items.map((x:Item)=>x.watch)).size!==p.items.length||(["status","read"].includes(action)?p.changed!==null:typeof p.changed!=="boolean"))throw Error("unavailable")
 return {items:p.items,changed:p.changed}
}
export default function Subscriptions({ctx,lang,onInvalid}:{ctx:Context;lang:Locale;onInvalid:()=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [items,setItems]=useState<Item[]|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState<"saved"|"failed"|null>(null),[confirm,setConfirm]=useState<string|null>(null)
 const controller=useRef<AbortController|null>(null)
 const generation=useRef(0)
 const run=async(action:Action="read",item:string|null=null)=>{
  if(controller.current||document.hidden)return
  if(ctx.expiresAt*1000<=Date.now()){onInvalid();return}
  const c=new AbortController(),seq=++generation.current;controller.current=c;setBusy(true);setNotice(null);setConfirm(null)
  const timeout=window.setTimeout(()=>c.abort(),12000)
  try{
   const p=await subscriptionRequest(ctx,action,item,c.signal)
   if(seq!==generation.current||document.hidden)return
   setItems(p.items);if(action!=="read")setNotice(p.changed?"saved":"failed")
  }catch(e){if(seq!==generation.current)return;setItems(null);if(e instanceof Error&&e.message==="identity")onInvalid();else setNotice("failed")}
  finally{clearTimeout(timeout);if(seq===generation.current){controller.current=null;setBusy(false)}}
 }
 useEffect(()=>{
  const stop=()=>{generation.current++;controller.current?.abort();controller.current=null}
  const visibility=()=>{if(document.hidden){stop();setItems(null);setConfirm(null);setNotice(null);setBusy(false)}else void run()}
  const expiry=window.setTimeout(()=>{stop();setItems(null);onInvalid()},Math.max(0,ctx.expiresAt*1000-Date.now()))
  void run();document.addEventListener("visibilitychange",visibility)
  return()=>{clearTimeout(expiry);stop();document.removeEventListener("visibilitychange",visibility)}
 },[ctx.endpoint,ctx.apiKey,ctx.initData,ctx.expiresAt,ctx.page])
 return <article className="mini-detail mini-account-card">
  <p className="mini-hint">{t("subscriptionsHint")}</p>
  <button className="mini-plain mini-wallet-link" disabled={busy} onClick={()=>void run()}>{t("refresh")}</button>
  {busy&&<p role="status" className="mini-hint">{t("loading")}</p>}
  {notice&&<p role={notice==="failed"?"alert":"status"} className="mini-hint">{t(notice==="saved"?"subscriptionSaved":"subscriptionFailed")}</p>}
  {items&&items.length===0&&<p className="mini-state">{t("empty")}</p>}
  {items?.map(x=><section key={x.watch} className="mini-detail-actions"><dl><div><dt dir="auto">{x.name}</dt><dd>{t(x.enabled?"reminderEnabled":"reminderDisabled")}</dd></div></dl>
   <button className="mini-plain" disabled={busy} aria-pressed={x.enabled} onClick={()=>void run(x.enabled?"disable":"enable",x.watch)}>{t(x.enabled?"watchOff":"watchOn")}</button>
   {confirm===x.watch?<><p role="status">{t("confirmRemoveSubscription")}</p><button className="mini-plain" disabled={busy} onClick={()=>void run("remove",x.watch)}>{t("removeSubscription")}</button><button className="mini-primary" disabled={busy} onClick={()=>setConfirm(null)}>{t("keepSubscription")}</button></>:<button className="mini-plain" disabled={busy} onClick={()=>setConfirm(x.watch)}>{t("removeSubscription")}</button>}
  </section>)}
 </article>
}
